// UI for the dinner planner. State is a "menu" (see src/example.js); the planner runs in worker.js.
import { EXAMPLE, toProblem } from './src/example.js';
import { clean } from './src/menu.js';
import { makeCook } from './cook.js';
import { makePaste } from './paste.js';
import { offline } from './offline.js';
import { makeScene, art } from './scene.js';
import { planAt, shelfRows, longestBreak, dishType, clockText } from './src/kitchen.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (x) => JSON.parse(JSON.stringify(x));
const STORE = 'oven-plan-menu-v1';

// ---------------------------------------------------------------------------------------------------------------
// State

function fromHash() {
  const m = location.hash.match(/^#m=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  try {
    const b = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    return clean(JSON.parse(decodeURIComponent(escape(b))));
  } catch { return null; }
}
function toHash(menu) {
  const b = btoa(unescape(encodeURIComponent(JSON.stringify(strip(menu)))));
  return '#m=' + b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function strip(menu) { const m = clone(menu); delete m.source; return m; }
const canon = (m) => JSON.stringify(strip(clean(m) ?? m)); // clean() also puts the fields in a fixed order
const same = (a, b) => canon(a) === canon(b);
const raw = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const read = (key) => { try { return clean(JSON.parse(raw(key))); } catch { return null; } };

// A menu opened from a link is only looked at until it's changed or cooked from. Then it becomes this browser's menu, and
// the one that was here is set aside (OTHERS, newest first) with a way back to it.
const OTHERS = 'oven-plan-others-v1';
let linked = fromHash(); // set while the menu shown is one from a link, not yet taken over
let menu = linked ?? read(STORE) ?? clone(EXAMPLE);
let lastRaw = raw(STORE);
const others = () => { try { const a = JSON.parse(localStorage.getItem(OTHERS)); return Array.isArray(a) ? a.map(clean).filter(Boolean) : []; } catch { return []; } };
const setOthers = (a) => { try { if (a.length) localStorage.setItem(OTHERS, JSON.stringify(a)); else localStorage.removeItem(OTHERS); } catch { /* private mode */ } };
function setAside(m) {
  if (!m || !m.dishes.length || same(m, EXAMPLE)) return;
  setOthers([m, ...others().filter((x) => !same(x, m))].slice(0, 6));
}
function save() {
  if (linked) { const own = read(STORE); if (own && !same(own, linked) && !same(own, menu)) setAside(own); linked = null; }
  if (location.hash) history.replaceState(null, '', location.href.split('#')[0]); // the address would bring back the menu as it was
  try { lastRaw = JSON.stringify(menu); localStorage.setItem(STORE, lastRaw); } catch { /* private mode */ }
  renderOthers();
}
const listNames = (m) => { const n = m.dishes.map((d) => d.name); return n.length > 3 ? `${n.slice(0, 3).join(', ')} and ${n.length - 3} more` : n.join(', '); };
function renderOthers() {
  const own = linked ? read(STORE) : null;
  const back = own && own.dishes.length && !same(own, linked) ? own : others()[0];
  const el = $('#others');
  el.hidden = !(linked || back);
  const name = back ? esc(listNames(back)) : '', go = '<button type="button" class="link" id="ownback">Switch to it</button>';
  el.innerHTML = linked
    ? `This menu came from a link. ${back ? `Yours is still here: ${name}. ${go}` : ''}`
    : back ? `Another menu is kept in this browser: ${name}. ${go} · <button type="button" class="link" id="ownforget">Delete it</button>` : '';
}
function switchMenu() {
  if (live.active()) return; // the dinner being cooked is the current menu
  const own = linked ? read(STORE) : null;
  if (own && own.dishes.length && !same(own, linked)) { linked = null; menu = own; } // the link's menu was only looked at: nothing to keep
  else {
    const [next, ...rest] = others(); if (!next) return;
    setOthers(rest.filter((x) => !same(x, menu)).concat(!linked && menu.dishes.length && !same(menu, EXAMPLE) ? [menu] : [])); // the one left goes to the end of the queue
    linked = null; menu = next;
  }
  openDishes.clear(); renderSettings(); renderDishes(); changed(0);
  ($('#ownback') || $('#dishes summary') || $('#adddish')).focus();
}

// ---------------------------------------------------------------------------------------------------------------
// Units and clock

const F = () => menu.unit === 'F';
const showT = (c) => (F() ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c)}°C`);
const toInputT = (c) => (F() ? Math.round(c * 9 / 5 + 32) : Math.round(c));
const fromInputT = (v) => (F() ? (v - 32) * 5 / 9 : v);
const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
let lastP = null;
const HALF = (() => { try { return !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch { return false; } })(); // am/pm or 24 hours
document.documentElement.classList.toggle('h12', HALF);
function clock(slot) {
  return clockText(toMin(menu.serve) + (slot - lastP.S + (lastP.shift ?? 0)) * 5, HALF);
}
const dur = (min) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ' ' + (min % 60) + ' min' : ''}` : `${min} min`);

// ---------------------------------------------------------------------------------------------------------------
// Settings

function renderSettings() {
  $('#serve').value = menu.serve;
  $('#from').value = menu.from;
  $('#unit').value = menu.unit;
  $('#shelves').value = menu.ovens[0].shelves;
  $('#second').checked = menu.ovens.length > 1;
  $('#shelves2wrap').hidden = menu.ovens.length < 2;
  if (menu.ovens[1]) $('#shelves2').value = menu.ovens[1].shelves;
  $('#rings').value = menu.rings;
  $('#cooks').value = menu.cooks;
}
function bindSettings() {
  const on = (id, f) => $(id).addEventListener('change', () => { f($(id)); changed(); });
  on('#serve', (e) => { if (e.value) menu.serve = e.value; });
  on('#from', (e) => { if (e.value) menu.from = e.value; });
  on('#unit', (e) => { menu.unit = e.value; renderDishes(); });
  on('#shelves', (e) => { menu.ovens[0].shelves = clampInt(e.value, 1, 6, 3); });
  on('#second', (e) => {
    if (e.checked && menu.ovens.length < 2) menu.ovens.push({ name: 'Second oven', shelves: 1 });
    if (!e.checked) { menu.ovens = menu.ovens.slice(0, 1); menu.dishes.forEach((d) => { delete d.oven; }); }
    menu.ovens[0].name = menu.ovens.length > 1 ? 'Main oven' : 'Oven';
    renderSettings(); renderDishes();
  });
  on('#shelves2', (e) => { if (menu.ovens[1]) menu.ovens[1].shelves = clampInt(e.value, 1, 6, 1); });
  on('#rings', (e) => { menu.rings = clampInt(e.value, 0, 8, 4); });
  on('#cooks', (e) => { menu.cooks = clampInt(e.value, 1, 6, 1); });
}
function clampInt(v, lo, hi, def) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; }

