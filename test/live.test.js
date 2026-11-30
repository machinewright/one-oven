// Cooking along. The checker below works from the rules and the session only: it shares nothing with the option
// generator. A dinner is simulated with random delays, replanned part-way, followed, delayed and replanned again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, bruteForce } from '../src/plan.js';
import { progress, history, liveProblem, replan } from '../src/live.js';
import { EXAMPLE, toProblem } from '../src/example.js';

export function pack(r) { // what worker.js sends
  return { ok: r.ok, proven: r.proven, P: { S: r.P.S, end: r.P.end, ovens: r.P.ovens, now: r.P.now },
    dishes: r.active.map((d) => ({ index: d.index, name: d.name, serve: d.serve, hold: d.hold, steps: d.steps })),
    chosen: r.best && r.best.chosen.map((o) => ({ dropped: !!o.dropped, d: o.d, h: o.h, steps: o.steps, ranges: o.ranges })),
    sched: r.best && r.best.sched };
}
export function start(menu, opt = { nodeLimit: 20000 }) {
  const p = toProblem(menu), r = solve(p, opt);
  return { ses: { menu, before: p.startBefore, shift: 0, plan: pack(r), ticks: {}, longer: {}, temps: [] }, r };
}
// Everything the plan says happens in [from, to) happens, each dish `late(i)` slots late at most once per call.
function follow(ses, from, to, late = () => 0) {
  ses.plan.sched.forEach((runs, o) => runs.forEach((run, k) => {
    if (run.from >= from && run.from < to) ses.temps.push({ oven: o, slot: run.from, temp: run.temp });
    const next = runs[k + 1];
    if ((!next || next.from > run.to) && run.to >= from && run.to < to) ses.temps.push({ oven: o, slot: run.to, temp: 0 });
  }));
  ses.temps.sort((a, b) => a.slot - b.slot);
  ses.plan.dishes.forEach((d, pi) => {
    const o = ses.plan.chosen[pi]; if (o.dropped) return;
    const L = late(d.index);
    o.steps.forEach((st, k) => {
      const key = `s:${d.index}:${k}`, t = st.from + L;
      if (ses.ticks[key] === undefined && st.from >= from && t < to) ses.ticks[key] = t;
      const ek = `e:${d.index}:${k}`, e = st.to + L;
      const cont = d.steps[k + 1]?.kind === 'oven' && o.steps[k + 1].oven === st.oven && o.steps[k + 1].from === st.to;
      if (d.steps[k].kind === 'oven' && !cont && ses.ticks[key] !== undefined && ses.ticks[ek] === undefined && st.to >= from && e < to) ses.ticks[ek] = e;
    });
  });
}
export function check(ses, now, shift, r, p) {
  const errs = [], S = Math.floor((ses.before + shift * 5) / 5);
  const T = r.P.end + 60, use = {}, add = (k, t, n) => { (use[k] ??= new Array(T).fill(0))[t] += n; };
  const hist = history(ses, now);
  const tempAt = (o, t) => (t < now ? hist[o] : r.best.sched[o].filter((x) => x.to > now)).find((x) => x.from <= t && t < x.to)?.temp;
  const over = {}; // what steps in progress take, per slot
  r.active.forEach((d, pi) => {
    const o = r.best.chosen[pi], md = ses.menu.dishes[d.index], pr = progress(ses, d.index, now);
    if (o.dropped) { if (pr.length) errs.push(`${d.name}: started, then dropped`); return; }
    md.steps.forEach((s, k) => {
      const st = o.steps[k], len = Math.ceil(s.min / 5), max = Math.max(len, Math.ceil((s.max ?? s.min) / 5));
      if (pr[k]) {
        if (st.from !== pr[k].from) errs.push(`${d.name} ${k}: history rewritten`);
        if (pr[k].ended) { if (st.to !== pr[k].to) errs.push(`${d.name} ${k}: end rewritten`); return; }
        if (st.to < Math.max(now, pr[k].from + len + (ses.longer[`${d.index}:${k}`] ?? 0))) errs.push(`${d.name} ${k}: cut short`);
      } else {
        if (st.from < now) errs.push(`${d.name} ${k}: starts in the past`);
        if (st.to - st.from < len || st.to - st.from > max) errs.push(`${d.name} ${k}: length`);
        if (k && st.from < o.steps[k - 1].to) errs.push(`${d.name} ${k}: before the step before it`);
        if (!pr.length && k && st.from - o.steps[k - 1].to > Math.ceil((md.steps[k - 1].wait ?? 0) / 5)) errs.push(`${d.name} ${k}: pause`);
      }
      for (let t = Math.max(now, st.from); t < st.to; t++) {
        if (s.kind === 'hob') { add('hob', t, s.rings ?? 1); if (pr[k]) (over.hob ??= [])[t] = (over.hob[t] ?? 0) + (s.rings ?? 1); }
        if (s.kind === 'prep' || (s.kind === 'hob' && s.hands)) { add('hands', t, 1); if (pr[k]) (over.hands ??= [])[t] = (over.hands[t] ?? 0) + 1; }
        if (s.kind === 'oven') { add('o' + st.oven, t, s.shelves ?? 1);
          if (pr[k]) (over['o' + st.oven] ??= [])[t] = (over['o' + st.oven][t] ?? 0) + (s.shelves ?? 1); }
        if (s.kind === 'oven' && !pr[k]) { const c = tempAt(st.oven, t); if (c === undefined || Math.abs(c - s.temp) > (md.exact ? 0 : 20)) errs.push(`${d.name} ${k}: at ${c} at ${t}`); }
      }
      if (s.kind === 'oven' && !pr[k]) {
        if (o.steps.some((x) => x.oven >= 0 && x.oven !== st.oven)) errs.push(`${d.name}: moves oven`);
        const prev = o.steps[k - 1];
        if (!(prev && md.steps[k - 1].kind === 'oven' && prev.to === st.from))
          for (let t = st.from - 3; t < st.from; t++) { const c = tempAt(st.oven, t); if (c === undefined || Math.abs(c - s.temp) > (md.exact ? 0 : 20)) errs.push(`${d.name} ${k}: not preheated at ${t} (${c})`); }
      }
    });
    const end = o.steps[o.steps.length - 1].to, fin = pr.length === md.steps.length && pr[pr.length - 1].ended;
    const by = md.readyBy && !p.lateAhead.includes(d.index) ? S + Math.floor(p.dishes[d.index].serveAt / 5) : S + Math.floor((md.readyBy ? 0 : md.serveAt ?? 0) / 5);
    if (!fin && end > by) errs.push(`${d.name}: done ${end}, wanted ${by}`);
  });
  for (const [k, arr] of Object.entries(use)) {
    const cap = k === 'hob' ? ses.menu.rings : k === 'hands' ? ses.menu.cooks : ses.menu.ovens[+k.slice(1)].shelves;
    // what's already running can't be stopped, but nothing may be added to it
    arr.forEach((v, t) => { const c = Math.max(cap, over[k]?.[t] ?? 0); if (v > c) errs.push(`${k} ${v}/${c} at ${t}`); });
  }
  return errs;
}

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
function randomMenu() {
  const dishes = [];
  const n = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const steps = [], m = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < m; k++) {
      const kind = pick(['oven', 'oven', 'hob', 'prep', 'rest']);
      const s = { kind, min: pick([5, 10, 15, 20, 30, 40]) };
      if (rnd() < 0.2) s.max = s.min + 15;
      if (rnd() < 0.3) s.wait = pick([5, 15]);
      if (kind === 'oven') { s.temp = pick([180, 200, 220]); s.shelves = pick([1, 1, 2]); }
      if (kind === 'hob') s.hands = rnd() < 0.5;
      if (rnd() < 0.5) s.label = 'x';
      steps.push(s);
    }
    dishes.push({ name: 'D' + i, hold: pick([0, 10, 30]), steps, ...(rnd() < 0.15 ? { exact: true } : {}), ...(rnd() < 0.12 ? { readyBy: '13:30' } : {}), ...(rnd() < 0.1 ? { serveAt: 30 } : {}) });
  }
  return { serve: '15:00', from: '12:00', unit: 'C', ovens: rnd() < 0.25 ? [{ shelves: 2 }, { shelves: 1 }] : [{ shelves: pick([2, 3]) }], rings: 3, cooks: 1, dishes };
}

