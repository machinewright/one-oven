import math, json
def sl(m): return math.ceil(max(0,m)/5)
def timeline(ses):
    return ses['temps']
def temp_hist(ses, o, t):
    cur=0
    for x in ses['temps']:
        if x['oven']==o and x['slot']<=t: cur=x['temp']
    return cur
def temp_at(ses, plan, now, o, t):
    if t<now: return temp_hist(ses,o,t)
    for r in plan['sched'][o]:
        if r['from']<=t<r['to']: return r['temp']
    return None  # unconstrained: planner doesn't care
def check(ses, now_override=None, verdict=''):
    errs=[]; plan=ses['plan']; menu=ses['menu']; now=ses['planAt'] if now_override is None else now_override
    S=ses['before']//5+ses['shift']
    if plan['P']['S']!=S: errs.append(f"P.S {plan['P']['S']} != {S}")
    ticks=ses['ticks']; ovens=menu['ovens']
    byidx={d['index']:(d,plan['chosen'][pi]) for pi,d in enumerate(plan['dishes'])}
    use={}
    def add(k,t,n,fx=False):
        use.setdefault(k,{}); u=use[k].setdefault(t,[0,0]); u[0]+=n; u[1]+=0 if fx else 1
    issues={}
    for i,md in enumerate(menu['dishes']):
        if md.get('off'): 
            if i in byidx: errs.append(f"dish {i} off but in plan")
            continue
        started=[ticks.get(f's:{i}:{k}') for k in range(len(md['steps']))]
        if i not in byidx:
            errs.append(f"dish {md['name']} lost from plan (started={started})"); continue
        d,o=byidx[i]
        if o['dropped']:
            if any(x is not None for x in started): errs.append(f"{md['name']} started yet dropped")
            issues.setdefault(md['name'],[]).append('dropped'); continue
        n=len(md['steps']); st=o['steps']
        if len(st)!=n: errs.append(f"{md['name']}: {len(st)} steps vs {n}"); continue
        k0=0
        while k0<n and started[k0] is not None: k0+=1
        for k in range(n):
            s=md['steps'][k]; a,b=st[k]['from'],st[k]['to']
            mn=sl(s['min']); mx=max(mn,sl(s.get('max',s['min'])))
            if k<k0 and a!=started[k]: errs.append(f"{md['name']} step{k} start {a} != ticked {started[k]}")
            if k>=k0:
                if a<now: errs.append(f"{md['name']} step{k} starts {a} < now {now}")
                if b-a<mn: errs.append(f"{md['name']} step{k} short {b-a}<{mn}")
                if b-a>mx: issues.setdefault(md['name'],[]).append(f'long{k}')
                if b-a<mn: pass
            else:
                ended=ticks.get(f'e:{i}:{k}')
                if k==k0-1 and ended is None and s['kind']=='oven' and b<now: errs.append(f"{md['name']} running step{k} ends {b}<now {now}")
                if k==k0-1 and ended is None and b-a<mn: errs.append(f"{md['name']} running step{k} cut short {b-a}<{mn} (from {a} to {b}, now {now})")
                if ended is not None and b!=max(ended,a): errs.append(f"{md['name']} step{k} end {b} != ticked {ended}")
            if k and a<st[k-1]['to']: errs.append(f"{md['name']} step{k} overlaps previous")
            if k and k>=k0:
                gap=a-st[k-1]['to']
                if gap>sl(md['steps'][k-1].get('wait',0)): issues.setdefault(md['name'],[]).append(f'wait{k}')
            if s['kind']=='oven':
                for t in range(max(a,now),b): add(('o',st[k]['oven']),t,s.get('shelves',1),k<k0)
                for t in range(a,b):
                    if t>=now and k>=k0 or True:
                        if t<now and k>=k0: continue
                        tmp=temp_at(ses,plan,now,st[k]['oven'],t)
                        rng=o['ranges'][k] if o.get('ranges') else None
                        lo,hi=(s['temp'] if isinstance(s['temp'],list) else [s['temp']]*2) if isinstance(s['temp'],list) else (s['temp'],s['temp'])
                        if t>=now and tmp is None: errs.append(f"{md['name']} step{k} slot{t}: oven unconstrained?!"); break
                        if t>=now and tmp is not None and not (lo<=tmp<=hi):
                            if not (rng and rng[0]<=tmp<=rng[1]): errs.append(f"{md['name']} step{k} slot{t} temp {tmp} outside plan range {rng}")
                            issues.setdefault(md['name'],[]).append(f'temp{k}'); break
                        if t<now and tmp is not None and not (lo<=tmp<=hi) and k<k0:
                            pass
                # preheat
                prev=md['steps'][k-1] if k else None
                cont= prev and prev['kind']=='oven' and st[k-1]['oven']==st[k]['oven'] and st[k-1]['to']==a
                ph=3
                if not cont and a>=now and k>=k0:
                    for t in range(max(0,a-ph),a):
                        tmp=temp_at(ses,plan,now,st[k]['oven'],t)
                        if tmp is None and t>=now: errs.append(f"{md['name']} step{k}: no temp known at preheat slot {t}")
                        elif tmp is not None and not (lo-0<=tmp or True) : pass
                        if tmp is not None and t<now and not (lo<=tmp<=hi) and (o['ranges'][k][0]>tmp or o['ranges'][k][1]<tmp):
                            errs.append(f"{md['name']} step{k}: UNHEATED oven at past slot {t} temp {tmp} need {o['ranges'][k]} (start {a}, now {now})")
                        if tmp is not None and t>=now and not (o['ranges'][k][0]<=tmp<=o['ranges'][k][1]):
                            errs.append(f"{md['name']} step{k}: preheat slot {t} temp {tmp} outside {o['ranges'][k]}")
            elif s['kind']=='hob':
                for t in range(max(a,now),b): add('hob',t,s.get('rings',1),k<k0)
            if s['kind']=='prep' or (s['kind']=='hob' and s.get('hands')):
                for t in range(max(a,now),b): add('hands',t,1,k<k0)
        end=st[-1]['to']
        serve=S+int(md.get('serveAt',0)//5) if not md.get('readyBy') else None
        dserve=d['serve']
        if end>dserve and not md.get('readyBy'): errs.append(f"{md['name']} done {end} after its serve {dserve}")
        if md.get('readyBy') and end>dserve: issues.setdefault(md['name'],[]).append('readyby')
        if not md.get('readyBy') and dserve-end>sl(md.get('hold',0)): issues.setdefault(md['name'],[]).append('hold')
    caps={'hob':menu['rings'],'hands':menu['cooks']}
    for o_,ov in enumerate(ovens): caps[('o',o_)]=ov['shelves']
    for k,m in use.items():
        for t,n in m.items():
            if n[0]>caps[k] and n[1]>0: errs.append(f"over capacity {k} slot {t}: {n}>{caps[k]}"); break
    # verdict mention
    if verdict is not None:
        for name,iss in issues.items():
            if name not in verdict: errs.append(f"compromise not listed for {name}: {iss}")
    return errs, issues