// ---------------------------------------------------------------------------------------------------------------
// Dish editor

const KINDS = [
  ['oven', 'In the oven'], ['hob', 'On the hob'], ['prep', 'Hands-on (prep, carve)'],
  ['rest', 'Resting'], ['other', 'Waiting (nothing needed)'],
];
const HOLDS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const WAITS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const LATER = [0, 15, 30, 45, 60, 90, 120];
const opts = (vals, cur, fmt) => vals.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(fmt(v))}</option>`).join('');
const withCur = (vals, cur) => (vals.includes(cur) ? vals : [...vals, cur].sort((a, b) => a - b));

function stepHTML(s, k, last) {
  const kind = s.kind ?? 'other';
  const id = (x) => `${x}-${Math.random().toString(36).slice(2, 8)}`;
  const tId = id('t'), mId = id('m'), xId = id('x');
  const rare = s.max || s.wait || openRare.has(s);
  return `<li class="step st-${kind}" data-k="${k}">
    <div class="srow">
      <select class="f-kind" aria-label="Where">${KINDS.map(([v, l]) => `<option value="${v}"${v === kind ? ' selected' : ''}>${l}</option>`).join('')}</select>
      ${kind === 'oven' ? `<span class="fld"><label for="${tId}">at</label><input id="${tId}" class="f-temp" type="number" min="50" max="550" step="5" inputmode="numeric" value="${toInputT(Array.isArray(s.temp) ? s.temp[0] : s.temp ?? 180)}"><span class="unit">°${F() ? 'F' : 'C'}</span></span>` : ''}
      <span class="fld"><label for="${mId}">for</label><input id="${mId}" class="f-min" type="number" min="5" max="900" step="5" inputmode="numeric" value="${esc(s.min)}"><span class="unit">min</span></span>
      ${kind === 'oven' ? `<span class="fld">on <select class="f-shelves" aria-label="Shelves it takes">${[1, 2, 3].map((n) => `<option value="${n}"${(s.shelves ?? 1) === n ? ' selected' : ''}>${n} ${n > 1 ? 'shelves' : 'shelf'}</option>`).join('')}</select></span>` : ''}
      ${kind === 'hob' ? `<label class="chk"><input class="f-hands" type="checkbox"${s.hands ? ' checked' : ''}> needs you</label>` : ''}
      <button class="icon f-del" type="button" aria-label="Remove this step" title="Remove this step">×</button>
    </div>
    <div class="srow sub">
      <input class="f-label" type="text" maxlength="80" value="${esc(s.label ?? '')}" placeholder="add a note, e.g. foil off" aria-label="Note for this step">
      <details class="rare"${rare ? ' open' : ''}><summary>${last ? 'Can it take longer?' : 'Longer, or a pause after?'}</summary>
        <div class="srow"><span class="fld"><label for="${xId}">It can take up to</label><input id="${xId}" class="f-max" type="number" min="5" max="900" step="5" inputmode="numeric" value="${esc(s.max ?? '')}" title="Optional: if this step can take longer (a turkey can rest 30 to 90 minutes), the longest it can take"><span class="unit">min</span></span>
        ${last ? '' : `<label class="fld">Pause before the next step <select class="f-wait">${opts(withCur(WAITS, s.wait ?? 0), s.wait ?? 0, (v) => (v ? `up to ${v} min` : 'none'))}</select></label>`}</div>
      </details>
    </div>
  </li>`;
}

const openRare = new WeakSet(); // steps whose rarer settings were unfolded
const openDishes = new Set();
function summaryHTML(d) {
  const steps = d.steps.map((s) => {
    const m = s.max ? `${dur(s.min)}–${dur(s.max)}` : dur(s.min), k = KIND_CLASS[s.kind] ? s.kind : 'other';
    const what = { oven: `oven ${showT(Array.isArray(s.temp) ? s.temp[0] : s.temp)} ${m}`, hob: `hob ${m}`, prep: `you ${m}`, rest: `rest ${m}` }[k] ?? `wait ${m}`;
    return `<span class="chip c-${k}">${esc(what)}</span>`;
  }).join('<span class="sr-only">, then </span>');
  const more = [];
  if (d.readyBy) more.push(`made ahead, ready by ${clockText(toMin(d.readyBy), HALF)}`);
  else { if (d.hold) more.push(`keeps warm ${d.hold} min`); if (d.serveAt) more.push(`served +${d.serveAt} min`); }
  if (menu.ovens.length > 1 && (d.oven === 0 || d.oven === 1) && d.steps.some((s) => s.kind === 'oven')) more.push(d.oven ? 'second oven' : 'main oven');
  if (d.top) more.push('matters most');
  if (d.off) more.push('left out');
  return steps + (more.length ? ` <span class="chipmore">${esc(more.join(' · '))}</span>` : '');
}
function dishHTML(d, i) {
  const later = d.serveAt ?? 0;
  return `<details class="dish${d.off ? ' off' : ''}" data-i="${i}"${openDishes.has(i) ? ' open' : ''}>
    <summary><span class="pic">${art(dishType(d.name), 'bare')}</span><span class="dn">${esc(d.name)}</span> <span class="ds note">${summaryHTML(d)}</span><span class="edit note" aria-hidden="true">edit</span></summary>
    <div class="dhead">
      <label class="fld grow">Name <input class="f-name" type="text" maxlength="60" value="${esc(d.name)}"></label>
      <button class="icon f-ddel" type="button" aria-label="Remove ${esc(d.name)}" title="Remove this dish">×</button>
    </div>
    <ol class="steps">${d.steps.map((s, k) => stepHTML(s, k, k === d.steps.length - 1)).join('')}</ol>
    <button class="link f-add" type="button">+ add a step</button>
    <div class="dopts">
      <label class="fld">Served <select class="f-later">${opts(withCur(LATER, later), d.readyBy ? -1 : later, (v) => (v ? `${v} min after the main course` : 'with the main course'))}<option value="-1"${d.readyBy ? ' selected' : ''}>made ahead, ready by…</option></select></label>
      ${d.readyBy ? `<label class="fld">ready by <input class="f-readyby" type="time" step="300" value="${esc(d.readyBy)}"></label>`
        : `<label class="fld">Once done, it can be kept warm <select class="f-hold">${opts(withCur(HOLDS, d.hold ?? 0), d.hold ?? 0, (v) => (v ? `up to ${v} min` : 'no, serve at once'))}</select></label>`}
      ${menu.ovens.length > 1 && d.steps.some((s) => s.kind === 'oven') ? `<label class="fld">Oven <select class="f-oven">${[[-1, 'either'], [0, 'main oven only'], [1, 'second oven only']].map(([v, l]) => `<option value="${v}"${(d.oven ?? -1) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      <label class="chk"><input class="f-exact" type="checkbox"${d.exact ? ' checked' : ''}> exact temperature (baking)</label>
      <label class="chk"><input class="f-top" type="checkbox"${d.top ? ' checked' : ''}> matters most (other dishes give way first)</label>
      <label class="chk"><input class="f-off" type="checkbox"${d.off ? ' checked' : ''}> leave out</label>
    </div>
  </details>`;
}
function refreshSummary(dEl, d) {
  dEl.querySelector('summary .dn').textContent = d.name;
  dEl.querySelector('summary .ds').innerHTML = summaryHTML(d);
  const pic = dEl.querySelector('.pic'), t = dishType(d.name);
  if (!pic.firstChild.classList.contains(`a-${t}`)) pic.innerHTML = art(t, 'bare');
}

function renderDishes() {
  $('#dishes').innerHTML = menu.dishes.map(dishHTML).join('') || '<p class="note">No dishes yet.</p>';
  const src = menu.source;
  $('#example1').hidden = !src;
  $('#source').innerHTML = src ? `This example is <a href="${esc(src.url)}">olive magazine's Christmas timeline</a> (5 kg turkey, lunch at 3pm), typed in step by step. Change anything; it replans as you type.` : '';
}

function bindDishes() {
  const root = $('#dishes');
  const where = (el) => {
    const dEl = el.closest('.dish'); if (!dEl || el.closest('.dish > summary')) return {};
    const d = menu.dishes[+dEl.dataset.i];
    const sEl = el.closest('.step');
    return { d, dEl, s: sEl ? d.steps[+sEl.dataset.k] : null, k: sEl ? +sEl.dataset.k : -1 };
  };
  const onField = (e) => {
    const el = e.target; const { d, s, dEl } = where(el); if (!d) return;
    const c = el.classList;
    let rerender = false;
    if (c.contains('f-name')) { d.name = el.value || 'Dish'; }
    else if (c.contains('f-hold')) d.hold = +el.value;
    else if (c.contains('f-later')) {
      const v = +el.value;
      if (v < 0) { d.serveAt = 0; if (!d.readyBy) { const m = (toMin(menu.serve) - 120 + 1440) % 1440; d.readyBy = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; } }
      else { d.serveAt = v; delete d.readyBy; }
      rerender = true;
    }
    else if (c.contains('f-readyby')) { if (el.value) d.readyBy = el.value; else return; }
    else if (c.contains('f-exact')) d.exact = el.checked;
    else if (c.contains('f-top')) d.top = el.checked;
    else if (c.contains('f-oven')) { const v = +el.value; if (v < 0) delete d.oven; else d.oven = v; }
    else if (c.contains('f-off')) { d.off = el.checked; dEl.classList.toggle('off', d.off); }
    else if (s) {
      if (c.contains('f-kind')) {
        s.kind = el.value;
        if (s.kind === 'oven' && s.temp == null) { s.temp = 180; s.shelves = 1; }
        if (s.kind === 'prep') s.hands = true; else if (s.kind !== 'hob') delete s.hands;
        if (!d.steps.some((x) => x.kind === 'oven')) delete d.oven;
        rerender = true;
      } else if (c.contains('f-min')) { const v = Number(el.value); if (v > 0) s.min = Math.min(900, v); else return; }
      else if (c.contains('f-max')) { const v = Number(el.value); if (el.value === '' || !(v > 0)) delete s.max; else s.max = Math.min(900, v); }
      else if (c.contains('f-temp')) { const v = Number(el.value); if (v > 0) s.temp = fromInputT(v); else return; }
      else if (c.contains('f-shelves')) s.shelves = +el.value;
      else if (c.contains('f-hands')) s.hands = el.checked;
      else if (c.contains('f-label')) s.label = el.value;
      else if (c.contains('f-wait')) s.wait = +el.value;
      delete s.guess;
    } else return;
    if (rerender) renderDishes(); else refreshSummary(dEl, d);
    changed(e.type === 'input' ? 500 : 150);
  };
  root.addEventListener('input', (e) => { if (e.target.matches('input[type=text], input[type=number]')) onField(e); });
  root.addEventListener('change', (e) => { if (!e.target.matches('input[type=text]')) onField(e); });
  root.addEventListener('toggle', (e) => {
    const el = e.target;
    if (el.matches('details.rare')) { const { s } = where(el); if (s) { if (el.open) openRare.add(s); else openRare.delete(s); } return; }
    if (!el.matches('details.dish')) return;
    if (el.open) openDishes.add(+el.dataset.i); else openDishes.delete(+el.dataset.i);
  }, true);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const { d, k } = where(b); if (!d) return;
    const i = menu.dishes.indexOf(d);
    if (b.classList.contains('f-ddel')) { menu.dishes.splice(i, 1); const o = [...openDishes].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)); openDishes.clear(); o.forEach((x) => openDishes.add(x)); }
    else if (b.classList.contains('f-del')) { d.steps.splice(k, 1); if (!d.steps.length) menu.dishes.splice(i, 1); else if (!d.steps.some((x) => x.kind === 'oven')) delete d.oven; }
    else if (b.classList.contains('f-add')) d.steps.push({ kind: 'oven', min: 30, temp: 180, shelves: 1 });
    else return;
    renderDishes(); changed(0);
    if (b.classList.contains('f-add')) $(`.dish[data-i="${i}"] .step:last-child .f-kind`)?.focus();
    else {
      // Keep keyboard focus near where it was: the step that moved up (or the one before), else the next dish, else "Add a dish".
      const card = menu.dishes.includes(d) ? $(`.dish[data-i="${i}"]`) : null;
      const steps = card ? card.querySelectorAll('.step .f-del') : [];
      const next = card ? steps[Math.min(k, steps.length - 1)] : $(`.dish[data-i="${Math.min(i, menu.dishes.length - 1)}"] summary`);
      (next || $('#adddish')).focus();
    }
  });
  $('#adddish').addEventListener('click', () => {
    menu.dishes.push({ name: 'New dish', hold: 10, steps: [{ kind: 'oven', min: 30, temp: 180, shelves: 1 }] });
    openDishes.add(menu.dishes.length - 1);
    delete menu.source; renderDishes(); changed(0);
    const inp = $('#dishes .dish:last-child .f-name'); inp.focus(); inp.select();
  });
  $('#example').addEventListener('click', () => { if (!linked) setAside(menu); menu = clone(EXAMPLE); openDishes.clear(); renderSettings(); renderDishes(); changed(0); });
  $('#own').addEventListener('click', () => { $('#empty').click(); $('#h-dishes').scrollIntoView({ block: 'start' }); $('#adddish').focus({ preventScroll: true }); });
  $('#empty').addEventListener('click', () => {
    if (!menu.source && menu.dishes.length && !confirm('Remove every dish and start an empty menu?' + (!linked && raw(STORE) === lastRaw && lastRaw !== null && menu.dishes.length && !same(menu, EXAMPLE) ? ' This one is kept in this browser, and you can switch back to it.' : ''))) return;
    if (!linked) setAside(clone(menu));
    menu.dishes = []; openDishes.clear(); delete menu.source; renderDishes(); changed(0);
  });
  $('#share').addEventListener('click', async () => {
    const url = location.href.split('#')[0] + toHash(menu);
    history.replaceState(null, '', url);
    let ok = false; try { await navigator.clipboard.writeText(url); ok = true; } catch { /* no clipboard */ }
    $('#sharemsg').textContent = ok ? 'Link copied. It holds your whole menu.' : 'The address bar now holds your whole menu: bookmark or copy it.';
  });
  $('#print').addEventListener('click', () => window.print());
}