test('on time: replanning at any moment never makes the rest of the day worse', () => {
  let n = 0;
  for (let i = 0; i < 60; i++) {
    const menu = randomMenu();
    const { ses, r } = start(menu, { nodeLimit: 40000 });
    if (!r.ok || !r.proven) continue;
    const now = Math.floor(rnd() * r.P.S);
    follow(ses, 0, now);
    const q = solve(liveProblem(ses, now, 0), { nodeLimit: 200000 });
    assert.ok(q.ok, 'the plan being followed is itself a way to go on');
    assert.deepEqual(check(ses, now, 0, q, liveProblem(ses, now, 0)), []);
    if (!q.proven) continue;
    n++;
    assert.ok(q.best.cost <= r.best.cost + 1e-6, `menu ${i}, now ${now}: ${q.best.cost} > ${r.best.cost}\n${JSON.stringify(menu)}`);
  }
  console.log({ compared: n });
  assert.ok(n >= 20);
});

test('late and delayed dinners: every replanned dinner obeys the rules, twice over', () => {
  let plans = 0, moved = 0, kept = 0;
  for (let i = 0; i < 150; i++) {
    const { ses, r } = start(randomMenu(), { nodeLimit: 3000 });
    if (!r.ok) continue;
    let at = 0;
    for (const round of [0, 1]) {
      const now = Math.min(at + 4 + Math.floor(rnd() * 18), 40);
      const late = ses.menu.dishes.map(() => (rnd() < 0.5 ? Math.floor(rnd() * 9) : 0));
      follow(ses, at, now, (d) => late[d]);
      // out of the oven, but nobody has got round to the next step yet
      ses.menu.dishes.forEach((d, x) => { const k = progress(ses, x, now).length - 1; if (k > 0 && rnd() < 0.3 && ses.ticks[`e:${x}:${k}`] === undefined) { delete ses.ticks[`s:${x}:${k}`]; if (d.steps[k - 1].kind === 'oven') ses.ticks[`e:${x}:${k - 1}`] ??= Math.max(0, now - 4); } });
      ses.menu.dishes.forEach((d, x) => { const pr = progress(ses, x, now); const k = pr.length - 1; if (k >= 0 && !pr[k].ended && rnd() < 0.3) ses.longer[`${x}:${k}`] = 1 + Math.floor(rnd() * 5); });
      const { keep, best } = replan(ses, now, (s) => solve(liveProblem(ses, now, s), { nodeLimit: 800 }), { maxShift: 48 });
      assert.ok(best, `no way on: menu ${i} at ${now}: ${JSON.stringify(ses)}`);
      for (const c of [keep, best]) {
        if (!c) continue;
        plans++;
        const e = check(ses, now, c.shift, c.r, liveProblem(ses, now, c.shift));
        assert.deepEqual(e, [], `menu ${i} round ${round} now ${now}: ${JSON.stringify(ses)}`);
      }
      if (best.shift > ses.shift) moved++; else kept++;
      ses.shift = best.shift; ses.plan = pack(best.r); at = now;
    }
  }
  console.log({ plans, moved, kept });
  assert.ok(moved >= 20 && kept >= 20);
});

