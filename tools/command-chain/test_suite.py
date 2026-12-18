"""Exercise the full reporting path with deliberately synthetic draws.
No simulation, held-out policy or real benchmark result is used here.
"""
from argparse import Namespace
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

from recompute import full_tables, interval, substitutions
from direct import compare, district
from series import generate, V1
from suite import inputs, schedule


def draw_games(release):
    stats = dict(reviews=1 if release else 2, generalChoices=0, commanderChoices=0,
                 orders=0, routes=0, arrived=0, scoring=0, transfers=0, releases=0, reforms=0)
    return [dict(seat=i,tick=121,winner=2,reason='test',orders='fixture',
                 opponentOrders='fixture',digest='fixture',candidate=stats,opponent=stats,
                 membership=dict(moves=[],sizes={}),
                 directives={},tactics={},assignments={},points=None,margin=None,
                 **({'common':'fixture'} if release else {})) for i in (0,1)]


class LockedEvaluation(unittest.TestCase):
    def test_resampling(self):
        # Swapping both seats always keeps these two matches together.
        self.assertEqual(interval([.5]*40),[.5,.5])
        self.assertEqual(interval([0.,.5,1.]),[0.,1.])

    def test_direct_pairs(self):
        pin = 'a'*64
        def fixture(opening):
            jobs = generate(Namespace(plan='primary', candidate='neural-v2', opponent='command-rules'))
            for job in jobs:
                job.update(version=1, weights=pin, v1=V1, opening=opening,
                           games=draw_games(opening=='release'))
                for g in job['games']:
                    g.update(first='keep', opposingFirst='keep')
            return jobs
        extra = fixture('release')
        shared = district(extra, pin, 'command-rules', 'release')
        free = district(fixture('free'), pin, 'command-rules', 'free')
        reference = [dict(game) for game in shared]
        # Every pair swaps advantage between the two seats. Pairing should
        # yield an exact tie, which resampling individual games would miss.
        for g in shared:
            g['winner'] = 0
        result = compare(shared, free, reference)
        self.assertEqual(result['interval95'], [0,0])
        self.assertEqual((result['better'], result['worse']), (100,100))
        self.assertEqual(result['rows'][-1]['seed'], 30000099)
        reference[47]['common'] = 'wrong'
        with self.assertRaisesRegex(ValueError, 'Different state'):
            compare(shared, free, reference)
        extra[72]['opponent'] = 'fair'
        with self.assertRaisesRegex(ValueError, 'Unexpected head-to-head'):
            district(extra, pin, 'command-rules', 'release')
        with self.assertRaisesRegex(ValueError, 'Expected 100'):
            district(extra[:35], pin, 'command-rules', 'release')

    def test_null_substitutions(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            pin='d'*64
            command=['node','--import','tsx','tools/command-chain/shift-summary.ts',
                     '--root',tmp,'--selected',pin]
            for id,n in [('v3_district',100),('peer',40)]:
                shared=id=='v3_district'
                games=draw_games(shared)
                conditions=[]
                for g in games:
                    arm=dict(game=g,attempts=[],suppressed=0)
                    conditions.append(dict(normal=[],first=arm,all=arm))
                for label in ['selected','rules']:
                    learned=label=='selected'
                    with (root/f'{id}-{label}.jsonl').open('x') as out:
                        for i in range(n):
                            record=dict(version=1,weights=pin if learned else None,
                                        candidate='both' if learned else 'command-rules',
                                        opponent='fair',v1=V1,id=id,seed=32000000+i,
                                        opening='release' if shared else 'free',games=games,
                                        conditions=conditions)
                            print(json.dumps(record),file=out)
            summary=json.loads(subprocess.check_output(command))
            self.assertEqual(substitutions(root,summary,pin),1680)
            self.assertEqual(sum(s['gamesWithoutAttempt'] for s in summary['studies']),560)
            path=root/'v3_district-selected.jsonl'
            rows=[json.loads(s) for s in path.read_text().splitlines()]
            rows[-1]['conditions'][0]['all']['game']['digest']='wrong'
            path.write_text(''.join(json.dumps(r)+'\n' for r in rows))
            with self.assertRaisesRegex(ValueError,'Null effect'):
                substitutions(root,summary,pin)
            self.assertNotEqual(subprocess.run(command,capture_output=True).returncode,0)

    def test_pins(self):
        with TemporaryDirectory() as tmp:
            paths, rows = {}, []
            for key in ['selected','teacher','untrained']:
                file = Path(tmp)/key
                file.write_bytes(key.encode())
                rows.append(dict(name=key, weights=sha256(file.read_bytes()).hexdigest()))
                paths[key] = file
            data = dict(confirmation=rows, selected=rows[0], shortlist=['selected'])
            self.assertEqual(len(inputs(data,paths)),3)
            paths['teacher'].write_bytes(b'changed')
            self.assertRaises(ValueError,inputs,data,paths)
            data['selected'] = rows[1]
            self.assertRaises(ValueError,inputs,data,paths)

    def test_all_draw_fixture(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            pins = {'selected':'a'*64, 'teacher':'b'*64, 'untrained':'c'*64}
            command = ['node','--import','tsx','tools/command-chain/evaluation.ts','--root',tmp]
            for name,pin in pins.items():
                command += ['--'+name,pin]
            for plan, alias, player, rival, source in schedule():
                settings = Namespace(plan=plan, candidate=player, opponent=rival)
                with (root/f'{plan}-{alias}.jsonl').open('x') as out:
                    for job in generate(settings):
                        release = job['opening']=='release'
                        games = draw_games(release)
                        print(json.dumps(dict(**job, v1=V1, version=1,weights=pins.get(source),
                                              games=games)),file=out)
            result = json.loads(subprocess.check_output(command))
            self.assertEqual((result['pairs'],result['games']),(2944,5888))
            self.assertEqual(result['primary']['verdict'],'inconclusive')
            self.assertEqual(result['primary']['interval95'],[.5,.5])
            self.assertEqual(result['primary']['draws'],200)
            self.assertEqual(result['primary']['factorial']['interaction']['effect'],0)
            self.assertEqual(len(result['transfer']),3)
            self.assertEqual(len(result['field']),4)
            self.assertEqual(full_tables(root,result,pins),5888)
            result['primary']['controls']['memoryless']['candidateMinusControl']['better']=1
            with self.assertRaisesRegex(ValueError,'Paired counts'):
                full_tables(root,result,pins)
            table = root/'primary-rules.jsonl'
            table.write_bytes(b''.join(table.read_bytes().splitlines(keepends=True)[:-1]))
            bad = subprocess.run(command,capture_output=True)
            self.assertNotEqual(bad.returncode,0)
            self.assertIn(b'Incomplete',bad.stderr)


if __name__=='__main__':
    unittest.main()
