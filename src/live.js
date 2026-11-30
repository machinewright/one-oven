// Cooking along: what has really happened so far, and a new plan for the rest of the dinner.
//
// A session is plain data (it is kept in localStorage):
//   menu    the menu as it was when cooking started
//   before  minutes from slot 0 to the originally planned serving time
//   shift   how many slots later than that dinner is now planned
//   plan    the plan being followed (the worker's result)
//   ticks   { key: slot } when each event really happened. Keys: s:dish:step (started), e:dish:step (out of the oven)
//   longer  { 'dish:step': slots } extra time asked for
//   temps   [{ oven, slot, temp }] what each oven was set to, in order (temp 0 = off)
// Dishes are numbered by their place in the menu. Time is in slots of 5 minutes from slot 0, like in plan.js.
import { SLOT } from './plan.js';
import { toProblem } from './example.js';

const slots = (min) => Math.ceil(Math.max(0, min) / SLOT);
export const LATE_PRICE = 3; // everyone waiting 5 more minutes for dinner, in plan.js's prices

const lenOf = (s) => slots(s.min);
const isCont = (plan, i, k) => { // step k goes on in the oven where step k-1 left off
  const pi = plan.dishes.findIndex((d) => d.index === i); if (pi < 0 || k < 1) return false;
  const o = plan.chosen[pi], d = plan.dishes[pi];
  return !o.dropped && d.steps[k - 1].kind === 'oven' && d.steps[k].kind === 'oven' && o.steps[k - 1].oven === o.steps[k].oven && o.steps[k - 1].to === o.steps[k].from;
};

// Steps of dish i that have started by slot `now`: [{ from, to, oven, ended, late }], or [] if it hasn't been started.
// Something in the oven stays in until it's ticked out (or its next oven step is ticked). Everything else, and an oven
// step that simply carries on, ends by itself when its time is up, unless more time was asked for.
export function progress(ses, i, now) {
  const dish = ses.menu.dishes[i], out = [];
  const pi = ses.plan.dishes.findIndex((d) => d.index === i);
  const o = pi >= 0 ? ses.plan.chosen[pi] : null;
  for (let k = 0; k < dish.steps.length; k++) {
    const s = dish.steps[k];
    let from = ses.ticks[`s:${i}:${k}`];
    const prev = out[k - 1];
    if (from === undefined && k > 0 && isCont(ses.plan, i, k) && !s.label && ses.ticks[`e:${i}:${k - 1}`] === undefined && prev.due <= now) from = prev.due;
    if (from === undefined) break;
    if (prev) { prev.to = Math.min(prev.ended ? prev.to : from, from); prev.ended = true; }
    const planned = o && !o.dropped ? o.steps[k].to - o.steps[k].from : lenOf(s);
    const len = Math.min(Math.max(lenOf(s), planned), Math.max(lenOf(s), slots(s.max ?? s.min)));
    const cur = { from, due: from + len + (ses.longer[`${i}:${k}`] ?? 0), minDue: from + lenOf(s) + (ses.longer[`${i}:${k}`] ?? 0), oven: s.kind === 'oven' ? (o && !o.dropped ? o.steps[k].oven : 0) : -1, ended: false };
    const e = ses.ticks[`e:${i}:${k}`];
    if (e !== undefined) { cur.ended = true; cur.to = Math.max(e, from); }
    else if (s.kind !== 'oven' && cur.due <= now) { cur.ended = true; cur.to = cur.due; }
    else cur.to = Math.max(now, cur.minDue);
    out.push(cur);
  }
  return out;
}

// What each oven was set to before `now`, as runs. A run in force goes on until now.
export function history(ses, now) {
  return ses.menu.ovens.map((_, o) => {
    const runs = [];
    let cur = null;
    for (const t of ses.temps.filter((x) => x.oven === o)) {
      if (cur) { cur.to = Math.min(now, Math.max(cur.from, t.slot)); if (cur.to > cur.from) runs.push(cur); }
      cur = t.temp ? { from: t.slot, to: now, temp: t.temp } : null;
    }
    if (cur && cur.from < now) runs.push({ ...cur, to: now });
    const merged = [];
    for (const r of runs) { const l = merged[merged.length - 1]; if (l && l.to === r.from && l.temp === r.temp) l.to = r.to; else merged.push(r); }
    return merged;
  });
}

// What each oven is set to right now (0 = off), including a change made this very slot.
export function setting(ses, now) {
  return ses.menu.ovens.map((_, o) => ses.temps.filter((x) => x.oven === o && x.slot <= now).pop()?.temp ?? 0);
}

// The planning problem for what's left at slot `now`, with dinner `shift` slots after the original time.
export function liveProblem(ses, now, shift) {
  const p = toProblem(ses.menu);
  p.startBefore = ses.before + shift * SLOT;
  p.live = { now, hist: history(ses, now), onAt: setting(ses, now) };
  const lateAhead = [];
  p.dishes.forEach((d, i) => {
    const made = !!ses.menu.dishes[i].readyBy;
    if (made) d.serveAt -= shift * SLOT;
    const pr = progress(ses, i, now);
    if (pr.length) d.progress = pr.map(({ from, to, oven, ended }) => ({ from, to, oven, ended }));
    if (made && !d.off) { // made ahead, but its time has passed or can't be met any more: it just has to be done for dinner
      const S = Math.floor(p.startBefore / SLOT), by = S + Math.floor(d.serveAt / SLOT);
      const all = ses.menu.dishes[i].steps.map((s) => slots(s.min));
      const last = pr[pr.length - 1];
      const rest = all.slice(pr.length).reduce((a, b) => a + b, 0);
      const done = last ? Math.max(now, last.to) + rest : now + rest + (ses.menu.dishes[i].steps[0].kind === 'oven' ? 3 : 0);
      const finished = last && last.ended && pr.length === all.length;
      if (done > by && !finished) { lateAhead.push(i); d.serveAt = 0; d.hold = p.startBefore; }
    }
  });
  p.lateAhead = lateAhead;
  return p;
}

// Try serving times from the agreed one on. `solveAt(shift)` solves one of them. Returns three plans (null if there is
// none within `maxShift` slots; some may be the same one):
//   keep  dinner stays at the agreed time
//   best  the smallest total price, a later dinner counting LATE_PRICE per 5 minutes
//   all   the same, among the plans that leave the fewest dishes out
export function replan(ses, now, solveAt, { maxShift = 36 } = {}) {
  const first = Math.max(ses.shift, now - Math.floor(ses.before / SLOT));
  let keep = null, best = null, all = null;
  for (let shift = first; shift <= first + maxShift; shift++) {
    const floor = LATE_PRICE * (shift - first); // prices are never negative
    if (best && all.dropped === 0 && floor >= best.total && floor >= all.total) break;
    const r = solveAt(shift);
    if (!r.ok) continue;
    const c = { shift, r, total: r.best.cost + floor, dropped: r.best.chosen.filter((o) => o.dropped).length };
    if (shift === ses.shift) keep = c;
    if (!best || c.total < best.total - 1e-9) best = c;
    if (!all || c.dropped < all.dropped || (c.dropped === all.dropped && c.total < all.total - 1e-9)) all = c;
  }
  return { keep, best, all };
}