test('the example: turkey needs 30 more minutes', () => {
  const { ses, r } = start(structuredClone(EXAMPLE), { nodeLimit: 60000 });
  const now = (13 * 60 + 30 - 9 * 60) / 5;
  follow(ses, 0, now);
  ses.longer['0:3'] = 6;
  const { keep, best } = replan(ses, now, (s) => solve(liveProblem(ses, now, s), { nodeLimit: 20000 }));
  assert.equal(keep, null, 'it needs its hour of rest and the carving: 15:00 is out of reach');
  assert.equal(best.shift, 6, 'half an hour later');
  const t = best.r.best.chosen[0];
  assert.equal(t.steps[3].to, now + 6);
  assert.deepEqual(check(ses, now, 6, best.r, liveProblem(ses, now, 6)), []);
  console.log(best.total, best.r.best.chosen.map((o, i) => [best.r.active[i].name, o.dropped ? 'dropped' : o.steps.map((s) => `${s.from}-${s.to}`).join(' ')]), r.best.sched, best.r.best.sched);
});

// ---- one rule at a time
const M = (dishes, x = {}) => ({ serve: '15:00', from: '12:00', unit: 'C', ovens: [{ shelves: 2 }], rings: 1, cooks: 1, dishes, ...x });
const oven = (min, temp, x = {}) => ({ kind: 'oven', min, temp, shelves: 1, ...x });
const at = (ses, now, s = 0, n = 50000) => solve(liveProblem(ses, now, s), { nodeLimit: n });

