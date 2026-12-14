import { guessCategory, guessSeverity, parseGuidelineText, type RuleDraft } from './guidelineParser';
import { AUDIT_CATEGORIES, SEVERITIES, type AuditCategory, type Severity } from './types';

/**
 * Turns the contents of a rules file into reviewable rule drafts. Deterministic, no AI:
 * - JSON: an array of strings or objects, { rules: [...] }, or { "Section": [...] } groups
 * - CSV: one rule per row; a header row (name/title/rule, description, category, severity, section) is recognised
 * - TXT / MD / PDF / DOCX text: headings group rules, bullets and "must/should" sentences become rules
 */

export type RuleFileKind = 'json' | 'csv' | 'text';

export function kindFor(fileName: string, text: string): RuleFileKind {
  const n = fileName.toLowerCase();
  if (n.endsWith('.json')) return 'json';
  if (n.endsWith('.csv') || n.endsWith('.tsv')) return 'csv';
  const t = text.trimStart();
  if ((t.startsWith('[') || t.startsWith('{')) && looksJson(t)) return 'json';
  return 'text';
}
function looksJson(t: string) { try { JSON.parse(t); return true; } catch { return false; } }

export function parseRuleFile(fileName: string, text: string): RuleDraft[] {
  const k = kindFor(fileName, text);
  if (k === 'json') return parseRulesJson(text);
  if (k === 'csv') return parseRulesCsv(text, fileName.toLowerCase().endsWith('.tsv') ? '\t' : undefined);
  return parseGuidelineText(text);
}

const short = (s: string) => { const w = s.replace(/[.:;]$/, '').split(/\s+/); return w.slice(0, 9).join(' ') + (w.length > 9 ? '…' : ''); };
const catOf = (v: unknown, text: string, fallback?: AuditCategory): AuditCategory => {
  if (typeof v === 'string' && v.trim()) {
    const x = v.trim().toLowerCase();
    const hit = AUDIT_CATEGORIES.find((c) => c.id === x || c.label.toLowerCase() === x) ?? AUDIT_CATEGORIES.find((c) => c.label.toLowerCase().includes(x) || x.includes(c.id));
    if (hit) return hit.id;
    return guessCategory(v + ' ' + text, fallback ?? 'usability');
  }
  return guessCategory(text, fallback ?? 'usability');
};
const sevOf = (v: unknown, text: string): Severity => {
  if (typeof v === 'string') {
    const x = v.trim().toLowerCase();
    if ((SEVERITIES as string[]).includes(x)) return x as Severity;
    if (/^(p0|blocker|must)$/.test(x)) return 'critical';
    if (/^(p1|major)$/.test(x)) return 'high';
    if (/^(p2|should|minor)$/.test(x)) return 'medium';
    if (/^(p3|could|nice to have|cosmetic)$/.test(x)) return 'low';
  }
  return guessSeverity(text);
};

function draft(o: { name?: string; description?: string; category?: unknown; severity?: unknown; section?: string }): RuleDraft | null {
  const desc = (o.description || o.name || '').trim();
  if (desc.length < 4) return null;
  const name = (o.name || '').trim() || short(desc);
  const section = (o.section || '').trim();
  const text = `${name} ${desc} ${section}`;
  return { include: true, name, description: desc, section, category: catOf(o.category, text, section ? guessCategory(section, 'usability') : undefined), severity: sevOf(o.severity, text) };
}

const pick = (o: Record<string, unknown>, keys: string[]) => {
  for (const k of Object.keys(o)) if (keys.includes(k.toLowerCase().replace(/[\s_-]/g, ''))) { const v = o[k]; if (v != null && String(v).trim()) return String(v); }
  return '';
};
const NAME_KEYS = ['name', 'title', 'rule', 'rulename', 'heading', 'guideline'];
const DESC_KEYS = ['description', 'desc', 'text', 'details', 'detail', 'body', 'requirement', 'guidance', 'statement', 'rationale'];
const CAT_KEYS = ['category', 'type', 'area', 'topic'];
const SEV_KEYS = ['severity', 'priority', 'level', 'importance'];
const SEC_KEYS = ['section', 'group', 'component', 'pattern', 'page'];

export function parseRulesJson(text: string): RuleDraft[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch (e) { throw new Error(`This JSON file could not be read: ${(e as Error).message}`); }
  const out: RuleDraft[] = [];
  const walk = (v: unknown, section: string) => {
    if (out.length >= 500) return;
    if (typeof v === 'string') { const d = draft({ description: v, section }); if (d) out.push(d); return; }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, section)); return; }
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const name = pick(o, NAME_KEYS), desc = pick(o, DESC_KEYS);
      if (name || desc) {
        const d = draft({ name: desc ? name : '', description: desc || name, category: pick(o, CAT_KEYS), severity: pick(o, SEV_KEYS), section: pick(o, SEC_KEYS) || section });
        if (d) out.push(d);
        return;
      }
      // { "rules": [...] } or { "Buttons": [...], "Forms": [...] }
      for (const [k, x] of Object.entries(o)) walk(x, /^(rules|guidelines|items|data)$/i.test(k) ? section : k);
    }
  };
  walk(data, '');
  return out;
}

/** Minimal CSV reader: quoted fields, escaped quotes, commas/semicolons/tabs. */
export function readCsv(text: string, delim?: string): string[][] {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const first = src.split('\n', 1)[0] ?? '';
  const d = delim ?? ([',', ';', '\t'].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]);
  const rows: string[][] = []; let row: string[] = []; let f = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '"') { if (src[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"' && f === '') q = true;
    else if (c === d) { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

export function parseRulesCsv(text: string, delim?: string): RuleDraft[] {
  const rows = readCsv(text, delim);
  if (!rows.length) return [];
  const norm = (h: string) => h.toLowerCase().replace(/[\s_-]/g, '');
  const head = rows[0].map(norm);
  const col = (keys: string[]) => head.findIndex((h) => keys.includes(h));
  const hasHeader = [NAME_KEYS, DESC_KEYS, CAT_KEYS, SEV_KEYS, SEC_KEYS].some((k) => col(k) >= 0);
  const iN = hasHeader ? col(NAME_KEYS) : 0, iD = hasHeader ? col(DESC_KEYS) : rows[0].length > 1 ? 1 : -1;
  const iC = hasHeader ? col(CAT_KEYS) : -1, iS = hasHeader ? col(SEV_KEYS) : -1, iSec = hasHeader ? col(SEC_KEYS) : -1;
  const out: RuleDraft[] = [];
  for (const r of rows.slice(hasHeader ? 1 : 0)) {
    const g = (i: number) => (i >= 0 ? r[i] ?? '' : '');
    const name = g(iN), desc = g(iD);
    const d = draft({ name: desc ? name : '', description: desc || name || r.find(Boolean) || '', category: g(iC), severity: g(iS), section: g(iSec) });
    if (d) out.push(d);
    if (out.length >= 500) break;
  }
  return out;
}
