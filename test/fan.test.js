// Recipes give two figures, one for fan ovens. Until 2026-11-30 "200C (fan 180C)" was read the wrong way round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { temps, findSteps } from '../src/recipe.js';

// text, conventional, fan  (null = the recipe gives none of that kind -> whichever it gives, with a note)
const F=[...['200C (fan 180C, gas mark 6)','200C (fan 180C)','200°C (fan 180°C), gas 6','200C, fan 180C, gas mark 6','200C fan 180C gas 6','200C/fan 180C/gas 6','200C/fan180C/gas 6','200C (fan oven 180C)','200C (fan oven: 180C)','200C (fan: 180C)','200ºC (fan-assisted 180ºC) gas 6','200C (fan assisted oven 180C)','200°C (convection 180°C)','200C (180C fan)','200C (180C fan oven) mark 6','200C/180C fan/gas mark 6','200°C/180°C fan/400°F/gas 6','200C (180C for fan ovens)','200C (180C in a fan oven)','200°C (180°C for a fan-assisted oven)','200C (or 180C fan)','200C or 180C fan','200C (or fan 180C)','200°C/Fan 180°C/Gas 6','200 degrees C (fan 180 degrees C)','200 °C (fan 180 °C)','180C fan/200C/gas 6','Fan 180C/200C/gas 6','fan 180C (200C conventional)','200 C / 180 C fan','200C - fan 180C','200C (gas mark 6, fan 180C)','200C/gas 6/fan 180C','gas mark 6/200C/180C fan','200C (400F/gas 6/fan 180C)','400F (200C, fan 180C)','200C [fan 180C]','200C – 180C fan – gas 6','200C (180C fan-forced)','200C (180C fan assisted)','200°C (180°C convection)','180C fan 200C conventional','200C conventional/180C fan','200C conventional (fan 180C)','200C (conventional) or 180C (fan)','200C (static) / 180C (fan)','200C (180C if using a fan oven)','200C (reduce to 180C if fan)','200C (fan at 180C)','200C (180C, fan)'].map(t=>[t,200,180]),
['160C fan',null,160],['fan 160C',null,160],['160C fan 320F',null,160],['160C (fan)',null,160],['fan oven 160C',null,160],['200C',200,null],['200C/400F/gas 6',200,null],['180C fan 350F',null,180]];

test('every way of writing the pair', () => {
  for (const [t, c, f] of F) for (const [pre, post] of [['Preheat the oven to ', '.'], ['Bake at ', ' for 20 minutes.']]) for (const fan of [false, true]) {
    const g = temps(pre + t + post, { fan }), want = fan ? f ?? c : c ?? f, missing = fan ? f === null : c === null;
    assert.equal(g.length, 1, t);
    assert.ok(Math.abs(g[0].temp - want) <= 3, `${t}, ${fan ? 'fan' : 'no fan'}: ${g[0].temp}, not ${want}`);
    assert.equal(g[0].why.some((w) => /fan temperature/.test(w)), missing, t);
  }
});

const J=[' for 20 minutes, then reduce to ',' for 20 minutes, then ','. Roast for 20 minutes. Reduce the oven to ',', then turn down to ',', reduce to ',' then ',' for 20 minutes. Turn the oven down to ',' for 20 minutes and then at ',', lower to ',', turn it down to '];
const A=[(c,f)=>`${c}C (fan ${f}C)`,(c,f)=>`${c}C/${f}C fan`,(c,f)=>`${c}C/fan ${f}C`,(c,f)=>`${c}C (fan ${f}C, gas mark 6)`,(c,f)=>`${f}C fan/${c}C`,(c,f)=>`${c}°C (${f}°C fan)`,(c,f)=>`${c}C (${f}C for fan ovens)`];

test('two temperatures one after the other stay two', () => {
  for (const j of J) for (const x of A) for (const y of A) for (const [h, l] of [[220, 180], [200, 180], [240, 160], [180, 200]]) for (const fan of [false, true]) {
    const t = `Roast at ${x(h, h - 20)}${j}${y(l, l - 20)} for 30 minutes.`;
    assert.deepEqual(temps(t, { fan }).map((z) => z.temp), fan ? [h - 20, l - 20] : [h, l], t);
  }
  const H = (t, fan) => temps(t, { fan }).map((z) => z.temp);
  assert.deepEqual(H('Roast at 220C, reduce to 180C fan'), [220, 180]);
  assert.deepEqual(H('Roast at 220C (fan 200C), reduce to 180C for fan ovens', true), [200, 180]);
  assert.deepEqual(H('Heat the oven to 200C. Fan the slices out'), [200]);
  assert.deepEqual(H('Roast at 220C, reduce to 180C and fan out the slices'), [220, 180]);
  assert.deepEqual(H('Bake at 180C/gas 4'), [180]);
  assert.deepEqual(H('Bake at 200C/180C'), [200]); // no word "fan": the first figure
  // within 8 degrees it is one temperature in two units; far apart the word decides
  assert.deepEqual(H('Bake at 180C fan/350F/gas 5'), [190]);
});

test('from the same held-out recipes', () => {
  const k = (t) => findSteps(t).map((s) => `${s.use ? '' : '-'}${s.kind} ${s.min}`);
  assert.deepEqual(k('Put the dish in the oven at 180C and cook for 75 minutes. Once the casserole has been in the oven for about 70 minutes, make the topping.'), ['oven 75']);
  assert.deepEqual(k('Roast the vegetables at 200C for 30 minutes. When the fish goes in the oven, cook the potatoes in boiling water for 15 minutes.'), ['oven 30', 'hob 15']);
  assert.deepEqual(k('Cook on full power for 4 minutes.'), ['other 4']);
  assert.deepEqual(k('Heat the oil in a frying pan and fry the onions for a couple of minutes.'), ['hob 2']);
  assert.deepEqual(k('Or if you prefer, cook these in an oven preheated to 180C for 8 minutes.'), ['-oven 8']);
});
