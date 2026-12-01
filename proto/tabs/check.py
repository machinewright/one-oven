# What a cook's browser does on the day: reloads, two tabs, shared links. Serve the repo on :8765, then run this.
import base64, datetime, json, sys
from playwright.sync_api import sync_playwright
import os
URL = os.environ.get('URL', 'http://127.0.0.1:8765/')
bad = 0
def ok(name, cond, extra=''):
    global bad
    print(('ok   ' if cond else 'FAIL ') + name, extra if not cond else '')
    bad += not cond
def ready(pg): pg.wait_for_function("!document.querySelector('#cook').disabled", timeout=30000)
def open_(c, url=URL, t='2026-12-25T09:00:00'):
    pg = c.new_page(); pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.clock.install(time=datetime.datetime.fromisoformat(t)); pg.goto(url); return pg
def names(pg): return pg.eval_on_selector_all('#dishes .dn', 'a=>a.map(x=>x.textContent)')
def enc(m): return base64.urlsafe_b64encode(json.dumps(m).encode()).decode().rstrip('=')
MENU = lambda n, **s: {'serve': '15:00', 'from': '09:00', 'unit': 'C', 'ovens': [{'shelves': 3}], 'rings': 4, 'cooks': 1,
    'dishes': [{'name': n, 'hold': 10, 'steps': [{'kind': 'oven', 'min': 30, 'temp': 180, 'shelves': 1, **s}]}]}
def rename(pg, to):
    pg.locator('#dishes details summary').first.click(); pg.locator('.f-name').first.fill(to); pg.clock.run_for(1500); pg.wait_for_timeout(200)
def stored(pg): return pg.evaluate("JSON.parse(localStorage.getItem('oven-plan-menu-v1')||'null')")

