import { computeResponsiveLayout, createCanvasProjection, renderTacticalCanvas } from './canvas.js';
import { CommandRoomSession } from './engine.js';
import { renderCommandRoomMarkup } from './render.js';
import {
  SEED_D190_DEFAULT,
  type CombinedOpsSubsystemKey,
  type CommandRoomMode,
  type HeatmapLayer,
  type IntentPlanId,
  type PlaybackSpeed,
  type PuzzleChoiceId,
  type PuzzleId,
  type TrueSymmetricArenaId,
} from './types.js';

function boot(): void {
  const root = document.getElementById('command-room-root');
  if (!root) return;

  const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D190_DEFAULT, missionId: 'court' });
  let challengeDraft = session.exportChallenge();
  let campaignTokenDraft = session.exportCampaignForkToken();
  let aarExportDraft = '';
  let checkpointDraft = '';
  let lastFrameMs = 0;
  let tickAccumulator = 0;

  const drawCanvas = (): void => {
    const canvas = document.getElementById('cr-map') as HTMLCanvasElement | null;
    if (!canvas) return;
    const layout = computeResponsiveLayout(window.innerWidth, window.innerHeight);
    canvas.width = layout.canvasWidth;
    canvas.height = layout.canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const st = session.getState();
    const replayLabel = st.replay.scrubbing ? `REPLAY T${st.replay.currentTick}` : null;
    renderTacticalCanvas(ctx, st.snapshot, canvas.width, canvas.height, st.heatmap, replayLabel);
  };

  const render = (): void => {
    const openDetailsIds = Array.from(root.querySelectorAll<HTMLDetailsElement>('details[open]'))
      .map((el) => el.id)
      .filter((id) => id.length > 0);
    root.innerHTML = renderCommandRoomMarkup(
      session.getState(),
      challengeDraft,
      campaignTokenDraft,
      aarExportDraft,
      checkpointDraft,
    );
    for (const id of openDetailsIds) {
      const el = document.getElementById(id) as HTMLDetailsElement | null;
      if (el && el.tagName === 'DETAILS') {
        el.open = true;
      }
    }
    drawCanvas();
  };

  root.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (target) {
      const action = target.dataset.action;
      if (action === 'switch-mode') {
        const mode = target.dataset.mode as CommandRoomMode;
        session.setMode(mode);
        challengeDraft = session.exportChallenge();
        if (mode === 'campaign') {
          campaignTokenDraft = session.exportCampaignForkToken();
        }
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
        session.toggleSymmetricArenaMode();
        render();
      } else if (action === 'select-symmetric-arena') {
        const arena = target.dataset.arena as TrueSymmetricArenaId;
        session.setSymmetricArenaId(arena);
        render();
      } else if (action === 'speed') {
        const spd = Number(target.dataset.speed) as PlaybackSpeed;
        session.setSpeed(spd);
        render();
      } else if (action === 'toggle-pause') {
        session.togglePause();
        render();
      } else if (action === 'next-decision') {
        session.stepNextDecision();
        render();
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
        aarExportDraft = session.exportAarJson();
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
        session.importCheckpoint(checkpointDraft);
        render();
      } else if (action === 'close-aar') {
        session.setAarOpen(false);
        render();
      } else if (action === 'open-compare') {
        session.setAarOpen(false);
        session.setCompareOpen(true);
        render();
      } else if (action === 'close-compare') {
        session.setCompareOpen(false);
        render();
      } else if (action === 'open-challenge') {
        challengeDraft = session.exportChallenge();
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
    if (canvas?.id === 'cr-map') {
      const rect = canvas.getBoundingClientRect();
      const el = canvas as HTMLCanvasElement;
      const cx = ((event as MouseEvent).clientX - rect.left) * (el.width / Math.max(1, rect.width));
      const cy = ((event as MouseEvent).clientY - rect.top) * (el.height / Math.max(1, rect.height));
      const state = session.getState();
      const proj = createCanvasProjection(state.snapshot, el.width, el.height);
      const { wx, wz } = proj.canvasToWorld(cx, cy);
      if (state.drawingRoute) {
        session.addWaypoint(wx, wz);
      } else {
        session.pickUnitAtWorld(wx, wz, 12);
      }
      render();
    }
  });

  root.addEventListener('input', (event) => {
    const el = event.target as HTMLInputElement | null;
    if (el?.id === 'cr-replay-slider') {
      session.seekReplay(Number(el.value));
      render();
    }
  });

  window.addEventListener('resize', drawCanvas);

  window.addEventListener('keydown', (event) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
    if (event.code === 'Space') {
      event.preventDefault();
      session.togglePause();
      render();
    } else if (event.key === 'n' || event.key === 'N') {
      session.stepNextDecision();
      render();
    } else if (event.key === 's' || event.key === 'S') {
      session.toggleSpectator();
      render();
    } else if (event.key === '1') {
      session.applyIntentPlan('rescue-escort');
      render();
    } else if (event.key === '2') {
      session.applyIntentPlan('hold-crossing');
      render();
    } else if (event.key === '3') {
      session.applyIntentPlan('ordered-withdrawal');
      render();
    }
  });

  const loop = (nowMs: number): void => {
    if (lastFrameMs === 0) lastFrameMs = nowMs;
    const dtSec = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    const state = session.getState();
    if (!state.paused) {
      tickAccumulator += dtSec * 20 * state.speed;
      const wholeTicks = Math.floor(tickAccumulator);
      if (wholeTicks > 0) {
        tickAccumulator -= wholeTicks;
        session.stepTicks(wholeTicks);
        drawCanvas();
      }
    }

    window.requestAnimationFrame(loop);
  };

  render();
  window.requestAnimationFrame(loop);
}

boot();
