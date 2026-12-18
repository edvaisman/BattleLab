import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  enableReliefHandover,
  isReliefHandoverEnabled,
  reliefArrivalSpan,
} from '../packages/simulation-core/src/v3/reliefHandover.js';
import { schedule } from '../tools/profiles/league.js';

describe('footprint-aware relief handover candidate (independent field follow-up)', () => {
  it('computes bounded footprint-aware arrival spans and isolates opt-in per simulation instance', () => {
    const game = schedule('league')[0];
    const cfgA = structuredClone(game);
    cfgA.mission!.commandRules = 'profiles-v4';
    const simA = new BattleSimulation(cfgA, false);
    const simB = new BattleSimulation(structuredClone(cfgA), false);
    enableReliefHandover(simA);

    expect(isReliefHandoverEnabled(simA)).toBe(true);
    expect(isReliefHandoverEnabled(simB)).toBe(false);

    const span = reliefArrivalSpan(simA.formations[0], simA.formations[1]);
    expect(span).toBeGreaterThanOrEqual(12);
    expect(span).toBeLessThanOrEqual(22);
  });

  it('completes blocked reliefs on 18100001_daring-v1_balanced-v1 with zero coverage gaps and deterministic resume', () => {
    const game = schedule('league').find(
      (g) =>
        g.seed === 18100001 &&
        g.mission?.generals?.[0] === 'daring-v1' &&
        g.mission?.generals?.[1] === 'balanced-v1',
    )!;
    expect(game).toBeDefined();

    const run = (optIn: boolean) => {
      const cfg = structuredClone(game);
      cfg.mission!.commandRules = 'profiles-v4';
      let w = new BattleSimulation(cfg, false);
      if (optIn) enableReliefHandover(w);
      let completed = 0;
      let coverageGap = 0;
      let resumed = false;
      const active = new Map<number, { tick: number; partner: number; done: boolean }>();

      while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
        w.step();
        for (const f of w.formations) {
          const i = f.index;
          const g = w.mission!.current.groups[i];
          const v = g.field!;
          const isRally = v.order.task === 'rally' && v.order.partner >= 0;
          const prev = active.get(i);
          if (isRally && (!prev || prev.tick !== v.order.tick || prev.partner !== v.order.partner)) {
            active.set(i, { tick: v.order.tick, partner: v.order.partner, done: false });
          }
          const cur = active.get(i);
          if (cur && !cur.done && v.handedOver) {
            cur.done = true;
            completed++;
            const partnerGroup = cur.partner >= 0 ? w.mission!.current.groups[cur.partner] : null;
            if (v.inside > 0 && (!partnerGroup || partnerGroup.field!.inside <= 0)) coverageGap++;
            if (optIn && !resumed && w.winnerArmyId < 0) {
              const digest = w.getStateDigest();
              const fresh = new BattleSimulation(structuredClone(cfg), false);
              enableReliefHandover(fresh);
              fresh.resumeMission(structuredClone(w.captureSnapshot()));
              expect(fresh.getStateDigest()).toBe(digest);
              w = fresh;
              resumed = true;
            }
          }
          if (!isRally && cur) active.delete(i);
        }
      }
      return { completed, coverageGap, resumed, digest: w.getStateDigest() };
    };

    const base = run(false);
    const cand = run(true);
    expect(base.completed).toBe(0);
    expect(cand.completed).toBeGreaterThanOrEqual(2);
    expect(cand.coverageGap).toBe(0);
    expect(cand.resumed).toBe(true);
    expect(cand.digest).not.toBe(base.digest);
  }, 90_000);
});