test('a dish that has been in one oven goes back into that one', () => {
  const { ses } = start(M([{ name: 'A', hold: 0, steps: [oven(30, 180, { wait: 30 }), { kind: 'prep', min: 10, wait: 30 }, oven(30, 180)] },
    { name: 'B', hold: 120, oven: 0, steps: [oven(60, 220, { shelves: 2 })] }], { ovens: [{ shelves: 2 }, { shelves: 2 }] }));
  // pretend A was done first in oven 0, and oven 1 is hot and empty
  const pi = ses.plan.dishes.findIndex((d) => d.index === 0);
  ses.plan.chosen[pi].steps[0].oven = 0;
  ses.temps = [{ oven: 0, slot: 2, temp: 180 }, { oven: 1, slot: 2, temp: 180 }];
  ses.ticks = { 's:0:0': 6, 'e:0:0': 12, 's:0:1': 12, 'e:0:1': 14 };
  const { best } = replan(ses, 15, (s) => at(ses, 15, s));
  const st = best.r.best.chosen[best.r.active.findIndex((d) => d.index === 0)].steps;
  assert.equal(st[2].oven, 0);
});

test('a cake already in an oven at the wrong temperature still has a plan', () => {
  const { ses } = start(M([{ name: 'Cake', exact: true, hold: 0, steps: [oven(40, 160)] }, { name: 'Pie', exact: true, hold: 30, steps: [oven(30, 220)] }]));
  ses.ticks = { 's:0:0': 20, 's:1:0': 21 }; ses.temps = [{ oven: 0, slot: 10, temp: 220 }];
  assert.ok(replan(ses, 22, (s) => at(ses, 22, s)).best, 'both stay in, whatever the dial says');
});

test('more in the kitchen at once than it holds: it carries on, nothing is added', () => {
  const { ses } = start(M([{ name: 'A', hold: 30, steps: [{ kind: 'hob', min: 30 }] }, { name: 'B', hold: 30, steps: [{ kind: 'hob', min: 30 }] }, { name: 'C', hold: 30, steps: [{ kind: 'hob', min: 10 }] }]));
  ses.ticks = { 's:0:0': 20, 's:1:0': 21 };
  const { best } = replan(ses, 22, (s) => at(ses, 22, s));
  assert.ok(best);
  const c = best.r.best.chosen[2];
  assert.ok(c.dropped || c.steps[0].from >= 26, 'C waits for a ring');
});

