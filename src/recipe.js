// Reads a recipe's method and drafts the steps it contains: what, how long, at which temperature. It only reports what
// the text says, and it's made to be checked by the cook: every step carries the sentence it came from, and `why` says
// when something was guessed or left out. Nothing here is a model of cooking; it's pattern matching on English recipes.
//
// findSteps(text, { fan, unit }) -> [{ kind, min, max, temp, hands, use, why: [], text, at }]
//   min    minutes, or null if the recipe doesn't say how long (the cook has to fill it in)
//   temp   in °C, null if the text gives none
//   use    false if this is probably not a step of its own (optional, alongside another step, the day before)
//   text   the sentence; `mark` where the time stands in it, `at` where it stands in the recipe

const FRAC = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3 };
const WORD = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const NUM = String.raw`(?:\d+\s+\d\/\d|\d+\/\d|\d+(?:\.\d+)?\s*[½¼¾⅓⅔]?|[½¼¾⅓⅔]|(?:twenty|thirty|forty|fifty)[- ](?:one|two|three|four|five|six|seven|eight|nine)|fifteen|twenty|thirty|forty|fifty|twelve|seven|eight|three|four|five|nine|one|two|six|ten|an?)`;
const UNIT = String.raw`(?:hours?|hrs?|h|minutes?|mins?|min)`;
const TO = String.raw`\s*(?:-|–|—|to|or)\s*`;
const num = (s) => {
  s = s.trim().toLowerCase();
  if (WORD[s]) return WORD[s];
  let m;
  if ((m = s.match(/^(\w+)[- ](\w+)$/)) && WORD[m[1]] >= 20 && WORD[m[2]] < 10) return WORD[m[1]] + WORD[m[2]];
  if ((m = s.match(/^(\d+)\s+(\d)\/(\d)$/))) return +m[1] + m[2] / m[3];
  if ((m = s.match(/^(\d+)\/(\d)$/))) return m[1] / m[2];
  if ((m = s.match(/^(\d+(?:\.\d+)?)?\s*([½¼¾⅓⅔])$/))) return +(m[1] ?? 0) + FRAC[m[2]];
  return parseFloat(s);
};
const perUnit = (u) => (/^h/i.test(u) ? 60 : 1);

