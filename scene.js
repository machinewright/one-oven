// The kitchen drawing: every dish is a button that moves between the worktop, hob, oven and table.
// What's where comes from src/kitchen.js; this file only draws it.
import { shelfRows, dishType } from './src/kitchen.js';

// Drawings stand on y = 64 of a 120 x 72 box. `food` is drawn bare on a board, or in the tin when it's in the oven.
const c = (x, y, r, cls = 'f') => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`;
const e = (x, y, rx, ry, cls = 'f', rot = 0) => `<ellipse class="${cls}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}/>`;
const p = (d, cls = 'f') => `<path class="${cls}" d="${d}"/>`;
const FOOD = {
  bird: p('M26 60C16 38 34 14 62 14C84 14 97 30 98 44C98 54 92 60 84 60Z') + e(84, 42, 21, 12, 'f2', -28) + p('M98 30L108 19', 'bone') + c(109, 16, 5, 'bonef') + c(104, 14, 4, 'bonef') + p('M36 44C42 30 56 27 66 33', 'ln'),
  joint: e(60, 41, 40, 21) + e(91, 41, 11, 18, 'f2') + p('M38 22L35 60M52 20L51 62M66 20L67 62M79 24L81 59', 'ln'),
  potatoes: e(30, 48, 15, 12) + e(88, 49, 16, 11) + e(60, 50, 17, 12) + e(46, 34, 14, 11, 'f2', -14) + e(75, 34, 15, 11, 'f2', 12) + e(60, 25, 10, 7),
  roots: p('M20 46L92 26L99 40Z') + p('M18 58L88 42L92 58Z', 'f2') + p('M30 34L98 48L94 60Z') + p('M96 31L112 22M95 39L113 37', 'leaf'),
  greens: c(34, 48, 13) + c(60, 50, 13, 'f2') + c(86, 48, 13) + c(47, 31, 12, 'f2') + c(73, 31, 12) + p('M27 46Q34 38 41 46M66 29Q73 21 80 29M79 46Q86 38 93 46', 'ln'),
  sausages: [[38, 52, 0], [82, 52, 0], [60, 36, 0]].map(([x, y]) => `<rect class="f" x="${x - 22}" y="${y - 10}" width="44" height="19" rx="9.5"/><path class="band" d="M${x - 9} ${y - 10}l-5 19M${x + 1} ${y - 10}l-5 19M${x + 11} ${y - 10}l-5 19"/>`).join(''),
  balls: c(32, 47, 14) + c(62, 48, 14, 'f2') + c(91, 48, 13) + c(47, 28, 12, 'f2') + c(76, 29, 12),
  muffin: [30, 60, 90].map((x) => p(`M${x - 13} 62L${x - 15} 40Q${x - 17} 24 ${x} 25Q${x + 17} 24 ${x + 15} 40L${x + 13} 62Z`) + e(x, 33, 10, 5, 'f2')).join(''),
  pie: p('M22 42Q60 4 98 42Z') + p('M48 33l5 8M60 28v10M72 33l-5 8', 'ln') + p('M14 41H106L97 62H23Z', 'dishf') + p('M18 46H102', 'dishl'),
  bread: p('M18 60C8 36 30 20 60 20S112 36 102 60Z') + p('M42 27L34 40M60 24L52 37M78 25L70 38', 'ln'),
  fish: p('M12 44Q44 10 86 40L108 24V62L86 48Q44 72 12 44Z') + c(30, 40, 3, 'ln') + p('M48 32Q56 43 48 54', 'ln'),
  sauce: p('M32 26H82Q80 62 57 62Q34 62 32 26Z', 'dishf') + p('M82 30Q104 28 100 42Q96 52 78 50', 'handle') + e(57, 27, 25, 6) + p('M33 26L20 18', 'handle'),
  bowl: e(60, 38, 38, 13) + p('M20 37H100Q96 63 60 63Q24 63 20 37Z', 'dishf') + p('M24 44H96', 'dishl'),
};
const STEAM = '<g class="steam"><path d="M44 12q-6-6 0-12M60 10q-6-6 0-12M76 12q-6-6 0-12"/></g>';
const PAN = '<path class="metal" d="M26 34H94V56Q94 64 86 64H34Q26 64 26 56Z"/><path class="metalln" d="M94 40H118"/><ellipse class="f" cx="60" cy="35" rx="32" ry="6"/>';
export const art = (type, how) => `<svg viewBox="0 -8 120 80" aria-hidden="true" class="art a-${type}">${how === 'pan' ? PAN + STEAM
  : how === 'tin' && type !== 'pie' && type !== 'sauce' && type !== 'bowl' ? `<g transform="translate(0 -5)">${FOOD[type]}</g><path class="metal" d="M6 54H114L109 66H11Z"/>` : FOOD[type]}</svg>`;

