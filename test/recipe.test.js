import test from 'node:test';
import assert from 'node:assert/strict';
import { times, temps, findSteps, merge } from '../src/recipe.js';

const T = (s) => times(s).map((t) => (t.max ? [t.min, t.max] : t.min));
test('lengths of time', () => {
  const cases = { '1 hour 15 to 1 hour 30 minutes': [[75, 90]], '1 hr-1 hr 15 mins': [[60, 75]], '2½–3 hours': [[150, 180]], '1 h 20 min': [80], '1h30': [90], 'three quarters of an hour': [45],
    'a quarter of an hour': [15], 'an hour and a half': [90], 'an hour and three quarters': [105], '1 hour 20 minutes to 1 hour 30 minutes': [[80, 90]], '45 minutes to 1 hour': [[45, 60]],
    '30 to an hour': [[30, 60]], 'half an hour to 45 minutes': [[30, 45]], '1 hour': [60], '1 hr 15': [75], '1 hour 30, then': [90], '1½ hrs': [90], '20 - 25 mins': [[20, 25]],
    'twenty-five minutes': [25], '25–30min': [[25, 30]], 'one and a half hours': [90], '1.5 hours': [90], '2 hours, 30 minutes': [150], '1–1¼ hours': [[60, 75]], '1 1/4-1 1/2 hours': [[75, 90]],
    '15 to 20 more minutes': [[15, 20]], '10 min. to 15 min.': [[10, 15]], 'for 20mins': [20], '1 hour and 10 minutes': [70], '2 to 3 1/2 hours': [[120, 210]], '90-minute rest': [90], 'a minute or two': [[1, 2]],
    'another minute': [1], 'for 1 hour 200C': [60], '1 hour at 20 minutes per kg': [60, 20], 'a few minutes': [], '20 g minced': [], '5 miniature': [], 'serves 4 hours': [240], '350 hrs': [21000],
    'roast for 20 minutes, then 1 hour': [20, 60], '1 hr 50 g butter': [60], '5 minutes 30 seconds': [5], '10 minutes 15': [10] };
  for (const [s, want] of Object.entries(cases)) assert.deepEqual(T(s), want, s);
});

const H = (s, o) => temps(s, o).map((t) => Math.round(t.temp));
test('oven temperatures', () => {
  const cases = [['200C/180C fan/gas 6', [200], [180]], ['220°C (200°C fan, gas mark 7)', [220], [200]], ['fan 160°C, gas 4', [180], [160]], ['fan oven 180C', [180], [180]], ['375°F (190°C)', [190], [190]], ['425 °F', [218], [218]],
    ['gas mark ½', [120], [120]], ['350 degrees F', [177], [177]], ['190 degrees Celsius', [190], [190]], ['internal temperature of 165°F', [], []], ['until it reaches 74C', [], []], ['heat the oil to 180C', [], []],
    ['cool to 30–40°C', [], []], ['brush with oil and roast at 200C', [200], [200]], ['100–125 °C', [100], [100]], ['roast at 220C for 20 minutes, then at 180C', [220, 180], [220, 180]], ['180 cups', [], []], ['200 c', [200], [200]]];
  for (const [s, conv, fan] of cases) { assert.deepEqual(H(s), conv, s); assert.deepEqual(H(s, { fan: true }), fan, `${s} (fan)`); }
  assert.deepEqual(H('375°F (200°C)', { unit: 'F' }), [191]);
  assert.match(temps('bake at 200C', { fan: true })[0].why.join(), /no fan temperature/);
  assert.match(temps('bake at 160C fan')[0].why.join(), /only a fan temperature/);
});

