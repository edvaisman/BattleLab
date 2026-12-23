"""Tests for the seat-paired estimator independent of the live results."""
import unittest

import fresh


class Fresh(unittest.TestCase):
    def test_interactions(self):
        data={k:[] for k in ('released',*fresh.ARMS)}
        for field in fresh.FIELDS:
            for j in range(32):
                for seat in (0,1):
                    for key,rows in data.items():
                        win=(seat==0 or key in ('commander1','titan2'))
                        rows.append(dict(board=field,seat=seat,seed=j,tally=[int(win),0,int(not win)]))
        est=fresh.intervals(fresh.paired(data),100)
        self.assertEqual(est['commander1']['central95'],[.5,.5])
        self.assertEqual(est['interaction1']['delta'],-.5)
        self.assertEqual(est['interaction2']['delta'],.5)
        self.assertEqual(est['wave2PairMinusWave1Pair']['delta'],.5)
        data['commander2'][7]['seed']=8
        with self.assertRaisesRegex(ValueError,'Unpaired'):
            fresh.paired(data)

    def test_shared_resampling_and_field_weights(self):
        pools={k:[(v, -v, 0, 0, 0, 0, 0, 0, 0) for v in ([.5]*32 if i<2 else [-.5]*32)]
               for i,k in enumerate(fresh.FIELDS)}
        e=fresh.intervals(pools,100)
        self.assertEqual(e['commander1']['central95'],[0,0])
        pools[fresh.FIELDS[1]][:16]=[(-.5,.5,0,0,0,0,0,0,0)]*16
        e=fresh.intervals(pools,100)
        self.assertEqual(e['general1']['central95'],[-v for v in e['commander1']['central95'][::-1]])
        self.assertEqual(e['commander1']['delta'],.125)

    def test_no_changes_to_registered_starts(self):
        jobs=[j for j,_ in fresh.schedule('fresh')]
        self.assertEqual(len(jobs),1672)
        mirrors=[j for j in jobs if j['team']=='released']
        self.assertEqual([(j['id'],j['seed'])for j in mirrors],
                         [(field,38_000_000+1000*i+offset)
                          for i,field in enumerate(fresh.FIELDS) for offset in range(32)])
        self.assertEqual(len([j for j in jobs if j['team']=='routed']),8)
