import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, verify } from '../src/plan.js';
import { EXAMPLE, toProblem } from '../src/example.js';

test("reproduces olive magazine's oven times", () => {
  const r = solve(toProblem(EXAMPLE), { timeMs: 5000 });
  assert.ok(r.ok); assert.deepEqual(verify(r), []);
  const at = (slot) => { const m = 15 * 60 + (slot - r.P.S) * 5; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const byName = Object.fromEntries(r.active.map((d, i) => [d.name, r.best.chosen[i]]));
  const T = byName['Turkey (5 kg)'].steps;
  assert.equal(at(T[0].from), '9:30'); assert.equal(at(T[1].from), '10:30'); assert.equal(at(T[2].from), '11:00');
  assert.equal(at(T[3].from), '12:30'); assert.equal(at(T[3].to), '13:30'); assert.equal(at(T[5].from), '14:30');
  assert.equal(at(byName['Roast potatoes'].steps[0].from), '13:15');
  assert.equal(at(byName['Roast potatoes'].steps[1].from), '13:30');
  assert.equal(at(byName['Carrots and parsnips'].steps[0].from), '13:30');
  assert.equal(at(byName['Pigs in blankets'].steps[0].from), '14:00');
  const runs = r.best.sched[0].map((x) => [at(x.from), at(x.to), x.temp]);
  assert.deepEqual(runs, [['10:15', '11:00', 220], ['11:00', '15:00', 200]]);
  assert.ok(r.best.chosen.every((o) => !o.dropped && o.widen.every((w) => !w)));
});

test('one cook never does two hands-on things at once in the example', () => {
  const r = solve(toProblem(EXAMPLE), { timeMs: 5000 });
  const busy = new Map();
  r.active.forEach((d, i) => d.steps.forEach((s, k) => {
    if (!s.hands) return;
    const st = r.best.chosen[i].steps[k];
    for (let t = st.from; t < st.to; t++) { assert.ok(!busy.has(t), `${d.name} overlaps ${busy.get(t)}`); busy.set(t, d.name); }
  }));
  assert.ok(busy.size >= 6 + 3 + 2);
});

test('made-ahead pie is baked before its ready-by time, in the idle second oven', () => {
  const menu = {
    serve: '16:00', from: '08:00', ovens: [{ shelves: 3 }, { shelves: 1 }], rings: 4, cooks: 2,
    dishes: [
      { name: 'Turkey', steps: [{ kind: 'oven', min: 210, temp: 163, shelves: 2 }, { kind: 'rest', min: 30, max: 60 }] },
      { name: 'Rolls', steps: [{ kind: 'oven', min: 15, temp: 204 }], hold: 0 },
      { name: 'Pumpkin pie', readyBy: '12:00', exact: true, steps: [{ kind: 'oven', min: 15, temp: 218 }, { kind: 'oven', min: 45, temp: 177 }] },
    ],
  };
  const r = solve(toProblem(menu), { nodeLimit: 60000 });
  assert.ok(r.ok); assert.deepEqual(verify(r), []);
  const i = r.active.findIndex((d) => d.name === 'Pumpkin pie');
  const pie = r.best.chosen[i];
  assert.ok(!pie.dropped);
  assert.ok(pie.d <= r.P.S - 48, 'done by 12:00 (4 h before serving)');
  assert.equal(pie.steps[0].oven, pie.steps[1].oven);
  assert.equal(r.best.chosen.filter((o) => o.widen && o.widen.some((w) => w)).length, 0);
});

test('same menu, same plan (node limit, not time)', () => {
  const a = solve(toProblem(EXAMPLE), { nodeLimit: 3000 }), b = solve(toProblem(EXAMPLE), { nodeLimit: 3000 });
  assert.equal(JSON.stringify(a.best.chosen.map((o) => o.steps)), JSON.stringify(b.best.chosen.map((o) => o.steps)));
});

test('a dish pinned to one oven stays there; pinning to a too-small oven gives the shelf reason', () => {
  const menu = {
    serve: '18:00', from: '13:00', unit: 'C', ovens: [{ shelves: 3 }, { shelves: 1 }], rings: 4, cooks: 1,
    dishes: [
      { name: 'Turkey', oven: 0, steps: [{ kind: 'oven', min: 180, temp: 180, shelves: 2 }, { kind: 'rest', min: 30 }] },
      { name: 'Pie', oven: 1, exact: true, steps: [{ kind: 'oven', min: 50, temp: 175 }] },
      { name: 'Rolls', steps: [{ kind: 'oven', min: 15, temp: 200 }] },
    ],
  };
  const r = solve(toProblem(menu));
  assert.ok(r.ok); assert.deepEqual(verify(r), []);
  const at = Object.fromEntries(r.active.map((d, i) => [d.name, r.best.chosen[i]]));
  assert.ok(at.Turkey.steps[0].oven === 0 && at.Pie.steps[0].oven === 1);
  // a pin is ignored once the second oven is switched off
  const one = solve(toProblem({ ...menu, ovens: [{ shelves: 3 }] }));
  assert.ok(one.ok && verify(one).length === 0 && one.best.chosen.every((c) => !c.dropped));
  // turkey (2 shelves) pinned to the 1-shelf second oven: it can't go in, and the reason says shelves
  const bad = solve(toProblem({ ...menu, dishes: menu.dishes.map((d) => (d.name === 'Turkey' ? { ...d, oven: 1 } : d)) }));
  const ti = bad.active.findIndex((d) => d.name === 'Turkey');
  assert.ok(bad.best.chosen[ti].dropped);
  assert.equal(bad.best.why[ti].kind, 'shelves-total');
});

// Woman & Home, "Christmas Dinner Plan" (Jane Curran, 9 Dec 2016), read 2026-11-26:
// https://www.womanandhome.com/us/food/recipes/christmas-dinner-plan-54425/
// 3.5 kg turkey, "To serve lunch by 2.15pm": turkey out of the fridge 9am; oven 180C 10.30; turkey in 11am; potatoes
// in 1pm ("around 1 hour"); stuffing in 1.20pm ("around 45 minutes"); 1.30pm turkey out, "Whack up the oven temperature
// to 200C", parsnips and chipolatas in (about 30 minutes). The page doesn't give the potatoes' or stuffing's own
// temperatures: 200C (where the oven ends up) is my reading, as are the turkey's rest (30-60 min), carving, gravy.
// Its answer to the clash is to keep the turkey at 180C and start the potatoes and stuffing cooler. With a flat price
// per compromised dish, the planner roasted the turkey 20C hot for all 2.5 h instead (one compromise, not two).
test("Woman & Home's plan: the turkey keeps its 180C, the potatoes start cooler for a short while", () => {
  const menu = {
    serve: '14:15', from: '09:00', unit: 'C', ovens: [{ shelves: 3 }], rings: 4, cooks: 1,
    dishes: [
      { name: 'Turkey (3.5 kg)', hold: 0, steps: [{ kind: 'other', min: 120 }, { kind: 'oven', min: 150, temp: 180 },
        { kind: 'rest', min: 30, max: 60 }, { kind: 'prep', min: 15 }] },
      { name: 'Roast potatoes', hold: 0, steps: [{ kind: 'oven', min: 60, temp: 200 }] },
      { name: 'Stuffing', hold: 0, steps: [{ kind: 'oven', min: 45, temp: 200 }] },
      { name: 'Parsnips and chipolatas', hold: 0, steps: [{ kind: 'oven', min: 30, temp: 200 }] },
      { name: 'Gravy', hold: 0, steps: [{ kind: 'hob', min: 15, hands: true }] },
    ],
  };
  const r = solve(toProblem(menu), { nodeLimit: 60000 });
  assert.ok(r.ok && r.proven); assert.deepEqual(verify(r), []);
  const at = (slot) => { const m = 14 * 60 + 15 + (slot - r.P.S) * 5; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  assert.deepEqual(r.best.sched[0].map((x) => [at(x.from), at(x.to), x.temp]), [['10:45', '13:30', 180], ['13:30', '14:15', 200]]);
  const T = r.best.chosen[0].steps[1];
  assert.equal(at(T.from), '11:00'); assert.equal(at(T.to), '13:30');
  // the only food off its temperature: the potatoes, for 15 minutes (13:15-13:30 at 180C)
  let offMin = 0;
  r.active.forEach((d, i) => d.steps.forEach((s, k) => {
    if (s.kind !== 'oven') return;
    const st = r.best.chosen[i].steps[k];
    for (const run of r.best.sched[st.oven]) if (run.temp < s.temp[0] || run.temp > s.temp[1]) offMin += Math.max(0, Math.min(run.to, st.to) - Math.max(run.from, st.from)) * 5;
  }));
  assert.equal(offMin, 15);
});

// US Thanksgiving in degF: not a reproduction (no fetched US plan gives every dish's time and temperature), but the
// shape all three US day-of timelines read 2026-11-26 describe: turkey at 325F the whole time, out about an hour
// before dinner to rest, then the oven goes up for casseroles and rolls go in last.
// Martha Stewart via Yahoo (L. Andriani, 2019): "A 15-pound bird ... needs about 3 hours and 45 minutes at 325 degrees";
// rest "a minimum of 30 minutes"; 1 h before dinner "Turn the oven temperature to 350 degrees ... to cook or reheat
// casseroles". https://www.yahoo.com/lifestyle/day-thanksgiving-timeline-ultimate-guide-132650309.html
// BuzzFeed (R. Yoder, 2026), dinner 4pm: "3:00 p.m. — Aim to have the turkey out, then start your final oven dishes";
// rolls at 3:50. https://www.buzzfeed.com/rossyoder/thanksgiving-hosting-plan-planner
// CNN via ABC7 (C. Barber, 2023): during the rest "increase the oven heat to 375 degrees and reheat the casseroles".
// Side durations (30 min reheats, 10 min rolls) and the 2 shelves are mine.
test('US Thanksgiving in F: turkey stays at 325F, oven goes up to 350F only once it is out', () => {
  const menu = {
    serve: '16:00', from: '09:00', unit: 'F', ovens: [{ shelves: 2 }], rings: 4, cooks: 1,
    dishes: [
      { name: 'Turkey (15 lb)', hold: 0, steps: [{ kind: 'oven', min: 225, temp: 325 }, { kind: 'rest', min: 30, max: 60 }, { kind: 'prep', min: 15 }] },
      { name: 'Stuffing (reheat)', hold: 10, steps: [{ kind: 'oven', min: 30, temp: 350 }] },
      { name: 'Green bean casserole', hold: 10, steps: [{ kind: 'oven', min: 30, temp: 350 }] },
      { name: 'Rolls', hold: 0, steps: [{ kind: 'oven', min: 10, temp: 350 }] },
      { name: 'Mashed potatoes', hold: 15, steps: [{ kind: 'hob', min: 30 }] },
      { name: 'Gravy', hold: 0, steps: [{ kind: 'hob', min: 10, hands: true }] },
    ],
  };
  const r = solve(toProblem(menu), { nodeLimit: 60000 });
  assert.ok(r.ok && r.proven); assert.deepEqual(verify(r), []);
  const at = (slot) => { const m = 16 * 60 + (slot - r.P.S) * 5; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const runs = r.best.sched[0].map((x) => [at(x.from), at(x.to), x.temp]);
  assert.deepEqual(runs.map((x) => x[2]), [325, 350]);
  const T = r.best.chosen[0].steps[0];
  assert.equal(at(T.to), runs[0][1]); // the oven goes up exactly when the turkey comes out
  assert.ok(r.P.S - T.to >= 9, 'turkey out at least 45 min before dinner');
  const rolls = r.best.chosen[3].steps[0];
  assert.equal(at(rolls.to), '16:00');
});

// Held out: Jamie Oliver's Christmas Day Masterplan (2pm), read 2026-11-30, with the recipes it links (180C throughout):
// https://jamieoliver.com/inspiration/jamies-christmas-masterplan/ turkey in 9.20, foil off 11.15, out at 12 ("rest for up
// to 2 hours"); potatoes in 12.15, stuffing 1.10, pigs in blankets 1.20. Recipes: potatoes 60 + 20-25 min, stuffing 45-50,
// pigs 30 and a few minutes on the hob. Shelves, hold times, carving, and hands-on and hob minutes are mine; the turkey's
// 105 + 45 min are read off the plan's clock (9.20-11.15 and then to 12, with my 10 min for the foil). Written and run once before this test existed.
const jamie = (rest) => ({
  serve: '14:00', from: '08:30', unit: 'C', ovens: [{ shelves: 3 }], rings: 4, cooks: 1,
  dishes: [
    { name: 'Turkey', hold: 0, steps: [{ kind: 'oven', min: 105, temp: 180, shelves: 2 }, { kind: 'prep', min: 10 },
      { kind: 'oven', min: 45, temp: 180, shelves: 2 }, { kind: 'rest', ...rest }, { kind: 'prep', min: 10 }] },
    { name: 'Potatoes', hold: 15, steps: [{ kind: 'oven', min: 60, temp: 180 }, { kind: 'prep', min: 5 }, { kind: 'oven', min: 20, max: 25, temp: 180 }] },
    { name: 'Stuffing', hold: 15, steps: [{ kind: 'oven', min: 45, max: 50, temp: 180 }] },
    { name: 'Pigs', hold: 15, steps: [{ kind: 'oven', min: 30, temp: 180 }, { kind: 'hob', min: 5, hands: true }] },
    { name: 'Gravy', hold: 30, steps: [{ kind: 'hob', min: 15, hands: true }] },
  ],
});
test("Jamie Oliver's plan fits without compromise; a flexible rest keeps no slack, a higher minimum does", () => {
  const out = (rest) => {
    const r = solve(toProblem(jamie(rest)), { nodeLimit: 60000 });
    assert.ok(r.ok && r.proven); assert.deepEqual(verify(r), []);
    assert.ok(r.best.chosen.every((c) => !c.dropped && c.widen.every((w) => !w) && c.h <= 6));
    const t = r.best.chosen[0].steps[3]; return { before: (r.P.S - t.from) * 5, len: (t.to - t.from) * 5 };
  };
  assert.ok(out({ min: 30, max: 120 }).len < 60);
  assert.ok(out({ min: 90, max: 120 }).len >= 90);
  assert.ok(out({ min: 120 }).before >= 120); // out by 12, as published
});
