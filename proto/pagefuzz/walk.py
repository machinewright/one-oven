import random, sys, json, traceback
from lib import *
from check import check
from evcheck import evcheck
def gen(rng):
    two=rng.random()<0.25
    m={'serve':'18:00','from':rng.choice(['12:00','13:00','14:00']),'unit':rng.choice(['C','C','F']),
       'ovens':[{'shelves':rng.choice([2,3])} for _ in range(2 if two else 1)],'rings':rng.choice([2,3,4]),'cooks':rng.choice([1,1,2]),'dishes':[]}
    for j in range(rng.randint(4,7)):
        kinds=[]
        steps=[]
        for _ in range(rng.choice([1,1,2,2,3])):
            k=rng.choice(['oven','oven','oven','hob','prep','rest','other'])
            s={'kind':k,'min':rng.choice([10,15,20,30,45,60,90])}
            if rng.random()<0.3: s['max']=s['min']+rng.choice([10,15,30])
            if k=='oven': s['temp']=rng.choice([160,180,200,220]); s['shelves']=rng.choice([1,1,2])
            if k=='hob': s['hands']=rng.random()<0.5; s['rings']=rng.choice([1,1,2])
            if rng.random()<0.3: s['wait']=rng.choice([0,15,30,60])
            if rng.random()<0.3: s['label']=rng.choice(['step A','step B'])
            steps.append(s)
        d={'name':f'D{j}','hold':rng.choice([0,0,15,30,60]),'steps':steps}
        r=rng.random()
        if r<0.12: d['readyBy']=rng.choice(['16:00','17:00','12:30'])
        elif r<0.25: d['serveAt']=rng.choice([30,45])
        if two and rng.random()<0.3: d['oven']=rng.randint(0,1)
        if rng.random()<0.1: d['top']=True
        if rng.random()<0.1: d['exact']=True
        m['dishes'].append(d)
    return m
def boxes(pg):
    return pg.evaluate("""()=>[...document.querySelectorAll('#live input[type=checkbox][data-k]')].map(x=>({k:x.dataset.k,c:x.checked,d:x.disabled}))""")
def getses(pg):
    s=pg.evaluate("localStorage.getItem('oven-cook-v1')"); return json.loads(s) if s else None
def bt(pg):
    return pg.evaluate("""()=>[...document.querySelectorAll('#live button[data-a]')].map(x=>[x.dataset.a,x.dataset.n,x.dataset.i,x.dataset.s,x.dataset.k])""")
def click(pg,a,n=None,i=None,s=None,k=None):
    sel=f'#live button[data-a="{a}"]'
    for nm,v in (('n',n),('i',i),('s',s),('k',k)):
        if v is not None: sel+=f'[data-{nm}="{v}"]'
    pg.locator(sel).first.click(); 
def run(seed, steps=40, log=False):
    rng=random.Random(seed); menu=gen(rng)
    out=[]
    with sync_playwright() as p:
        b,pg=mk(p,menu,'2026-12-25T11:00:00')
        try:
            pg.click('#cook'); pg.wait_for_timeout(300)
            if pg.locator('#cookstart button').count() and pg.locator('#cookstart').is_visible():
                pg.locator('#cookstart button[data-a="practise"]').click()
            lastplanAt=None; lastsig=None
            for it in range(steps):
                act=rng.random()
                try:
                    bx=[x for x in boxes(pg) if not x['d']]
                    bs=bt(pg)
                    kinds=[x[0] for x in bs]
                    if 'take' in kinds or 'dismiss' in kinds and any(x[0]=='take' for x in bs):
                        takes=[x for x in bs if x[0]=='take']
                        if rng.random()<0.85 and takes:
                            c=rng.choice(takes); click(pg,'take',n=c[1]); out.append('take'); 
                        else: click(pg,'dismiss'); out.append('dismiss')
                    elif 'dismiss' in kinds:
                        json.dump({'ses':getses(pg),'nowms':pg.evaluate('Date.now()'),'txt':pg.inner_text('#live'),'out':out[-3:]},open(f'noplan_{seed}_{it}.json','w')); click(pg,'dismiss'); out.append('dismiss(noplan)')
                        out.append('NOPLAN')
                    elif 'asplanned' in kinds and rng.random()<0.9:
                        a=rng.choice(['asplanned','justnow','justnow','cancelask']); click(pg,a); out.append(a)
                    elif act<0.35:
                        m=rng.choice([5,5,10,15,30,45]); adv(pg,m); out.append(f'adv{m}')
                    elif act<0.75 and bx:
                        # prefer unchecked in due/next area
                        un=[x for x in bx if not x['c']]
                        x=rng.choice(un) if un and rng.random()<0.9 else rng.choice(bx)
                        pg.locator(f'#live input[data-k="{x["k"]}"]').first.click(); out.append(('untick' if x['c'] else 'tick')+x['k'])
                    elif act<0.82 and any(x[0]=='longer' for x in bs):
                        c=rng.choice([x for x in bs if x[0]=='longer']); click(pg,'longer',n=c[1],i=c[2],s=c[3]); out.append(f'longer{c[2:]}')
                    elif act<0.9 and 'behind' in kinds:
                        click(pg,'behind'); out.append('behind')
                    elif act<0.93 and 'undo' in kinds:
                        click(pg,'undo'); out.append('undo')
                    elif act<0.96 and 'move' in kinds:
                        ses=getses(pg)
                        cur=pg.input_value('#newserve'); h,m_=map(int,cur.split(':')); t=(h*60+m_+rng.choice([-30,15,30,60,90]))%1440
                        pg.fill('#newserve',f'{t//60:02d}:{t%60:02d}'); click(pg,'move'); out.append(f'move{t}')
                    elif act<0.98:
                        pg.reload(); pg.wait_for_function("document.querySelector('#live') && !document.querySelector('#live').hidden",timeout=10000); out.append('reload')
                    else: adv(pg,5)
                    pg.wait_for_timeout(100)
                    try: wait_idle(pg)
                    except Exception: out.append('STUCK waiting'); break
                    ses=getses(pg)
                    if not ses: out.append('SES GONE'); break
                    sig=(ses['planAt'],ses['shift'],json.dumps(ses['plan']['chosen']))
                    if lastsig is None: lastsig=sig
                    if sig!=lastsig:
                        lastsig=sig
                        verdict=pg.inner_text('#verdict')
                        errs,iss=check(ses,verdict=verdict)
                        ents=pg.evaluate("()=>[...document.querySelectorAll('#steplist > li.ev')].map(li=>({time:li.querySelector('time').textContent,items:[...li.querySelectorAll('li')].map(x=>({text:x.innerText.trim(),checked:!!(x.querySelector('input')||{}).checked}))}))")
                        errs+=evcheck(ses,ents)
                        if errs:
                            print(f'SEED {seed} it {it} after {out[-1]} planAt={ses["planAt"]} shift={ses["shift"]}'); [print('  ',e) for e in errs[:8]]
                            json.dump({'ses':ses,'verdict':verdict,'log':out},open(f'fail_{seed}_{it}.json','w'))
                            return out
                except Exception as e:
                    print('EXC seed',seed,it,type(e).__name__,str(e)[:200]); out.append('EXC'); break
        finally: b.close()
    return out
if __name__=='__main__':
    for sd in range(int(sys.argv[1]),int(sys.argv[2])):
        o=run(sd, int(sys.argv[3]) if len(sys.argv)>3 else 40)
        print(sd,len(o),' '.join(map(str,o))[:300])