// Every length of time in the text: { at, end, min, max }.
export function times(text) {
  const out = [];
  const half = String.raw`(?<couple>a couple of (?:more )?(?:minutes|mins|hours))\b|(?<oneortwo>(?:a|an|one|another) (?:minute|min|hour|hr) or (?:two|so))\b|(?<one>another (?:minute|hour))\b|(?<half>half an hour|half hour)|(?<andhalf>(?:an|one) hour and a half|(?<ah>${NUM}) and a half hours?)`;
  // "1 hour 15 to 1 hour 30 minutes", "1h30", "an hour and three quarters"
  const two = String.raw`(?<h1>\d+)\s*(?:hours?|hrs?|h)\.?\s*(?:and\s+)?(?<m1>\d+)\s*(?:minutes?|mins?|min|m)?${TO}(?<h2>\d+)\s*(?:hours?|hrs?|h)\.?\s*(?:and\s+)?(?<m2>\d+)(?:\s*(?:minutes?|mins?|min|m))?\b|(?<h3>\d+)\s?h\s?(?<m3>\d{2})\b(?!\s*(?:-|–|to))|(?<tq>three[ -]quarters of an hour|3\/4 (?:of an )?hour)|(?<q>(?:a )?quarter of an hour)|(?<hq>(?:an|one) hour and (?:a |three )quarters?)`;
  const range = String.raw`(?<a>${NUM})(?!-(?:one|two|three|four|five|six|seven|eight|nine)\b)\s*(?:-\s*)?(?:(?<u1>${UNIT})\b)?(?:\.(?=\s*(?:-|–|to|or|and|\d)))?${TO}(?:about |another )?(?<b>${NUM})\s*(?:-\s*)?(?:more |extra |further |additional )?(?<u2>${UNIT})\b`;
  const single = String.raw`(?<n>${NUM})\s*(?:-\s*)?(?:more |extra |further |additional )?(?<u>${UNIT})\b\.?(?:\s*(?:and\s+|,\s*)?(?<n2>${NUM})\s*(?<u3>minutes?|mins?|min)\b|(?<=\bh(?:ou)?rs?\.?)\s+(?<n4>[1-5][05])\b(?!\s*(?:°|º|g\b|ml|degrees|C\b|F\b|%|\/|-|–)))?`;
  const re = new RegExp(String.raw`(?<![\w./½¼¾⅓⅔])(?:${two}|${half}|${range}|${single})`, 'gi');
  for (const m of text.matchAll(re)) {
    const g = m.groups; let min, max;
    if (g.h1) { min = +g.h1 * 60 + +g.m1; max = +g.h2 * 60 + +g.m2; if (max < min) max = min; }
    else if (g.h3) min = +g.h3 * 60 + +g.m3;
    else if (g.tq) min = 45;
    else if (g.q) min = 15;
    else if (g.hq) min = /three/i.test(g.hq) ? 105 : 75;
    else if (g.oneortwo) { const u = /hour|hr/i.test(m[0]) ? 60 : 1; min = u; if (/two$/i.test(m[0])) max = 2 * u; }
    else if (g.one) min = /hour/i.test(m[0]) ? 60 : 1;
    else if (g.couple) min = /hour/i.test(m[0]) ? 120 : 2;
    else if (g.half) min = 30;
    else if (g.andhalf) min = (g.ah ? num(g.ah) : 1) * 60 + 30;
    else if (g.a) {
      // "1 hour or 2": the first unit counts only if it's there; "1 hour 10 to 1 hour 20" isn't a range this reads
      const u2 = perUnit(g.u2), u1 = g.u1 ? perUnit(g.u1) : u2;
      min = num(g.a) * u1; max = num(g.b) * u2;
      if (!g.u1 && u2 === 60 && num(g.a) > num(g.b)) min = num(g.a); // "30 to an hour" can only be minutes
      const extra = text.slice(m.index + m[0].length).match(/^\s*(?:and\s+)?(\d+)\s*min(?:ute)?s?\b/i); // "1 hour to 1 hour 15 minutes"
      if (extra && u2 === 60) { max += +extra[1]; m[0] += extra[0]; }
      if (max < min) { min = num(g.b) * u2; max = min; } // not a range
    } else {
      const u = perUnit(g.u);
      if (/^h$/i.test(g.u) && !/^\d/.test(g.n)) continue;
      min = num(g.n) * u;
      if (g.n4) { if (u === 60) min += +g.n4; else m[0] = m[0].slice(0, -g.n4.length).trimEnd(); }
      if (g.n2) { if (u === 60) min += num(g.n2); else m[0] = m[0].slice(0, m[0].length - (m[0].length - m[0].search(new RegExp(String.raw`\s*(?:and\s+|,\s*)?${NUM}\s*(?:minutes?|mins?|min)$`, 'i')))); }
    }
    if (!(min > 0) || (out.length && m.index < out[out.length - 1].end)) continue;
    const t = { at: m.index, end: m.index + m[0].replace(/[.\s]+$/, '').length, min };
    if (max > min) t.max = max;
    out.push(t);
  }
  // "1 hour 20 minutes to 1 hour 30 minutes": two times joined by a dash or "to" are one range
  for (let i = 0; i + 1 < out.length; i++) {
    const gap = text.slice(out[i].end, out[i + 1].at);
    if (/^\s*(?:-|–|—|to)\s*$/.test(gap) && !out[i].max && out[i + 1].min > out[i].min) { out[i].max = out[i + 1].max ?? out[i + 1].min; out[i].end = out[i + 1].end; out.splice(i + 1, 1); }
  }
  return out;
}

const GAS = { '1/4': 110, '¼': 110, '1/2': 120, '½': 120, 1: 140, 2: 150, 3: 170, 4: 180, 5: 190, 6: 200, 7: 220, 8: 230, 9: 240 };