const S = (text, o) => findSteps(text, o).map((s) => `${s.use ? '' : '-'}${s.kind}${s.hands ? '*' : ''} ${s.min}${s.max ? `-${s.max}` : ''}${s.temp ? ` @${Math.round(s.temp)}` : ''}`);
test('whole methods, written in the styles recipes use', () => {
  const cases = [
    ['Heat oven to 200C/180C fan/gas 6. Put the potatoes in a large pan of cold salted water, bring to the boil and simmer for 2 mins. Drain well. Put the goose fat in a roasting tin and heat in the oven for 10 mins. Tip in the potatoes, turn to coat and roast for 40-45 mins, turning halfway through.', ['hob 2', 'oven 10 @200', 'oven 40-45 @200']],
    ['Take the turkey out of the fridge 1 hr before cooking. Heat the oven to 190C/170C fan/gas 5. Weigh the turkey and calculate the cooking time, allowing 40 mins per kg. Cover loosely with foil and roast for 3 hrs 30 mins, basting every hour. Increase the oven to 220C/200C fan/gas 7, remove the foil and cook for a further 30 minutes. Leave to rest for at least 45 mins before carving.', ['other 60', '-oven null @190', 'oven 210 @190', 'oven 30 @220', 'rest 45']],
    ['Roast at 220°C for 20 minutes, then reduce the temperature to 180°C and roast for a further 1 hour to 1 hour 20 minutes.', ['oven 20 @220', 'oven 60-80 @180']],
    ['Preheat the oven to 450°F. Leave bird in oven for 30 minutes, then reduce heat to 325 °F until done.', ['oven 30 @232', 'oven null @163']],
    ['Cook the carrots at 200C for half an hour. Meanwhile, fry the bacon for 5 minutes until crisp.', ['oven 30 @200', '-hob* 5']],
    ['Melt the butter in a saucepan, stir in the flour and cook for 1-2 mins. Gradually whisk in the milk, then simmer for 5 mins. Pour over the cauliflower and bake for 25 mins until bubbling.', ['hob 1-2', 'hob 5', 'oven 25']],
    ['Chill for 30 min. Blind bake for 15 minutes at gas mark 5. Remove the beans and bake for 5 minutes more.', ['other 30', 'oven 15 @190', 'oven 5 @190']],
    ['Sear the beef for 2 minutes on each side. Transfer to the oven for 25 minutes. Let rest 15 minutes.', ['hob* 4', 'oven 25', 'rest 15']],
    ['If the sauce is too thin, simmer for 5 minutes more.', ['-hob 5']],
    ['Add the peas 5 minutes before the end. Stir every 10 minutes.', []],
    ['Cook on low for 8 hours in a slow cooker.', ['-other 480']],
    ['Knead for 10 minutes. Leave to rise for 1 hour.', ['prep* 10', 'other 60']],
    ['Bring to the boil. Place the casserole in the oven and cook for 2 hours.', ['hob 120'].map(() => 'oven 120')],
    ['Roast ham hocks at 180C for 30–40 min.', ['oven 30-40 @180']], ['Serve with roast potatoes.', []], ['', []], ['12345', []],
  ];
  for (const [s, want] of cases) assert.deepEqual(S(s), want, s);
});

test('every time in a method is either a step or listed as left out, with the place it stands at', () => {
  for (const s of ['Bake for 25 minutes, turning every 5 minutes, then 10 minutes more.', 'Roast 1 hour/kg (a 7 kg ham will take 7 hours), then rest 20 minutes.', 'Take it out of the fridge 2 hours before roasting. Add peas 5 minutes before the end.', '  Simmer 10 minutes (or 15 minutes if using okra).\nAfter 10 minutes, stir.', 'Roast for 3 hours. Take it out of the oven 1 hour before cooking the puddings.']) {
    const f = findSteps(s), all = [...f.filter((x) => x.mark), ...f.skipped];
    assert.equal(all.length, times(s).length, s);
    for (const x of all) assert.match(x.text.slice(...x.mark), /^\d+ (?:hour|minute)s?$/, s);
  }
});

test('hob steps in a row become one, if both need you or neither does', () => {
  const m = merge(findSteps('Fry the onions for 5 minutes. Fry the garlic for 1-2 minutes. Add the stock and simmer for 20 minutes. Simmer for 10 minutes.'));
  assert.deepEqual(m.map((s) => [s.kind, !!s.hands, s.min, s.max, s.parts.length]), [['hob', true, 6, 7, 2], ['hob', false, 30, undefined, 2]]);
});

