# The page without a connection: serves a copy of the repo under /one-oven/, then takes the server away (or makes it hang).
# Usage: offline.py [chromium firefox webkit]. Needs no server running.
import functools, http.server, pathlib, shutil, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parents[2]; bad = 0
def ok(n, c, x=''):
    global bad
    print(('ok   ' if c else 'FAIL ') + n, '' if c else x, flush=True); bad += not c
class Site:
    def __init__(s):
        s.dir = pathlib.Path(tempfile.mkdtemp(dir=pathlib.Path.home() / 'work/tmp')); s.mode = 'up'
        shutil.copytree(ROOT, s.dir / 'one-oven', ignore=shutil.ignore_patterns('.git', 'proto'))
        (s.dir / 'other').mkdir(); (s.dir / 'other/index.html').write_text('<!doctype html><title>other</title>other page')
        site = s
        class H(http.server.SimpleHTTPRequestHandler):
            def do_GET(self):
                if site.mode == 'hang': time.sleep(40); return
                if site.mode == 'down': self.connection.close(); return
                if site.mode == '503': self.send_error(503); return
                super().do_GET()
            def end_headers(self): self.send_header('Cache-Control', 'no-store'); super().end_headers()
            def log_message(self, *a): pass
            def handle_one_request(self):
                try: super().handle_one_request()
                except Exception: self.close_connection = True
        s.srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=str(s.dir))); s.srv.daemon_threads = True
        threading.Thread(target=s.srv.serve_forever, daemon=True).start()
        s.origin = f'http://127.0.0.1:{s.srv.server_port}'; s.url = s.origin + '/one-oven/'
    def edit(s, f, a, b):
        p = s.dir / 'one-oven' / f; t = p.read_text(); assert a in t, (f, a); p.write_text(t.replace(a, b, 1))
    def stamp(s):
        import subprocess; subprocess.run(['node', str(s.dir / 'one-oven/scripts/stamp.js')], check=True)
    def close(s): s.srv.shutdown(); shutil.rmtree(s.dir)
READY = "!document.querySelector('#cook').disabled || !!document.querySelector('#live .clockbar')"
CACHES = "async () => (await caches.keys()).sort()"
def saved(pg, n=20):  # wait until the offline copy is complete
    for _ in range(n * 5):
        if pg.evaluate("async()=>!!(navigator.serviceWorker&&(await navigator.serviceWorker.getRegistration('./'))?.active)&&(await caches.keys()).some(k=>k.startsWith('one-oven-'))"): return True
        pg.wait_for_timeout(200)
    return False
