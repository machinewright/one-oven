from lib import *
def tickt(pg, sub, nth=0, scope='#live'):
    loc=pg.locator(f'{scope} li:has(input[type=checkbox]) label', has_text=sub)
    loc.nth(nth).locator('input').click(); pg.wait_for_timeout(150)
def btn(pg, text, nth=0):
    pg.locator('#live button', has_text=text).nth(nth).click(); pg.wait_for_timeout(150)
def show(pg, title=''):
    print('=====',title); print(txt(pg)); 
def lst(pg): print('--- steplist'); print(txt(pg,'#steplist')); print('--- verdict'); print(txt(pg,'#verdict'))
def catchup(pg, limit=20):
    for _ in range(limit):
        bx=pg.evaluate("""()=>[...document.querySelectorAll('#live .duelist input[type=checkbox][data-k]')].filter(x=>!x.checked&&!x.disabled).map(x=>x.dataset.k)""")
        due=pg.evaluate("""()=>[...document.querySelectorAll('#live h3')].map(x=>x.textContent)""")
        if pg.locator('#live button[data-a="asplanned"]').count(): pg.locator('#live button[data-a="asplanned"]').first.click(); pg.wait_for_timeout(100); continue
        ks=pg.evaluate("""()=>{const h=[...document.querySelectorAll('#live h3')].find(x=>x.textContent.startsWith('Do now'));return h?[...h.nextElementSibling.querySelectorAll('input[type=checkbox]')].filter(x=>!x.checked).map(x=>x.dataset.k):[]}""")
        if not ks: return
        pg.locator(f'#live input[data-k="{ks[0]}"]').first.click(); pg.wait_for_timeout(100)
