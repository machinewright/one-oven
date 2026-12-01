// Where everything is at one moment: what the drawing of the kitchen shows. No DOM in here.
// Zones: todo (not begun), hands (you're working on it), hob, oven0/oven1, rest (resting, or waiting between steps),
// ready (done), out (not in this plan).
import { progress, setting } from './live.js';

const ZONE = { hob: 'hob', prep: 'hands', rest: 'rest', other: 'rest' };
const place = (kind, oven) => (kind === 'oven' ? `oven${oven}` : ZONE[kind]);

// The plan at slot t. `r` is the worker's result.
export function planAt(r, t) {
  const dishes = r.dishes.map((d, i) => {
    const o = r.chosen[i], base = { index: d.index, name: d.name, brown: 0 };
    if (o.dropped) return { ...base, zone: 'out' };
    let cooked = 0, total = 0, cur = -1;
    o.steps.forEach((st, k) => {
      if (d.steps[k].kind === 'oven') { total += st.to - st.from; cooked += Math.max(0, Math.min(t, st.to) - st.from); }
      if (st.from <= t && t < st.to) cur = k;
    });
    base.brown = total ? cooked / total : 0;
    if (cur >= 0) {
      const s = d.steps[cur];
      return { ...base, zone: place(s.kind, o.steps[cur].oven), step: cur, until: o.steps[cur].to, shelves: s.shelves ?? 1, rings: s.rings ?? 1, hands: !!s.hands };
    }
    if (t < o.steps[0].from) return { ...base, zone: 'todo' };
    if (t >= o.steps[o.steps.length - 1].to) return { ...base, zone: 'ready' };
    return { ...base, zone: 'rest' };
  });
  const ovens = r.sched.map((runs) => runs.find((x) => x.from <= t && t < x.to)?.temp ?? 0);
  return { dishes, ovens };
}

// A dinner under way: what has really been ticked, not what was planned.
export function liveAt(ses, now) {
  const dishes = ses.plan.dishes.map((d, i) => {
    const pr = progress(ses, d.index, now), k = pr.length - 1, p = pr[k], o = ses.plan.chosen[i];
    let cooked = 0, total = 0;
    d.steps.forEach((s, j) => {
      if (s.kind !== 'oven') return;
      total += s.len;
      const q = pr[j]; if (q) cooked += Math.max(0, Math.min(now, q.ended ? q.to : now) - q.from);
    });
    const base = { index: d.index, name: d.name, brown: total ? Math.min(1, cooked / total) : 0 };
    if (!p) return { ...base, zone: o.dropped ? 'out' : 'todo' };
    const s = d.steps[k];
    if (!p.ended) return { ...base, zone: place(s.kind, Math.max(0, p.oven)), step: k, until: p.due, shelves: s.shelves ?? 1, rings: s.rings ?? 1, hands: !!s.hands };
    return { ...base, zone: k === d.steps.length - 1 ? 'ready' : 'rest' };
  });
  return { dishes, ovens: setting(ses, now) };
}

// Which shelf each tin is drawn on (0 = top). The planner only counts shelves, so this is only for the picture: tins stay
// where they were if they can, and everything is put in again if a big one no longer fits in one piece.
// `inside` = [{ index, shelves }]; returns { rows, at: Map(index -> first row) }. rows > n if more is inside than fits.
export function shelfRows(inside, n, before = new Map()) {
  const rows = Math.max(n, inside.reduce((a, d) => a + d.shelves, 0));
  const put = (keep) => {
    const used = Array(rows).fill(false), at = new Map();
    const free = (r, h) => r >= 0 && r + h <= rows && !used.slice(r, r + h).some(Boolean);
    const take = (d, r) => { for (let x = r; x < r + d.shelves; x++) used[x] = true; at.set(d.index, r); };
    const rest = [];
    for (const d of inside) { const r = keep ? before.get(d.index) : undefined; if (r !== undefined && free(r, d.shelves)) take(d, r); else rest.push(d); }
    rest.sort((a, b) => b.shelves - a.shelves);
    for (const d of rest) { // big tins low, the others from the top
      const order = [...Array(rows).keys()]; if (d.shelves > 1) order.reverse();
      const r = order.find((x) => free(x, d.shelves)); if (r === undefined) return null;
      take(d, r);
    }
    return at;
  };
  return { rows, at: put(true) ?? packed(inside) };
}
function packed(inside) { const at = new Map(); let r = 0; for (const d of inside) { at.set(d.index, r); r += d.shelves; } return at; }

