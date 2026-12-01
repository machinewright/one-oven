// Cooking along: the page on the day. Shows what's due, records what really happened, and replans the rest on request.
// The planning itself is in src/live.js (run in worker.js); this file only shows it.
import { SLOT } from './src/plan.js';
import { progress, setting } from './src/live.js';
import { liveAt, clockText } from './src/kitchen.js';

const STORE = 'oven-cook-v1';
const MS = SLOT * 60000;
const GRACE = 5; // minutes off that still count as on time

export function makeCook(app) {
  const { $, esc, dur, toMin, clone } = app;
  let ses = null, offer = null, waiting = null, asking = null, msg = '', jobId = 0, dueSeen = new Set(), lastHTML = '', wake = null, audio = null, timer = 0, undo = null;
  const box = $('#live');

  // ---- clock
  const realNow = () => Date.now() + (ses ? ses.offset : 0);
  const nowSlot = () => Math.floor((realNow() - ses.base) / MS);
  const hhmm = (ms, half = app.half) => { const d = new Date(ms); return clockText(d.getHours() * 60 + d.getMinutes(), half); };
  const lateMin = (e) => (realNow() - ses.base - e.t * MS) / 60000;
  const snap = () => clone({ ticks: ses.ticks, longer: ses.longer, temps: ses.temps, stale: !!ses.stale });
  const inMin = (slot) => Math.round((ses.base + slot * MS - realNow()) / 60000);
  let lastRaw = null;
  const stored = () => { try { return localStorage.getItem(STORE); } catch { return null; } };
  const save = () => { try { const s = JSON.stringify(ses); localStorage.setItem(STORE, s); lastRaw = s; } catch { /* private mode: it still works until the page is closed */ } };

  // ---- starting and stopping
  function offerStart() {
    if (sync()) return; // already cooking in another tab
    const c = app.current(); if (!c) return;
    const sb = $('#cookstart');
    const serve = new Date(); serve.setHours(0, toMin(c.menu.serve), 0, 0);
    if (serve.getTime() < Date.now()) serve.setDate(serve.getDate() + 1);
    const base = serve.getTime() - c.plan.P.S * MS;
    const first = Math.min(...c.plan.sched.flat().map((x) => x.from), ...c.plan.chosen.flatMap((o) => o.steps.map((s) => s.from)));
    const firstMs = base + first * MS, wait = Math.round((firstMs - Date.now()) / 60000);
    const begin = (offset) => { sb.hidden = true; start(c, base, offset); };
    if (wait <= 60) { begin(0); return; }
    sb.hidden = false;
    sb.innerHTML = `<p>This plan starts at <strong>${hhmm(firstMs)}</strong>, ${dur(wait)} from now.</p>
      <div class="buttons"><button type="button" class="primary" data-a="practise">Try it out with a practice clock</button><button type="button" data-a="wait">Start now and wait for ${hhmm(firstMs)}</button></div>`;
    sb.onclick = (e) => { const a = e.target.dataset.a; if (a === 'practise') begin(firstMs - Date.now()); else if (a === 'wait') begin(0); };
    sb.querySelector('button').focus();
  }
  function start(c, base, offset) {
    const menu = c.menu;
    ses = { v: 1, menu, menu0: clone(menu), before: c.problem.startBefore, base, offset, practice: offset !== 0, shift: 0, plan: c.plan, ticks: {}, longer: {}, temps: [], planAt: 0, sound: false };
    offer = waiting = asking = null; msg = ''; dueSeen = new Set(events().filter(isDue).map((e) => e.key));
    app.taken();
    save(); enter();
    $('#h-live').focus();
  }
  function enter() {
    app.use(ses);
    app.idle();
    document.body.classList.add('cooking');
    box.hidden = false; lastHTML = '';
    draw(); clearInterval(timer); timer = setInterval(tickClock, 5000);
    keepAwake();
  }
  function stop() {
    const m = ses.menu0; ses = null; offer = waiting = asking = null; jobId++;
    try { localStorage.removeItem(STORE); } catch { /* nothing stored */ }
    lastRaw = null;
    clearInterval(timer); if (wake) { wake.release().catch(() => {}); wake = null; }
    document.body.classList.remove('cooking'); box.hidden = true; box.innerHTML = '';
    document.title = TITLE;
    app.stopped(m);
    $('#cook').focus();
  }
  const TITLE = document.title;
  async function keepAwake() {
    try { if (navigator.wakeLock && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch { wake = null; }
  }
  document.addEventListener('visibilitychange', () => { if (ses && document.visibilityState === 'visible') { keepAwake(); tickClock(); } });
  function beep() {
    if (!ses.sound || !audio) return;
    for (const dt of [0, 0.25, 0.5]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, audio.currentTime + dt); g.gain.exponentialRampToValueAtTime(0.3, audio.currentTime + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dt + 0.18);
      o.start(audio.currentTime + dt); o.stop(audio.currentTime + dt + 0.2);
    }
  }
  const soundOn = () => { try { if (!audio) { audio = new AudioContext(); audio.onstatechange = () => draw(); } audio.resume().catch(() => {}); } catch { audio = null; } };
  // Browsers only allow sound after a tap, so after a reload (or when a call interrupted it) the next tap turns it back on.
  for (const ev of ['click', 'touchend', 'keydown']) document.addEventListener(ev, () => { if (ses && ses.sound && silent()) soundOn(); }, true);
  const silent = () => !audio || audio.state !== 'running';

  // ---- events of the plan being followed
  function events() { app.use(ses); return app.events(ses.plan); }
  const info = (e) => e.key.startsWith('n:');
  function isDone(e) {
    if (ses.ticks[e.key] !== undefined) return true;
    if (e.temp !== undefined) return e.t < ses.planAt || (e.t === ses.planAt && ses.planAt > 0 && setting(ses, Math.max(0, nowSlot()))[e.oven] === e.temp); // what came before the last replan is history
    if (e.dish === undefined) return false;
    const pr = progress(ses, e.dish, nowSlot());
    if (e.end) return !!(pr[e.step] && pr[e.step].ended);
    return pr.length > e.step;
  }
  const isDue = (e) => !info(e) && e.t <= nowSlot() && !isDone(e);
  // "rest" goes with "out of the oven": one tick for both
  const isEcho = (e, evs) => e.dish !== undefined && !e.end && ['rest', 'other'].includes(ses.menu.dishes[e.dish].steps[e.step].kind)
    && evs.some((x) => x.end && x.dish === e.dish && x.step === e.step - 1 && x.t === e.t && !isDone(x));

  // Record that e happened at `slot`. Earlier steps of the same dish that were never ticked are taken to have gone as planned.
  function record(e, slot, evs) {
    if (e.temp !== undefined) {
      ses.temps.push({ oven: e.oven, slot, temp: e.temp });
      ses.temps.sort((a, b) => a.slot - b.slot);
      ses.ticks[e.key] = slot;
    } else {
      for (const x of evs) {
        if (x === e || x.dish !== e.dish || x.dish === undefined || isDone(x)) continue;
        if (x.step < e.step || (x.step === e.step && e.end && !x.end)) ses.ticks[x.key] = Math.min(x.t, slot);
      }
      const o = ses.plan.chosen[ses.plan.dishes.findIndex((d) => d.index === e.dish)];
      for (let k = 0; k <= e.step; k++) if (k < e.step || e.end) ses.ticks[`s:${e.dish}:${k}`] ??= Math.min(o.steps[k].from, slot); // an oven step that just carries on has no line to tick
      ses.ticks[e.key] = slot;
      if (e.end) { // resting or waiting starts by itself when the dish comes out
        const n = evs.find((x) => x.dish === e.dish && x.step === e.step + 1 && !x.end);
        const s = ses.menu.dishes[e.dish].steps[e.step + 1];
        if (n && n.t === e.t && (s.kind === 'rest' || s.kind === 'other')) ses.ticks[n.key] = slot;
      }
    }
  }
  function tick(key, when) {
    const evs = events(), e = evs.find((x) => x.key === key); if (!e) return;
    const now = nowSlot();
    if (info(e)) { ses.ticks[key] = now; save(); draw(); return; }
    if (now < 0) { msg = 'The kitchen isn’t open yet in this plan.'; draw(); return; }
    if (e.dish !== undefined) {
      const before = evs.find((x) => x.dish === e.dish && x !== e && !isDone(x) && x.t > now && (x.step < e.step || (x.step === e.step && e.end && !x.end)));
      if (before) { msg = `Tick the step before it first: ${strip(before.text)}.`; draw(); return; }
    }
    const off = lateMin(e);
    if (off > GRACE && !when) { asking = key; draw(); box.querySelector('[data-a="asplanned"]')?.focus(); return; }
    undo = snap();
    asking = null;
    let slot = when === 'planned' || Math.abs(off) <= GRACE ? e.t : now;
    if (e.dish !== undefined) for (let k = 0; k <= e.step; k++) { // never before the step before it really began
      const from = ses.ticks[`s:${e.dish}:${k}`]; if (from !== undefined && (k < e.step || e.end)) slot = Math.max(slot, from);
      const to = ses.ticks[`e:${e.dish}:${k}`]; if (to !== undefined && k < e.step) slot = Math.max(slot, to);
    }
    record(e, slot, evs);
    const when2 = slot === e.t ? '' : ` at ${app.clock(slot)}`;
    msg = `Ticked: ${strip(e.text)}${when2}.`;
    save();
    if (slot !== e.t) ask(slot > e.t ? 'late' : 'early'); else draw();
  }
  function untick(key) {
    const e = events().find((x) => x.key === key);
    undo = snap();
    if (e && e.temp !== undefined) { const i = ses.temps.findIndex((x) => x.oven === e.oven && x.temp === e.temp && x.slot === ses.ticks[key]); if (i >= 0) ses.temps.splice(i, 1); }
    delete ses.ticks[key];
    if (e && e.dish !== undefined) for (const k of Object.keys(ses.ticks)) { // what came after it in that dish can't have happened either
      const [t, d, s] = k.split(':'); if (t !== 'n' && t !== 't' && +d === e.dish && (+s > e.step || (+s === e.step && t === 'e'))) delete ses.ticks[k];
    }
    msg = ''; save(); draw();
  }
  const strip = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.trim(); };

  // ---- replanning
  function ask(why, only) {
    const now = Math.max(0, nowSlot());
    waiting = { id: ++jobId + 1e6, why, now };
    if (why !== 'move') { ses.stale = true; save(); }
    offer = null;
    const { plan, ...rest } = ses;
    app.post({ id: waiting.id, live: { ...rest, plan }, now, only });
    draw();
  }
  function message(m) {
    if (m.id > 1e6 && sync()) return true;
    if (!waiting || m.id !== waiting.id) return m.id > 1e6;
    const w = waiting; waiting = null;
    if (m.error) { msg = `Something went wrong while replanning: ${m.error}`; draw(); return true; }
    const list = [];
    for (const c of [m.best, m.all, m.keep]) if (c && !list.some((x) => x.shift === c.shift)) list.push({ ...c, now: w.now, comp: comps(c) });
    list.sort((a, b) => a.shift - b.shift);
    const old = new Set(comps({ plan: ses.plan, shift: ses.shift }));
    const calm = list.length === 1 && list[0].shift === ses.shift && list[0].comp.every((x) => old.has(x));
    if (calm) { adopt(list[0]); msg = `${w.why === 'late' || w.why === 'early' || w.why === 'longer' ? 'Noted. ' : ''}The rest still works: dinner at ${serveText(ses.shift)}.`; save(); draw(); return true; }
    offer = { list, why: w.why, now: w.now };
    draw();
    const h = box.querySelector('#h-offer'); if (h) { h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    return true;
  }
  const serveText = (shift, half) => hhmm(ses.base + (Math.floor(ses.before / SLOT) + shift) * MS, half);
  function comps(c) {
    app.use(ses, { ...c.plan, atShift: c.shift });
    const out = app.compromises({ lateAhead: [], ...c.plan }, ses.menu);
    app.use(ses);
    return out;
  }
  function adopt(c) {
    ses.plan = { ...c.plan }; ses.shift = c.shift; ses.planAt = c.now;
    for (const k of Object.keys(ses.ticks)) if (k[0] === 't' || k[0] === 'n') delete ses.ticks[k]; // the new plan's oven settings are new events
    ses.stale = false;
    offer = null; asking = null; undo = null;
  }

  // ---- drawing
  function running() { // dishes in the middle of something
    const now = nowSlot(), out = [];
    ses.plan.dishes.forEach((d) => {
      const pr = progress(ses, d.index, now), k = pr.length - 1, p = pr[k];
      if (p && !p.ended) out.push({ d, k, p, s: d.steps[k] });
    });
    return out;
  }
  function tickClock() {
    if (!ses || sync()) return;
    const due = events().filter(isDue), fresh = due.filter((e) => !dueSeen.has(e.key));
    fresh.forEach((e) => dueSeen.add(e.key));
    if (fresh.length) { beep(); $('#announce').textContent = `Now: ${fresh.map((e) => strip(e.text)).join('; ')}`; }
    draw();
  }
  const evHTML = (e, cls = '') => {
    const done = isDone(e), now = nowSlot(), at = ses.ticks[e.key];
    const real = done && at !== undefined && at !== e.t && !info(e) ? ` <span class="note">(${app.clock(at)})</span>` : '';
    if (asking === e.key) return `<li class="${e.cls} asking"><span>${e.text}</span><div class="buttons">When? <button type="button" data-a="asplanned" data-k="${esc(e.key)}">At ${app.clock(e.t)}, as planned</button><button type="button" data-a="justnow" data-k="${esc(e.key)}">Just now</button><button type="button" class="link" data-a="cancelask">Not yet</button></div></li>`;
    const fixed = done && at === undefined; // passed by itself, or history
    return `<li class="${e.cls} ${cls}"><label><input type="checkbox" data-k="${esc(e.key)}"${done ? ' checked' : ''}${fixed ? ' disabled' : ''}> <span>${e.text}${real}${cls === 'due' && now - e.t > 0 ? ` <span class="lateby">${dur((now - e.t) * 5)} ago</span>` : ''}</span></label></li>`;
  };
  function draw() {
    if (!ses) return;
    // said through a region that outlives the redraws: the line itself is rebuilt every minute
    if ($('#announcemsg').textContent !== msg) $('#announcemsg').textContent = msg;
    const evs = events(), now = nowSlot(), due = evs.filter((e) => isDue(e) && !isEcho(e, evs)), late = due.filter((e) => lateMin(e) > GRACE);
    const todo = evs.filter((e) => !info(e) && !isDone(e) && e.t > now && !isEcho(e, evs));
    const nextT = todo.length ? todo[0].t : null, next = todo.filter((e) => e.t === nextT);
    const toServe = inMin(ses.plan.P.S);
    const run = running();
    let h = `<div class="clockbar"><h2 id="h-live" tabindex="-1">${ses.practice ? 'Practice clock' : 'Now'} <span class="big">${hhmm(realNow())}</span></h2>
      <p>Dinner at <strong>${serveText(ses.shift)}</strong>${ses.shift ? ` <span class="note">(was ${serveText(0)})</span>` : ''}${toServe > 0 ? `, in ${dur(toServe)}` : ''}</p></div>`;
    if (ses.practice) h += `<div class="buttons practice"><button type="button" data-a="fwd" data-n="5">+5 min</button><button type="button" data-a="fwd" data-n="15">+15 min</button>${nextT !== null ? `<button type="button" data-a="fwdnext">Skip to ${app.clock(nextT)}</button>` : ''}</div>`;
    h += `<p class="livemsg">${esc(msg)}${undo && msg && !waiting ? ' <button type="button" class="link" data-a="undo">Undo</button>' : ''}</p>`;
    if (waiting) h += `<div class="cookbox"><p><strong>Working out the rest of dinner…</strong></p></div>`;
    if (offer) h += offerHTML();
    if (ses.stale && !offer && !waiting) h += '<div class="cookbox"><p><strong>What you told me isn’t in the plan yet.</strong> The times below are the old ones.</p><div class="buttons"><button type="button" class="primary" data-a="behind">Replan the rest from now</button></div></div>';
    const busy = offer || waiting; // until you've chosen, the old plan's steps would only confuse
    if (due.length && !busy) {
      h += `<h3>Do now</h3><ul class="duelist">${due.map((e) => evHTML(e, 'due')).join('')}</ul>`;
      if (late.length) h += `<div class="buttons">${due.length > 1 ? `<button type="button" data-a="allplanned">${late.length === due.length ? 'All of these were done on time' : 'The late ones were done on time'}</button>` : ''}<button type="button" data-a="behind">Not done yet: replan the rest from now</button></div>`;
    }
    if (next.length && !busy) h += `<h3>${due.length ? 'Then' : 'Next'}, at ${app.clock(nextT)} <span class="note">in ${dur(Math.max(1, inMin(nextT)))}</span></h3><ul class="duelist next">${next.map((e) => evHTML(e)).join('')}</ul>`;
    if (!due.length && !next.length) h += '<p><strong>Everything is done.</strong> Enjoy your dinner.</p>';
    if (run.length) h += `<h3>Under way</h3><ul class="running">${run.map(({ d, k, p, s }) => {
      const left = p.due - now;
      const what = s.label ? esc(s.label) : { oven: `in ${app.ovenName(p.oven)}`, hob: 'on the hob', prep: 'hands-on', rest: 'resting', other: 'waiting' }[s.kind];
      return `<li><span><strong>${esc(d.name)}</strong>: ${what}, <span class="note">${left > 0 ? `until ${app.clock(p.due)}` : left === 0 ? 'due now' : `was due at ${app.clock(p.due)}`}</span></span>${offer || waiting ? '' : `<span class="more">needs longer: ${[5, 10, 20].map((n) => `<button type="button" data-a="longer" data-i="${d.index}" data-s="${k}" data-n="${n}" aria-label="${esc(d.name)} needs ${n} more minutes">+${n}</button>`).join('')} min</span>`}</li>`;
    }).join('')}</ul>`;
    if (!offer && !waiting) h += `<div class="buttons tools"><label class="fld">Dinner at another time <input id="newserve" type="time" step="300" value="${pad(serveText(ses.shift, false))}"></label><button type="button" data-a="move">Replan for this time</button></div>`;
    h += `<div class="buttons tools"><label class="chk"><input type="checkbox" data-a="sound"${ses.sound ? ' checked' : ''}> Beep when something is due${ses.sound && silent() ? ' <strong>(tap anywhere to let it sound)</strong>' : ''}</label><button type="button" data-a="stop">Stop cooking along</button></div>`;
    h += `<p class="note">Ticks within five minutes of the plan count as on time. Keep this page open: it can’t alert you once it’s closed, or while the phone is locked. ${ses.practice ? '' : `Your progress is kept if the page reloads${$('#offline').hidden ? ' (it needs a connection for that)' : ', even without a connection'}. `}Times are a plan, not proof that meat is cooked: use a thermometer.</p>`;
    const list = listHTML(evs);
    const all = h + list;
    if (all !== lastHTML) {
      // keep what the cook is in the middle of: focus, and a time being typed
      const f = document.activeElement, fk = box.contains(f) ? { id: f.id, k: f.dataset.k, a: f.dataset.a, n: f.dataset.n, i: f.dataset.i } : null;
      const typed = $('#newserve'), val = typed && document.activeElement === typed ? typed.value : null;
      if (val !== null && !offer && !waiting) { lastHTML = ''; } else {
        box.innerHTML = h; lastHTML = all;
        $('#steplist').innerHTML = list;
        if (fk) { const c = [...box.querySelectorAll('input,button,[tabindex]')].find((x) => (fk.id ? x.id === fk.id : fk.k ? x.dataset.k === fk.k && x.dataset.a === fk.a : fk.a && x.dataset.a === fk.a && x.dataset.n === fk.n && x.dataset.i === fk.i)); (c || box.querySelector('#h-live')).focus({ preventScroll: true }); }
      }
      document.title = due.length ? `(${due.length}) ${hhmm(realNow())} One oven` : `${hhmm(realNow())} One oven`;
    }
    $('#verdict').innerHTML = (() => { const c = comps({ plan: ses.plan, shift: ses.shift }); return c.length ? `<p class="verdict warn">This plan's compromises:</p><ul class="comp">${c.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''; })();
    const clk = new Date(realNow());
    app.scene.show(ses.menu, liveAt(ses, now), clk.getHours() * 60 + clk.getMinutes(), { fixed: true });
    app.renderChart({ ...ses.plan, nowAt: (realNow() - ses.base) / MS });
  }
  const pad = (t) => t.padStart(5, '0');
  function listHTML(evs) {
    let html = '', lastT = null;
    for (const e of evs) {
      if (e.t !== lastT) { if (lastT !== null) html += '</ul></li>'; html += `<li class="ev${e.cls === 'serve' ? ' serve' : ''}"><time>${app.clock(e.t)}</time><ul>`; lastT = e.t; }
      const was = asking; asking = null; html += evHTML(e); asking = was;
    }
    if (lastT !== null) html += '</ul></li>';
    return html;
  }
  function offerHTML() {
    const { list, why } = offer;
    if (!list.length) return `<div class="cookbox"><h3 id="h-offer" tabindex="-1">${why === 'move' ? 'That can’t be done in time' : 'No plan found'}</h3><p>${why === 'move' ? 'Something already under way takes longer than that. Choose a later time.' : 'I tried every serving time up to three hours later. Carry on by judgement: what’s in the oven comes first.'}</p><div class="buttons"><button type="button" data-a="dismiss">Back</button></div></div>`;
    const evs = events(), undone = evs.filter((e) => isDue(e) && !isEcho(e, evs) && lateMin(e) > GRACE).map((e) => e.text.replace(/ <span class="note">.*$/, ''));
    const keepMissing = why !== 'move' && !list.some((c) => c.shift === ses.shift);
    const opts = list.map((c, n) => {
      const same = c.shift === ses.shift;
      const body = c.comp.length ? `<ul class="comp">${c.comp.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<p>Everything else fits, as written.</p>';
      return `<div class="opt"><h4>${same ? `Dinner stays at ${serveText(c.shift)}` : `Dinner at ${serveText(c.shift)}, ${dur(Math.abs(c.shift - ses.shift) * 5)} ${c.shift > ses.shift ? 'later' : 'earlier'}`}</h4>${body}<button type="button" class="primary" data-a="take" data-n="${n}">${same ? `Keep ${serveText(c.shift)}` : `Serve at ${serveText(c.shift)}`}</button></div>`;
    }).join('');
    return `<div class="cookbox offer"><h3 id="h-offer" tabindex="-1">${list.length > 1 ? 'Your choice' : 'The rest of dinner, replanned'}</h3>${undone.length ? `<p class="note">Assumes these haven’t been done yet: ${undone.join('; ')}. If one has, go back and tick it first.</p>` : ''}${keepMissing ? `<p>${serveText(ses.shift)} is out of reach now.</p>` : ''}${opts}<div class="buttons"><button type="button" class="link" data-a="dismiss">Don’t change the plan</button></div></div>`;
  }

  // ---- input
  const missed = () => { // something changed in another tab before this tap: it may no longer mean what it meant
    if (!sync()) return false;
    if (ses) { msg = 'Updated from this page in another tab. Your last tap wasn\u2019t recorded: please do it again.'; lastHTML = ''; draw(); }
    return true;
  };
  const onChange = (e) => {
    const t = e.target;
    if (!ses || !t.matches('input[type=checkbox]') || missed()) return;
    if (t.dataset.a === 'sound') { ses.sound = t.checked; if (t.checked) { soundOn(); beep(); } save(); return; }
    if (!t.dataset.k) return;
    lastHTML = '';
    if (offer || waiting) { msg = 'First choose how to go on (above), then tick.'; draw(); return; }
    if (t.checked) { tick(t.dataset.k); if (asking) box.querySelector('[data-a="asplanned"]')?.scrollIntoView({ block: 'center' }); } else untick(t.dataset.k);
  };
  box.addEventListener('change', onChange);
  $('#steplist').addEventListener('change', onChange);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-a]'); if (!b || !ses || missed()) return;
    const a = b.dataset.a;
    lastHTML = '';
    if (a === 'stop') { if (confirm('Stop cooking along? Your ticks and the replanned times are cleared; the menu stays.')) stop(); }
    else if (a === 'fwd') { ses.offset += +b.dataset.n * 60000; save(); tickClock(); }
    else if (a === 'fwdnext') { const t = events().find((x) => !info(x) && !isDone(x) && x.t > nowSlot()); if (t) { ses.offset += ses.base + t.t * MS - realNow(); save(); tickClock(); } }
    else if (a === 'asplanned') tick(b.dataset.k, 'planned');
    else if (a === 'justnow') tick(b.dataset.k, 'now');
    else if (a === 'cancelask') { asking = null; draw(); }
    else if (a === 'allplanned') { undo = snap(); const evs = events(); for (const x of evs.filter((y) => isDue(y) && lateMin(y) > GRACE)) if (!isDone(x)) record(x, x.t, evs); msg = 'Ticked as planned.'; save(); draw(); }
    else if (a === 'behind') { msg = ''; undo = null; ask('behind'); }
    else if (a === 'longer') {
      const i = +b.dataset.i, k = +b.dataset.s, n = +b.dataset.n / SLOT, p = progress(ses, i, nowSlot())[k];
      undo = snap();
      ses.longer[`${i}:${k}`] = Math.max(nowSlot(), p.due) + n - (p.minDue - (ses.longer[`${i}:${k}`] ?? 0));
      msg = `${ses.menu.dishes[i].name}: ${b.dataset.n} more minutes.`; save(); ask('longer');
    }
    else if (a === 'move') {
      const v = $('#newserve').value; if (!v) return;
      let min = toMin(v) - toMin(pad(serveText(ses.shift, false)));
      if (min > 720) min -= 1440; if (min < -720) min += 1440;
      const shift = ses.shift + Math.round(min / SLOT);
      if (shift === ses.shift) { msg = 'That’s the time you already have.'; draw(); return; }
      if (Math.floor(ses.before / SLOT) + shift <= Math.max(0, nowSlot())) { msg = 'That time has passed.'; draw(); return; }
      if (shift > 72) { msg = 'That’s more than six hours later; better to stop and plan again.'; draw(); return; }
      msg = ''; undo = null; b.focus(); ask('move', shift);
    }
    else if (a === 'take') { const c = offer.list[+b.dataset.n]; adopt(c); msg = `Dinner at ${serveText(ses.shift)}. The steps below are the new plan.`; save(); draw(); $('#h-live')?.focus(); }
    else if (a === 'dismiss') { offer = null; draw(); }
    else if (a === 'undo' && undo) { Object.assign(ses, undo); undo = null; offer = null; waiting = null; msg = 'Undone.'; save(); draw(); }
  });
  $('#cook').addEventListener('click', offerStart);

  function parse(raw) {
    let s = null;
    try { s = JSON.parse(raw); } catch { return null; }
    if (!s || s.v !== 1 || !s.plan || !s.menu) return null;
    const end = s.base + (Math.floor(s.before / SLOT) + s.shift) * MS + 6 * 3600000;
    return Date.now() + (s.offset || 0) > end ? null : s;
  }
  function resume() {
    const raw = stored(), s = parse(raw);
    if (!s) { if (raw !== null) { try { localStorage.removeItem(STORE); } catch { /* ignore */ } } return false; }
    ses = s; lastRaw = raw; dueSeen = new Set();
    enter();
    return true;
  }
  // The same dinner open in another tab: take over what was ticked, replanned or stopped there. True if something had changed.
  function sync() {
    const raw = stored();
    if (raw === lastRaw) return false;
    const s = parse(raw);
    if (!s && !ses) return false;
    lastRaw = raw; jobId++; offer = waiting = asking = undo = null;
    if (!s) { ses = null; clearInterval(timer); location.reload(); return true; } // stopped there
    const was = ses; ses = s; msg = was ? 'Updated from this page in another tab.' : ''; lastHTML = '';
    if (!was) { dueSeen = new Set(); $('#cookstart').hidden = true; enter(); } else draw();
    return true;
  }
  return { message, resume, sync, active: () => !!ses };
}