with sync_playwright() as p:
  for bn in (sys.argv[1:] or ['chromium']):
    b = getattr(p, bn).launch(); print('==', bn)
    # 1 share, edit, reload
    c = b.new_context(); pg = open_(c); ready(pg)
    pg.click('#share'); pg.wait_for_timeout(200); rename(pg, 'Goose'); pg.reload(); pg.wait_for_timeout(500)
    ok('edits after "copy a link" survive a reload', names(pg)[0] == 'Goose', names(pg)[:1]); c.close()
    # 2 a friend's link must not silently cost me my own menu
    c = b.new_context(); pg = open_(c); ready(pg); rename(pg, 'Mine'); pg.close()
    pg = open_(c, URL + '#m=' + enc(MENU('Theirs'))); ready(pg)
    ok('link opens their menu', names(pg) == ['Theirs']); rename(pg, 'Theirs edited')
    back = pg.locator('#ownback')
    ok('own menu can be brought back after editing theirs', back.count() == 1 and back.is_visible())
    if back.count():
        back.click(); pg.wait_for_timeout(300); ok('...and is', names(pg)[0] == 'Mine', names(pg)[:1])
        pg.reload(); pg.wait_for_timeout(500); ok('...also after a reload', names(pg)[0] == 'Mine', names(pg)[:1])
    c.close()
    # 2b the plain link reloaded without edits still shows theirs
    c = b.new_context(); pg = open_(c); ready(pg); rename(pg, 'Mine'); pg.close()
    pg = open_(c, URL + '#m=' + enc(MENU('Theirs'))); ready(pg); pg.reload(); ready(pg)
    ok('reloading a link still shows it', names(pg) == ['Theirs']); 
    pg2 = open_(c); ready(pg2); ok('only looking at a link leaves my menu alone', names(pg2)[0] == 'Mine', names(pg2)[:1]); c.close()
    # 3 broken or hostile links
    evil = '"><img src=x onerror="window.__pwn=1">'
    for label, m in [('min', MENU('a', min=evil)), ('max', MENU('a', max=evil)), ('kind', MENU('a', kind=evil)), ('temp', MENU('a', temp=evil)),
                     ('wait', MENU('a', wait=evil)), ('hold', {**MENU('a'), 'dishes': [{**MENU('a')['dishes'][0], 'hold': evil}]}),
                     ('serveAt', {**MENU('a'), 'dishes': [{**MENU('a')['dishes'][0], 'serveAt': evil}]}),
                     ('serve', {**MENU('a'), 'serve': evil}), ('from', {**MENU('a'), 'from': evil}), ('rings', {**MENU('a'), 'rings': evil}),
                     ('label', MENU('a', label=evil)), ('name', MENU(evil)), ('no steps', {**MENU('a'), 'dishes': [{'name': 'a'}]}),
                     ('null dish', {**MENU('a'), 'dishes': [None]}), ('no ovens', {**MENU('a'), 'ovens': []}), ('huge', MENU('a', min=1e12)),
                     ('shelves 99', MENU('a', shelves=99)), ('readyBy', {**MENU('a'), 'dishes': [{**MENU('a')['dishes'][0], 'readyBy': evil}]}),
                     ('source', {**MENU('a'), 'source': {'url': 'javascript:alert(1)', 'name': 'x'}}), ('name number', MENU(5))]:
        c = b.new_context(); pg = open_(c, URL + '#m=' + enc(m)); pg.wait_for_timeout(700); pg.clock.run_for(1000); pg.wait_for_timeout(300)
        st = pg.inner_text('#status')
        ok(f'link with odd {label}', not pg.evaluate('!!window.__pwn') and not pg.errs and 'Planning' not in st and 'wrong' not in pg.inner_text('#verdict') and 'NaN' not in pg.inner_text('body') and not pg.locator('a[href^=javascript]').count(),
           (pg.evaluate('!!window.__pwn'), pg.errs[:1], st, pg.inner_text('#verdict')[:60])); c.close()
    # 4 two tabs cooking the same dinner
    c = b.new_context(); A = open_(c); ready(A); A.click('#cook'); A.wait_for_timeout(300)
    B = open_(c); B.wait_for_timeout(600)
    box = lambda g: g.locator('#live .duelist input[type=checkbox]')
    ok('second tab resumes the dinner', B.locator('#live').is_visible())
    key = box(A).first.get_attribute('data-k'); box(A).first.click(); A.wait_for_timeout(400)
    ticks = lambda g: g.evaluate("Object.keys(JSON.parse(localStorage.getItem('oven-cook-v1')||'{\"ticks\":{}}').ticks)")
    ok('tick recorded', key in ticks(A), ticks(A)); B.wait_for_timeout(400)
    ok('the other tab shows the tick', B.locator(f'#steplist input[data-k="{key}"]').is_checked())
    B.locator('#live input[data-a=sound]').click(); B.wait_for_timeout(300)
    ok("the other tab's save keeps the tick", key in ticks(B), ticks(B))
    A.click('#live [data-a=stop]'); B.wait_for_timeout(400)
    ok('stopping in one tab stops the other', not B.locator('#live').is_visible())
    B.clock.run_for(20000)
    ok('...and it is not brought back', B.evaluate("localStorage.getItem('oven-cook-v1')") is None)
    ok('no page errors', not A.errs and not B.errs, A.errs + B.errs); c.close()
    # 5 started in one tab while another sits on the plan
    c = b.new_context(); A = open_(c); B = open_(c); ready(A); ready(B); A.click('#cook'); B.wait_for_timeout(500)
    ok('a tab on the plan joins when cooking starts elsewhere', B.locator('#live').is_visible()); c.close()
    # 6 two tabs editing the menu
    c = b.new_context(); A = open_(c); B = open_(c); ready(A); ready(B); rename(A, 'Goose'); B.wait_for_timeout(400)
    rename(B, 'Goose') if False else None
    B.evaluate("document.querySelector('#rings').value=2; document.querySelector('#rings').dispatchEvent(new Event('change',{bubbles:true}))"); B.clock.run_for(1000)
    m = stored(B); ok('an edit in one tab does not undo one made in the other', m['dishes'][0]['name'] == 'Goose' and m['rings'] == 2, (m['dishes'][0]['name'], m['rings'])); c.close()
    # 6b loading the example or starting empty must not cost me my menu
    for btn in ('#example', '#empty'):
        c = b.new_context(); pg = open_(c); ready(pg); rename(pg, 'Mine'); pg.click(btn); pg.clock.run_for(500); pg.wait_for_timeout(300)
        ok(f'my menu can be brought back after {btn}', pg.locator('#ownback').is_visible())
        if pg.locator('#ownback').is_visible(): pg.click('#ownback'); ok('...and is', names(pg)[0] == 'Mine', names(pg)[:1])
        pg.reload(); pg.wait_for_timeout(500); ok('...also after a reload', names(pg)[0] == 'Mine', names(pg)[:1]); c.close()
    # 6c reviewer's cases
    c = b.new_context(); pg = open_(c); ready(pg); pg.click('#example'); pg.clock.run_for(500); pg.reload(); ready(pg); pg.click('#empty'); pg.wait_for_timeout(200)
    ok('the unchanged example is not kept as "another menu"', not pg.locator('#others').is_visible()); c.close()
    c = b.new_context(); pg = open_(c); ready(pg); rename(pg, 'Mine'); pg.click('#empty'); pg.click('#example'); pg.clock.run_for(500); ready(pg); pg.wait_for_timeout(800); pg.click('#cook'); pg.wait_for_timeout(200)
    pg.evaluate("document.querySelector('#ownback')?.click()"); pg.click('#live [data-a=stop]'); pg.wait_for_timeout(200)
    ok('switching menus is off while cooking', 'Mine' in pg.inner_text('#others'), pg.inner_text('#others')); c.close()
    c = b.new_context(); A = open_(c); ready(A); rename(A, 'Mine'); A.wait_for_timeout(1500); A.click('#cook'); A.wait_for_timeout(300)
    B = open_(c, URL + '#m=' + enc(MENU('Theirs'))); B.wait_for_timeout(500); B.click('#live [data-a=stop]'); B.wait_for_timeout(300)
    ok('the menu being cooked is not offered as another menu', not B.locator('#ownback').is_visible(), B.inner_text('#others')); c.close()
    c = b.new_context(); A = open_(c); ready(A); A.click('#cook'); A.wait_for_timeout(300); B = open_(c); B.wait_for_timeout(600)
    B.evaluate("() => { const s = JSON.parse(localStorage.getItem('oven-cook-v1')); s.sound = !s.sound; localStorage.setItem('oven-cook-v1', JSON.stringify(s)); }") # a change A hears of
    A.wait_for_timeout(300); A.evaluate("() => { const s = JSON.parse(localStorage.getItem('oven-cook-v1')); s.sound = !s.sound; localStorage.setItem('oven-cook-v1', JSON.stringify(s)); }") # one it hasn't yet
    box(A).first.click(); A.wait_for_timeout(200)
    ok('a tap that was not recorded says so', "recorded" in A.inner_text('#live')); c.close()
    c = b.new_context(); big = MENU('x'); big['dishes'] = [{'name': f'D{i}', 'hold': 1440, 'steps': [{'kind': 'oven', 'min': 300, 'temp': 180, 'shelves': 1, 'wait': 900}] * 10} for i in range(3)]
    pg = open_(c, URL + '#m=' + enc(big)); pg.wait_for_timeout(1500); pg.clock.run_for(31000); pg.wait_for_timeout(500)
    ok('a menu too big to plan says so', 'too many long steps' in pg.inner_text('#verdict'), pg.inner_text('#verdict'))
    pg.click('#example'); pg.clock.run_for(500); ready(pg); ok('...and planning works again after it', 'fits' in pg.inner_text('#verdict')); c.close()
    # 7 beep after a reload
    c = b.new_context(); A = open_(c); ready(A); A.add_init_script("window.__beeps=0;const O=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){window.__beeps++;return O.call(this)}")
    A.reload(); ready(A); A.click('#cook'); A.wait_for_timeout(300); A.locator('#live input[data-a=sound]').click(); A.wait_for_timeout(200)
    ok('beep when switched on', A.evaluate('__beeps') == 3, A.evaluate('__beeps')); A.reload(); A.wait_for_timeout(600)
    ok('after a reload, the page says the beep needs a tap', 'tap' in A.inner_text('#live').lower())
    A.mouse.click(5, 5); A.wait_for_timeout(200); n = A.evaluate('__beeps'); A.clock.fast_forward(95 * 60000); A.wait_for_timeout(500)
    ok('after a reload and a tap, it beeps when something is due', A.evaluate('__beeps') > n, A.evaluate('__beeps')); c.close(); b.close()
print('failed:', bad); sys.exit(bad > 0)
