// Unit tests for describing a changed area (no browser, no AI). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeRegion, mergeRegions } from '../src/lib/regionDescribe';

type C = [number, number, number];
/** w×h crop filled with bg, with a "text" bar of fg covering rows y0..y1 and columns x0..x1. */
function crop(bg: C, fg?: C, box = { x0: 10, x1: 70, y0: 8, y1: 14 }, w = 80, h = 24) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = fg && x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1 && (x % 4 !== 0);
    const c = on ? fg! : bg; const i = (y * w + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { data, w, h };
}
const W: C = [255, 255, 255], DARK: C = [34, 34, 34], PALE: C = [190, 190, 190], PINK: C = [255, 228, 236];

test('new content in an empty area', () => {
  const d = describeRegion(crop(W), crop(W, DARK), 'top left');
  assert.match(d.title, /^New content added — top left/);
  assert.match(d.beforeState, /^Empty #ffffff area/);
  assert.match(d.afterState, /#222222 text\/icons on #ffffff/);
});

test('removed content', () => {
  assert.match(describeRegion(crop(W, DARK), crop(W), 'top left').title, /^Content removed/);
});

test('background colour change keeps before and after values', () => {
  const d = describeRegion(crop(W, DARK), crop(PINK, DARK), 'middle');
  assert.match(d.title, /Background colour #ffffff → #ffe4ec/);
  assert.match(d.beforeState, /on #ffffff/); assert.match(d.afterState, /on #ffe4ec/);
});

test('text colour dropping below 4.5:1 is a potential regression', () => {
  const d = describeRegion(crop(W, DARK), crop(W, PALE), 'top right');
  assert.match(d.title, /Text\/icon colour #222222 → #bebebe/);
  assert.equal(d.classification, 'potential-regression');
  assert.equal(d.category, 'accessibility-visual');
});

test('same colours, different shapes = text or icon changed', () => {
  const d = describeRegion(crop(W, DARK), crop(W, DARK, { x0: 30, x1: 76, y0: 4, y1: 10 }), 'centre');
  assert.match(d.title, /Text or icon changed|More content|Less content/);
  assert.equal(d.classification, 'requires-review');
});

test('touching boxes are merged, distant ones kept apart', () => {
  const m = mergeRegions([{ x: 0.1, y: 0.1, w: 0.05, h: 0.02 }, { x: 0.155, y: 0.1, w: 0.05, h: 0.02 }, { x: 0.7, y: 0.7, w: 0.1, h: 0.1 }]);
  assert.equal(m.length, 2);
  assert.ok(m.some((r) => Math.abs(r.x - 0.1) < 1e-9 && Math.abs(r.w - 0.105) < 1e-9));
});