// Every oven temperature in the text: { at, end, temp, why }. "200C/180C fan/gas 6" is one.
export function temps(text, { fan = false, unit = 'C' } = {}) {
  const found = [];
  const re = /(fan(?:[ -](?:forced|assisted|oven))?(?: oven)?\s*(?:at\s*)?)?(?:(\d{2,3})\s*(?:°|º|˚|degrees?|deg\.?)?\s*[CF]?\s*(?:-|–|to)\s*)?(\d{2,3})\s*(?:°|º|˚|degrees?|deg\.?)?\s*(c(?:elsius|entigrade)?|f(?:ahrenheit)?|(?<=°|º|˚|degrees?\s?))(?!\w)(\s*\(?(?:fan|convection)(?:[ -](?:forced|assisted|oven))?)?|gas(?: ?mark)?\s*(¼|½|1\/[24]|\d)(?![\d\w])/gi;
  for (const m of text.matchAll(re)) {
    if (m[6]) { if (GAS[m[6]]) found.push({ at: m.index, end: m.index + m[0].length, gas: GAS[m[6]] }); continue; }
    const bare = !m[4], f = bare ? +m[3] >= 300 : /^f/i.test(m[4]), v = +m[3], lo = m[2] ? +m[2] : v;
    if (f ? v < 200 || v > 550 : v < 90 || v > 290) continue; // meat thermometer, proving drawer, not an oven
    const before = text.slice(Math.max(0, m.index - 45), m.index);
    if (bare && (v < 120 || (/\b(?:rotat\w+|turn\w*|angle|flip)\b[^.]*$/i.test(before) && !/\boven\b[^.]*$/i.test(before)))) continue; // "rotate 90°"
    const about = before.match(/.*\b(internal|thermometer|reach\w*|registers?|reads?|oil|fat|syrup|sugar|caramel)\b([^.]*)$/is);
    if (about && !/\b(oven|roast|bak)/i.test(about[2])) continue;
    const C = (x) => (f ? (x - 32) * 5 / 9 : x);
    const isRange = C(lo) >= 90 && lo < v && C(v) - C(lo) <= 60;
    found.push({ at: m.index, end: m.index + m[0].length, f, bare, v: C(v), lo: isRange ? C(lo) : C(v), fan: !!(m[1] || m[5]) });
  }
  const groups = [];
  for (const t of found) {
    const g = groups[groups.length - 1];
    const gap = g ? text.slice(g.end, t.at) : '';
    const bareGap = gap.replace(/conventional|static/i, ''), ifFan = /^[^.;!?\d]{0,14}$/.test(bareGap) && /^[^.;!?\d\/\w]{0,3}(?:if|for|in|with|when)\b[^.;!?\d\/]{0,20}\bfan\b/i.test(text.slice(t.end)) && !/\bfan\b/i.test(text.slice(g?.at ?? 0, t.at)); // "(reduce to 180C if fan)"
    if (g && bareGap.length <= 14 && (ifFan && /\b(?:reduce|lower|turn|or)\b|\bfor\b/i.test(gap) && !/\bthen|minutes?\b/i.test(gap) || !/\b(then|and|reduce|lower|until|for|turn|increase)\b|[.;!?]\s/i.test(gap))) { g.all.push(t); g.end = t.end; } else groups.push({ at: t.at, end: t.end, all: [t] });
  }
  return groups.map(({ at, end, all }) => {
    const why = [];
    // Two figures and the word "fan": the fan's is the lower one, wherever the word stands ("200C (fan 180C", "200C/180C fan").
    const deg = all.filter((t) => !t.gas), hi = Math.max(...deg.map((t) => t.v)), low = Math.min(...deg.map((t) => t.v));
    if (deg.length > 1 && (/\b(?:fan|convection)/i.test(text.slice(at, end)) || /^[^.;!?\d\/]{0,30}\bfan\b/i.test(text.slice(end)))) {
      if (hi - low >= 8 && hi - low <= 35) for (const t of deg) t.fan = t.v - low < hi - t.v;
      else if (hi - low < 8 && deg.some((t) => t.fan)) for (const t of deg) t.fan = true; // one temperature in two units
    }
    const pick = (list) => list.find((t) => t.f === (unit === 'F')) ?? list[0];
    const fans = all.filter((t) => t.fan), conv = all.filter((t) => !t.fan && !t.gas), gas = all.filter((t) => t.gas);
    let t = fan ? pick(fans) : pick(conv) ?? gas[0];
    if (!t) { t = pick(conv) ?? gas[0] ?? pick(fans); }
    if (fan && !fans.length) why.push('the recipe gives no fan temperature here; this is the one it gives');
    if (!fan && !conv.length && !gas.length) why.push('the recipe gives only a fan temperature here');
    if (t.bare) why.push(`the recipe doesn’t say °C or °F: taken as °${t.f ? 'F' : 'C'}`);
    if (t.lo !== undefined && t.lo < t.v) why.push('the recipe gives a range; this is its lower end');
    return { at, end, temp: t.gas ?? t.lo, why };
  });
}

function sentences(text) {
  const out = []; let from = 0, para = 0;
  const push = (to) => { if (text.slice(from, to).trim()) out.push({ from, to, para }); from = to; };
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') { push(i + 1); para++; } else if (/[.!?;]/.test(text[i]) && /\s/.test(text[i + 1] ?? ' ')) {
      if (text[i] === '.' && /\b(?:mins?|hrs?|approx|oz|lbs?|tbsp|tsp|deg|about|no)$/i.test(text.slice(Math.max(0, i - 8), i)) && !/^\s+[A-Z]/.test(text.slice(i + 1))) continue;
      push(i + 1);
    }
  }
  push(text.length);
  return out;
}

