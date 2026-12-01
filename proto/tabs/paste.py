import os
# Paste a recipe, in a real browser: what's shown, corrected and added. Serve the repo on :8765.
import json, random, sys
from playwright.sync_api import sync_playwright
bad = 0
def ok(n, c, x=''):
    global bad
    print(('ok   ' if c else 'FAIL ') + n, '' if c else x); bad += not c
T = "Heat oven to 200C/180C fan/gas 6. Simmer the potatoes for 2 mins. Roast for 40-45 mins, turning every 15 minutes. <img src=x onerror=window.__pwn=1> Bake until done."
with sync_playwright() as p:
  for bn in (sys.argv[1:] or ['chromium']):
    b = getattr(p, bn).launch(); print('==', bn); pg = b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.goto(os.environ.get('URL', 'http://127.0.0.1:8765/')); pg.click('#empty'); pg.click('#pastebtn')
    ok('panel opens, name focused', pg.evaluate("document.activeElement.id") == 'p-name')
    go = lambda: (pg.click('#pasteform button[type=submit]'), pg.wait_for_timeout(150))
    go(); ok('empty text: says so', 'Paste the recipe' in pg.inner_text('#p-out'))
    pg.fill('#p-text', 'Chop everything.'); go(); ok('no times: says so', 'found no cooking times' in pg.inner_text('#p-out'))
    pg.fill('#p-text', T); pg.select_option('#p-fan', '1'); go()
    ok('three steps', pg.locator('.prow').count() == 3, pg.inner_text('#p-out'))
    ok('fan temperature', pg.locator('.pf-temp').nth(1).input_value() == '180')
    ok('left-out time listed', 'every 15 minutes' in pg.inner_text('#p-out'))
    ok('recipe text is not run as HTML', not pg.evaluate('!!window.__pwn') and pg.locator('#p-out img').count() == 0)
    ok('a step without a time blocks adding', pg.locator('#p-add').is_disabled() and 'Step 3 needs a time' in pg.inner_text('#p-why'), pg.inner_text('#p-why'))
    pg.locator('.pf-min').nth(2).fill('20'); ok('filled in: can add', pg.locator('#p-add').is_enabled())
    pg.locator('.pf-temp').nth(2).fill(''); ok('no temperature: blocked', pg.locator('#p-add').is_disabled())
    pg.locator('.pf-use').nth(2).uncheck(); ok('unticked: can add', pg.locator('#p-add').is_enabled())
    pg.fill('#p-name', 'Roasties <b>'); pg.click('#p-add'); pg.wait_for_timeout(2500)
    m = pg.evaluate("JSON.parse(localStorage.getItem('oven-plan-menu-v1'))")
    s = m['dishes'][-1]['steps']
    ok('dish added as shown', m['dishes'][-1]['name'] == 'Roasties <b>' and [(x['kind'], x['min'], x.get('max'), x.get('temp')) for x in s] == [('hob', 2, None, None), ('oven', 40, 45, 180)], s)
    ok('plan made', 'fits' in pg.inner_text('#verdict'), pg.inner_text('#verdict'))
    ok('panel closed and emptied', pg.locator('#paste').is_hidden() and pg.input_value('#p-text') == '')
    pg.reload(); pg.wait_for_timeout(400); ok('kept after a reload', pg.locator('#dishes .dish').count() == 1)
    pg.select_option('#unit', 'F'); pg.click('#pastebtn'); pg.fill('#p-text', 'Bake at 350°F (180°C) for 30 minutes.'); go()
    ok('Fahrenheit kitchen gets the recipe’s Fahrenheit', pg.locator('.pf-temp').input_value() == '350', pg.locator('.pf-temp').input_value())
    pg.select_option('#unit', 'C'); pg.wait_for_timeout(100); ok('changing the unit changes what is shown', pg.locator('.pf-temp').count() == 0 or pg.locator('.pf-temp').input_value() == '177', pg.locator('.pf-temp').input_value() if pg.locator('.pf-temp').count() else '')
    pg.select_option('#unit', 'F'); go(); pg.locator('.pf-temp').fill('400'); pg.click('#p-add'); pg.wait_for_timeout(300)
    m = pg.evaluate("JSON.parse(localStorage.getItem('oven-plan-menu-v1'))"); ok('typed °F is stored right', abs(m['dishes'][-1]['steps'][0]['temp'] - 204.44) < .1)
    rng = random.Random(3); pg.click('#empty')
    for i in range(40): # random edits: what is added is exactly what the rows showed
        pg.select_option('#unit', 'C') if i == 0 else None
        if pg.locator('#paste').is_hidden(): pg.click('#pastebtn')
        pg.fill('#p-text', rng.choice([T, 'Fry 5 minutes. Simmer 10-15 minutes. Bake at 190C for 1 hour. Rest 20 minutes before carving.', 'Sear 2 minutes per side. Cook 20 minutes per kg.'])); go()
        n = pg.locator('.prow').count()
        for _ in range(rng.randint(1, 6)):
            r = pg.locator('.prow').nth(rng.randrange(n)); a = rng.random()
            if a < .25: r.locator('.pf-use').click()
            elif a < .5: r.locator('.pf-kind').select_option(rng.choice(['oven', 'hob', 'prep', 'rest', 'other']))
            elif a < .75: r.locator('.pf-min').fill(rng.choice(['', '5', '30', '0', '-3', '999', '12']))
            elif a < .85: r.locator('.pf-max').fill(rng.choice(['', '40', '3']))
            elif r.locator('.pf-temp').is_visible(): r.locator('.pf-temp').fill(rng.choice(['', '150', '220']))
        want = pg.evaluate("""() => [...document.querySelectorAll('.prow')].filter(r => r.querySelector('.pf-use').checked).map(r => { const v = c => r.querySelector(c).value, k = v('.pf-kind'), min = Math.min(900, +v('.pf-min')), max = Math.min(900, +v('.pf-max'));
          return { kind: k, min, max: max > min ? max : null, temp: k === 'oven' ? +v('.pf-temp') : null } })""")
        valid = bool(want) and all(w['min'] > 0 and (w['kind'] != 'oven' or w['temp'] > 0) for w in want)
        if pg.locator('#p-add').is_enabled():
            pg.click('#p-add'); pg.wait_for_timeout(30)
            s = pg.evaluate("JSON.parse(localStorage.getItem('oven-plan-menu-v1')).dishes.at(-1).steps")
            got = [{'kind': x['kind'], 'min': x['min'], 'max': x.get('max'), 'temp': round(x['temp']) if 'temp' in x else None} for x in s]
            if got != want or not valid: ok(f'round {i}: added = shown', False, (want, got))
        elif valid and pg.inner_text('#p-why') == '': ok(f'round {i}: blocked without a reason', False, want)
    ok('no page errors', not errs, errs); b.close()
print('failed:', bad); sys.exit(bad > 0)