const DIAL = `<svg class="dial" viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="27" class="dialrim"/>${[...Array(11)].map((_, i) => { const a = (-135 + i * 27) * Math.PI / 180; return `<line x1="${30 + 21 * Math.sin(a)}" y1="${30 - 21 * Math.cos(a)}" x2="${30 + 25 * Math.sin(a)}" y2="${30 - 25 * Math.cos(a)}"/>`; }).join('')}<circle cx="30" cy="30" r="16" class="dialknob"/><path class="dialhand" d="M28 30V15h4v15Z"/></svg>`;

export function makeScene({ $, esc, showT, pick }) {
  const root = $('#stage');
  const items = new Map(); // dish index -> its button
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let before = [], built = '';

  function build(menu) {
    const want = JSON.stringify([menu.ovens.map((o) => o.shelves), menu.rings]);
    if (built === want) return;
    built = want; before = menu.ovens.map(() => new Map());
    items.forEach((el) => el.remove());
    const two = menu.ovens.length > 1;
    const ovenHTML = (o) => `<div class="ovenbox" data-oven="${o}"><div class="panel">${DIAL}<span class="temp"><b></b><small></small></span></div>
      <div class="door"><span class="bar" aria-hidden="true"></span><div class="window"><div class="racks" aria-hidden="true"></div><div class="zone z-oven" data-zone="oven${o}"></div></div></div></div>`;
    const zone = (z, title) => `<section class="spot s-${z}" aria-label="${title}"><h3>${title}</h3><div class="zone" data-zone="${z}"></div></section>`;
    root.classList.toggle('two', two);
    const caption = $('#caption');
    root.innerHTML = `${zone('todo', 'Still to do')}
      <div class="wallclock" aria-hidden="true"><svg viewBox="0 0 120 120"><circle class="face" cx="60" cy="60" r="55"/>${[...Array(12)].map((_, i) => `<line class="mark" x1="60" y1="12" x2="60" y2="${i % 3 ? 17 : 22}" transform="rotate(${i * 30} 60 60)"/>`).join('')}<path class="hh" d="M60 64V32"/><path class="mh" d="M60 66V17"/><circle class="pin" cx="60" cy="60" r="4"/></svg></div>
      ${zone('ready', 'Ready')}${zone('hands', 'In your hands')}
      <section class="hob" aria-label="On the hob"><div class="rings" aria-hidden="true">${'<i></i>'.repeat(menu.rings)}</div><div class="zone z-hob" data-zone="hob" style="--rings:${Math.max(1, menu.rings)}"></div></section>
      ${zone('rest', 'Resting or waiting')}
      <div class="cab cabl" aria-hidden="true"><i></i><i></i></div>
      ${ovenHTML(0)}
      ${two ? ovenHTML(1) : '<div class="cab cabr" aria-hidden="true"><i></i><i></i></div>'}`;
    root.append(caption);
    items.clear();
  }

  function item(d) {
    let el = items.get(d.index);
    if (!el) {
      el = document.createElement('button'); el.type = 'button'; el.className = 'item'; el.dataset.i = d.index;
      el.addEventListener('click', () => pick(d.index));
      items.set(d.index, el);
    }
    const type = dishType(d.name), how = d.zone.startsWith('oven') ? 'tin' : d.zone === 'hob' ? 'pan' : 'bare';
    const want = `${type}|${how}|${d.name}`;
    if (el.dataset.want !== want) { el.dataset.want = want; el.innerHTML = `${art(type, how)}<span class="nm">${esc(d.name)}</span>`; }
    return el;
  }

  // state: what planAt / liveAt return. clockMin: minutes of the day, for the wall clock.
  function show(menu, state, clockMin, { rows, fixed = false } = {}) {
    build(menu);
    root.classList.toggle('ticked', fixed);
    const focused = document.activeElement;
    const was = new Map();
    const move = !calm.matches && root.offsetWidth > 0;
    if (move) items.forEach((el, k) => { if (el.isConnected) was.set(k, el.getBoundingClientRect()); });
    const seen = new Set();
    state.dishes.forEach((d) => {
      const el = item(d); seen.add(d.index);
      const zone = d.zone === 'out' ? 'todo' : d.zone, z = root.querySelector(`[data-zone="${zone}"]`) ?? root.querySelector('[data-zone="rest"]');
      if (el.parentElement !== z) z.append(el);
      el.disabled = fixed; el.title = fixed ? '' : `${d.name}: open it to edit`;
      el.classList.toggle('out', d.zone === 'out'); el.classList.toggle('busy', !!d.hands);
      el.style.setProperty('--b', d.brown.toFixed(3));
      el.style.gridColumn = d.zone === 'hob' && d.rings > 1 ? `span ${Math.min(d.rings, Math.max(1, menu.rings))}` : '';
      el.style.gridRow = '';
    });
    const n = state.dishes.length;
    root.style.setProperty('--wide', Math.min(3, Math.max(1, Math.ceil(n / 6)))); root.style.setProperty('--narrow', Math.min(4, Math.max(1, Math.ceil(n / 3))));
    root.classList.toggle('many', n > 18);
    items.forEach((el, k) => { if (!seen.has(k)) { el.remove(); items.delete(k); } });
    menu.ovens.forEach((o, n) => {
      const inside = state.dishes.filter((d) => d.zone === `oven${n}`).map((d) => ({ index: d.index, shelves: d.shelves }));
      const got = rows ? rows[n] : shelfRows(inside, o.shelves, before[n]);
      before[n] = got.at;
      const box = root.querySelector(`[data-oven="${n}"]`), temp = state.ovens[n] ?? 0;
      box.style.setProperty('--rows', got.rows);
      const racks = box.querySelector('.racks'); if (racks.childElementCount !== got.rows) racks.innerHTML = '<i></i>'.repeat(got.rows);
      inside.forEach((d) => { const el = items.get(d.index); el.style.gridRow = `${(got.at.get(d.index) ?? 0) + 1} / span ${d.shelves}`; });
      box.style.setProperty('--heat', Math.max(0, Math.min(1, (temp - 60) / 180)));
      box.style.setProperty('--turn', `${-135 + Math.min(270, temp * 270 / 280)}deg`);
      box.classList.toggle('on', temp > 0);
      box.querySelector('.temp b').textContent = temp ? showT(temp) : 'Off';
      box.querySelector('.temp small').textContent = `${menu.ovens.length > 1 ? (n ? 'second oven' : 'main oven') : ''}${temp && !inside.length ? `${menu.ovens.length > 1 ? ', ' : ''}on, empty` : ''}`;
    });
    root.querySelectorAll('.spot').forEach((s) => {
      const here = s.querySelectorAll('.item');
      s.style.setProperty('--in', Math.min(6, Math.max(1, here.length)));
      here.forEach((el) => el.classList.toggle('crowd', here.length > 3));
    });
    root.querySelector('.rings').style.setProperty('--used', state.dishes.filter((d) => d.zone === 'hob').length);
    [...root.querySelectorAll('.rings i')].forEach((i, n) => i.classList.toggle('lit', n < state.dishes.filter((d) => d.zone === 'hob').reduce((a, d) => a + d.rings, 0)));
    root.querySelector('.hh').style.transform = `rotate(${clockMin / 2}deg)`;
    root.querySelector('.mh').style.transform = `rotate(${clockMin * 6}deg)`;
    if (move) items.forEach((el, k) => {
      const a = was.get(k); if (!a) return;
      const b = el.getBoundingClientRect(), dx = a.left + a.width / 2 - b.left - b.width / 2, dy = a.top + a.height / 2 - b.top - b.height / 2;
      if (Math.abs(dx) + Math.abs(dy) < 3) return;
      el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: `translate(${dx / 2}px,${dy / 2 - Math.min(40, Math.abs(dx) / 5)}px)`, offset: .5 }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.3,.7,.3,1)' });
    });
    if (focused && focused !== document.activeElement && root.contains(focused)) focused.focus({ preventScroll: true });
  }
  const mark = (i) => items.forEach((el, k) => el.classList.toggle('picked', k === i));
  return { show, mark, rowsFor: shelfRows };
}
