import { describe, expect, it } from 'vitest';
import { CommandRoomSession as Session } from '../apps/web/src/commandRoom/engine.js';
import { SEED_D148_DEFAULT, TRUE_SYMMETRIC_ARENA_IDS } from '../apps/web/src/commandRoom/types.js';
import { renderCommandRoomMarkup } from '../apps/web/src/commandRoom/render.js';
import { verifyCheckpointJson } from '../apps/web/src/commandRoom/checkpoint.js';
import { exportAarJson, verifyAarJson } from '../apps/web/src/commandRoom/aarExport.js';
import { importChallengeCode } from '../apps/web/src/commandRoom/challenge.js';
import { MlpRefusalGateV4, getSharedMlpRefusalGateV4 } from '../packages/simulation-core/src/v4/d89_campaign_neural_nemesis/mlpRefusalGateV4.js';

const opening = {
  seed: SEED_D148_DEFAULT, fieldOrders: true, symmetricArenaMode: true,
  symmetricArenaId: 'v4_true_symmetric_ridge', aiDoctrine: 'theater_meta_router_v4',
} as const;

function resume(original: Session): Session {
  const restored = new Session();
  const result = restored.importCheckpoint(original.exportCheckpoint());
  if (!result.ok) throw new Error(result.error);
  expect(restored.getStateHash()).toBe(original.getStateHash());
  return restored;
}