// The longest stretch between two things on the list with nothing on the hob and nothing in your hands.
// `times` = the slots at which the list has something to do. Null if there's none of half an hour or more.
export function longestBreak(r, times, end) {
  const ts = [...new Set(times)].filter((t) => t <= end).sort((a, b) => a - b);
  const busy = r.chosen.flatMap((o, i) => (o.dropped ? [] : o.steps.filter((_, k) => ['hob', 'prep'].includes(r.dishes[i].steps[k].kind) || r.dishes[i].steps[k].hands)));
  let best = null;
  for (let i = 1; i < ts.length; i++) {
    const [from, to] = [ts[i - 1], ts[i]];
    if (busy.some((b) => b.from < to && b.to > from)) continue;
    if (to - from >= 6 && (!best || to - from > best.to - best.from)) best = { from, to };
  }
  return best;
}

// Minutes of the day as a clock time, the way this browser's own time fields show it: 14:05 or 2:05 pm.
export const clockText = (min, half) => { const m = ((Math.round(min) % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0'); return half ? `${h % 12 || 12}:${mm}\u00a0${h < 12 ? 'am' : 'pm'}` : `${h}:${mm}`; };

// Which drawing suits a dish's name. Only a drawing: nothing is planned by it.
const TYPES = [
  ['sausages', /\bpigs? in|\bchipolata|^sausages?$|\bsausage rolls?\b/], ['balls', /\bstuffing|\bmeatball|\bfalafel|\bdressing\b/],
  ['sauce', /\bgravy|\bsauce|\bcustard|\bsoup|\bstock\b|\bjus\b/], ['muffin', /\byorkshire|\bmuffin|\bcupcake|\bpopover/],
  ['pie', /\bpudding|\bcake|\bpie\b|\bpies\b|\btart|\bcrumble|\bpavlova|\bmeringue|\bcheesecake|\bcobbler|\bquiche|\bcheese\b|\bgratin|\blasagn|\bcasserole|\bmacaroni|\bbake\b|\bbrownie|\bdauphinoise/],
  ['potatoes', /\bpotato|\broasties|\bspuds|\bchips\b|\bwedges|\bmash/], ['roots', /\bcarrot|\bparsnip|\bsquash|\bpumpkin|\bbeet|\bswede|\bturnip|\broot/],
  ['greens', /\bsprout|\bpeas?\b|\bbeans?\b|\bcabbage|\bbroccoli|\bkale|\bspinach|\bgreens|\basparagus|\bleek|\bcauliflower/],
  ['bird', /\bturkey|\bchicken|\bgoose|\bduck|\bcapon|\bpheasant|\bguinea/], ['fish', /\bfish|\bsalmon|\bcod\b|\btrout|\bsea ?bass|\bhaddock/],
  ['bread', /\bbread|\brolls?\b|\bbuns?\b|\bfocaccia|\bloaf|\bsourdough|\bciabatta|\bbaguette/],
  ['joint', /\bbeef|\bham\b|\bgammon|\blamb|\bpork|\bjoint|\broast|\bbrisket|\brib|\bvenison|\bsausage/],
];
export const dishType = (name) => { const n = String(name).toLowerCase().split(/ with | and |,|&|\(/)[0]; return (TYPES.find(([, re]) => re.test(n)) ?? ['bowl'])[0]; };
