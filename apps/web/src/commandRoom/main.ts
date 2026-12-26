import { createCanvasProjection, renderTacticalCanvas } from './canvas.js';
import { CommandRoomSession, type CommandRoomOptions } from './engine.js';
import {
  formationRows, mapLegend, orderPanel, renderCommandRoomMarkup, renderMessageFeed, renderReplayScrubber,
  renderRescueHud, renderSelectedUnit, scoreStrip,
} from './render.js';
import { RESCUE_REPORT_ARRIVAL_TICK, RESCUE_DEADLINE_TICK } from './modes.js';
import { MAX_CHECKPOINT_BYTES } from './checkpoint.js';
import {
  SEED_D148_DEFAULT, TRUE_SYMMETRIC_ARENA_IDS, COMMAND_ROOM_MODES, AI_DOCTRINES,
  type AiDoctrine, type FieldOrder,
  type CombinedOpsSubsystemKey, type CommandRoomMode, type HeatmapLayer, type IntentPlanId,
  type PlaybackSpeed, type PuzzleChoiceId, type PuzzleId, type TrueSymmetricArenaId,
} from './types.js';

function startOptions(): CommandRoomOptions {
  const query = new URLSearchParams(location.search);
  const mode = COMMAND_ROOM_MODES.find(m => m.id === query.get('mode'))?.id;
  if (mode) return { mode, seed: SEED_D148_DEFAULT, intentPlan: mode === 'rescue' ? 'rescue-escort' : undefined };
  const arena = TRUE_SYMMETRIC_ARENA_IDS.find(id => id === 'v4_true_symmetric_' + query.get('arena'));
  return {
    mode: 'standard', seed: SEED_D148_DEFAULT, fieldOrders: true, symmetricArenaMode: true,
    symmetricArenaId: arena ?? 'v4_true_symmetric_ridge',
    aiDoctrine: 'theater_meta_router_v4',
  };
}