// ---------------------------------------------------------------------------------------------------------------
// Planning

let worker = null, jobId = 0, timer = 0, watchdog = 0;
function startWorker() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onReply;
}
function changed(delay = 150) {
  if (menu.source && !same(menu, EXAMPLE)) delete menu.source;
  save();
  clearTimeout(timer);
  timer = setTimeout(run, delay);
}
let snapshot = null;
function run() {
  const id = ++jobId;
  snapshot = clone(menu);
  $('#status').textContent = 'Planning…';
  $('.plan').classList.add('stale');
  clearTimeout(watchdog);
  watchdog = setTimeout(() => { // far past its time limit: the menu is too much for it
    if (live.active()) return;
    worker.terminate(); startWorker();
    $('#status').textContent = ''; $('.plan').classList.remove('stale'); $('#cook').disabled = true; lastR = null;
    noPlan();
    say('No plan.'); $('#verdict').innerHTML = '<p class="bad">This menu has too many long steps with long pauses for the planner. Shorten the pauses, or take something out.</p>';
  }, 30000);
  worker.postMessage({ id, problem: toProblem(snapshot), nodeLimit: 60000, timeMs: 8000 });
}
function onReply(e) {
  if (live.message(e.data)) return;
  if (e.data.id !== jobId) return;
  clearTimeout(watchdog);
  const r = e.data.result;
  $('#status').textContent = '';
  $('.plan').classList.remove('stale');
  if (r.error) { say('Something went wrong.'); $('#verdict').innerHTML = `<p class="bad">Something went wrong: ${esc(r.error)}</p>`; return; }
  render(r, snapshot);
}
startWorker();

