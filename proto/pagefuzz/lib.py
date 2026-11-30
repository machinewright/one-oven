import json, sys, datetime
from playwright.sync_api import sync_playwright
URL='http://127.0.0.1:8765/'
def mk(p, menu, t='2026-12-25T09:00:00', w=390, h=844, ctx_extra=None):
    b=p.chromium.launch()
    c=b.new_context(viewport={'width':w,'height':h})
    pg=c.new_page()
    pg.add_init_script("if(!sessionStorage.__init){localStorage.setItem('oven-plan-menu-v1', %s);sessionStorage.__init=1}"%json.dumps(json.dumps(menu)) if menu else "")
    pg.on('pageerror', lambda e: print('PAGEERROR', e))
    pg.on('dialog', lambda d: d.accept())
    pg.clock.install(time=datetime.datetime.fromisoformat(t))
    pg.goto(URL)
    pg.wait_for_function("!document.querySelector('#cook').disabled", timeout=20000)
    return b,pg
def txt(pg, sel='#live'):
    return pg.inner_text(sel)
def adv(pg, mins):
    pg.clock.run_for(int(mins*60000))
    pg.wait_for_timeout(100)
def wait_idle(pg):
    pg.wait_for_function("!document.querySelector('#live').innerText.includes('Working out')", timeout=30000)
    pg.wait_for_timeout(100)