test('two hands-on jobs at once: when one is over, the other still needs the cook', () => {
  const { ses } = start(M([{ name: 'A', hold: 60, steps: [{ kind: 'prep', min: 20 }] }, { name: 'B', hold: 60, steps: [{ kind: 'prep', min: 60 }] }, { name: 'C', hold: 60, steps: [{ kind: 'prep', min: 20 }] }]));
  ses.ticks = { 's:0:0': 18, 's:1:0': 18 };
  const r = at(ses, 19), c = r.best.chosen[2];
  assert.ok(!c.dropped && c.steps[0].from >= 30, JSON.stringify(c.steps));
  assert.deepEqual(check(ses, 19, 0, r, liveProblem(ses, 19, 0)), []);
});

test('time spent at the wrong temperature is not charged twice', () => {
  // the oven was off (or never ticked on) for part of A's time; that is the same whatever happens next, so
  // it must not change which plan wins: compared with trying every shift and every option by brute force
  const { ses } = start(M([{ name: 'A', hold: 0, steps: [oven(60, 200)] }, { name: 'B', hold: 10, steps: [oven(30, 190)] }]));
  ses.ticks = { 's:0:0': 10 }; ses.temps = [{ oven: 0, slot: 18, temp: 200 }];
  const p = liveProblem(ses, 20, 0), r = solve(p);
  assert.ok(Math.abs(r.best.cost - bruteForce(p)) < 1e-9, `${r.best.cost} vs ${bruteForce(p)}`);
  assert.ok(r.best.cost < 60, 'the cold start costs nothing now: it is the same in every plan');
});

test('food still in the oven after its time is up is still in the oven now', () => {
  const { ses } = start(M([{ name: 'A', hold: 60, steps: [oven(30, 200)] }]));
  ses.ticks = { 's:0:0': 10 }; ses.temps = [{ oven: 0, slot: 5, temp: 200 }];
  assert.equal(progress(ses, 0, 25)[0].to, 25);
  assert.equal(progress(ses, 0, 25)[0].ended, false);
  assert.equal(progress(ses, 0, 12)[0].to, 16);
});

test('made ahead: a later dinner does not move its own deadline', () => {
  const { ses } = start(M([{ name: 'Cake', readyBy: '14:00', hold: 0, steps: [oven(30, 180)] }, { name: 'B', hold: 0, steps: [oven(30, 180)] }]));
  const r = at(ses, 3, 12);
  assert.ok(r.best.chosen[0].d <= 24, 'ready by 14:00');
});

