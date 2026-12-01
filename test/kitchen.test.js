// The drawing must show the plan: checked against the plan's own steps, slot by slot, on random menus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solve } from '../src/plan.js';
import { EXAMPLE, toProblem } from '../src/example.js';
import { planAt, liveAt, shelfRows, longestBreak, dishType } from '../src/kitchen.js';

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
function pack(r) {
  return { P: r.P, sched: r.best.sched, dishes: r.active.map((d) => ({ ...d, name: d.name })), chosen: r.best.chosen };
}
function randomMenu(rand) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const ovens = [{ shelves: pick([2, 3, 4]) }]; if (rand() < 0.3) ovens.push({ shelves: pick([1, 2]) });
  return { serve: '15:00', from: '10:00', unit: 'C', ovens, rings: pick([1, 2, 4]), cooks: pick([1, 2]),
    dishes: [...Array(pick([2, 3, 4]))].map((_, i) => ({ name: `d${i}`, hold: pick([0, 10, 30]), steps: [...Array(pick([1, 2, 3]))].map(() => {
      const kind = pick(['oven', 'oven', 'hob', 'prep', 'rest', 'other']);
      return { kind, min: pick([10, 20, 45]), wait: pick([0, 0, 15]), ...(kind === 'oven' ? { temp: pick([180, 200, 220]), shelves: pick([1, 1, 2]) } : {}), ...(kind === 'hob' && rand() < 0.5 ? { hands: true } : {}) };
    }) })) };
}

test('planAt: every dish is where the plan has it, and nothing is drawn fuller than it is', () => {
  const rand = rng(7);
  let seen = 0;
  for (let n = 0; n < 60; n++) {
    const menu = n ? randomMenu(rand) : EXAMPLE, raw = solve(toProblem(menu), { nodeLimit: 3000 });
    if (!raw.ok) continue;
    const r = pack(raw);
    let was = menu.ovens.map(() => new Map());
    for (let t = 0; t <= r.P.end; t++) {
      const s = planAt(r, t);
      r.dishes.forEach((d, i) => {
        const o = r.chosen[i], got = s.dishes[i].zone;
        if (o.dropped) { assert.equal(got, 'out'); return; }
        const at = o.steps.findIndex((st) => t >= st.from && t < st.to);
        const want = at >= 0 ? { oven: `oven${o.steps[at].oven}`, hob: 'hob', prep: 'hands', rest: 'rest', other: 'rest' }[d.steps[at].kind]
          : t < o.steps[0].from ? 'todo' : t >= o.d ? 'ready' : 'rest';
        assert.equal(got, want, `menu ${n}, slot ${t}, dish ${i}`);
        assert.equal(!!s.dishes[i].hands, at >= 0 && !!d.steps[at].hands);
        assert.ok(s.dishes[i].brown >= 0 && s.dishes[i].brown <= 1);
        seen++;
      });
      menu.ovens.forEach((ov, o) => {
        const inside = s.dishes.filter((d) => d.zone === `oven${o}`);
        if (inside.length) assert.ok(s.ovens[o] > 0, 'an oven with something in it is on');
        const got = shelfRows(inside, ov.shelves, was[o]); was[o] = got.at;
        assert.equal(got.rows, ov.shelves, 'the picture needs no more shelves than there are');
        const used = new Set();
        for (const d of inside) for (let x = 0; x < d.shelves; x++) { const row = got.at.get(d.index) + x; assert.ok(row >= 0 && row < got.rows && !used.has(row)); used.add(row); }
      });
      assert.ok(s.dishes.filter((d) => d.zone === 'hob').reduce((a, d) => a + d.rings, 0) <= menu.rings);
      assert.ok(s.dishes.filter((d) => d.zone === 'hands' || d.hands).length <= menu.cooks);
    }
  }
  assert.ok(seen > 5000, String(seen));
});