// ---------------------------------------------------------------------------------------------------------------
// Output

function ovenName(o) { return lastP.ovens.length > 1 ? (o === 0 ? 'the main oven' : 'the second oven') : 'the oven'; }

function compromises(r, snap) {
  const out = [];
  r.dishes.forEach((d, i) => {
    const o = r.chosen[i], m = snap.dishes[d.index];
    const N = `<strong>${esc(d.name)}</strong>`;
    if (o.dropped) { out.push(`${N}: no room. ${whyText(r.why && r.why[i])}Make it ahead and reheat it, cook it in another appliance, or change something on the menu.`); return; }
    const parts = [];
    if (o.h > d.hold) {
      const afterRest = d.steps[d.steps.length - 1].kind === 'rest' ? ', after its rest' : '';
      parts.push(`is done ${dur(o.h * 5)} before it's served${afterRest} (you allowed ${d.hold ? dur(d.hold * 5) : 'no wait'}); keep it covered and warm`);
    }
    const offs = [];
    d.steps.forEach((s, k) => {
      if (s.kind !== 'oven') return;
      const st = o.steps[k];
      for (const run of r.sched[st.oven]) {
        if (!(run.from < st.to && run.to > st.from)) continue;
        if (run.temp < s.temp[0] - 0.5 || run.temp > s.temp[1] + 0.5) {
          const recipe = s.temp[0] === s.temp[1] ? showT(s.temp[0]) : `${showT(s.temp[0])}–${showT(s.temp[1])}`;
          const over = Math.min(run.to, st.to) - Math.max(run.from, st.from), len = st.to - st.from;
          const part = over >= len ? '' : ` for ${run.from <= st.from ? 'the first' : run.to >= st.to ? 'the last' : ''} ${dur(over * 5)} of its ${dur(len * 5)}`.replace('for  ', 'for ');
          const txt = `${showT(run.temp)} instead of ${recipe}${part}`;
          if (!offs.includes(txt)) offs.push(txt);
        }
      }
    });
    if (r.lateAhead) { // a dinner under way
      for (let k = Math.max(1, d.started); k < o.steps.length; k++) {
        const gap = o.steps[k].from - o.steps[k - 1].to;
        if (gap > d.steps[k - 1].wait) parts.push(`waits ${dur(gap * 5)} between ${stepName(d.steps[k - 1])} and ${stepName(d.steps[k])} (your recipe says ${d.steps[k - 1].wait ? `at most ${dur(d.steps[k - 1].wait * 5)}` : 'straight on'})`);
      }
      if (m.readyBy && (r.lateAhead.includes(d.index) || o.d > d.serve)) parts.push(`${d.started === o.steps.length && o.d <= (r.P.now ?? 0) ? 'was' : 'is'} done at ${clock(o.d)}, later than you wanted it ready (${clockText(toMin(m.readyBy), HALF)})`);
    }
    if (offs.length) parts.push(`cooks at ${offs.join(', then ')}${m && m.exact ? '' : '; most roasting copes with that, but tick “exact temperature” if this dish can’t'}`);
    if (parts.length) out.push(`${N} ${parts.join('; it also ')}.${m && m.top ? ' (It’s marked “matters most”, so the planner already gave it more weight than the others.)' : ''}`);
  });
  return out;
}