// What words say about where the food is. The nearest one before the time decides; failing that, the nearest after it.
const COOK = [
  ['oven', /\b(?:(?:re)?bak(?:e|es|ed|ing)(?! ?(?:ing )?(?:powder|soda|sheet|tray|dish|pan|tin|paper|parchment|beans|stone))|(?:(?<=^\s*|[,;] |\band |\bthen )roast(?= )|(?<!dry[ -])roast(?:ing)?)(?! ?(?:pan|tin|tray|dish|rack)\b)(?!(?<!^\s*roast|[,;] roast|\band roast|\bthen roast) ?(?:potato\w*|chicken|meat|beef|lamb|pork|turkey|duck\w*|vegetables|parsnips|carrots|beets|ham|bag|itself))|braise|gratinate|(?:in|into|to|of) (?:the |a |an |your |one )?(?:[^\s.,;]+ ){0,4}?oven(?!proof|[ -](?:proof|safe|dish|mitt|rack|bag|glove)))\b/gi],
  ['grill', /\b(?:broil(?:er|ing)?|grill(?:ing)?|barbecue|(?:over|on) [\w -]*coals)\b(?! pan)/gi],
  ['micro', /\bmicrowav\w+|\b(?:on|at) (?:full|high) power/gi],
  ['hob', /\b(?:(?:stir-?|deep-?|pan-?|shallow-?|air-?)?fr(?:y|ies|ying)(?! ?pan)|saut[eé](?:ing)?(?! pan)|simmer(?:s|ing)?|(?<!to a )(?<!to the )(?:par-?)?boil(?:s|ing)?(?! ?water)|poach(?:ing)?|steam(?:ing)?(?!er)|sear(?:ing)?|blanch|sweat|caramelis?z?e|dry[ -]roast|toast(?:ing)?|brown(?:ing)?(?= (?:the|it|them|on|all|over|for|\w+ in))|(?<!pre)heat(?= (?:the|a|some|\d|oil|butter|until|through|gently|for|over|in))|reduce by|reduce for|soften|melt|thicken)\b/gi],
  ['cook', /\b(?:cook(?:ing|s)?(?! ?(?:book|pot|ie|ware|time))|warm through|reheat|keep warm|bubble)\b/gi],
  ['rest', /\b(?:rest(?:s|ing)?(?! of| in)|stand(?:ing)?|steep)\b/gi],
  ['other', /\b(?:chill(?:ing)?|refrigerat\w+|fridge|marinat\w+|soak(?:ing)?|ris(?:e|en|ing)|prov(?:e|ing)|proof|cool(?:ing)?|freez\w+|infuse|sit|dry(?!,? well| the| with)|thaw|defrost|leave|wait|set aside|relax|hang|drain|salt(?= for)|ferment)\b/gi],
  ['prep', /\b(?:knead(?:ing)?|whisk(?:ing)?|beat(?:ing)?|whip(?:ping)?|mix(?:ing)?|blend(?:ing)?|process|cream(?= the)|carve|chop|peel|pound|stir(?:ring)?|shake|toss|massage|roll)\b/gi],
];
const HANDS = /\b(?:fr(?:y|ies|ying)|saut|stir|sear|brown|whisk|caramel|toast|dry[ -]roast)/i;

function words(s) {
  const out = [];
  for (const [kind, re] of COOK) for (const m of s.matchAll(re)) out.push({ kind, at: m.index, end: m.index + m[0].length, w: m[0] });
  return out.sort((a, b) => a.at - b.at);
}