test('shelfRows: tins stay put if they can; a big one gets shelves that touch; too much is still drawn', () => {
  const a = shelfRows([{ index: 1, shelves: 1 }], 3, new Map([[1, 1]]));
  assert.equal(a.at.get(1), 1);
  const b = shelfRows([{ index: 1, shelves: 1 }, { index: 2, shelves: 2 }], 3, new Map([[1, 1]])); // the middle one must move
  const rows = [b.at.get(1), b.at.get(2), b.at.get(2) + 1]; assert.deepEqual([...rows].sort(), [0, 1, 2]);
  const e = shelfRows([{ index: 1, shelves: 1 }, { index: 2, shelves: 1 }], 2, new Map([[1, 0], [2, 0]])); // both remember the same shelf
  assert.notEqual(e.at.get(1), e.at.get(2));
  const c = shelfRows([{ index: 1, shelves: 2 }, { index: 2, shelves: 2 }], 3); // ticked late on the day: more inside than fits
  assert.equal(c.rows, 4); assert.equal(new Set([c.at.get(1), c.at.get(2)]).size, 2);
});

test('liveAt shows what was ticked, not what was planned', () => {
  const r = pack(solve(toProblem(EXAMPLE), { nodeLimit: 60000 }));
  const ses = { menu: EXAMPLE, plan: r, ticks: {}, longer: {}, temps: [], before: 360, shift: 0 };
  const t = r.chosen[0].steps[1].from + 2; // the turkey should be in the oven
  assert.equal(planAt(r, t).dishes[0].zone, 'oven0');
  assert.equal(liveAt(ses, t).dishes[0].zone, 'todo'); assert.deepEqual(liveAt(ses, t).ovens, [0]);
  ses.ticks['s:0:0'] = t - 14; ses.ticks['s:0:1'] = t; ses.temps.push({ oven: 0, slot: t - 3, temp: 220 });
  assert.equal(liveAt(ses, t + 1).dishes[0].zone, 'oven0'); assert.deepEqual(liveAt(ses, t + 1).ovens, [220]);
  assert.equal(liveAt(ses, t + 40).dishes[0].zone, 'oven0', 'it stays in until it is ticked out');
  ses.ticks['s:0:2'] = t + 6; ses.ticks['s:0:3'] = t + 24; ses.ticks['e:0:3'] = t + 36;
  assert.equal(liveAt(ses, t + 36).dishes[0].zone, 'rest');
  ses.ticks['s:0:4'] = t + 36; ses.ticks['s:0:5'] = t + 48;
  assert.equal(liveAt(ses, t + 49).dishes[0].zone, 'hands');
  assert.equal(liveAt(ses, t + 54).dishes[0].zone, 'ready');
});

test('the break has nothing to do in it, nothing on the hob and nothing in your hands', () => {
  const step = (kind, hands) => ({ kind, hands });
  const r = { dishes: [{ steps: [step('hob'), step('prep')] }, { steps: [step('oven')] }], chosen: [{ steps: [{ from: 10, to: 20 }, { from: 40, to: 50 }] }, { dropped: true, steps: [{ from: 20, to: 60 }] }] };
  assert.deepEqual(longestBreak(r, [0, 10, 20, 28, 40, 50, 58], 60), { from: 28, to: 40 });
  assert.equal(longestBreak(r, [10, 20, 25, 30, 35, 40, 50], 60), null);
  assert.deepEqual(longestBreak(r, [0, 10, 50, 80], 50), { from: 0, to: 10 }, 'not after dinner');
});

test('drawings', () => {
  for (const [n, t] of [['Turkey (5 kg)', 'bird'], ['Goose with chestnut stuffing', 'bird'], ['Pigs in blankets', 'sausages'], ['Bread sauce', 'sauce'], ['Yorkshire puddings', 'muffin'], ['Roast potatoes', 'potatoes'],
    ['Roast beef', 'joint'], ['Christmas pudding', 'pie'], ['Carrots and parsnips', 'roots'], ['Sprouts', 'greens'], ['Cauliflower cheese', 'pie'], ['', 'bowl'], ['Xyz', 'bowl']]) assert.equal(dishType(n), t, n);
});

test('clock times', async () => {
  const { clockText } = await import('../src/kitchen.js');
  for (const [m, a, b] of [[0, '0:00', '12:00 am'], [5, '0:05', '12:05 am'], [570, '9:30', '9:30 am'], [720, '12:00', '12:00 pm'], [845, '14:05', '2:05 pm'], [1439, '23:59', '11:59 pm'], [1440, '0:00', '12:00 am'], [-5, '23:55', '11:55 pm']]) { assert.equal(clockText(m, false), a); assert.equal(clockText(m, true).replace('\u00a0', ' '), b); }
});