test('any text at all is read without trouble, quickly', () => {
  const bits = ['bake ', 'for ', '20 ', 'minutes', ' to ', '1 ', 'hour', '½', '-', '(', ')', '.', '\n', '200C', '/180C fan', ' gas 6', 'oven ', 'the ', ' per kg', ' each side', 'é', '’', 'rest ', 'before ', ' 1h30', 'and a half'];
  let x = 1; const rnd = (n) => (x = (x * 48271) % 2147483647) % n;
  for (let i = 0; i < 1500; i++) { const s = Array.from({ length: 1 + rnd(40) }, () => bits[rnd(bits.length)]).join(''); for (const r of findSteps(s)) { assert.ok(r.min === null || r.min > 0, s); assert.ok(r.max === undefined || r.max > r.min, s); assert.ok(r.temp == null || (r.temp >= 90 && r.temp <= 300), s); } }
  for (const long of ['1 '.repeat(10000), 'a '.repeat(10000), 'place in the '.repeat(1500), '1 hour 1 to '.repeat(1600), 'x'.repeat(20000), 'over medium '.repeat(1600), 'transfer '.repeat(2000)]) { const t = Date.now(); findSteps(long); assert.ok(Date.now() - t < 1500, `${long.slice(0, 20)}: ${Date.now() - t} ms`); }
});

test('what the recipe leaves open is said', () => {
  const why = (s, i = 0) => findSteps(s)[i].why.join();
  assert.match(why('Bring to the boil and simmer for 5 mins.'), /come to the boil/);
  assert.match(why('Bring to a rapid boil, then cook for 5 mins.'), /come to the boil/);
  assert.equal(why('Simmer for 5 mins, then bring to the boil.'), '');
  assert.match(why('Roast for 20 minutes per pound.'), /weight/);
  assert.match(why('Bake until golden.'), /no time/);
  assert.match(why('Bake for 10 minutes.'), /no temperature/);
  assert.match(why('Grill for 5 minutes.'), /under the grill/);
  assert.match(why('Fry for 2 minutes each side.'), /twice/);
  assert.match(why('Microwave for 5 minutes.'), /microwave/);
});

test('sentences a reviewer found were read wrongly', () => {
  const left = (s) => findSteps(s).skipped.map((x) => x.text.slice(...x.mark));
  for (const [s, steps, skip] of [
    ['Roast for 20 mins per kg plus 90 mins, basting every 45 mins.', ['oven null'], ['90 mins', '45 mins']],
    ['Bake at 200C for 40 minutes. Can be made ahead; add 5 minutes to the cooking time if cooking from cold.', ['oven 40 @200'], ['5 minutes']],
    ['Simmer gently, allowing 20 minutes per 450g and 20 minutes extra.', ['-hob null'], ['20 minutes']],
    ['Weigh the crown: allow 20 minutes per kg plus 70 minutes.', ['-prep* null'], ['70 minutes']],
    ['Boil for 5 minutes. Meanwhile, heat the fat. Roast at 200C on the top shelf for 50 minutes to 1 hour.', ['hob 5', 'oven 50-60 @200'], []],
    ['Cook over a low heat for 5 minutes, stirring.', ['hob* 5'], []], ['Cook over a low heat for 5 minutes, stirring occasionally.', ['hob 5'], []],
  ]) { assert.deepEqual(S(s), steps, s); assert.deepEqual(left(s), skip, s); }
  assert.deepEqual(H('Preheat oven to 350 degrees.'), [177]);
  assert.deepEqual(H('Heat oven to 180°.'), [180]);
  assert.match(temps('Heat oven to 425 degrees')[0].why.join(), /taken as °F/);
  assert.deepEqual(H('turn the pan 180 degreesish and serve 200'), []);
  assert.match(findSteps('Turn off the oven and leave the pavlova inside to cool completely, about 2 hours.')[0].why.join(), /switched-off oven/);
  assert.match(findSteps('Steam for 5 hours.')[0].why.join(), /done ahead/);
});

test('degrees of turning are not temperatures', () => {
  for (const x of ['rotate 90° and cook', 'turn the tray 180° halfway', 'rotate the pan 180 degrees']) assert.deepEqual(H(x), [], x);
  assert.deepEqual(H('turn the oven up to 220°'), [220]);
});
