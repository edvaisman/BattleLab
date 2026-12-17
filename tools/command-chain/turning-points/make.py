import gzip,base64,hashlib,pathlib,json,itertools,sys
from collections import Counter
here=pathlib.Path(__file__).parent
if len(sys.argv) != 3:
    raise SystemExit('Expected the evidence directory and the output HTML path')
root=pathlib.Path(sys.argv[1])
out=pathlib.Path(sys.argv[2])
def pack(raw):
    return base64.b64encode(gzip.compress(raw,7,mtime=0)).decode()
def load(file):
    return (here/file).read_text()
weights=hashlib.sha256((root/'frozen/guided-20.json').read_bytes()).hexdigest()
assert weights == '89f00783e781d3bcd96eaea600789e1e873f37b4236959823f79439192cdaa5a'
with (root/'preferences.jsonl').open() as f:
    examples=list(map(json.loads,itertools.islice(f,512)))
assert len(examples)==512
observed=[]
for i,r in enumerate(examples):
    assert r['reference']==weights
    for b in r['branches']:
        a=r['base']
        q=b['result']
        observed.append([i,r['id'],r['seed'],r['seat'],r['opening'],b['role'],b['slot'],b['tick'],b['labels'][b['chosen']],b['labels'][b['alternative']],b['changedOrders'],a['winner'],q['winner'],a['score'],q['score'],b['prefix'],a['digest'],q['digest']])
assert Counter(x['seed'] for x in examples)==Counter({9000000+i:16 for i in range(32)})
assert len({(e['id'],e['seed'],e['seat'],e['opening']) for e in examples})==512
assert len(observed) == 975
columns=['row','board','seed','seat','opening','role','commander','tick','choice','alternate','changed_orders','winner_choice','winner_alternate','score_choice','score_alternate','before_hash','choice_hash','alternate_hash']
cases={}
for i in [37,38,61,188,101,123]:
    raw=(root/'aligned'/f'{i}.json').read_bytes()
    d=json.loads(raw)
    assert d['index']==i and d['hash']==weights
    refs=[r for r in observed if r[0]==i and r[5]==d['role']]
    assert len(refs)==1
    ref=refs[0]
    assert ref[10] and ref[11]!=ref[12] and ref[7]==d['tick']
    assert ref[-3:]==[d['prefix'],*[a['result']['digest'] for a in d['arms']]]
    for a in d['arms']:
        assert a['result']['ticks']==a['frames'][-1]['tick']
        assert set(e['tick'] for e in d['changes'].values()) <= {f['tick'] for f in a['frames']}
        for f in a['frames']:
            assert len(base64.b64decode(f['people']))==4*sum(u[3] for u in f['units'])
    cases[i]=pack(raw)
payload=json.dumps(dict(cases=cases,table=observed,columns=columns),separators=(',',':')).replace('<',r'\u003c')
out.write_text(load('index.html').replace('/*CSS*/',load('style.css')).replace('/*DATA*/',payload).replace('/*JS*/',load('turns.js')))
print(len(examples),len(observed),len(cases),out.stat().st_size)
for k in ['general','commander']:
    rr=[r for r in observed if r[5]==k]
    print(k,len(rr),sum(r[10] for r in rr),sum(r[14]>r[13] for r in rr),sum(r[14]<r[13] for r in rr))
print(hashlib.sha256(out.read_bytes()).hexdigest(),out.name)
