import re, math
def sl(m): return math.ceil(max(0,m)/5)
def parse_time(h,serve,S,shift_slots_before):
    pass
def evcheck(ses, entries, now=None, tol=1.5):
    """entries: [{time:'H:MM', items:[{text,checked,disabled}]}] from #steplist. Simulate the oven as the cook would set it."""
    errs=[]; plan=ses['plan']; menu=ses['menu']; now=ses['planAt'] if now is None else now
    S=plan['P']['S']; serve=menu['serve']; sh,sm=map(int,serve.split(':')); servemin=sh*60+sm
    F=menu.get('unit')=='F'
    def slot_of(tstr):
        h,m=map(int,tstr.split(':')); mm=h*60+m
        # slot s: minute = servemin + (s - S + shift)*5 mod 1440
        d=(mm-servemin)%1440; 
        base=S - (ses['shift']) # since lastP.shift added : minute=servemin+(s-S+shift)*5
        base=S-ses['shift']
        # candidate s = base + d/5 - 288*k, pick in [-100, S+30]
        c=base+d//5
        while c>S+40: c-=288
        return c
    nov=len(menu['ovens'])
    ev=[]
    for en in entries:
        t=slot_of(en['time'])
        for it in en['items']:
            m=re.match(r'Turn (the oven|the main oven|the second oven) (on to|up to|down to|off)\s*(\d+)?',it['text'])
            if m:
                o=1 if 'second' in m.group(1) else 0
                temp=0 if m.group(2)=='off' else int(m.group(3))
                if F and temp: temp=(temp-32)*5/9
                ev.append((t,o,temp,it['checked'],it['text']))
    def hist(o,t):
        cur=0
        for x in ses['temps']:
            if x['oven']==o and x['slot']<=t: cur=x['temp']
        return cur
    T={}
    for o in range(nov):
        cur=hist(o,now); tl={}
        fut=[e for e in ev if e[1]==o and e[0]>=now and not e[3]]
        for t in range(now,plan['P']['end']+1):
            for e in fut:
                if e[0]==t: cur=e[2]
            tl[t]=cur
        T[o]=tl
    byidx={d['index']:(d,plan['chosen'][pi]) for pi,d in enumerate(plan['dishes'])}
    for i,md in enumerate(menu['dishes']):
        if i not in byidx: continue
        d,o=byidx[i]
        if o['dropped']: continue
        n=len(md['steps'])
        for k,s in enumerate(md['steps']):
            if s['kind']!='oven': continue
            st=o['steps'][k]; rng=o['ranges'][k]
            if ses['ticks'].get(f'e:{i}:{k}') is not None and st['to']<=now: continue
            for t in range(max(now,st['from']),st['to']):
                tt=T[st['oven']].get(t)
                if tt is None: continue
                if not (rng[0]-tol<=tt<=rng[1]+tol):
                    errs.append(f"{md['name']} step{k} slot{t}: events leave oven {st['oven']} at {tt:.0f}, step wants {rng}"); break
    return errs
