// A menu from a link or from storage can hold anything. clean() makes it one the page and the planner can use, or
// returns null if it isn't a menu at all. A menu made on the page comes back unchanged (test/menu.test.js).
import { EXAMPLE } from './example.js';

const KINDS = ['oven', 'hob', 'prep', 'rest', 'other'];
const obj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const int = (v, lo, hi, def) => Math.round(num(v, lo, hi, def));
const text = (v, max, def) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : def);
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

function cleanStep(s) {
  if (!obj(s)) return null;
  const kind = KINDS.includes(s.kind) ? s.kind : 'other';
  const out = { ...pick(s, ['hands', 'guess']), kind, min: num(s.min, 1, 900, 30) };
  if (s.max !== undefined) { const m = num(s.max, 1, 900, 0); if (m) out.max = m; }
  if (s.temp !== undefined || kind === 'oven') {
    const t = (v) => num(v, 1, 600, 180);
    out.temp = Array.isArray(s.temp) && s.temp.length === 2 ? [t(s.temp[0]), t(s.temp[1])].sort((a, b) => a - b) : t(s.temp);
  }
  if (s.shelves !== undefined) out.shelves = int(s.shelves, 1, 6, 1);
  if (s.rings !== undefined) out.rings = int(s.rings, 1, 8, 1);
  if (s.label !== undefined) out.label = text(s.label, 80, '');
  if (s.wait !== undefined) out.wait = int(s.wait, 0, 900, 0);
  return out;
}
function pick(o, keys) { const out = {}; for (const k of keys) if (typeof o[k] === 'boolean') out[k] = o[k]; return out; }

function cleanDish(d, ovens) {
  if (!obj(d)) return null;
  const steps = (Array.isArray(d.steps) ? d.steps : []).slice(0, 20).map(cleanStep).filter(Boolean);
  if (!steps.length) return null;
  const out = { ...pick(d, ['exact', 'top', 'off']), name: text(d.name, 60, '') || 'Dish', steps };
  if (d.hold !== undefined) out.hold = int(d.hold, 0, 1440, 0);
  if (d.serveAt !== undefined) out.serveAt = int(d.serveAt, 0, 720, 0);
  if (isTime(d.readyBy)) out.readyBy = d.readyBy;
  if (ovens > 1 && (d.oven === 0 || d.oven === 1)) out.oven = d.oven;
  return out;
}

export function clean(m) {
  if (!obj(m) || !Array.isArray(m.dishes)) return null;
  const given = (Array.isArray(m.ovens) ? m.ovens : []).filter(obj).slice(0, 2);
  const ovens = (given.length ? given : [{ shelves: 3 }]).map((o) => ({ ...(typeof o.name === 'string' ? { name: text(o.name, 30) } : {}), shelves: int(o.shelves, 1, 6, 3) }));
  const out = {
    serve: isTime(m.serve) ? m.serve : '15:00', from: isTime(m.from) ? m.from : '09:00', unit: m.unit === 'F' ? 'F' : 'C', ovens,
    rings: int(m.rings, 0, 8, 4), cooks: int(m.cooks, 1, 6, 1),
    dishes: m.dishes.slice(0, 60).map((d) => cleanDish(d, ovens.length)).filter(Boolean),
  };
  // only the built-in example has a source; don't show a link someone else typed
  if (obj(m.source) && m.source.url === EXAMPLE.source.url) out.source = { ...EXAMPLE.source };
  return out;
}
