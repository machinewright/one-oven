// "Paste a recipe": shows the steps src/recipe.js found, each next to the recipe's own words, for the cook to check and
// correct. Nothing becomes part of the menu until "Add this dish" is pressed.
import { findSteps, merge } from './src/recipe.js';

export function makePaste({ $, esc, dur, kinds, unit, toInputT, fromInputT, add }) {
  const panel = $('#paste'), out = $('#p-out'), btn = $('#pastebtn');
  let rows = [];

  const show = (on) => { panel.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  btn.addEventListener('click', () => { show(panel.hidden); if (!panel.hidden) { panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); $('#p-name').focus({ preventScroll: true }); } });
  $('#p-close').addEventListener('click', () => { show(false); btn.focus(); });
  $('#p-text').addEventListener('input', () => { if (rows.length || out.innerHTML) { rows = []; out.innerHTML = ''; } }); // what was found belongs to the old text

  const quote = ({ text, mark }) => (mark ? `${esc(text.slice(0, mark[0]))}<mark>${esc(text.slice(mark[0], mark[1]))}</mark>${esc(text.slice(mark[1]))}` : esc(text));
  const near = ({ text, mark: [a, b] }) => { const t0 = text.slice(Math.max(0, a - 22), a), t1 = text.slice(b, b + 16); return `${a > 22 ? '…' + esc(t0.replace(/^\S*\s/, '')) : esc(t0)}<mark>${esc(text.slice(a, b))}</mark>${b + 16 < text.length ? esc(t1.replace(/\s\S*$/, '')) + '…' : esc(t1)}`; };
  const short = (s) => { const t = s.replace(/\s+/g, ' ').trim(); if (t.length <= 70) return t.replace(/[.;]$/, ''); const c = t.slice(0, 69); return `${c.slice(0, c.lastIndexOf(' ') > 30 ? c.lastIndexOf(' ') : 69)}…`; };

  function rowHTML(r, i) {
    const k = i + 1;
    return `<li data-i="${i}" class="prow${r.use ? '' : ' skip'}">
      <div class="srow">
        <label class="chk"><input class="pf-use" type="checkbox"${r.use ? ' checked' : ''}> <span class="sr-only">use step ${k}</span></label>
        <select class="pf-kind" aria-label="Step ${k}: where">${kinds.map(([v, l]) => `<option value="${v}"${v === r.kind ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <span class="fld"><input class="pf-min" type="number" min="1" max="900" inputmode="numeric" value="${r.min ?? ''}" aria-label="Step ${k}: minutes"></span>
        <span class="fld">to <input class="pf-max" type="number" min="1" max="900" inputmode="numeric" value="${r.max ?? ''}" placeholder="max" aria-label="Step ${k}: at most, minutes"> min</span>
        <span class="fld pf-at"${r.kind === 'oven' ? '' : ' hidden'}>at <input class="pf-temp" type="number" min="50" max="550" inputmode="numeric" value="${r.temp === null || r.temp === undefined ? '' : toInputT(r.temp)}" aria-label="Step ${k}: temperature"> °<span class="pf-unit">${unit()}</span></span>
        <label class="chk pf-hw"${r.kind === 'hob' ? '' : ' hidden'}><input class="pf-hands" type="checkbox"${r.hands ? ' checked' : ''}> needs you</label>
      </div>
      <p class="pq">${r.parts.map((p) => `“${quote(p)}”`).join('<br>')}</p>
      ${r.why.length ? `<p class="pw">${esc(r.why.join('; '))}.</p>` : ''}
    </li>`;
  }

  function problem() {
    const used = rows.filter((r) => r.use);
    if (!used.length) return 'Tick at least one step.';
    const at = (r) => `Step ${rows.indexOf(r) + 1}`;
    for (const r of used) {
      if (!(r.min > 0)) return `${at(r)} needs a time.`;
      if (r.kind === 'oven' && !(r.temp > 0)) return `${at(r)} needs a temperature.`;
      if (r.max && r.max < r.min) return `${at(r)}: the second time is shorter than the first.`;
    }
    return '';
  }
  function state() { const p = problem(); $('#p-add').disabled = !!p; $('#p-why').textContent = p; }

  $('#pasteform').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#p-text').value;
    const found = findSteps(text, { fan: !!$('#p-fan').value, unit: unit() });
    const all = merge(found);
    rows = all.slice(0, 20)
      .map((r) => ({ ...r, min: r.min === null ? null : Math.ceil(r.min), max: r.max ? Math.ceil(r.max) : undefined }));
    if (!rows.length) { out.innerHTML = `<p class="note">${text.trim() ? found.skipped.length ? 'The only times I found look like parts of other steps (“every 20 minutes”).' : 'I found no cooking times in this text. It needs to say things like “bake for 25 minutes”.' : 'Paste the recipe’s instructions first.'}</p>`; return; }
    out.innerHTML = `<h4 id="p-found" tabindex="-1">${rows.length === 1 ? 'One step' : `${rows.length} steps`} found: check ${rows.length === 1 ? 'it' : 'them'} against the recipe</h4>
      <p class="note">This reads the text for times and temperatures and can get them wrong. Correct what’s wrong and untick what isn’t a step of its own. Jobs the recipe
      gives no time for (chopping, making a sauce) aren’t here.</p>
      ${all.length > 20 ? `<p class="bad">Only the first 20 of ${all.length} steps are shown; a dish can’t have more. Paste one dish at a time.</p>` : ''}
      <ol class="prows">${rows.map(rowHTML).join('')}</ol>
      ${found.skipped.length ? `<p class="note">Times I left out, because they look like part of another step: ${found.skipped.map((x) => `“${near(x)}”`).join(', ')}.</p>` : ''}
      <div class="buttons"><button id="p-add" type="button" class="primary">Add this dish</button><span id="p-why" class="note" role="status"></span></div>`;
    state();
    $('#p-found').focus({ preventScroll: true }); $('#p-found').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  $('#unit').addEventListener('change', () => { // after app.js has changed it: show the same temperatures in the new unit
    for (const li of out.querySelectorAll('.prow')) {
      const r = rows[+li.dataset.i];
      li.querySelector('.pf-temp').value = r.temp > 0 ? toInputT(r.temp) : '';
      li.querySelector('.pf-unit').textContent = unit();
    }
  });
  const read = (e) => {
    const li = e.target.closest('.prow'); if (!li) return;
    const r = rows[+li.dataset.i], v = (c) => li.querySelector(c), n = (c) => { const x = Number(v(c).value); return x > 0 ? x : null; };
    r.use = v('.pf-use').checked; li.classList.toggle('skip', !r.use);
    r.kind = v('.pf-kind').value;
    v('.pf-at').hidden = r.kind !== 'oven'; v('.pf-hw').hidden = r.kind !== 'hob';
    r.min = n('.pf-min'); r.max = n('.pf-max') ?? undefined;
    if (e.target.matches('.pf-temp')) { const t = n('.pf-temp'); r.temp = t === null ? null : fromInputT(t); }
    r.hands = v('.pf-hands').checked;
    state();
  };
  out.addEventListener('input', read);
  out.addEventListener('change', read);
  out.addEventListener('click', (e) => {
    if (e.target.id !== 'p-add' || problem()) return;
    const steps = rows.filter((r) => r.use).map((r) => {
      const s = { kind: r.kind, min: Math.min(900, r.min) };
      if (r.max > r.min) s.max = Math.min(900, r.max);
      if (r.kind === 'oven') { s.temp = r.temp; s.shelves = 1; }
      if (r.kind === 'prep') s.hands = true; else if (r.kind === 'hob') s.hands = !!r.hands;
      s.label = short(r.parts[0].text);
      return s;
    });
    add({ name: $('#p-name').value.trim() || 'Dish from a recipe', hold: 10, steps });
    rows = []; out.innerHTML = ''; $('#p-text').value = ''; $('#p-name').value = ''; show(false);
  });
}