def visit(c, s, path=''):
    pg = c.new_page(); pg.errs = []; pg.on('pageerror', lambda e: pg.errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.goto(s.url + path); pg.wait_for_function(READY, timeout=40000); return pg
def works(pg):
    try: pg.wait_for_function(READY, timeout=20000); return True
    except Exception: return False
def reload(pg):
    try: pg.reload(timeout=30000); return works(pg)
    except Exception as e: return False

with sync_playwright() as p:
  for bn in (sys.argv[1:] or ['chromium']):
    print('==', bn); b = getattr(p, bn).launch(); s = Site(); c = b.new_context(); pg = visit(c, s)
    has = saved(pg, 6); ok('the first visit saves a copy', has)
    if not has:
        s.mode = 'down'; ok('reload without a connection', reload(pg)); b.close(); s.close(); continue
    # cooking, then the connection goes
    pg.wait_for_function("!document.querySelector('#offline').hidden", timeout=5000); ok('...and the page says so', True)
    pg.click('#cook'); pr = pg.locator('[data-a=practise]')
    if pr.count() and pr.is_visible(): pr.click()
    pg.locator('[data-a=fwdnext]').click(); pg.wait_for_timeout(300)
    if pg.locator('#live .duelist input').count(): pg.locator('#live .duelist input').first.click()
    pl = pg.locator('[data-a=asplanned]')
    if pl.count(): pl.click()
    ticks = pg.evaluate("JSON.parse(localStorage.getItem('oven-cook-v1')).ticks"); ok('a step is ticked', len(ticks) > 0)
    s.mode = 'down'
    ok('reload without a connection works while cooking', reload(pg))
    ok('...still cooking, ticks kept', pg.locator('#live').is_visible() and pg.evaluate("JSON.parse(localStorage.getItem('oven-cook-v1')).ticks") == ticks)
    pg.evaluate("document.fonts.ready"); ok('...with styles and fonts', pg.evaluate("document.styleSheets[0].cssRules.length>50 && [...document.fonts].some(f=>f.status==='loaded')"))
    pg.locator('[data-a=longer]').last.click() if pg.locator('[data-a=longer]').count() else None
    pg.wait_for_function("!/Working out/.test(document.querySelector('#live').textContent)", timeout=60000)
    ok('replanning works without a connection', not pg.errs and 'wrong' not in pg.locator('#live').inner_text(), pg.errs)
    pg.close(); pg = c.new_page(); pg.errs = []
    try: pg.goto(s.url); fine = pg.locator('#live').is_visible()
    except Exception as e: fine = False
    ok('a closed tab opens again without a connection', fine)
    s.mode = '503'; ok('a failing server counts as no connection', reload(pg))
    s.mode = 'hang'; t = time.time(); r = reload(pg); ok('a connection that hangs: opens within 10 s', r and time.time() - t < 10, time.time() - t)
    s.mode = 'down'
    try: pg.goto(s.url + 'index.html?x=1#m=abc'); fine = works(pg)
    except Exception: fine = False
    ok('index.html and a query open too', fine)
    try: pg.goto(s.origin + '/other/'); leak = 'One oven' in pg.content()
    except Exception: leak = False
    ok('the other pages of the site are not touched', not leak); c.close(); s.mode = 'up'
    # a new version: online visitors get it at once, the copy follows, other pages' caches stay
    c = b.new_context(); pg = visit(c, s); saved(pg); old = pg.evaluate(CACHES)
    pg.evaluate("caches.open('someone-elses')")
    s.edit('index.html', '<h1>One oven, one dinner', '<h1>Second version'); s.stamp()
    reload(pg); ok('a new version is shown at the first reload', 'Second version' in pg.inner_text('h1'))
    for _ in range(50):
        ks = pg.evaluate(CACHES)
        if len(ks) == 2 and 'someone-elses' in ks and not set(old) & set(ks): break
        pg.wait_for_timeout(200)
    ok('one copy is kept, the new one; caches of other pages stay', len(ks) == 2 and 'someone-elses' in ks and not set(old) & set(ks), ks)
    s.mode = 'down'; ok('the copy is the new version', reload(pg) and 'Second version' in pg.inner_text('h1')); s.mode = 'up'
    # back online within seconds, to a newer version: its scripts must come with it
    s.mode = 'down'; reload(pg); s.mode = 'up'
    (s.dir / 'one-oven/app.js').write_text((s.dir / 'one-oven/app.js').read_text() + '\nwindow.__v = 4;\n'); s.stamp()
    reload(pg); ok('back online: no old scripts under a new page', pg.evaluate('window.__v') == 4)
    for _ in range(75):
        g = pg.evaluate(CACHES)
        if len(g) == 2 and not set(g) & set(ks) - {'someone-elses'}: break
        pg.wait_for_timeout(200)
    ok('...and the copy follows', len(g) == 2 and not set(g) & set(ks) - {'someone-elses'}, (ks, g))
    # half a deploy: a file that doesn't match its stamp must not replace the copy
    good = pg.evaluate(CACHES); print('    copy', good)
    s.edit('index.html', 'Second version', 'Third version'); s.stamp(); s.edit('src/plan.js', 'export', '// half deployed\nexport')
    reload(pg); pg.wait_for_timeout(3000); ok('a half-deployed version leaves the saved copy alone', pg.evaluate(CACHES) == good, (good, pg.evaluate(CACHES)))
    s.mode = 'down'; ok('...and that copy still works', reload(pg) and 'Second version' in pg.inner_text('h1')); s.mode = 'up'
    c.close()
    # no service workers at all (some private modes): the page works and claims nothing
    c = b.new_context(service_workers='block') if bn == 'chromium' else b.new_context()
    if bn != 'chromium': c.add_init_script("Object.defineProperty(Navigator.prototype,'serviceWorker',{get(){throw new DOMException('no','SecurityError')}})")
    pg = visit(c, s); pg.wait_for_timeout(1500); ok('without service workers it works and promises nothing', not pg.errs and not pg.locator('#offline').is_visible(), pg.errs); c.close()
    b.close(); s.close()
print('failures:', bad); sys.exit(bad > 0)