function stepName(s) { return s.label ? `“${esc(s.label)}”` : { oven: 'the oven', hob: 'the hob', prep: 'the hands-on step', rest: 'resting', other: 'waiting' }[s.kind]; }

function whyText(w) {
  if (!w) return '';
  const at = w.t !== undefined ? clock(w.t) : '';
  const them = w.users && w.users.length ? w.users.map(esc).join(', ') : 'other dishes';
  if (w.kind === 'shelves') return `To be ready on time it needs space in ${ovenName(w.oven)} from ${at}, but it's full then (${them}). `;
  if (w.kind === 'temp') return `To be ready on time it needs ${ovenName(w.oven)} at ${showT(w.need)} from ${at} (counting the heating up), but ${them} need it at another temperature then. `;
  if (w.kind === 'hob' && w.t === undefined) return 'It needs more hob rings than you have. ';
  if (w.kind === 'preheat') return 'There isn’t enough time between “kitchen free from” and serving to heat the oven (15 min) and cook it. ';
  if (w.kind === 'hob') return `To be ready on time it needs a hob ring from ${at}, but they're all taken (${them}). `;
  if (w.kind === 'hands') return `To be ready on time it needs you from ${at}, but you're busy with ${them}. `;
  if (w.kind === 'shelves-total') return `It needs more shelves than ${lastP.ovens.length > 1 ? 'any oven it may use' : 'your oven'} has. `;
  if (w.kind === 'start') return 'It takes longer than the time between “kitchen free from” and serving. ';
  return '';
}

function events(r) {
  const ev = [];
  const add = (t, order, text, cls = '', x = {}) => ev.push({ t, order, text, cls, key: `n:${cls || 'keep'}:${t}:${text}`, ...x });
  r.sched.forEach((runs, o) => runs.forEach((run, k) => {
    const prev = runs[k - 1], next = runs[k + 1];
    const SHORT = 3; // gaps of 15 minutes or less: keep the oven on
    const before = run.fresh ? run.was : !prev || run.from - prev.to > SHORT ? 0 : prev.temp;
    const verb = !before ? `Turn ${ovenName(o)} on to` : run.temp > before ? `Turn ${ovenName(o)} up to` : run.temp < before ? `Turn ${ovenName(o)} down to` : '';
    if (verb && !run.on) add(run.from, 1, `${verb} <strong>${showT(run.temp)}</strong>`, 'temp', { key: `t:${o}:${run.from}:${run.temp}`, oven: o, temp: run.temp });
    if (!next || next.from - run.to > SHORT) add(run.to, 0.5, `Turn ${ovenName(o)} off`, 'temp', { key: `t:${o}:${run.to}:0`, oven: o, temp: 0 });
  }));
  r.dishes.forEach((d, i) => {
    const o = r.chosen[i]; if (o.dropped) return;
    const N = esc(d.name);
    d.steps.forEach((s, k) => {
      const st = o.steps[k], prevS = d.steps[k - 1], nextS = d.steps[k + 1];
      const L = s.label ? `: ${esc(s.label)}` : '';
      const len = (st.to - st.from) * 5;
      const S = { key: `s:${d.index}:${k}`, dish: d.index, step: k }, E = { key: `e:${d.index}:${k}`, dish: d.index, step: k, end: true };
      if (s.kind === 'oven') {
        const cont = prevS && prevS.kind === 'oven' && o.steps[k - 1].oven === st.oven && o.steps[k - 1].to === st.from;
        if (!cont) add(st.from, 2, `<strong>${N}</strong> into ${ovenName(st.oven)}${L} <span class="note">(${s.shelves > 1 ? `${s.shelves} shelves, ` : ''}${dur(len)})</span>`, '', S);
        else if (s.label) add(st.from, 2, `<strong>${N}</strong>${L} <span class="note">(${dur(len)} more)</span>`, '', S);
        const contNext = nextS && nextS.kind === 'oven' && o.steps[k + 1].oven === st.oven && o.steps[k + 1].from === st.to;
        if (!contNext) add(st.to, 0, `<strong>${N}</strong> out of ${ovenName(st.oven)}`, '', E);
      } else if (s.kind === 'hob') {
        add(st.from, 2, `<strong>${N}</strong> on the hob${L} <span class="note">(${dur(len)}${s.hands ? ', stay with it' : ''})</span>`, '', S);
      } else if (s.kind === 'prep') {
        add(st.from, 3, `<strong>${N}</strong>${L || ': prepare'} <span class="note">(${dur(len)}, hands-on)</span>`, '', S);
      } else if (s.kind === 'rest') {
        add(st.from, 3, `<strong>${N}</strong>${L || ': rest'} <span class="note">(${dur(len)})</span>`, '', S);
      } else {
        add(st.from, 3, `<strong>${N}</strong>${L || ': wait'} <span class="note">(${dur(len)})</span>`, '', S);
      }
    });
    if (o.d < d.serve) add(o.d, 4, d.serve < lastP.S ? `<strong>${N}</strong>: done; it keeps until it's served` : `<strong>${N}</strong>: done, keep warm <span class="note">(${dur((d.serve - o.d) * 5)} until it's served)</span>`);
  });
  const serves = new Set(r.dishes.filter((d, i) => !r.chosen[i].dropped).map((d) => d.serve));
  for (const t of serves) {
    const names = esc(r.dishes.filter((d, i) => d.serve === t && !r.chosen[i].dropped).map((d) => d.name).join(', '));
    if (t === lastP.S) add(t, 5, '<strong>Serve</strong>', 'serve');
    else if (t > lastP.S) add(t, 5, `<strong>Serve</strong> ${names}`, 'serve');
    else if (names) add(t, 5, `<strong>Ready:</strong> ${names} <span class="note">(made ahead)</span>`, 'serve');
  }
  ev.sort((a, b) => a.t - b.t || a.order - b.order);
  return ev;
}

