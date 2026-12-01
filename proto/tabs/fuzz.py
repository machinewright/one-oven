# random people: edits, slider, chart, play, cooking; after each settle, the drawing must match the chart's own bars
import random,sys
from playwright.sync_api import sync_playwright
import os
U=os.environ.get('URL','https://machinewright.github.io/one-oven/')
JS="""()=>{const r=[];const at=+document.querySelector('#at').value,mn=+document.querySelector('#at').min,mx=+document.querySelector('#at').max;
const x=(at-mn)/(mx-mn)*100; if(document.querySelector('#scrub').hidden||document.body.classList.contains('cooking')) return r;
const rows=[...document.querySelectorAll('#chart .crow:not(.axis):not(.overlay):not(.temprow)')];
const items=[...document.querySelectorAll('#stage .item')].sort((a,b)=>a.dataset.i-b.dataset.i);
if(rows.length!==items.length) r.push('rows '+rows.length+' items '+items.length);
rows.forEach((row,i)=>{const bars=[...row.querySelectorAll('.bar')].filter(b=>{const l=parseFloat(b.style.left),w=parseFloat(b.style.width);return l<=x+.02&&x<l+w-.02});const z=items[i]?.parentElement.dataset.zone;const k=bars[0]?.className.match(/k-(\\w+)/)[1];
const want=row.classList.contains('dropped')?['todo']:k==='oven'?['oven0','oven1']:k==='hob'?['hob']:k==='prep'?['hands']:k==='rest'||k==='other'?['rest']:k==='hold'?['ready']:['todo','ready','rest'];
if(!want.includes(z)) r.push(row.textContent+': chart '+k+' drawn in '+z)});
[...document.querySelectorAll('#chart .temprow')].forEach((row,o)=>{const b=[...row.querySelectorAll('.bar')].find(b=>{const l=parseFloat(b.style.left),w=parseFloat(b.style.width);return l<=x+.02&&x<l+w-.02});const t=b?b.title.split(' ')[0]:'Off';const d=document.querySelectorAll('#stage .temp b')[o].textContent;if(t!==d)r.push('oven '+o+' chart '+t+' drawn '+d)});return r}"""
with sync_playwright() as p:
  bad=0;n=0
  for seed in range(5):
    R=random.Random(seed); b=p.chromium.launch(); g=b.new_page(viewport=dict(width=R.choice([390,1280]),height=900)); errs=[]; g.on('pageerror',lambda e:errs.append(str(e))); g.on('dialog',lambda d:d.accept()); g.goto(U); g.wait_for_timeout(1500)
    for k in range(60):
      a=R.random()
      try:
        if a<.3: g.evaluate("v=>{const s=document.querySelector('#at');s.value=+s.min+(s.max-s.min)*v;s.dispatchEvent(new Event('input'))}",R.random())
        elif a<.4: g.click('#play',timeout=800)
        elif a<.5: g.evaluate("([i,v])=>{const e=document.querySelector(i);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))}",R.choice([['#shelves',str(R.randint(1,6))],['#rings',str(R.randint(0,4))],['#cooks','2'],['#serve',R.choice(['15:00','18:30','00:30'])],['#unit',R.choice(['C','F'])]]))
        elif a<.55: g.evaluate("document.querySelector('#second').click()")
        elif a<.65: g.evaluate("document.querySelector('#adddish').click()")
        elif a<.72: g.evaluate("v=>{const d=[...document.querySelectorAll('.f-ddel')];d[Math.floor(v*d.length)]?.click()}",R.random())
        elif a<.85: g.evaluate("v=>{const d=[...document.querySelectorAll('.f-kind')];const e=d[Math.floor(v*d.length)];if(e){e.value=['oven','hob','prep','rest','other'][Math.floor(v*97)%5];e.dispatchEvent(new Event('change',{bubbles:true}))}}",R.random())
        elif a<.9: g.evaluate("v=>{const d=[...document.querySelectorAll('.f-off')];const e=d[Math.floor(v*d.length)];e?.click()}",R.random())
        elif a<.93: g.evaluate("document.querySelector('#example').click()")
        else: g.evaluate("document.querySelector('#stage .item')?.click()")
      except Exception as e: errs.append('act '+str(e)[:60])
      g.evaluate("document.querySelector('#play').textContent==='Pause'&&document.querySelector('#play').click()")
      try: g.wait_for_function("!document.querySelector('.plan').classList.contains('stale')&&document.querySelector('#status').textContent===''",timeout=20000)
      except Exception: errs.append('stuck')
      g.wait_for_timeout(650)
      try: g.wait_for_function("!document.querySelector('.plan').classList.contains('stale')",timeout=20000)
      except Exception: errs.append('stuck2')
      ms=g.evaluate(JS)
      if ms: print(seed,k,round(a,2),g.evaluate("[document.querySelector('#at').value,document.querySelector('#at').min,document.querySelector('#at').max,document.querySelector('#caption').innerText,document.querySelector('#serve').value]"))
      for m in ms: bad+=1; print(seed,k,m)
      n+=1
    if errs: print(seed,errs[:4])
    b.close()
  print('states',n,'mismatches',bad)