describe('V4 playable release', () => {
  it('keeps evaluation frozen while the independent training path reproduces all 462 values to numerical precision', () => {
    const trained = new MlpRefusalGateV4();
    const published = getSharedMlpRefusalGateV4();
    expect(trained.refuseThreshold).toBe(published.refuseThreshold);
    for (const key of ['W1', 'b1', 'W2', 'b2'] as const) {
      expect(trained[key].length).toBe(published[key].length);
      expect(Math.max(...trained[key].map((x, i) => Math.abs(x - published[key][i])))).toBeLessThan(1e-10);
    }
  });

  it('retains first strategy, gate, repeated orders and pending commands through two saves and continued play', () => {
    const original = new Session(opening);
    original.stepTicks(20);
    original.setAiDoctrine('scripted');
    original.setRefusalGateMode('mlp_v4');
    original.issueFieldOrder('hold', 2);
    original.issueFieldOrder('release', 2);
    original.issueFieldOrder('hold', 2);
    expect(original.issueFieldOrder('join', 10)).toBe(false);
    expect(original.issueFieldOrder('supply-north', 1)).toBe(false);
    const copy = resume(original);
    expect(copy.getState().snapshot.units[2].waitingOrder).toBe('hold');
    for (const s of [original, copy]) {
      s.stepTicks(20);
      s.setAiDoctrine('theater_meta_router_v4');
      s.setRefusalGateMode('rules');
      s.stepTicks(60);
    }
    expect(copy.getState().snapshot.units[2].fieldOrder).toBe('hold');
    expect(copy.getStateHash()).toBe(original.getStateHash());
    const twice = resume(copy);
    twice.stepTicks(25);
    original.stepTicks(25);
    expect(twice.getStateHash()).toBe(original.getStateHash());
    expect(twice.getState().lastNeuralDecision).toEqual(original.getState().lastNeuralDecision);
    expect(twice.getState().snapshot.field).toEqual(original.getState().snapshot.field);
  }, 60000);

  it('keeps the timeline independent of display cadence and commits a save only after the entire replay', () => {
    const running = new Session(opening);
    running.issueFieldOrder('join', 1);
    for (let i = 0; i < 60; i++) running.stepTicks(1, false);
    expect(running.getReplayFrames().map(f => f.tick)).toEqual([0, 20, 40, 60]);
    const paused = new Session({ ...opening, seed: opening.seed + 7 });
    const before = paused.exportCheckpoint();
    const restore = paused.restoreSteps(running.exportCheckpoint());
    expect(restore.next().value).toEqual({ tick: 10, total: 60 });
    restore.return({ ok: false, error: 'Cancelled' });
    expect(paused.exportCheckpoint()).toBe(before);
    const verified = resume(running);
    expect(verified.getReplayFrames().map(f => f.tick)).toEqual([0, 20, 40, 60]);
    expect(JSON.parse(verified.exportCheckpoint()).stateHash).toMatch(/^[a-f0-9]{16}$/);
    const view = renderCommandRoomMarkup(verified.getState());
    expect(view).toContain('Reveal both sides');
    expect(view).not.toContain('id="cr-combined-ops-inspector"');
    verified.setSpectator(true);
    expect(renderCommandRoomMarkup(verified.getState())).toContain('id="cr-combined-ops-inspector"');
  });

  it('restores the old desk after a mid-battle switch, then clears state when changing missions', () => {
    const s = new Session({ seed: SEED_D148_DEFAULT });
    s.stepTicks(20);
    s.setAiDoctrine('theater_meta_router_v4');
    s.stepTicks(20);
    resume(s);
    s.setSymmetricArenaMode(true, 'v4_true_symmetric_crossing', true);
    s.issueFieldOrder('join');
    s.stepTicks(20);
    s.setMode('rescue');
    const state = s.getState();
    expect(state.symmetricArenaMode || state.fieldOrders).toBe(false);
    expect(state.lastNeuralDecision).toBeNull();
    expect(state.decisionsIssued).toBe(0);
    expect(JSON.parse(s.exportCheckpoint()).commandLog).toEqual([]);
    s.applyIntentPlan('rescue-escort');
    s.stepTicks(58);
    const noAction = resume(s);
    s.rerouteToEastFord();
    const saved = resume(s);
    expect(saved.getState().snapshot.waypoints).toHaveLength(1);
    for (const game of [saved, noAction]) game.stepTicks(202);
    expect(saved.getState().rescue.rescuedHeadcount).toBe(150);
    expect(noAction.getState().rescue.rescuedHeadcount).toBe(0);
  }, 60000);

  it('restores the campaign ledger and puzzle choice without inheriting previous maps', () => {
    const s = new Session(opening);
    s.setMode('campaign');
    s.stepTicks(40);
    s.advanceCampaignEngagement('eng-2-crossroads');
    s.stepTicks(60);
    s.advanceCampaignEngagement('eng-3-rally-mill');
    expect(s.getState().campaign.day).toBe(3);
    expect(resume(s).getState().campaign).toEqual(s.getState().campaign);
    const fork = new Session(opening);
    expect(fork.importCampaignForkToken(s.exportCampaignForkToken()).ok).toBe(true);
    expect(fork.getState().campaign).toEqual(s.getState().campaign);
    fork.selectPuzzle('d70-v5-report-conditioned-flank');
    fork.submitPuzzleChoice('candidate');
    fork.revealPuzzleOutcome();
    expect(resume(fork).getState().puzzle).toEqual(fork.getState().puzzle);
  }, 60000);

  it.each(TRUE_SYMMETRIC_ARENA_IDS)('uses the physical map in orders, scores, reports and challenge codes on %s', (arena) => {
    const s = new Session({ ...opening, symmetricArenaId: arena });
    const obs = s.getEnemyFogObservation();
    const isSupply = arena.endsWith('supply');
    const isRidge = arena.endsWith('ridge');
    expect(obs.theater).toBe(isSupply ? 'supply_lines' : isRidge ? 'contested_ridge' : 'river_crossing');
    const other = new Session({ mode: 'rescue' });
    expect(other.importChallenge(s.exportChallenge()).ok).toBe(true);
    expect(other.getStateHash()).toBe(s.getStateHash());
    expect(other.getState().fieldOrders).toBe(true);
    expect(other.getState().symmetricArenaId).toBe(arena);
    expect(other.getState().snapshot.objectives).toHaveLength(isSupply ? 5 : 1);
    if (isSupply) expect(s.issueFieldOrder('supply-west', 2)).toBe(true);
    s.stepTicks(2);
    expect(s.getState().lastNeuralDecision?.resolvedDoctrine).toBe(isRidge ? 'attention_v2' : 'rules_baseline');
    expect(verifyAarJson(s.exportAarJson()).ok).toBe(true);
    const aar = s.getState().aar;
    expect(verifyAarJson(exportAarJson({ ...aar, resolvedDoctrine: 'scripted', resolvedWeightDigest: 'scripted_0p' })).ok).toBe(false);
    const impossible = structuredClone(aar);
    impossible.sides[0].alive++;
    expect(verifyAarJson(exportAarJson(impossible)).ok).toBe(false);
    expect(resume(s).getState().symmetricArenaId).toBe(arena);
  }, 30000);

  it('rejects duplicate keys including escapes, invalid integers, oversized UTF8 and coordinate aliases', () => {
    const s = new Session({ seed: SEED_D148_DEFAULT });
    const cp = s.exportCheckpoint();
    expect(verifyCheckpointJson(cp.replace('{', '{"s\\u0065ed":0,')).ok).toBe(false);
    expect(verifyCheckpointJson(cp.replace('"decisionsIssued":0', '"decisionsIssued":-0')).ok).toBe(false);
    expect(verifyAarJson(s.exportAarJson().replace('{', '{"extra":"' + '橋'.repeat(23000) + '",')).ok).toBe(false);
    const challenge = JSON.parse(s.exportChallenge());
    challenge.waypoints = [{ x: 9999, z: 0 }];
    expect(importChallengeCode(JSON.stringify(challenge))).toMatchObject({ ok: false, error: expect.stringContaining('map range') });
  });

  it('moves the same spears toward the objective, stops them or actually withdraws them on the same tick', () => {
    const start = new Session(opening);
    start.stepTicks(200);
    const position = (s: Session) => s.getState().snapshot.units.find(u => u.index === 1)!.z;
    const z = position(start);
    const run = (command: 'join' | 'hold' | 'return') => {
      const game = resume(start);
      game.issueFieldOrder(command, 1);
      game.stepTicks(200);
      expect(game.getState().snapshot.units[1].fieldOrder).toBe(command);
      return position(game);
    };
    const advance = run('join'), hold = run('hold'), retreat = run('return');
    expect(advance).toBeLessThan(hold - 5);
    expect(retreat).toBeGreaterThan(hold + 5);
    expect(retreat).toBeGreaterThan(z);
  }, 120000);
});