const noPlan = () => { $('#chart').innerHTML = ''; $('#steplist').innerHTML = ''; idle(); };
let lastR = null, lastSaid = '';
function say(t) { if (t !== lastSaid) { lastSaid = t; $('#announce').textContent = t; } }
function render(r, snap) {
  lastP = r.P;
  lastR = null;
  $('#cook').disabled = true;
  if (!r.dishes.length) { say(''); $('#verdict').innerHTML = '<p>Add a dish to get a plan.</p>'; noPlan(); return; }
  if (!r.chosen) { say('No plan found.'); $('#verdict').innerHTML = '<p class="bad">No plan found. Check that the kitchen opens early enough for the longest dish.</p>'; noPlan(); return; }
  const comp = compromises(r, snap);
  const firstOn = Math.min(...r.sched.flat().map((x) => x.from), Infinity);
  const changes = r.sched.reduce((a, runs) => a + Math.max(0, runs.length - 1), 0);
  const allStart = Math.min(...r.chosen.flatMap((o) => o.steps.map((s) => s.from)), firstOn);
  const head = comp.length
    ? `<p class="verdict warn">It doesn’t all fit: this plan makes ${comp.length === 1 ? 'one compromise' : comp.length + ' compromises'}.</p>`
    : '<p class="verdict good">Everything fits, as written.</p>';
  say(`Plan updated: ${comp.length ? (comp.length === 1 ? 'needs one compromise' : `needs ${comp.length} compromises`) : 'everything fits'}${Number.isFinite(allStart) ? `, start at ${clock(allStart)}` : ''}.`);
  const facts = Number.isFinite(allStart) ? [`Start at <strong>${clock(allStart)}</strong>`] : [];
  if (Number.isFinite(firstOn)) facts.push(`oven on at <strong>${clock(firstOn)}</strong>`, changes ? `${changes} temperature change${changes > 1 ? 's' : ''}` : 'one temperature all day');
  $('#verdict').innerHTML = `<div class="vh">${head}${facts.length ? `<p class="facts">${facts.join(' · ')}</p>` : ''}${
    r.proven ? '' : `<p class="note">There were too many possible plans to check them all, so this is the best one I found${comp.length ? '; a slightly gentler set of compromises may exist' : ''}. The same menu always gives the same plan.</p>`}${
    comp.length && !snap.dishes.some((d) => d.top) ? '<p class="note">Care more about one dish than the others? Open it and tick “matters most”.</p>' : ''}</div>${
    comp.length ? `<ul class="comp">${comp.map((c) => `<li>${c}</li>`).join('')}</ul>` : ''}`;
  renderChart(r);
  const ev = events(r);
  const rest = longestBreak(r, ev.map((e) => e.t), lastP.S);
  if (rest) $('#verdict .facts')?.insertAdjacentHTML('beforeend', ` · longest break for you: <strong>${clock(rest.from)}–${clock(rest.to)}</strong>`);
  setDay(r, ev);
  let html = '', lastT = null;
  for (const e of ev) {
    if (e.t !== lastT) { if (lastT !== null) html += '</ul></li>'; html += `<li class="ev${e.cls === 'serve' ? ' serve' : ''}" data-t="${e.t}"><button type="button" class="jump" aria-label="${clock(e.t)}: show the kitchen then">${clock(e.t)}</button><ul>`; lastT = e.t; }
    html += `<li class="${e.cls}"><label><input type="checkbox"> <span>${e.text}</span></label></li>`;
  }
  if (lastT !== null) html += '</ul></li>';
  const dropped = r.dishes.filter((d, i) => r.chosen[i].dropped).map((d) => esc(d.name));
  if (dropped.length) html = `<li class="ev dropped"><time>–</time><ul><li><label><input type="checkbox"> <span><strong>Not in this plan:</strong> ${dropped.join(', ')}. Make ahead, or use another appliance.</span></label></li></ul></li>` + html;
  $('#steplist').innerHTML = html;
  lastR = r;
  $('#cook').disabled = false;
}

