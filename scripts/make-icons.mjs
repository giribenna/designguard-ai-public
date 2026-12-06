// Renders the DesignGuard logo (same shapes as public/favicon.svg) to PNG app icons. No dependencies.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const cubic = (p0, p1, p2, p3, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]); });
// Shield: M16 6 l8 3 v6 c0 5 -3.4 9.3 -8 11 c-4.6 -1.7 -8 -6 -8 -11 V9 z  (32×32 units)
const shield = [[16, 6], [24, 9], [24, 15], ...cubic([24, 15], [24, 20], [20.6, 24.3], [16, 26]).slice(1), ...cubic([16, 26], [11.4, 24.3], [8, 20], [8, 15]).slice(1), [8, 9], [16, 6]];
const check = [[12, 16], [15, 19], [20, 13]];
const segDist = (px, py, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
const lineDist = (px, py, pts) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(px, py, pts[i - 1], pts[i])); return d; };

function render(size, rounded) {
  const s = size / 32, SS = 4, raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let bg = 0, fg = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const ux = (x + (sx + 0.5) / SS) / s, uy = (y + (sy + 0.5) / SS) / s;
        const r = 8, cx = Math.min(Math.max(ux, r), 32 - r), cy = Math.min(Math.max(uy, r), 32 - r);
        const inBg = !rounded || Math.hypot(ux - cx, uy - cy) <= r;
        if (!inBg) continue; bg++;
        if (Math.min(lineDist(ux, uy, shield), lineDist(ux, uy, check)) <= 1.1) fg++;
      }
      const n = SS * SS, a = bg / n, w = bg ? fg / bg : 0;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = Math.round(0x1d + (255 - 0x1d) * w); raw[o + 1] = Math.round(0x4e + (255 - 0x4e) * w); raw[o + 2] = Math.round(0xd8 + (255 - 0xd8) * w); raw[o + 3] = Math.round(a * 255);
    }
  }
  return png(size, raw);
}

function png(size, raw) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

writeFileSync('public/icon-192.png', render(192, true));
writeFileSync('public/icon-512.png', render(512, true));
writeFileSync('public/icon-maskable-512.png', render(512, false));
console.log('Icons written to public/');
