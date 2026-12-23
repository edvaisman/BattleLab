"""One fixed report gate, a second signal and a blanket rule on fresh starts."""
import argparse
from functools import partial
import gzip
from hashlib import sha256
from pathlib import Path

from field_archive import lines, save, PROOF
from field_compare import seal, verify
from field_credit import BELLS, SALT, NORTH, RELEASED, PIN, checksum, collect, read
from field_verify import get, require, unpack


MODEL = '90550abde5ea28829e83ecc0106cf957e4b68f284df63c6d999ca535168d57d7'
ROOT = PROOF/'pressure'
ARMS = ('original','pressure','history','losses','any')
BOARDS = (BELLS,SALT,NORTH)
STUDIES = [('primary','corrected'),('transfer','corrected'),('transfer','released')]


def fixtures(stage):
    blocks = [(BELLS,53_070_000,256)] if stage == 'primary' else [
        (board, 53_071_000+1000*i, 40) for i,board in enumerate(BOARDS)]
    return [dict(id=board,rival=rival,seed=start+i,seat=s) for board,start,n in blocks
            for i in range(n) for rival in ('command-rules','neural-v2') for s in (0,1)]


def arms(stage):
    return ARMS if stage=='primary' else ARMS[:2]


def label(mail):
    return mail[0]['cause'] if len(mail)==1 else 'multiple' if mail else 'empty-mail'


def check_mail(tick,mail):
    for m in mail:
        require(m['source']>=0 and tick-180<=m['observed']<=m['arrives']<=tick
                and m['cause'] in ('losses','pressure','blocked','empty','withdrawal','partner','deadline'),
                'Expired, pending or invalid dispatch')


def check(job,row,pin,stage):
    require(all(row[k]==v for k,v in job.items()) and row['weights']==pin, 'Wrong game or weights')
    base=row['original']
    if stage=='primary':
        other=row['history']
        require(other.get('first')==base.get('first') and other.get('mail')==base.get('mail')
                and base['kept']==0 and other['eligible']==other['kept'] and
                bool(base['eligible'])==bool(other['eligible'])==('first' in base)==('mail' in base),
                'Offline history mismatch')
        if base['eligible']:
            candidate=base['first']
            check_mail(candidate['tick'],base['mail'])
            require(candidate['slot']>=0 and candidate['tick']%100==20 and candidate['tasks']
                    and candidate['tick']<=base['match']['base']['ticks'], 'Bad first review')
        else:
            require(other==base, 'Null history changed play')
    for gate in arms(stage):
        arm=row[gate]
        m=arm['match']
        verify(job,dict(**m,player=gate,weights=pin),pin,gate)
        require(m['first']==base['match']['first'], 'Changed opening')
        if gate=='original':
            continue
        if gate=='history':
            n=arm['kept']
        else:
            n=0
            last=(-1,-1)
            for e in arm['log']:
                key=e['tick'],e['slot']
                require(key>last and key[0]%100==20 and key[0]<=m['base']['ticks'] and key[1]>=0
                        and e['targets'] and e['orders']>=len(e['targets']) and len(e['input'])==16
                        and e['idx']>=0,'Invalid intervention')
                last=key
                check_mail(e['tick'],e['mail'])
                require(all(u['distance']>12 and 0<u['last']<e['tick'] and
                            len(u['goal'])==2 and u['unit']>=0 for u in e['targets']), 'Bad target')
                require(e['kept']==(gate=='any' or gate==label(e['mail'])), 'Gate ignored')
                n+=e['kept']
        if not n:
            require(m==base['match'], 'Null intervention changed match')
        else:
            require(m['orders']!=base['match']['orders'], 'Accepted orders unchanged after intervention')
    if stage=='primary':
        for a,b in [('pressure','losses'),('pressure','any'),('losses','any')]:
            x,y=row[a],row[b]
            for e,f in zip(x['log'],y['log']):
                require({k:v for k,v in e.items() if k!='kept'}==
                        {k:v for k,v in f.items() if k!='kept'}, 'Inputs diverged before treatment')
                if e['kept']!=f['kept']:
                    break
            else:
                require(x==y,'Equal interventions should reproduce')


def source(root,team):
    if team=='released':
        require(checksum(RELEASED)==PIN,'Released model changed')
        return RELEASED
    data=gzip.decompress((PROOF/'timing/decision-40.json.gz').read_bytes())
    require(sha256(data).hexdigest()==MODEL, 'Update 40 changed')
    path=root/'corrected.json'
    save(path,data)
    return path


def play(root,stage,team,workers):
    jobs=fixtures(stage)
    source_path=source(root,team)
    target=root/(stage+'-'+team)
    fn=partial(check,stage=stage)
    collect(target,jobs,source_path,workers,script='pressure/worker',check=fn,args=(stage,))
    return list(read(target,jobs,checksum(source_path),fn))


def archive(stage,team,rows):
    stem=stage+'-'+team
    parts=[lines(ROOT/(stem+f'-{1+i//160}.jsonl.gz'),rows[i:i+160]) for i in range(0,len(rows),160)]
    seal(ROOT/(stem+'.json'),parts)


def validate(stage,team):
    stem=stage+'-'+team
    rows=unpack(ROOT,get(ROOT/(stem+'.json')))
    for job,row in zip(fixtures(stage),rows,strict=True):
        check(job,row,PIN if team=='released' else MODEL,stage)
    if team=='released':
        for a,b in zip(rows[2::4],rows[3::4],strict=True):
            x,y=[row['original']['match'] for row in (a,b)]
            require(x['base']['digest']==y['base']['digest'] and x['orders']==y['reply'] and
                    x['reply']==y['orders'] and x['base']['score']+y['base']['score']==1, 'Mirror failed')
    return rows


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run',type=Path)
    parser.add_argument('--workers',type=int,default=2)
    cfg=parser.parse_args()
    for stage,team in STUDIES:
        if cfg.run:
            archive(stage,team,play(cfg.run,stage,team,cfg.workers))
        print('Validated',stage,team,len(validate(stage,team)),flush=True)