export function findSteps(recipe, opt = {}) {
  const text = recipe.replace(/[éè]/g, 'e').replace(/[’‘]/g, "'").replace(/⁄/g, '/').replace(/\r/g, ' ').replace(/[\u00a0\u2009\u202f]/g, ' '); // same length, so places in it are places in the recipe
  const T = times(text), H = temps(text, opt), out = [], skipped = [];
  let place = null, temp = null, tempWhy = [], parallel = -1, cooked = false; // place: where the food is, as far as the text has said
  for (const s of sentences(text)) {
    const str = text.slice(s.from, s.to), W = words(str).map((w) => ({ ...w, at: w.at + s.from, end: w.end + s.from }));
    const ts = T.filter((t) => t.at >= s.from && t.at < s.to), hs = H.filter((h) => h.at >= s.from && h.at < s.to);
    const quote = recipe.slice(s.from, s.to).trim(), q0 = s.from + str.search(/\S/), mark = (t) => [t.at - q0, t.end - q0];
    const isPre = /\b(?:pre-?heat|heat (?:the |your |an? )?oven|set (?:the |your )?oven|turn (?:on )?the oven(?: on)?|oven to)\b/i.test(str);
    if (/\b(?:meanwhile|in the meantime|at the same time|while (?:the |it|they|that|this|you|your|\w+ (?:is|are))|as the \w+ (?:cooks?|bakes?|roasts?))/i.test(str) && !/^while (?:still )?(?:warm|hot)/i.test(quote)) parallel = s.para;
    else if (parallel === s.para && /\b(?:(?:once|when) (?:the|it|they)|rest\b|out of the oven|from the oven|carve)|^(?:then )?(?:roast|bake)\b/i.test(quote)) parallel = -1; // back to the main thing
    const par = parallel === s.para;
    const optional = /^(?:(?:or,? )?if\b|alternative|optional|for a .{0,30}version|you can|to (?:freeze|store|keep|make ahead))|\balternatively\b|\b(?:if|should) (?:it|they|the \w+) (?:is|are|seems?|looks?|isn't|aren't|needs?)\b/i.test(quote);
    const tempBefore = temp, whyBefore = tempWhy;
    let moved = false;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i], prevEnd = i ? ts[i - 1].end : s.from, nextAt = i + 1 < ts.length ? ts[i + 1].at : s.to;
      const pre = text.slice(prevEnd, t.at), post = text.slice(t.end, nextAt), close = text.slice(Math.max(s.from, t.at - 40), t.at);
      const why = [];
      // times that belong to another step
      if (/\b(?:every|each|after(?: (?:about|around|the first))?|(?:the )?(?:last|final|first)|within|no (?:longer|more) than|for the (?:last|final|first)|than|halfway|time:?|takes?:?|total:?)\s*(?:of\s*)?(?:about\s+|approximately\s+|roughly\s+|around\s+)?$/i.test(close) && !/\btakes? (?:about |around |approximately )?$/i.test(close)) { skipped.push({ text: quote, mark: mark(t) }); continue; }
      if (out.length && out[out.length - 1].min === null && /\([^)]*$/.test(text.slice(out[out.length - 1].at, t.at))) { skipped.push({ text: quote, mark: mark(t) }); continue; } // "1 hour/kg (a 7 kg ham takes 7 hours)"
      if (/\b(?:once|when|after) [^.;]*\b(?:has|have|had) been\b[^.;,]*\bfor (?:about |around )?$/i.test(text.slice(s.from, t.at))) { skipped.push({ text: quote, mark: mark(t) }); continue; } // "once the casserole has been in for 70 minutes"
      if (/\(\s*or\s*$/i.test(close) || /^\s*(?:marks?|timer|intervals)\b/i.test(post)) { skipped.push({ text: quote, mark: mark(t) }); continue; }
      if (/^[^.]{0,12}\b(?:days?|weeks?|months?)\b/i.test(post) && /(?:-|–|to|or)\s*$/.test(text.slice(t.at, t.end))) { skipped.push({ text: quote, mark: mark(t) }); continue; }
      if (/^\s*(?:or (?:so|more) )?(?:before|ahead of) (?:cooking|roasting|baking|you (?:want to )?(?:cook|roast)|(?:it|they) goe?s? in)/i.test(post) || /^\s*before (?:cooking|roasting|baking)/i.test(post)) {
        if (/\b(?:fridge|refrigerator|room temperature)\b/i.test(str)) out.push({ kind: 'other', min: t.min, ...(t.max ? { max: t.max } : {}), text: quote, mark: mark(t), at: t.at, why: [], use: true, word: 'other', w: 'leave' }); // out of the fridge an hour before
        if (!/\b(?:fridge|refrigerator|room temperature)\b/i.test(str)) skipped.push({ text: quote, mark: mark(t) });
        continue;
      }
      const stands = /\bfor (?:at least |about |around |a minimum of |up to )*$/i.test(close) || /^(?:rest|other)$/.test((W.filter((w) => w.at >= prevEnd && w.at < t.at && !/fridge|refrig/i.test(w.w)).pop() ?? {}).kind ?? ''); // "rest for 20 minutes before carving" is a step; "add 5 minutes before the end" isn't
      if (!(stands && /^\s*before\b(?! the end)/i.test(post)) && !(stands && /\bfor (?:at least |about |around |a minimum of |up to )*$/i.test(close)) && /^\s*(?:or so )?(?:before|ahead|prior|in advance|from the end|apart|into|old|until (?:the end|serving))\b/i.test(post)) { skipped.push({ text: quote, mark: mark(t) }); continue; }
      if (/^\s*for (?:a|an|your) [^.]{0,25}(?:kg|kilo|lb|pound)/i.test(post) && out.length && out[out.length - 1].min === null && out[out.length - 1].at >= s.from) { skipped.push({ text: quote, mark: mark(t) }); continue; }
      if (/(?:\bper|\/|\bfor (?:each|every)) ?(?:\d+ ?)?(?:kg|kilo\w*|lb|pound|g\b)/i.test(text.slice(s.from, t.at)) && (/\b(?:plus|and) (?:an? )?(?:extra |another |a further )?$/i.test(close) || /^ (?:extra|over)\b/i.test(post))) { skipped.push({ text: quote, mark: mark(t) }); continue; } // "20 minutes per kg plus 90 minutes": part of the sum
      if (/^ (?:extra )?(?:to|off|from) the (?:cooking|roasting|baking) time/i.test(post)) { skipped.push({ text: quote, mark: mark(t) }); continue; }
      // where
      const lo = Math.max(prevEnd, s.from), before = W.filter((w) => w.at >= lo && w.at < t.at), after = W.filter((w) => w.at >= t.end && w.at < nextAt);
      const strong = (l) => l.filter((w) => w.kind !== 'prep' && w.kind !== 'other');
      let w = before[before.length - 1];
      if (w && ['prep', 'other'].includes(w.kind) && strong(before).length && /^(?:stir|toss|shake|drain|cool|set aside)/i.test(w.w) && !/\b(?:let|leave|allow)\b/i.test(text.slice(w.at - 20 < lo ? lo : w.at - 20, w.at))) w = strong(before).pop(); // "simmer, stirring, for 10 minutes"
      if (!w && i > 0 && out.length && out[out.length - 1].at >= s.from) w = after[0] && !/,/.test(text.slice(t.end, after[0].at)) ? after[0] : { kind: out[out.length - 1].word, w: out[out.length - 1].w }; // "... then for another 10 minutes"
      if (!w) w = W.filter((x) => x.at < t.at).pop() ?? after[0];
      let kind = w ? w.kind : null;
      const ovenHere = W.some((x) => x.kind === 'oven' && x.at < t.at && x.at >= lo);
      if (ovenHere && ['hob', 'cook', 'other', 'rest'].includes(kind) && /\boven\b/i.test(text.slice(lo, t.at)) && !/\b(?:from|out of) (?:the )?oven|\b(?:let|leave|allow|set aside)\b.*\b(?:rest|cool|stand|sit)\b/i.test(text.slice(lo, t.at))) kind = 'oven';
      if (['hob', 'cook'].includes(kind) && W.some((x) => x.kind === 'oven' && x.at >= t.end && x.at < nextAt && /oven/i.test(x.w)) && !/\b(?:then|and|before|transfer|place|put|return)\b/i.test(text.slice(t.end, W.find((x) => x.kind === 'oven' && x.at >= t.end).at))) kind = 'oven'; // "cook for 20 minutes in the oven"
      if (['hob', 'cook', 'oven'].includes(kind) && w && w.at < t.at && /^(?:par-?)?(?:cook|boil|simmer)/i.test(w.w) && /\b(?:boiling|simmering) (?:salted )?water\b|\bsaucepan\b/i.test(text.slice(w.at, t.at))) kind = 'hob'; // "when the fish goes in the oven, cook the potatoes in boiling water for 15 minutes"
      if (!kind) { kind = place ?? 'prep'; why.push('the recipe doesn’t say how here: check'); }
      else if (kind === 'cook') { if (place) { kind = place; if (place === 'oven') why.push('taken to be in the oven'); } else if ((hs.some((h) => Math.abs(h.at - t.at) < 60) || temp !== null) && !/\b(?:pan|pot|skillet|wok|heat|water|saucepan)\b/i.test(str)) { kind = 'oven'; if (!hs.length) why.push('taken to be in the oven: check'); } else { kind = 'hob'; } }
      else if (kind === 'hob' && place === 'oven' && /^simmer|^boil|^bubbl|^thicken|^brown|^melt|^soften/i.test(w.w) && !/\b(?:pan|pot|skillet|stove|hob|saucepan|frying)\b/i.test(str)) { kind = 'oven'; why.push('taken to be in the oven still: check'); }
      if (kind === 'prep' && place === 'hob' && /^(?:stir|toss|shake|whisk)/i.test(w.w)) kind = 'hob';
      if (kind === 'oven' && par && w && w.kind === 'hob') { kind = 'hob'; why.length = 0; }
      const word = kind;
      const gadget = str.match(/\b(?:slow cooker|crock-?pot|instant pot|pressure cooker|air[ -]?fryer|rice cooker|bread (?:machine|maker))/i);
      if (gadget) { kind = 'other'; why.length = 0; why.push(`in the ${gadget[0].toLowerCase()}`); }
      const st = { kind, min: t.min, text: quote, mark: mark(t), at: t.at, why, use: true, word, w: w ? w.w : '' };
      if (t.max) st.max = t.max;
      if (kind === 'hob' && /\b(?:to (?:the|a) (?:\w+ )?(?:boil|simmer)|boiling point)\b/i.test(text.slice(prevEnd, t.at))) why.push('the time it takes to come to the boil isn\u2019t counted: add it');
      if (kind === 'micro') { st.kind = 'other'; why.push('in the microwave'); }
      if (kind === 'grill') { st.kind = 'oven'; why.push('under the grill (broiler): the oven can’t do anything else meanwhile; set a temperature'); st.temp = null; }
      if (kind === 'rest' && !cooked) st.kind = 'other';
      if (kind === 'oven') {
        const inS = hs.filter((h) => h.at < t.at).pop();
        const next = hs.find((h) => h.at >= t.end && h.at < nextAt);
        if (next && next.at - t.end <= 40 && !/\b(?:then|reduce|lower|turn|increase|raise|until)\b/i.test(text.slice(t.end, next.at))) { temp = next.temp; tempWhy = next.why; } else if (inS) { temp = inS.temp; tempWhy = inS.why; } else { temp = tempBefore !== temp && i === 0 ? tempBefore : temp; if (i === 0) tempWhy = whyBefore; }
        st.temp = temp; why.push(...tempWhy);
        if (temp === null) why.push('the recipe gives no temperature');
        place = 'oven'; moved = true;
      }
      if (st.kind === 'hob') { st.hands = HANDS.test(w ? w.w : '') || (/\b(?:stirr?(?:ing)? (?:constantly|continuously|actively|all the time)|constantly|stirring actively)\b/i.test(str)); if (/^(?:hob|grill)$/.test(word) && !/\boven\b/i.test(str)) place = 'hob'; }
      if (st.kind === 'prep') st.hands = true;
      if (/^[^.,;]{0,12}\b(?:(?:on|per|for) each side|per side|each side|on both sides|a side|each way)\b/i.test(post) || /\beach side (?:for )?(?:about )?$/i.test(close)) { st.min *= 2; if (st.max) st.max *= 2; why.push('each side: counted twice'); }
      if (/^\s*(?:\/|per|a|for (?:each|every)|an?)\s*(?:\d+\s*)?(?:kg|kilo\w*|lb|pound|g\b|500)/i.test(post) || /\bper (?:kg|lb|pound|kilo)/i.test(post.slice(0, 30))) { st.min = null; delete st.max; why.push('depends on the weight: work out the time'); if (/\b(?:calculat\w+|allow(?:ing)?)\b/i.test(str)) { st.use = false; if (hs.length || temp !== null) { st.kind = 'oven'; st.temp = temp; } } }
      if (st.kind === 'hob' && st.min !== null && st.min <= 10 && /\bstirring\b(?! (?:occasionally|often|now and|once|halfway|from time|frequently|every))/i.test(str)) st.hands = true;
      if (st.kind === 'other' && /\b(?:in|inside)\b.*\boven\b|\boven\b.*\b(?:in it|inside)\b/i.test(str) && /\b(?:leave|cool|turn(?:ed)? off)/i.test(str)) why.push('this seems to happen in the switched-off oven: nothing else can use it meanwhile');
      if (st.kind === 'hob' && st.min >= 180) why.push('long: can it be done ahead?');
      if (st.kind === 'other' && st.min >= 180) { st.use = false; why.push('long and needs nothing: probably done ahead'); }
      if (optional) { st.use = false; why.push('only in some cases, or another way of doing it'); } else if (par) { st.use = false; why.push('happens alongside another step: add it as a dish of its own if it needs the hob, the oven or you'); }
      if (st.kind === 'oven' || st.kind === 'hob') cooked = true;
      out.push(st);
    }
    // cooking without a time: "bake until golden", "then reduce the heat to 180C until done"
    const lastT = ts.length ? ts[ts.length - 1].end : s.from;
    const lastH = hs.filter((h) => h.at >= lastT).pop();
    const bakes = W.filter((w) => w.kind === 'oven' && w.at >= lastT && !/oven/i.test(w.w)).pop();
    const untimed = !isPre || /\b(?:bake|roast)\b/i.test(str.slice(Math.max(0, (lastH ? lastH.end : lastT) - s.from)));
    if (untimed && (!ts.length || lastH) && (bakes || (lastH && place === 'oven')) && /\buntil\b/i.test(text.slice(Math.max(lastT, 0), s.to)) && !/\b(?:as above|while .* (?:roast|bak))/i.test(str)) {
      const t = lastH ?? null;
      if (t) { temp = t.temp; tempWhy = t.why; }
      out.push({ kind: 'oven', min: null, temp, text: quote, at: lastT, why: ['the recipe gives no time here', ...tempWhy], use: !optional && !par, word: 'oven', w: 'bake' });
      if (par && !optional) out[out.length - 1].why.push('happens alongside another step');
      place = 'oven'; cooked = true;
    } else if (hs.length) { const h = hs[hs.length - 1]; if (!/\b(?:keep\w* warm|serve)\b/i.test(str)) { temp = h.temp; tempWhy = h.why; } }
    // where the food is after this sentence
    if (/\b(?:from|out of) (?:the )?oven\b/i.test(str) && !/\b(?:return|back)\b/i.test(str)) place = null;
    else if (!isPre && /\b(?:place|put|set|return|transfer|slide|pop|move|bung|cook|leave|insert|into)\b[^.]*\b(?:in|into|to|back in)\b (?:the |a |an )?(?:[\w-]+ ){0,3}oven\b(?![ -]?(?:proof|safe|dish))/i.test(str)) place = 'oven';
    else if (!moved && !ts.length && W.some((w) => w.kind === 'hob')) place = 'hob';
    else if (!ts.length && /\b(?:saucepan|frying pan|skillet|wok|stockpot|large pot|on the (?:hob|stove)|over (?:a )?(?:low|medium|high|moderate|gentle)[\w -]*heat)\b/i.test(str)) place = 'hob';
  }
  return Object.assign(out, { skipped }); // skipped: times taken to belong to another step ("every 20 minutes")
}

// Steps short and alike enough to be one for the planner: hob steps that follow each other and both need the cook, or don't.
export function merge(list) {
  const out = [];
  for (const s of list) {
    const l = out[out.length - 1];
    if (l && l.use && s.use && s.kind === 'hob' && l.kind === 'hob' && !!l.hands === !!s.hands && l.min !== null && s.min !== null) {
      const max = (l.max ?? l.min) + (s.max ?? s.min);
      l.min += s.min; if (max > l.min) l.max = max; else delete l.max;
      l.why = [...new Set([...l.why, ...s.why])]; l.parts.push({ text: s.text, mark: s.mark });
    } else out.push({ ...s, why: [...s.why], parts: [{ text: s.text, mark: s.mark }] });
  }
  return out;
}