const KIND_CLASS = { oven: 'k-oven', hob: 'k-hob', prep: 'k-prep', rest: 'k-rest', other: 'k-other' };
function renderChart(r) {
  const starts = [...r.sched.flat().map((x) => x.from), ...r.chosen.flatMap((o) => o.steps.map((s) => s.from))];
  if (!starts.length) { $('#chart').innerHTML = ''; return; }
  const t0 = Math.max(0, Math.min(...starts) - 3);
  const t1 = Math.max(...r.dishes.map((d) => d.serve)) + 1;
  const span = t1 - t0;
  const x = (t) => `${((t - t0) / span) * 100}%`;
  const w = (a, b) => `${((b - a) / span) * 100}%`;
  let ticks = '';
  const serveMin = toMin(menu.serve) + (lastP.shift ?? 0) * 5;
  const m0 = serveMin + (t0 - lastP.S) * 5, m1 = serveMin + (t1 - lastP.S) * 5;
  for (let m = Math.ceil(m0 / 30) * 30; m <= m1; m += 30) {
    const t = lastP.S + (m - serveMin) / 5, mm = ((m % 1440) + 1440) % 1440;
    ticks += `<span class="tick${mm % 60 ? ' half' : ''}" style="left:${x(t)}">${mm % 60 ? '' : HALF ? clockText(mm, true).replace(':00', '') : `${Math.floor(mm / 60)}:00`}</span>`;
  }
  let rows = '';
  r.sched.forEach((runs, o) => {
    rows += `<div class="crow temprow"><div class="cname">${lastP.ovens.length > 1 ? (o ? 'Second oven' : 'Main oven') : 'Oven'}</div><div class="ctrack">${runs.map((run) => `<span class="bar k-temp" style="left:${x(run.from)};width:${w(run.from, run.to)}" title="${showT(run.temp)} from ${clock(run.from)} to ${clock(run.to)}">${showT(run.temp)}</span>`).join('')}</div></div>`;
  });
  r.dishes.forEach((d, i) => {
    const o = r.chosen[i];
    let bars = '';
    if (!o.dropped) {
      o.steps.forEach((st, k) => {
        const s = d.steps[k];
        const tip = `${d.name}: ${KINDS.find((kk) => kk[0] === s.kind)[1].toLowerCase()}${s.label ? ' (' + s.label + ')' : ''}, ${clock(st.from)}–${clock(st.to)}`;
        bars += `<span class="bar ${KIND_CLASS[s.kind]}${s.hands ? ' hands' : ''}" style="left:${x(st.from)};width:${w(st.from, st.to)}" title="${esc(tip)}"></span>`;
      });
      if (o.d < d.serve) bars += `<span class="bar k-hold" style="left:${x(o.d)};width:${w(o.d, d.serve)}" title="${esc(d.name)}: ready, kept warm"></span>`;
    }
    rows += `<div class="crow${o.dropped ? ' dropped' : ''}"><div class="cname">${esc(d.name)}</div><div class="ctrack">${bars}${o.dropped ? '<span class="droptext">doesn\'t fit</span>' : ''}</div></div>`;
  });
  const serveLines = [...new Set(r.dishes.map((d) => d.serve))].map((t) => `<span class="serveline" style="left:${x(t)}"></span>`).join('');
  if (r.nowAt !== undefined && r.nowAt >= t0 && r.nowAt <= t1) rows += `<div class="crow overlay"><div class="cname"></div><div class="ctrack"><span class="nowline" style="left:${x(r.nowAt)}"></span></div></div>`;
  range = { t0, t1 };
  $('#chart').innerHTML = `<div class="chartin"><div class="crow axis"><div class="cname"></div><div class="ctrack">${ticks}</div></div>${rows}<div class="crow overlay"><div class="cname"></div><div class="ctrack">${serveLines}<span class="playline"></span></div></div></div>`;
  placeHead();
  fitTempLabels();
}

// A short oven run can be too narrow for "220°C": show "220", or nothing (the tooltip and step list still say it).
function fitTempLabels() {
  for (const el of document.querySelectorAll('#chart .k-temp')) {
    const full = el.dataset.t || (el.dataset.t = el.textContent);
    el.textContent = full;
    if (el.scrollWidth > el.clientWidth) el.textContent = full.replace(/°.*/, '');
    if (el.scrollWidth > el.clientWidth) el.textContent = '';
  }
}
addEventListener('resize', fitTempLabels);
addEventListener('beforeprint', fitTempLabels);
addEventListener('afterprint', fitTempLabels);

// ---------------------------------------------------------------------------------------------------------------