test('the balance: cheapest of all serving times, each 5 minutes late costing 3', () => {
  let later = 0;
  for (let i = 0; i < 40; i++) {
    const { ses, r } = start(randomMenu(), { nodeLimit: 3000 });
    if (!r.ok) continue;
    const now = 12 + Math.floor(rnd() * 20);
    follow(ses, 0, now, () => Math.floor(rnd() * 8));
    const all = Array.from({ length: 37 }, (_, s) => at(ses, now, s, 600)).map((x, s) => (x.ok ? x.best.cost + 3 * s : Infinity));
    const { best, all: full } = replan(ses, now, (s) => at(ses, now, s, 600));
    const tab = Array.from({ length: 37 }, (_, s) => at(ses, now, s, 600)).map((x, s) => x.ok ? [x.best.chosen.filter((o) => o.dropped).length, x.best.cost + 3 * s] : [99, 0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    assert.equal(full.dropped, tab[0][0]);
    assert.ok(Math.abs(full.total - tab[0][1]) < 1e-9, 'fewest dishes left out, then cheapest');
    assert.ok(Math.abs(best.total - Math.min(...all)) < 1e-9, `${best.total} vs ${Math.min(...all)}`);
    if (best.shift) later++;
  }
  assert.ok(later > 5);
});

test('lateness that has already happened does not use up the pauses the recipe allows later', () => {
  const { ses } = start(M([{ name: 'A', hold: 0, steps: [{ kind: 'prep', min: 10 }, { kind: 'rest', min: 20 }] }]));
  ses.ticks = { 's:0:0': 10 };
  const { best } = replan(ses, 20, (s) => at(ses, 20, s));
  assert.equal(best.r.best.chosen[0].steps[0].to, 12);
  assert.ok(best.r.best.chosen[0].steps[1].from >= 20);
});

test('odd histories (oven off, wrong temperature): the search still finds the brute-force best', () => {
  let n = 0;
  for (let i = 0; i < 120; i++) {
    const { ses, r } = start(M([0, 1].map((j) => ({ name: 'D' + j, hold: pick([0, 10]), steps: [oven(pick([30, 45, 60]), pick([180, 190, 200])), ...(rnd() < 0.5 ? [{ kind: 'prep', min: 5, wait: 5 }] : [])] })), { from: '13:30' }));
    if (!r.ok) continue;
    const now = 6 + Math.floor(rnd() * 8);
    ses.ticks = { 's:0:0': now - 1 - Math.floor(rnd() * 5) };
    if (rnd() < 0.8) ses.temps = [{ oven: 0, slot: now - 1 - Math.floor(rnd() * 5), temp: pick([160, 180, 200, 220]) }];
    const p = liveProblem(ses, now, 0), a = solve(p), b = bruteForce(p);
    if (!a.ok) { assert.equal(b, Infinity); continue; }
    n++;
    assert.ok(Math.abs(a.best.cost - b) < 1e-6, `${a.best.cost} vs ${b}: ${JSON.stringify(ses)}`);
  }
  console.log({ n });
  assert.ok(n > 40);
});

test('an oven turned off by mistake: the new plan starts by turning it on again', () => {
  const { ses } = start(structuredClone(EXAMPLE), { nodeLimit: 60000 });
  follow(ses, 0, 30);
  ses.temps.push({ oven: 0, slot: 30, temp: 0 });
  for (const now of [30, 31, 33]) {
    const { best } = replan(ses, now, (s) => at(ses, now, s, 20000));
    const run = best.r.best.sched[0].find((x) => x.to > now);
    assert.ok(run.fresh && run.from >= now, JSON.stringify(best.r.best.sched));
  }
});

test('an oven that is already on needs no turning on, even in the slot it was turned on', () => {
  const { ses } = start(M([{ name: 'A', hold: 60, steps: [oven(60, 200)] }]));
  ses.temps = [{ oven: 0, slot: 10, temp: 200 }];
  for (const now of [10, 11]) {
    const r = at(ses, now, -21).ok ? at(ses, now, -20) : at(ses, now, 0);
    assert.ok(!r.best.sched[0].some((x) => x.fresh));
  }
});

test('an oven set to the wrong temperature this very minute: the new plan sets it back', () => {
  const { ses } = start(M([{ name: 'A', exact: true, hold: 0, steps: [oven(60, 200)] }]));
  ses.temps = [{ oven: 0, slot: 10, temp: 200 }, { oven: 0, slot: 24, temp: 160 }];
  ses.ticks = { 's:0:0': 20 };
  const run = at(ses, 24).best.sched[0].find((x) => x.from >= 24);
  assert.ok(run && run.fresh && run.was === 160 && run.temp === 200);
});

test('a flexible job only excuses a clash while it must run, not for as long as it could', () => {
  const { ses } = start(M([{ name: 'A', hold: 60, steps: [{ kind: 'prep', min: 20, max: 60 }] }, { name: 'B', hold: 60, steps: [{ kind: 'prep', min: 60 }] }, { name: 'C', hold: 0, steps: [{ kind: 'prep', min: 20 }] }]));
  ses.ticks = { 's:0:0': 18, 's:1:0': 18 };
  const r = at(ses, 19, -5);
  assert.ok(r.best.chosen[2].dropped, 'dinner at 14:35, hands full until 14:30: no time for C');
});