function boot(): void {
  const root = document.getElementById('command-room-root');
  if (!root) return;
  const session = new CommandRoomSession(startOptions());
  // The guided comparison uses normal orders and the live opponent.
  // Only the clock and explanatory text differ from free play.
  const guided = new URLSearchParams(location.search).get('decision') === 'ridge';
  if (guided) session.setSpeed(2);
  let challengeDraft = session.exportChallenge();
  let campaignTokenDraft = session.exportCampaignForkToken();
  let aarExportDraft = '';
  let checkpointDraft = '';
  let lastFrameMs = 0;
  let tickAccumulator = 0;
  let state = session.getState();
  let projection: ReturnType<typeof createCanvasProjection>;
  const ridgeDemo = () => guided && state.fieldOrders && state.symmetricArenaId === 'v4_true_symmetric_ridge' &&
    state.seed === SEED_D148_DEFAULT && state.aar.outcome === 'ongoing';
  const nextStop = () => {
    if (!ridgeDemo()) return 0;
    return state.aar.elapsedTicks < 400 ? 400 : state.aar.elapsedTicks < 1100 ? 1100 : 0;
  };
  let focusReturnAction: string | null = null;
  let restoring = false;
  let cancelRestore = false;

  const drawCanvas = (): void => {
    const canvas = document.getElementById('cr-map') as HTMLCanvasElement | null;
    if (!canvas) return;
    const w = Math.round(canvas.clientWidth), h = Math.round(canvas.clientHeight);
    if (!w || !h) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * scale)) canvas.width = Math.round(w * scale);
    if (canvas.height !== Math.round(h * scale)) canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    const label = state.replay.scrubbing ? 'REPLAY · ' + state.replay.currentTick : null;
    projection = renderTacticalCanvas(ctx, state.snapshot, w, h, state.heatmap, label, session.getMapElevation());
  };

  const render = (): void => {
    const open = Array.from(root.querySelectorAll('details[open]')).map(d => d.id).filter(Boolean);
    const focus = document.activeElement;
    const focusedId = focus?.id;
    const inModal = !!focus?.closest('.cr-modal');
    const modalDetails = !!root.querySelector('.cr-modal details[open]');
    state = session.getState();
    if (state.paused) tickAccumulator = 0;
    root.innerHTML = renderCommandRoomMarkup(state, challengeDraft, campaignTokenDraft, aarExportDraft, checkpointDraft);
    const guide = root.querySelector<HTMLElement>('.desk-lead p');
    if (guide && ridgeDemo() && !state.replay.scrubbing) {
      if (nextStop() === 400) guide.textContent =
        'Press Play. Watch the opening without orders. The battle pauses at 00:20.';
      else if (nextStop() === 1100) guide.textContent =
        'Choose Advance or Hold here for the whole army, then press Play. Compare control and losses at 00:55.';
      else if (state.aar.elapsedTicks === 1100) {
        const own = state.aar.sides[state.activeSide];
        guide.textContent = 'At 00:55 you have lost ' + own.casualties +
          ' troops. Restart to try the other order, or play on to 120 seconds of control.';
      }
    }
    // Restore exact draft strings, including a leading newline in a pasted save.
    for (const [id, draft] of [
      ['cr-checkpoint-io', checkpointDraft], ['cr-campaign-token-io', campaignTokenDraft],
      ['cr-aar-io', aarExportDraft], ['cr-challenge-io', challengeDraft],
    ] as const) {
      const area = document.getElementById(id) as HTMLTextAreaElement | null;
      if (area) area.value = draft;
    }
    for (const key of open) document.getElementById(key)?.setAttribute('open', '');
    if (modalDetails) root.querySelector('.cr-modal details')?.setAttribute('open', '');
    const modal = root.querySelector('.cr-modal');
    if (modal && !inModal) {
      const opener = state.aarOpen ? '[data-action=open-aar]' : '[data-action=open-challenge]';
      focusReturnAction = opener;
      modal.querySelector<HTMLElement>('button')?.focus({preventScroll: true});
    } else if (inModal && !modal) {
      if (focusReturnAction) root.querySelector<HTMLElement>(focusReturnAction)?.focus({preventScroll: true});
      focusReturnAction = null;
    } else if (focusedId) {
      document.getElementById(focusedId)?.focus({preventScroll: true});
    }
    drawCanvas();
  };

  // Animation updates only the changing parts. Do not destroy a pressed
  // button, a scrubber being dragged, an open panel or a pasted save.
  const patch = (id: string, html: string) => {
    const el = document.getElementById(id);
    if (el && el.innerHTML !== html && !el.contains(document.activeElement)) el.innerHTML = html;
  };
  const refresh = (scrub = false) => {
    state = session.getState();
    if (state.aarOpen) { aarExportDraft = session.exportAarJson(); render(); return; }
    drawCanvas();
    patch('desk-score', scoreStrip(state));
    patch('desk-legend', mapLegend(state));
    if (state.fieldOrders) {
      const updated = orderPanel(state);
      // Only the text and pressed states change while a battle runs.
      if (scrub) patch('desk-commands', updated);
      else {
        const detached = document.createElement('div');
        detached.innerHTML = updated;
        // A contact can disappear while selected. Don't show its previous
        // live readout (or leave it stuck in the out-of-view state).
        if (!detached.querySelector('.desk-unit-name') || !root.querySelector('#desk-commands .desk-unit-name')) {
          patch('desk-commands', updated);
        }
        for (const name of ['.desk-unit-name', '.desk-strength']) {
          const displayed = root.querySelector('#desk-commands ' + name), current = detached.querySelector(name);
          if (displayed && current) displayed.textContent = current.textContent;
        }
      }
      if (scrub || state.snapshot.tick % 4 < 2) {
        const detached = document.createElement('div');
        detached.innerHTML = formationRows(state);
        const roster = document.getElementById('desk-roster');
        const rows = Array.from(roster?.children ?? []);
        if (rows.length !== detached.children.length) patch('desk-roster', detached.innerHTML);
        else rows.forEach((row, i) => {
          const replacement = detached.children[i];
          if (row.innerHTML !== replacement.innerHTML) row.innerHTML = replacement.innerHTML;
        });
      }
    } else if (!state.replay.scrubbing) {
      patch('cr-inspector', renderSelectedUnit(state));
      if (state.mode === 'rescue') patch('desk-rescue', renderRescueHud(state));
    }
    if (!scrub) patch('desk-replay-info', renderReplayScrubber(state));
    if (document.getElementById('desk-messages')?.hasAttribute('open')) patch('desk-feed', renderMessageFeed(state));
  };
  const lastRescueTick = () => state.mode === 'rescue' && state.aar.elapsedTicks >= RESCUE_DEADLINE_TICK;
  const advance = (ticks: number) => {
    const t = state.aar.elapsedTicks;
    const stop = nextStop();
    if (stop && t + ticks >= stop) {
      session.stepTicks(stop - t);
      session.setPaused(true);
      render();
      const hint = document.getElementById('desk-status')!;
      hint.textContent = stop === 400 ? 'Paused for your order. Hold the ridge for 120 seconds in total to win.'
        : 'Paused for comparison. Restart to try another order or press Play to continue.';
      return;
    }
    if (state.mode === 'rescue') {
      const pause = t < RESCUE_REPORT_ARRIVAL_TICK ? RESCUE_REPORT_ARRIVAL_TICK : RESCUE_DEADLINE_TICK;
      if (t + ticks >= pause) {
        session.stepTicks(Math.max(0, pause - t));
        session.setPaused(true);
        render();
        const end = state.rescue;
        const status = document.getElementById('desk-status')!;
        status.textContent = pause === RESCUE_REPORT_ARRIVAL_TICK
          ? 'Courier arrived. The bridge is down. Order East Ford or stay, then press Play.'
          : 'Time is up. ' + end.rescuedHeadcount + ' of ' + end.totalHeadcount + ' people reached safety.';
        return;
      }
    }
    session.stepTicks(ticks, false);
    refresh();
  };
  const selectBattle = (choice: string) => {
    if (TRUE_SYMMETRIC_ARENA_IDS.includes(choice as TrueSymmetricArenaId)) {
      const fromDrill = !state.fieldOrders;
      session.setSymmetricArenaMode(true, choice as TrueSymmetricArenaId, true);
      if (fromDrill) session.setAiDoctrine('theater_meta_router_v4');
    } else {
      session.setMode(choice as CommandRoomMode);
      if (state.fieldOrders) session.setAiDoctrine('scripted');
      if (choice === 'rescue') session.applyIntentPlan('rescue-escort');
    }
    campaignTokenDraft = session.exportCampaignForkToken();
    challengeDraft = session.exportChallenge();
    aarExportDraft = '';
    render();
  };
  const step = () => {
    if (state.aar.outcome !== 'ongoing' || lastRescueTick()) return;
    session.setPaused(true);
    if (state.mode === 'rescue' || nextStop()) { render(); advance(state.decisionStepTicks); }
    else { session.stepNextDecision(); render(); }
  };
  const play = () => {
    if (lastRescueTick() || state.aar.outcome !== 'ongoing') return;
    if (state.replay.scrubbing) session.exitReplay();
    if (state.paused) document.getElementById('desk-research')?.removeAttribute('open');
    session.togglePause();
    render();
  };

  const restore = async () => {
    session.setPaused(true);
    restoring = true;
    cancelRestore = false;
    render();
    const output = document.getElementById('cr-checkpoint-status')!;
    const cancel = document.getElementById('desk-cancel-restore')!;
    cancel.hidden = false;
    let message = '';
    try {
      const steps = session.restoreSteps(checkpointDraft);
      let lastPaint = performance.now();
      let next = steps.next();
      while (!next.done) {
        if (performance.now() - lastPaint > 32) {
          output.textContent = 'Restoring orders · ' + Math.floor(100 * next.value.tick / next.value.total) + '%';
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          lastPaint = performance.now();
        }
        if (cancelRestore) {
          steps.return({ ok: false, error: 'Cancelled' });
          message = 'Restore cancelled. Your previous battle is paused.';
          break;
        }
        next = steps.next();
      }
      if (next.done && !next.value.ok) message = 'Save rejected. ' + next.value.error;
    } catch {
      message = 'Unable to restore this save.';
    } finally {
      restoring = false;
      render();
      if (message) document.getElementById('cr-checkpoint-status')!.textContent = message;
    }
  };

  root.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (restoring) {
      event.preventDefault();
      if (target?.dataset.action === 'cancel-restore') cancelRestore = true;
      return;
    }
    if (target) {
      const action = target.dataset.action;
      if (action === 'switch-mode') {
        selectBattle(target.dataset.mode!);
      } else if (action === 'new-battle') {
        session.reset();
        campaignTokenDraft = session.exportCampaignForkToken();
        aarExportDraft = '';
        render();
      } else if (action === 'select-group' || action === 'clear-selection') {
        session.selectUnit(action === 'select-group' ? Number(target.dataset.group) : null);
        render();
      } else if (action === 'field-order') {
        if (state.replay.scrubbing) return;
        const group = target.dataset.group === 'army' ? null : Number(target.dataset.group);
        session.issueFieldOrder(target.dataset.order as FieldOrder, group);
        render();
      } else if (action === 'checkpoint-download') {
        checkpointDraft = session.exportCheckpoint();
        const file = new Blob([checkpointDraft], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(file);
        link.download = 'battlelab-' + state.seed + '-' + state.aar.elapsedTicks + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1200);
        render();
      } else if (action === 'plan') {
        session.applyIntentPlan(target.dataset.plan as IntentPlanId);
        render();
      } else if (action === 'toggle-ai') {
        session.toggleAiDoctrine();
        render();
      } else if (action === 'toggle-gate') {
        session.toggleRefusalGateMode();
        render();
      } else if (action === 'toggle-subsystem') {
        const key = target.dataset.subsystem as CombinedOpsSubsystemKey;
        session.toggleSubsystem(key);
        render();
      } else if (action === 'toggle-symmetric-arena') {
        session.setSymmetricArenaMode(!state.symmetricArenaMode, state.symmetricArenaId, true);
        render();
      } else if (action === 'select-symmetric-arena') {
        const arena = target.dataset.arena as TrueSymmetricArenaId;
        session.setSymmetricArenaMode(true, arena, true);
        render();
      } else if (action === 'speed') {
        const spd = Number(target.dataset.speed) as PlaybackSpeed;
        session.setSpeed(spd);
        render();
      } else if (action === 'toggle-pause') {
        play();
      } else if (action === 'next-decision') {
        step();
      } else if (action === 'toggle-spectator') {
        session.toggleSpectator();
        render();
      } else if (action === 'toggle-draw') {
        session.setDrawingRoute(!session.getState().drawingRoute);
        render();
      } else if (action === 'clear-route') {
        session.clearWaypoints();
        render();
      } else if (action === 'rescue-reroute') {
        session.rerouteToEastFord();
        render();
      } else if (action === 'campaign-advance') {
        session.advanceCampaignEngagement(target.dataset.engagement);
        campaignTokenDraft = session.exportCampaignForkToken();
        render();
      } else if (action === 'campaign-export-token') {
        campaignTokenDraft = session.exportCampaignForkToken();
        render();
      } else if (action === 'campaign-import-token') {
        const area = document.getElementById('cr-campaign-token-io') as HTMLTextAreaElement | null;
        campaignTokenDraft = area ? area.value : campaignTokenDraft;
        session.importCampaignForkToken(campaignTokenDraft);
        render();
      } else if (action === 'puzzle-select') {
        session.selectPuzzle(target.dataset.puzzle as PuzzleId);
        render();
      } else if (action === 'puzzle-choose') {
        session.submitPuzzleChoice(target.dataset.choice as PuzzleChoiceId);
        render();
      } else if (action === 'puzzle-reveal') {
        session.revealPuzzleOutcome();
        render();
      } else if (action === 'heatmap-layer') {
        session.setHeatmapLayer(target.dataset.layer as HeatmapLayer);
        render();
      } else if (action === 'replay-prev') {
        session.stepReplay(-1);
        render();
      } else if (action === 'replay-next') {
        session.stepReplay(1);
        render();
      } else if (action === 'replay-live') {
        session.exitReplay();
        render();
      } else if (action === 'open-aar') {
        if (state.fieldOrders && !state.spectator && state.aar.outcome === 'ongoing') session.setSpectator(true);
        aarExportDraft = session.exportAarJson();
        session.setPaused(true);
        session.setAarOpen(true);
        render();
      } else if (action === 'aar-export-json') {
        aarExportDraft = session.exportAarJson();
        render();
      } else if (action === 'aar-export-md') {
        aarExportDraft = session.exportAarMarkdown();
        render();
      } else if (action === 'aar-verify-json') {
        const area = document.getElementById('cr-aar-io') as HTMLTextAreaElement | null;
        aarExportDraft = area ? area.value : aarExportDraft;
        session.verifyAarImport(aarExportDraft);
        render();
      } else if (action === 'checkpoint-export') {
        checkpointDraft = session.exportCheckpoint();
        render();
      } else if (action === 'checkpoint-import') {
        const area = document.getElementById('cr-checkpoint-io') as HTMLTextAreaElement | null;
        checkpointDraft = area ? area.value : checkpointDraft;
        void restore();
      } else if (action === 'close-aar') {
        session.setAarOpen(false);
        render();
      } else if (action === 'open-compare') {
        session.setAarOpen(false);
        session.setPaused(true);
        session.setCompareOpen(true);
        render();
      } else if (action === 'close-compare') {
        session.setCompareOpen(false);
        render();
      } else if (action === 'open-challenge') {
        challengeDraft = session.exportChallenge();
        session.setPaused(true);
        session.setChallengeOpen(true);
        render();
      } else if (action === 'close-challenge') {
        session.setChallengeOpen(false);
        render();
      } else if (action === 'challenge-export') {
        challengeDraft = session.exportChallenge();
        render();
      } else if (action === 'challenge-copy') {
        const area = document.getElementById('cr-challenge-io') as HTMLTextAreaElement | null;
        const text = area ? area.value : challengeDraft;
        void navigator.clipboard?.writeText(text);
      } else if (action === 'challenge-import') {
        const area = document.getElementById('cr-challenge-io') as HTMLTextAreaElement | null;
        challengeDraft = area ? area.value : challengeDraft;
        const res = session.importChallenge(challengeDraft);
        if (res.ok) {
          session.setChallengeOpen(false);
        }
        render();
      }
      return;
    }

    const canvas = event.target as HTMLElement | null;
    if (canvas?.id === 'cr-map' && projection) {
      const rect = canvas.getBoundingClientRect();
      const { wx, wz } = projection.canvasToWorld(
        (event.clientX - rect.left) * projection.width / rect.width,
        (event.clientY - rect.top) * projection.height / rect.height,
      );
      if (state.drawingRoute && !state.replay.scrubbing) session.addWaypoint(wx, wz);
      else session.pickUnitAtWorld(wx, wz, 20 / projection.scale);
      render();
    }
  });

  root.addEventListener('input', (event) => {
    if (restoring) return;
    const el = event.target as HTMLInputElement;
    if (el.id === 'cr-replay-slider') {
      session.seekReplay(Number(el.value));
      refresh(true);
      const output = root.querySelector('.cr-replay-head');
      if (output) output.textContent = 'Replay · ' + state.snapshot.tick + ' of ' + state.aar.elapsedTicks + ' ticks';
      const button = root.querySelector<HTMLButtonElement>('[data-action="toggle-pause"]');
      if (button) button.textContent = 'Play';
      for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="replay-live"], [data-action="replay-next"]')) button.disabled = false;
    }
    if (el.id === 'cr-checkpoint-io') checkpointDraft = el.value;
    if (el.id === 'cr-aar-io') aarExportDraft = el.value;
    if (el.id === 'cr-challenge-io') challengeDraft = el.value;
    if (el.id === 'cr-campaign-token-io') campaignTokenDraft = el.value;
  });

  root.addEventListener('change', async (event) => {
    if (restoring) return;
    const el = event.target as HTMLInputElement;
    if (el.id === 'cr-replay-slider') render();
    if (el.id === 'desk-map-select') selectBattle(el.value);
    if (el.id === 'desk-ai-select' && AI_DOCTRINES.includes(el.value as AiDoctrine)) {
      if (state.replay.scrubbing) session.exitReplay();
      session.setAiDoctrine(el.value as AiDoctrine);
      render();
    }
    if (el.id === 'desk-upload' && el.files?.length) {
      const file = el.files[0];
      if (file.size > MAX_CHECKPOINT_BYTES) {
        document.getElementById('cr-checkpoint-status')!.textContent = 'File is too large to be a saved BattleLab battle.';
        return;
      }
      try {
        checkpointDraft = await file.text();
        render();
        document.getElementById('cr-checkpoint-status')!.textContent = 'File ready. Select Import Checkpoint to restore it.';
      } catch {
        document.getElementById('cr-checkpoint-status')!.textContent = 'Unable to read the file.';
      }
    }
  });

  root.addEventListener('toggle', event => {
    if (restoring) return;
    const el = event.target as HTMLDetailsElement;
    if (el.id === 'desk-messages' && el.open) patch('desk-feed', renderMessageFeed(state));
    if (el.id === 'desk-replay' && el.open) patch('desk-replay-info', renderReplayScrubber(state));
    if (el.id === 'desk-research' && el.open && !state.paused) {
      session.setPaused(true);
      render();
    }
  }, true);
  window.addEventListener('resize', drawCanvas);
  window.addEventListener('keydown', event => {
    if (restoring) {
      if (event.key === 'Escape') cancelRestore = true;
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (state.challengeOpen || state.aarOpen) {
      if (event.key === 'Escape') {
        session.setChallengeOpen(false);
        session.setAarOpen(false);
        render();
      }
      return;
    }
    if ((event.target as HTMLElement | null)?.closest('input,select,button,textarea,summary,a')) return;
    if (event.code === 'Space') { event.preventDefault(); play(); }
    else if (event.key.toLowerCase() === 'n') step();
    else if (event.key.toLowerCase() === 's') { session.toggleSpectator(); render(); }
    else if (event.key === 'Escape') { session.selectUnit(null); render(); }
    else if (/^[1-4]$/.test(event.key) && !state.replay.scrubbing) {
      const idx = Number(event.key) - 1;
      if (state.fieldOrders) {
        const selector = ['join', 'hold', 'return', 'release'][idx];
        root.querySelector<HTMLButtonElement>('[data-order="' + selector + '"]')?.click();
      } else if (idx < 3) {
        session.applyIntentPlan((['rescue-escort', 'hold-crossing', 'ordered-withdrawal'] as const)[idx]);
        render();
      }
    }
  });

  const loop = (nowMs: number): void => {
    const elapsed = Math.max(0, Math.min(.1, (nowMs - (lastFrameMs || nowMs)) / 1000));
    lastFrameMs = nowMs;
    if (!state.paused && !document.hidden) {
      tickAccumulator += elapsed * 20 * state.speed;
      const ticks = Math.floor(tickAccumulator);
      if (ticks > 0) { tickAccumulator -= ticks; advance(ticks); }
    }
    window.requestAnimationFrame(loop);
  };

  render();
  window.requestAnimationFrame(loop);
}

boot();