// The kitchen at a moment of the day: the slider, the chart's line, the list's times and the drawing all show the same one.
const scene = makeScene({ $, esc, showT, pick: pickDish });
let range = { t0: 0, t1: 1 }, day = null, at = null, playing = 0;
const minuteOf = (t) => ((toMin(menu.serve) + (t - lastP.S + (lastP.shift ?? 0)) * 5) % 1440 + 1440) % 1440;
function pickDish(i) {
  if (live.active()) return;
  const el = $(`#dishes .dish[data-i="${i}"]`); if (!el) return;
  el.open = true; el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  el.querySelector('summary').focus({ preventScroll: true });
}
// nothing planned (yet): the dishes wait on the worktop, the oven is off
function idle() {
  stopPlaying(); day = null; at = null; $('#scrub').hidden = $('#caption').hidden = true;
  if (!lastP) lastP = { S: 0, ovens: menu.ovens };
  scene.show(menu, { dishes: menu.dishes.map((d, index) => ({ index, name: d.name, zone: d.off ? 'out' : 'todo', brown: 0 })), ovens: menu.ovens.map(() => 0) }, toMin(menu.serve));
}
function setDay(r, ev) {
  const { t0, t1 } = range, last = day && at !== null ? minuteOf(at) : null;
  stopPlaying();
  const rows = [];
  let was = r.sched.map(() => new Map());
  for (let t = t0; t <= t1; t++) {
    const s = planAt(r, t);
    const got = r.sched.map((_, o) => shelfRows(s.dishes.filter((d) => d.zone === `oven${o}`).map((d) => ({ index: d.index, shelves: d.shelves })), lastP.ovens[o].shelves, was[o]));
    was = got.map((g) => g.at); rows.push(got);
  }
  day = { r, ev, rows, t0, t1 };
  $('#scrub').hidden = $('#caption').hidden = false;
  Object.assign($('#at'), { min: t0, max: t1 });
  // open on the fullest oven, unless a time had been chosen and is still in the plan
  let t = null;
  if (last !== null) for (let x = t0; x <= t1; x++) if (minuteOf(x) === last) t = x;
  if (t === null) { let most = -1; for (let x = t0; x <= t1; x++) { const n = planAt(r, x).dishes.filter((d) => d.zone.startsWith('oven') || d.zone === 'hob').length; if (n > most) { most = n; t = x; } } }
  showAt(t);
}
function showAt(t) {
  if (!day || live.active()) return;
  at = Math.max(day.t0, Math.min(day.t1, Math.round(t)));
  const now = day.ev.filter((e) => e.t === at), next = day.ev.find((e) => e.t > at);
  const lines = (a) => a.map((e) => `<li class="${e.cls}">${e.text}</li>`).join('');
  const nextAll = next ? day.ev.filter((e) => e.t === next.t) : [];
  $('#caption').innerHTML = `<strong class="clk">${clock(at)}</strong>${now.length ? `<ul>${lines(now)}</ul>` : next ? `<div><span class="nx">Next, at ${clock(next.t)}</span><ul>${lines(nextAll)}</ul></div>` : '<div><span class="nx">That’s everything.</span></div>'}`;
  $('#when').textContent = clock(at);
  const s = $('#at'); s.value = at;
  s.setAttribute('aria-valuetext', `${clock(at)}: ${$('#caption').querySelector('ul')?.innerText.trim().replace(/\n+/g, '; ') ?? ''}`.trim());
  placeHead();
  const cur = [...document.querySelectorAll('#steplist .ev[data-t]')].filter((x) => +x.dataset.t <= at).pop();
  document.querySelectorAll('#steplist .ev').forEach((x) => x.classList.toggle('here', x === cur));
  scene.show(snapshot, planAt(day.r, at), minuteOf(at), { rows: day.rows[at - day.t0] });
}
function placeHead() {
  const el = $('#chart .playline'); if (!el) return;
  el.hidden = at === null || !day || live.active();
  el.style.left = `${((at - range.t0) / (range.t1 - range.t0)) * 100}%`;
}
function stopPlaying() { clearInterval(playing); playing = 0; $('#play').textContent = 'Play the day'; }
$('#play').addEventListener('click', () => {
  if (playing) { stopPlaying(); return; }
  if (!day) return;
  if (at >= day.t1) showAt(day.t0);
  $('#play').textContent = 'Pause';
  // something happens: stay a moment. Nothing does: go on quickly.
  const times = new Set(day.ev.map((e) => e.t));
  let wait = 0;
  playing = setInterval(() => {
    if (!day) { stopPlaying(); return; }
    if (wait > 0) { wait--; return; }
    if (at >= day.t1) { stopPlaying(); return; }
    showAt(at + 1); wait = times.has(at) ? 9 : 0;
  }, 110);
});
$('#at').addEventListener('input', (e) => { stopPlaying(); showAt(+e.target.value); });
$('#steplist').addEventListener('click', (e) => { const b = e.target.closest('.jump'); if (b && !live.active()) { stopPlaying(); showAt(+b.closest('.ev').dataset.t); } });
{ // the chart can be dragged too
  const el = $('#chart');
  const to = (e) => { const k = el.querySelector('.overlay .ctrack')?.getBoundingClientRect(); if (k && k.width) { stopPlaying(); showAt(range.t0 + ((e.clientX - k.left) / k.width) * (range.t1 - range.t0)); } };
  el.addEventListener('pointerdown', (e) => { if (!day || live.active() || e.button) return; if (e.pointerType === 'mouse') { el.setPointerCapture(e.pointerId); e.preventDefault(); } to(e); });
  el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture?.(e.pointerId)) to(e); });
}

const live = makeCook({
  scene, half: HALF, idle: () => { stopPlaying(); at = null; day = null; },
  $, esc, dur, toMin, clone, showT,
  post: (m) => worker.postMessage(m),
  // what the page shows while a dinner is under way: names, clock and temperatures come from its own menu and plan
  use: (ses, plan) => { menu = ses.menu; lastP = { ...(plan ?? ses.plan).P, shift: (plan ? plan.atShift : ses.shift) }; },
  clock, events, compromises, renderChart, ovenName,
  current: () => (lastR ? { menu: clone(menu), plan: lastR, problem: toProblem(menu) } : null),
  stopped: (m) => { menu = m; save(); renderSettings(); renderDishes(); run(); },
  taken: () => save(), // cooking from a menu makes it this browser's menu
});
$('#others').addEventListener('click', (e) => {
  if (e.target.id === 'ownback') switchMenu();
  else if (e.target.id === 'ownforget') { const o = others(); if (o.length && confirm(`Delete the other menu (${listNames(o[0])})?`)) { setOthers(o.slice(1)); renderOthers(); ($('#ownback') || $('#serve')).focus(); } }
});
// The same page open twice: show what the other one saved, so that neither undoes the other's changes.
function sync() {
  if (live.sync() || linked || raw(STORE) === lastRaw) { if (!linked) renderOthers(); return; }
  lastRaw = raw(STORE);
  const m = read(STORE); if (!m || live.active()) return;
  menu = m; renderSettings(); renderDishes(); renderOthers(); run();
}
addEventListener('storage', sync);
addEventListener('pageshow', (e) => { if (e.persisted) sync(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
addEventListener('hashchange', () => { if (fromHash() && !live.active()) location.reload(); }); // a link pasted into the open page
renderOthers();
renderSettings(); bindSettings(); renderDishes(); bindDishes(); if (!live.resume()) run();
makePaste({
  $, esc, dur, kinds: KINDS, unit: () => menu.unit, toInputT, fromInputT,
  add: (d) => {
    menu.dishes.push(d); delete menu.source;
    openDishes.add(menu.dishes.length - 1); renderDishes(); changed(0);
    const el = $('#dishes .dish:last-child'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.querySelector('summary').focus({ preventScroll: true });
  },
});
offline($('#offline'));
