import test from 'node:test';
import assert from 'node:assert/strict';
import { clean } from '../src/menu.js';
import { EXAMPLE, toProblem } from '../src/example.js';
import { solve } from '../src/plan.js';

const copy = (x) => JSON.parse(JSON.stringify(x));

test('menus made on the page come back unchanged', () => {
  assert.deepEqual(clean(copy(EXAMPLE)), EXAMPLE);
  const m = { serve: '00:00', from: '23:55', unit: 'F', ovens: [{ name: 'Main oven', shelves: 3 }, { name: 'Second oven', shelves: 1 }], rings: 0, cooks: 6,
    dishes: [{ name: 'A "quoted" <dish>', hold: 0, serveAt: 120, oven: 0, exact: true, top: false, off: true, steps: [
      { kind: 'oven', min: 7, max: 900, temp: (425 - 32) * 5 / 9, shelves: 3, label: '<b>', wait: 90 }, { kind: 'hob', min: 5, hands: false, rings: 2 }, { kind: 'oven', min: 5, temp: [180, 200], shelves: 1 }] },
    { name: 'B', oven: 1, serveAt: 0, readyBy: '13:05', steps: [{ kind: 'prep', min: 5, hands: true }, { kind: 'rest', min: 30, max: 90, temp: 180 }, { kind: 'other', min: 900 }] }] };
  assert.deepEqual(clean(copy(m)), m);
  assert.deepEqual(clean({ ...copy(EXAMPLE), dishes: [] }).dishes, []);
});

test('things that are not menus are refused', () => {
  for (const x of [null, undefined, 1, 'x', [], {}, { dishes: 'a' }]) assert.equal(clean(x), null);
});

test('whatever a link holds, what comes out has the right types and ranges, and cleaning it again changes nothing', () => {
  const junk = [null, 0, -1, 1e12, 1.5, '"><img>', '5', '25:00', '99:99', [], [1], {}, { a: 1 }, true, 'oven'];
  const isNum = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  const opt = (v, f) => v === undefined || f(v);
  const T = /^([01]\d|2[0-3]):[0-5]\d$/;
  const check = (m) => {
    const c = clean(copy(m)); if (c === null) return;
    assert.deepEqual(clean(copy(c)), c);
    solve(toProblem(c), { nodeLimit: 50, timeMs: 200 }); // and the planner takes it
    assert.ok(T.test(c.serve) && T.test(c.from) && ['C', 'F'].includes(c.unit) && isNum(c.rings, 0, 8) && isNum(c.cooks, 1, 6));
    assert.ok([1, 2].includes(c.ovens.length) && c.ovens.every((o) => Number.isInteger(o.shelves) && isNum(o.shelves, 1, 6)));
    assert.ok(opt(c.source, (s) => s.url === EXAMPLE.source.url));
    for (const d of c.dishes) {
      assert.ok(typeof d.name === 'string' && d.name.length <= 60 && d.steps.length > 0);
      assert.ok(opt(d.hold, (v) => isNum(v, 0, 1440)) && opt(d.serveAt, (v) => isNum(v, 0, 720)) && opt(d.readyBy, (v) => T.test(v)));
      assert.ok(opt(d.oven, (v) => c.ovens.length > 1 && (v === 0 || v === 1)));
      for (const k of ['exact', 'top', 'off']) assert.ok(opt(d[k], (v) => typeof v === 'boolean'));
      for (const s of d.steps) {
        assert.ok(['oven', 'hob', 'prep', 'rest', 'other'].includes(s.kind) && isNum(s.min, 1, 900) && opt(s.max, (v) => isNum(v, 1, 900)));
        if (s.kind === 'oven') assert.ok([s.temp].flat().every((t) => isNum(t, 1, 600)) && [1, 2].includes([s.temp].flat().length));
        assert.ok(opt(s.shelves, (v) => isNum(v, 1, 6)) && opt(s.rings, (v) => isNum(v, 1, 8)) && opt(s.label, (v) => typeof v === 'string' && v.length <= 80) && opt(s.wait, (v) => isNum(v, 0, 900)) && opt(s.hands, (v) => typeof v === 'boolean'));
      }
    }
  };
  // every field, at every depth, replaced by every piece of junk, and removed
  const full = { ...copy(EXAMPLE), ovens: [{ shelves: 3 }, { name: 'x', shelves: 1 }] };
  Object.assign(full.dishes[0], { serveAt: 15, readyBy: '13:00', exact: true, top: true, off: false, oven: 1 });
  Object.assign(full.dishes[0].steps[1], { max: 40, wait: 5, rings: 2, hands: true });
  let n = 0;
  const walk = (o, at) => {
    for (const k of Object.keys(o)) {
      for (const j of [...junk, undefined]) { const m = copy(full); let p = m; for (const a of at) p = p[a]; if (j === undefined) delete p[k]; else p[k] = j; check(m); n++; }
      if (o[k] && typeof o[k] === 'object') walk(o[k], [...at, k]);
    }
  };
  walk(full, []);
  assert.ok(n > 1000, `${n} cases`);
});

test('too much of anything is cut off, and nothing is smuggled past a pattern', () => {
  const d = (x) => ({ name: 'a', steps: [{ kind: 'prep', min: 5 }], ...x }), m = (x) => clean({ ...copy(EXAMPLE), ...x });
  assert.equal(m({ dishes: Array(99).fill(d()) }).dishes.length, 60);
  assert.equal(m({ dishes: [d({ steps: Array(99).fill({ kind: 'prep', min: 5 }) })] }).dishes[0].steps.length, 20);
  assert.equal(m({ ovens: Array(5).fill({ shelves: 2 }) }).ovens.length, 2);
  assert.equal(m({ dishes: [d({ name: 'x'.repeat(500) })] }).dishes[0].name.length, 60);
  for (const t of ['13:00"><img>', '"><img>13:00', '24:00', '13:60', '1:00', '13:00\n']) { assert.equal(m({ serve: t }).serve, '15:00'); assert.equal(m({ dishes: [d({ readyBy: t })] }).dishes[0].readyBy, undefined); }
  assert.equal(m({ source: { url: 'javascript:alert(1)' } }).source, undefined);
  assert.deepEqual(m({ source: { url: EXAMPLE.source.url, name: '<img>', more: 1 } }).source, EXAMPLE.source);
  for (const x of [NaN, Infinity, -Infinity, '7']) assert.equal(m({ rings: x }).rings, 4);
});
