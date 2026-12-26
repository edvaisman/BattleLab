import { fieldLabels, arenaNames } from './arena.js';
import { FIELD_ORDERS, type AiDoctrine, type FieldOrder } from './types.js';
import {
  COMMAND_ROOM_MODES,
  D145_ARENA_SEAT_BIAS,
  D145_MATCH_COUNT,
  D145_OVERALL_VERDICT,
  D145_PROMOTION_BENCHMARKS,
  D145_REPORT_DIGEST,
  D145_SEED_COUNT,
  D151_ARENA_SEAT_BIAS,
  D151_MATCH_COUNT,
  D151_OVERALL_VERDICT,
  D151_PROMOTED_COMMANDER,
  D151_PROMOTION_BENCHMARKS,
  D151_REPORT_DIGEST,
  D151_ROUTER_DIGEST,
  D151_ROUTER_ROUTES,
  D151_SEED_COUNT,
  D155_ARENA_SEAT_BIAS,
  D155_BENCHMARKS,
  D155_MATCH_COUNT,
  D155_OVERALL_VERDICT,
  D155_REPORT_DIGEST,
  D155_ROUTER_V4_DIGEST_LITERAL,
  D155_ROUTER_V4_ROUTES,
  D155_SEED_COUNT,
  D155_TOP_COMMANDER,
  D157_MATCH_COUNT,
  D157_OVERALL_SEAT0_BIAS,
  D157_OVERALL_SEAT_RECORD,
  D157_REPORT_DIGEST,
  D157_RIDGE_H2H_BENCHMARKS,
  D157_SEED_COUNT,
  D158_POOLED_ARENA_SEAT_BIAS,
  D158_POOLED_BOOTSTRAP_METHOD,
  D158_POOLED_HEAD_TO_HEAD,
  D158_POOLED_REPORT_DIGEST,
  D158_POOLED_SEED_COUNT,
  D158_POOLED_SHARED_PAIR_MATCHES,
  D158_POOLED_STANDINGS,
  D158_POOLED_TOTAL_MATCHES,
  D158_POOLED_V3_PARITY_DIGEST,
  D158_POOLED_VERDICT,
  D158_PROMOTED_COMMANDER,
  D158_PROMOTION_GATES,
  D158_REPORT_DIGEST,
  D158_ROUTER_V4_DIGEST_LITERAL,
  D162_ARENA_BREAKDOWN,
  D162_BOOTSTRAP_METHOD,
  D162_BOOTSTRAP_REPLICATES,
  D162_CLUSTER_BOOTSTRAP_WR_CI95,
  D162_DECISIVE_WIN_RATE_PCT,
  D162_ELO_DIFF_CI95,
  D162_ELO_DIFF_VS_RULES,
  D162_EXACT_BINOMIAL_P,
  D162_GATES_CLEARED,
  D162_GRAND_POOLED_48_SEED,
  D162_HYBRID_APPROXIMATION_USED,
  D162_MATCH_COUNT,
  D162_OVERALL_VERDICT,
  D162_PROMOTED_COMMANDER,
  D162_PROMOTION_GATES,
  D162_RECORD_WDL,
  D162_REPORT_DIGEST,
  D162_ROUTER_V4_DIGEST_LITERAL,
  D162_RULES_1500_CI95,
  D162_RULES_1500_ELO,
  D162_SCORE_RATE_PCT,
  D162_SEAT0_BIAS,
  D162_SEAT0_BIAS_CI95,
  D162_SEED_COUNT,
  D162_V3_PARITY_DIGEST,
  D162_WILSON_WR_CI95,
  D169_CROSS_CHECKS_LABEL,
  D169_EXACT_BINOMIAL_P,
  D169_MATCH_COUNT,
  D169_PRIMARY_CHAMPION_DIGEST,
  D169_PRIMARY_VERDICT,
  D169_RECORD_WDL,
  D169_REPORT_DIGEST,
  D169_RULES_1500_ELO,
  D169_SCORE_RATE_PCT,
  D169_SEED_COUNT,
  D169_SHADOW_CHALLENGER,
  D169_SHADOW_CHALLENGER_DIGEST,
  D169_TOTAL_SEEDS_DISJOINT,
  D169_WILSON_WR_CI95,
  D170_CHECKPOINTS_LABEL,
  D170_MEAN_TICK_MS,
  D170_P95_TICK_MS,
  D170_REPORT_DIGEST,
  D170_ROUTER_DIGEST,
  D170_ROUTER_INFERENCE_MEAN_MS,
  D170_SOLDIERS_PER_MATCH,
  D170_TOTAL_MATCHES,
  D170_TOTAL_TICKS_SIMULATED,
  D170_TOTAL_VIOLATIONS,
  D174_CHALLENGER_INFERENCE_MEAN_MS,
  D174_CHALLENGER_ROUTER_DIGEST,
  D174_CHALLENGER_ROUTER_ID,
  D174_CHECKPOINTS_LABEL,
  D174_MEAN_TICK_MS,
  D174_P95_TICK_MS,
  D174_REPORT_DIGEST,
  D174_SEAT_SWAP_SYMMETRY_LABEL,
  D174_SOLDIERS_PER_MATCH,
  D174_TOTAL_MATCHES,
  D174_TOTAL_TICKS_SIMULATED,
  D174_TOTAL_VIOLATIONS,
  D176_CHAMPION_ROUTER_DIGEST,
  D176_CHECKPOINTS_LABEL,
  D176_CHECKPOINT_TICK,
  D176_MEAN_TICK_MS,
  D176_P95_TICK_MS,
  D176_REPORT_DIGEST,
  D176_SOLDIERS_PER_MATCH,
  D176_TICKS_PER_MATCH,
  D176_TOTAL_CASUALTIES,
  D176_TOTAL_MATCHES,
  D176_TOTAL_TICKS_SIMULATED,
  D176_TOTAL_VIOLATIONS,
  D180_CHAMPION_ROUTER_DIGEST,
  D180_CHECKPOINTS_LABEL,
  D180_CHECKPOINT_TICK,
  D180_CROSSING_SEAT_SWAP_DIGEST,
  D180_MEAN_TICK_MS,
  D180_P95_TICK_MS,
  D180_REPORT_DIGEST,
  D180_SEAT_SWAP_SYMMETRY_LABEL,
  D180_SOLDIERS_PER_MATCH,
  D180_SUPPLY_SEAT_SWAP_DIGEST,
  D180_TICKS_PER_MATCH,
  D180_TOTAL_CASUALTIES,
  D180_TOTAL_MATCHES,
  D180_TOTAL_TICKS_SIMULATED,
  D180_TOTAL_VIOLATIONS,
  D180_TRIAD_ARENAS_COUNT,
  D180_TRIAD_TOTAL_CASUALTIES,
  D184_ARENA,
  D184_CHECKPOINT_LEGS_LABEL,
  D184_MATCH1_CASUALTIES,
  D184_MATCH1_CASUALTY_PCT,
  D184_MATCH1_FINAL_DIGEST,
  D184_MATCH1_FIRST_KILL_TICK,
  D184_MATCH2_CASUALTIES,
  D184_MATCH2_CASUALTY_PCT,
  D184_MATCH2_FINAL_DIGEST,
  D184_MATCH2_FIRST_KILL_TICK,
  D184_MAX_HEAP_DELTA_MB,
  D184_MAX_RSS_DELTA_MB,
  D184_MEAN_TICK_MS,
  D184_P95_TICK_MS,
  D184_Q4_MEAN_TICK_MS,
  D184_REPORT_DIGEST,
  D184_ROUTER_V4_INFERENCE_MEAN_MS,
  D184_ROUTER_V4_V3_INFERENCE_MEAN_MS,
  D184_SEED,
  D184_SERIES_LABEL,
  D184_SOLDIERS_PER_MATCH,
  D184_TICKS_PER_MATCH,
  D184_TOTAL_CASUALTIES,
  D184_TOTAL_TICKS_SIMULATED,
  D184_TOTAL_VIOLATIONS,
  D188_CHECKPOINT_LEGS_LABEL,
  D188_CROSSING_ARENA,
  D188_CROSSING_CASUALTIES_PER_MATCH,
  D188_CROSSING_CASUALTY_PCT,
  D188_CROSSING_CHECKPOINT_LEGS_LABEL,
  D188_CROSSING_DECISIVE_TICK,
  D188_CROSSING_PEAK_ROUTING,
  D188_CROSSING_SEED,
  D188_CROSSING_SYMMETRY_DIGEST,
  D188_MAX_RSS_DELTA_MB,
  D188_MEAN_TICK_MS,
  D188_REPORT_DIGEST,
  D188_SUPPLY_ARENA,
  D188_SUPPLY_CASUALTIES_PER_MATCH,
  D188_SUPPLY_CASUALTY_PCT,
  D188_SUPPLY_CHECKPOINT_LEGS_LABEL,
  D188_SUPPLY_DECISIVE_TICK,
  D188_SUPPLY_PEAK_ROUTING,
  D188_SUPPLY_SEED,
  D188_SUPPLY_SYMMETRY_DIGEST,
  D188_SYMMETRY_LABEL,
  D188_TOTAL_CASUALTIES,
  D188_TOTAL_VIOLATIONS,
  D188_TRIAD_CHECKPOINT_LEGS_LABEL,
  D188_TRIAD_TOTAL_CASUALTIES,
  INTENT_PLANS,
  PLAYBACK_SPEEDS,
  type CommandRoomState,
  type HeatmapLayer,
  type TrueSymmetricArenaId,
} from './types.js';
import { HEATMAP_LAYERS } from './heatmap.js';
import { SURPRISE_PUZZLES } from './modes.js';

const CONTROL_STRIP_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(CONTROL_STRIP_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderModeSwitcher(state: CommandRoomState): string {
  return `<nav class="cr-mode-bar" aria-label="Command Room mode switcher">
    ${COMMAND_ROOM_MODES.map((m) => {
      const active = !state.symmetricArenaMode && state.mode === m.id;
      return `<button type="button" class="cr-btn cr-mode-btn${active ? ' is-active' : ''}" data-action="switch-mode" data-mode="${m.id}" aria-pressed="${active ? 'true' : 'false'}" title="${escapeHtml(m.summary)}">
        <span class="cr-mode-full">${escapeHtml(m.label)}</span>
        <span class="cr-mode-short">${escapeHtml(m.shortLabel)}</span>
      </button>`;
    }).join('')}
  </nav>`;
}

export function renderPlanButtons(state: CommandRoomState): string {
  return INTENT_PLANS.map((plan) => {
    const active = state.intentPlan === plan.id;
    return `<button type="button" class="cr-btn cr-plan-btn${active ? ' is-active' : ''}" data-action="plan" data-plan="${plan.id}" aria-pressed="${active ? 'true' : 'false'}" title="${escapeHtml(plan.summary)}">
      <span class="cr-plan-label">${escapeHtml(plan.label)}</span>
      <span class="cr-plan-short">${escapeHtml(plan.summary)}</span>
    </button>`;
  }).join('');
}

export function renderSpeedControls(state: CommandRoomState): string {
  return PLAYBACK_SPEEDS.map((spd) => {
    const active = state.speed === spd;
    return `<button type="button" class="cr-btn cr-speed-btn${active ? ' is-active' : ''}" data-action="speed" data-speed="${spd}" aria-pressed="${active ? 'true' : 'false'}">${spd}x</button>`;
  }).join('');
}

export function renderRescueHud(state: CommandRoomState): string {
  if (state.mode !== 'rescue') return '';
  const r = state.rescue;
  const bridgeClass =
    r.bridgeState === 'destroyed'
      ? 'is-enemy'
      : r.bridgeState === 'damaged' || r.bridgeState === 'threatened'
        ? 'is-warn'
        : 'is-friendly';
  return `<section class="cr-panel cr-mode-hud" aria-label="Bridge Rescue HUD" data-scenario="no_one_left_behind_300" id="cr-rescue-hud">
    <div class="cr-panel-head">
      <h2>Bridge Rescue · Convoy drill</h2>
      <span class="cr-pill ${bridgeClass}">Bridge: ${escapeHtml(r.bridgeState.toUpperCase())} (${r.bridgeIntegrityPct}%)</span>
    </div>
    <div class="cr-kpi-row">
      <div class="cr-kpi"><span>Rescued Groups</span><strong>${r.rescuedGroups}/${r.totalGroups}</strong></div>
      <div class="cr-kpi"><span>Headcount Saved</span><strong>${r.rescuedHeadcount}/${r.totalHeadcount}</strong></div>
      <div class="cr-kpi"><span>Convoy Progress</span><strong>${r.rescueProgressPct}%</strong></div>
      <div class="cr-kpi"><span>Route</span><strong>${r.alternateRoute === 'east_ford' ? 'East Ford' : 'Main Span'}</strong></div>
    </div>
    <div class="cr-progress-track" role="progressbar" aria-valuenow="${r.rescueProgressPct}" aria-valuemin="0" aria-valuemax="100">
      <div class="cr-progress-fill" style="width:${r.rescueProgressPct}%"></div>
    </div>
    <div class="cr-group-list">
      ${r.groups
        .map(
          (g) => `<div class="cr-group-item">
            <span>${escapeHtml(g.label)}</span>
            <span class="cr-muted">${g.progressPct}% · ${escapeHtml(g.status)}</span>
          </div>`,
        )
        .join('')}
    </div>
    <div class="cr-utility-tools">
      <button type="button" class="cr-btn cr-primary" data-action="rescue-reroute"${r.alternateRoute === 'east_ford' ? ' disabled' : ''}>
        ${r.alternateRoute === 'east_ford' ? 'East Ford Active' : 'Reroute to East Ford'}
      </button>
      <span class="cr-pill">Deadline ${r.extractionDeadlineTick / 20}s</span>
    </div>
  </section>`;
}

export function renderCampaignHud(state: CommandRoomState, campaignTokenDraft = ''): string {
  if (state.mode !== 'campaign') return '';
  const c = state.campaign;
  return `<section class="cr-panel cr-mode-hud" aria-label="Ashford Valley 8-Day Campaign HUD" id="cr-campaign-hud">
    <div class="cr-panel-head">
      <h2>Ashford Valley Campaign · Day ${c.day}/${c.maxDays}</h2>
      <span class="cr-pill">${escapeHtml(c.outcome.toUpperCase())}</span>
    </div>
    <p class="cr-muted"><strong>${escapeHtml(c.currentEngagement.title)}</strong> — ${escapeHtml(c.currentEngagement.summary)}</p>
    <div class="cr-kpi-row">
      <div class="cr-kpi"><span>Territory</span><strong>${c.carryover.territoryFriendly}F / ${c.carryover.territoryContested}C / ${c.carryover.territoryEnemy}E</strong></div>
      <div class="cr-kpi"><span>Supplies</span><strong>${c.carryover.suppliesRemaining}/${c.carryover.suppliesInitial}</strong></div>
      <div class="cr-kpi"><span>Officers</span><strong>${c.carryover.officersAvailable}/${c.carryover.officersTotal}</strong></div>
      <div class="cr-kpi"><span>Fatigue / Losses</span><strong>${c.carryover.avgFatiguePct}% · -${c.carryover.totalFriendlyLosses}</strong></div>
    </div>
    <div class="cr-route-pills">
      ${c.supplyRoutes
        .map(
          (r) => `<span class="cr-pill ${r.status === 'intact' ? 'is-friendly' : r.status === 'severed' ? 'is-enemy' : ''}">${escapeHtml(r.label)}: ${escapeHtml(r.status)} (${Math.round(r.throughputRatio * 100)}%)</span>`,
        )
        .join('')}
    </div>
    <div class="cr-utility-tools">
      ${
        c.outcome === 'ongoing'
          ? c.nextOptions.length > 0
            ? c.nextOptions
                .map(
                  (opt) => `<button type="button" class="cr-btn cr-primary" data-action="campaign-advance" data-engagement="${escapeHtml(opt.id)}">
                    Advance → Day ${opt.day}: ${escapeHtml(opt.title)}
                  </button>`,
                )
                .join('')
            : `<button type="button" class="cr-btn cr-primary" data-action="campaign-advance">Resolve Day 8 Finale</button>`
          : `<span class="cr-pill is-friendly">Campaign complete (${escapeHtml(c.lossReason === 'none' ? c.outcome : c.lossReason)})</span>`
      }
      <button type="button" class="cr-btn" data-action="campaign-export-token">Export Fork Token</button>
    </div>
    <details class="cr-token-details">
      <summary>Portable Campaign Fork / Save Token (Digest: <code>${escapeHtml(c.stateDigest)}</code>)</summary>
      <textarea id="cr-campaign-token-io" class="cr-textarea" rows="3" spellcheck="false" aria-label="Campaign fork token JSON">${escapeHtml(campaignTokenDraft)}</textarea>
      <div class="cr-utility-tools">
        <button type="button" class="cr-btn" data-action="campaign-import-token">Load Fork Token</button>
      </div>
    </details>
  </section>`;
}

export function renderPuzzleHud(state: CommandRoomState): string {
  if (state.mode !== 'puzzle') return '';
  const p = state.puzzle;
  const bm = p.activeBenchmark;
  const puzzleList = Object.values(SURPRISE_PUZZLES);
  return `<section class="cr-panel cr-mode-hud" aria-label="D70 5/5 Surprise Puzzles HUD" id="cr-puzzle-hud">
    <div class="cr-panel-head">
      <h2>Surprise Puzzles · ${escapeHtml(p.spec.shortTitle)}</h2>
      <span class="cr-pill ${bm.checksPassed === 5 ? 'is-friendly' : 'is-warn'}">${bm.partition.toUpperCase()} · ${bm.checksPassed}/${bm.checksTotal} ${escapeHtml(bm.verdict)}</span>
    </div>
    <div class="cr-utility-tools">
      ${puzzleList
        .map(
          (spec) => `<button type="button" class="cr-btn${spec.id === p.puzzleId ? ' is-active' : ''}" data-action="puzzle-select" data-puzzle="${spec.id}">
            ${escapeHtml(spec.shortTitle)}
          </button>`,
        )
        .join('')}
    </div>
    <p class="cr-muted">Decision beat tick <strong>${p.spec.decisionTick}</strong> · Own visible: ${p.spec.visibleOwnCount} · Enemy reports: ${p.spec.visibleOtherReportsCount} · Anti-exploit: ${p.spec.antiExploitClean ? 'Clean' : 'Flagged'}</p>
    <p class="cr-puzzle-prompt">${escapeHtml(p.spec.prompt)}</p>
    <div class="cr-puzzle-cards">
      ${p.spec.options
        .map((opt) => {
          const selected = p.chosenOption === opt.id;
          return `<button type="button" class="cr-btn cr-puzzle-card${selected ? ' is-active' : ''}" data-action="puzzle-choose" data-choice="${opt.id}" aria-pressed="${selected ? 'true' : 'false'}">
            <strong>${escapeHtml(opt.label)}</strong>
            <span class="cr-plan-short">${escapeHtml(opt.description)}</span>
          </button>`;
        })
        .join('')}
    </div>
    <div class="cr-utility-tools">
      <button type="button" class="cr-btn cr-primary" data-action="puzzle-reveal"${p.decisionLocked ? '' : ' disabled'}>
        ${p.continuationRevealed ? 'Payoff Revealed' : 'Reveal Delayed Payoff'}
      </button>
    </div>
    ${
      p.continuationRevealed
        ? `<div class="cr-puzzle-reveal" id="cr-puzzle-reveal">
            <p class="cr-delta-line">
              ${p.playerMatchedBestLine ? '<strong>You matched the winning surprise line!</strong>' : '<strong>Alternative line chosen.</strong>'}
              Short-term Δ (tick ${p.spec.shortTermTick}): <strong>${bm.shortTermDelta}</strong> ·
              Terminal Δ (tick ${p.spec.horizonTick}): <strong>+${bm.terminalDelta}</strong> ·
              Delayed Payoff: <strong>${bm.delayedPayoffSignature ? 'YES' : 'NO'}</strong>
            </p>
            <table class="cr-table">
              <thead><tr><th>Check</th><th>Status</th><th>Short Δ</th><th>Term Δ</th></tr></thead>
              <tbody>
                ${bm.checks
                  .map(
                    (chk) => `<tr>
                      <td>${escapeHtml(chk.checkName)}</td>
                      <td>${chk.passed ? 'PASS' : 'FAIL'}</td>
                      <td>${chk.shortTermDelta}</td>
                      <td>${chk.terminalDelta >= 0 ? '+' : ''}${chk.terminalDelta}</td>
                    </tr>`,
                  )
                  .join('')}
              </tbody>
            </table>
          </div>`
        : `<p class="cr-muted">Lock a tactical card choice above to unlock the delayed-payoff reveal &amp; 5-check AAR comparison.</p>`
    }
  </section>`;
}

export function renderSelectedUnit(state: CommandRoomState): string {
  const unit = state.snapshot.units.find((u) => u.index === state.selectedUnitIndex);
  if (!unit) {
    return `<p class="cr-muted">Tap a formation on the tactical map to inspect it.</p>`;
  }
  const sideLabel = unit.side === state.activeSide ? 'Friendly' : unit.isGhost ? 'Last Known Contact' : 'Enemy';
  return `<div class="cr-unit-card" data-unit-index="${unit.index}">
    <div class="cr-unit-head">
      <strong>${escapeHtml(unit.name)}</strong>
      <span class="cr-pill ${unit.side === state.activeSide ? 'is-friendly' : 'is-enemy'}">${sideLabel}</span>
    </div>
    <dl class="cr-unit-stats">
      <div><dt>Type</dt><dd>${escapeHtml(unit.unitType)}</dd></div>
      <div><dt>Strength</dt><dd>${unit.alive}/${unit.initial}</dd></div>
      <div><dt>Morale</dt><dd>${unit.morale}%</dd></div>
      <div><dt>Position</dt><dd>(${Math.round(unit.x)}, ${Math.round(unit.z)})</dd></div>
    </dl>
  </div>`;
}

export function renderMessageFeed(state: CommandRoomState): string {
  if (state.messages.length === 0) {
    return `<li class="cr-msg cr-muted">No dispatches yet.</li>`;
  }
  return state.messages
    .map(
      (m) => `<li class="cr-msg cr-msg-${m.severity}">
        <div class="cr-msg-meta">
          <span class="cr-msg-source">${escapeHtml(m.source)}</span>
          <time datetime="${escapeHtml(m.dateStamp)}">${escapeHtml(m.simTimeLabel)} · ${escapeHtml(m.dateStamp)}</time>
        </div>
        <p class="cr-msg-text">${escapeHtml(m.text)}</p>
      </li>`,
    )
    .join('');
}

function heatmapLabel(layer: HeatmapLayer): string {
  switch (layer) {
    case 'off':
      return 'Off';
    case 'combined':
      return 'Combined';
    case 'casualty':
      return 'Casualties';
    case 'control':
      return 'Control';
    case 'pressure':
      return 'Pressure';
  }
}

export function renderHeatmapControls(state: CommandRoomState): string {
  return `<div class="cr-heatmap-bar" role="group" aria-label="Tactical heatmap overlay">
    <span class="cr-muted cr-bar-label">Heatmap:</span>
    ${HEATMAP_LAYERS.map((layer) => {
      const active = state.heatmapLayer === layer;
      return `<button type="button" class="cr-btn cr-chip-btn${active ? ' is-active' : ''}" data-action="heatmap-layer" data-layer="${layer}" aria-pressed="${active ? 'true' : 'false'}">${heatmapLabel(layer)}</button>`;
    }).join('')}
  </div>`;
}

export function renderReplayScrubber(state: CommandRoomState): string {
  const r = state.replay;
  const maxIdx = Math.max(0, r.frameCount - 1);
  const currentIdx = r.currentIndex ?? maxIdx;
  const modeLabel = r.scrubbing ? 'REPLAY' : 'LIVE';
  return `<div class="cr-replay-bar" id="cr-replay-bar" aria-label="Fog-safe replay scrubber">
    <div class="cr-replay-head">
      <span class="cr-pill${r.scrubbing ? ' is-warn' : ' is-friendly'}">${modeLabel} · Tick ${r.currentTick}/${r.latestTick}</span>
      <span class="cr-muted">Frame ${Math.min(currentIdx + 1, Math.max(1, r.frameCount))}/${Math.max(1, r.frameCount)}${r.currentNote ? ` · ${escapeHtml(r.currentNote)}` : ''}</span>
    </div>
    <div class="cr-replay-controls">
      <button type="button" class="cr-btn cr-chip-btn" data-action="replay-prev"${currentIdx <= 0 ? ' disabled' : ''}>Prev</button>
      <input type="range" id="cr-replay-slider" class="cr-slider" min="0" max="${maxIdx}" value="${currentIdx}" aria-label="Scrub replay frame"${maxIdx === 0 ? ' disabled' : ''} />
      <button type="button" class="cr-btn cr-chip-btn" data-action="replay-next"${!r.scrubbing || currentIdx >= maxIdx ? ' disabled' : ''}>Next</button>
      <button type="button" class="cr-btn cr-chip-btn${!r.scrubbing ? ' is-active' : ''}" data-action="replay-live"${!r.scrubbing ? ' disabled' : ''}>Live</button>
    </div>
  </div>`;
}

export function renderNeuralControls(state: CommandRoomState): string {
  const aiActive = state.aiDoctrine !== 'scripted';
  const gateActive = state.refusalGateMode === 'mlp_v4';
  const last = state.lastNeuralDecision;
  const resolvedDoc = state.resolvedDoctrine ?? state.aiDoctrine;
  const resolvedDigest = state.resolvedWeightDigest ?? 'scripted_0p';
  const aiLabel =
    state.aiDoctrine === 'neural_nemesis'
      ? 'AI: Neural Nemesis 495p'
      : state.aiDoctrine === 'distilled_v3'
        ? 'AI: Distilled v3 275p'
        : state.aiDoctrine === 'attention_v2'
          ? 'AI: Attention v2 495p'
          : state.aiDoctrine === 'attention_memory_v3'
            ? 'AI: Attention v3 495p'
            : state.aiDoctrine === 'theater_meta_router_v1'
              ? `AI: Meta-Router v1 → ${resolvedDoc}`
              : state.aiDoctrine === 'theater_meta_router_v2'
                ? `AI: Meta-Router v2 → ${resolvedDoc}`
                : state.aiDoctrine === 'theater_meta_router_v3_hybrid'
                  ? `AI: Meta-Router v3 Hybrid → ${resolvedDoc}`
                  : state.aiDoctrine === 'theater_meta_router_v4'
                    ? `AI: Meta-Router v4 [D158 ${D158_POOLED_VERDICT}] → ${resolvedDoc}`
                    : 'AI: Scripted';
  const aiTitle =
    state.aiDoctrine === 'neural_nemesis'
      ? 'Click to cycle AI doctrine (D84 attention_memory_trained v1, 495 params)'
      : state.aiDoctrine === 'distilled_v3'
        ? 'Click to cycle AI doctrine (D93 distilled_45k_v3, 275 params)'
        : state.aiDoctrine === 'attention_v2'
          ? 'Click to cycle AI doctrine (D97 attention_memory_v2 self-play ES, 495 params, 21-1-14 H2H)'
          : state.aiDoctrine === 'attention_memory_v3'
            ? 'Click to cycle AI doctrine (D113 attention_memory_v3 live-ES, 495 params, digest 92ebc3f5edb62f6b)'
            : state.aiDoctrine === 'theater_meta_router_v1'
              ? `Click to cycle AI doctrine (D125 theater_meta_router_v1 -> ${resolvedDoc}, digest ${resolvedDigest})`
              : state.aiDoctrine === 'theater_meta_router_v2'
                ? `Click to cycle AI doctrine (D133 theater_meta_router_v2 strict 2-model -> ${resolvedDoc}, digest ${resolvedDigest})`
                : state.aiDoctrine === 'theater_meta_router_v3_hybrid'
                  ? `Click to cycle AI doctrine (D151 PROMOTE theater_meta_router_v3_hybrid -> ${resolvedDoc}, digest ${resolvedDigest})`
                  : state.aiDoctrine === 'theater_meta_router_v4'
                    ? `Click to cycle AI doctrine (D158 ${D158_POOLED_VERDICT} Champion ${D158_PROMOTED_COMMANDER}: 1574.50 Elo [1540.21, 1611.26], 67.19% WR, +0.0139 bias, 3/3 Gates, ${D158_POOLED_TOTAL_MATCHES}m -> ${resolvedDoc}, digest ${resolvedDigest})`
                    : 'Click to cycle AI doctrine (Scripted -> Neural Nemesis -> Distilled v3 -> Attention v2 -> Attention v3 -> Meta-Router v1 -> Meta-Router v2 -> Meta-Router v3 Hybrid -> Meta-Router v4 [D158 PROMOTE])';
  const safeSpotted =
    last && typeof last.visibleEnemyCount === 'number' && Number.isFinite(last.visibleEnemyCount)
      ? Math.max(0, Math.round(last.visibleEnemyCount))
      : 0;
  const badgeLabel =
    state.aiDoctrine === 'theater_meta_router_v4'
      ? last
        ? `Meta-Router v4 [D158 ${D158_POOLED_VERDICT} ★ · 1574.50 Elo · 3/3] → ${resolvedDoc} [${resolvedDigest}]: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
        : `Meta-Router v4 Armed [D158 ${D158_POOLED_VERDICT} ★ · 1574.50 Elo · 67.19% WR · 3/3] → ${resolvedDoc} [${resolvedDigest}]`
      : state.aiDoctrine === 'theater_meta_router_v3_hybrid'
        ? last
          ? `Meta-Router v3 Hybrid (D151 PROMOTE) → ${resolvedDoc} [${resolvedDigest}]: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
          : `Meta-Router v3 Hybrid Armed (D151 PROMOTE) → ${resolvedDoc} [${resolvedDigest}]`
        : state.aiDoctrine === 'theater_meta_router_v2'
          ? last
            ? `Meta-Router v2 → ${resolvedDoc} [${resolvedDigest}]: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
            : `Meta-Router v2 Armed → ${resolvedDoc} [${resolvedDigest}]`
          : state.aiDoctrine === 'theater_meta_router_v1'
            ? last
              ? `Meta-Router v1 → ${resolvedDoc} [${resolvedDigest}]: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
              : `Meta-Router v1 Armed → ${resolvedDoc} [${resolvedDigest}]`
            : state.aiDoctrine === 'attention_memory_v3'
              ? last
                ? `Attention v3: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
                : 'Attention v3 Armed · 495p Fog-Safe'
              : state.aiDoctrine === 'attention_v2'
                ? last
                  ? `Attention v2: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
                  : 'Attention v2 Armed · 495p Fog-Safe'
                : state.aiDoctrine === 'distilled_v3'
                  ? last
                    ? `Distilled v3: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
                    : 'Distilled v3 Armed · 275p Fog-Safe'
                  : last
                    ? `Nemesis: ${last.action} → ${last.targetSector} (${safeSpotted} spotted)`
                    : state.aiDoctrine === 'neural_nemesis'
                      ? 'Nemesis Armed · 495p Fog-Safe'
                      : '';
  const isD158Champion = state.aiDoctrine === 'theater_meta_router_v4';
  return `<div class="cr-neural-bar" role="group" aria-label="Neural AI and Refusal Gate controls">
    <button type="button" id="cr-ai-toggle" class="cr-btn cr-toggle-btn${aiActive ? ' is-active' : ''}" data-action="toggle-ai" aria-pressed="${aiActive ? 'true' : 'false'}" data-doctrine="${escapeHtml(state.aiDoctrine)}" data-resolved-doctrine="${escapeHtml(resolvedDoc)}" data-weight-digest="${escapeHtml(resolvedDigest)}"${isD158Champion ? ` data-champion-verdict="${D158_POOLED_VERDICT}"` : ''} title="${escapeHtml(aiTitle)}">
      ${escapeHtml(aiLabel)}
    </button>
    <button type="button" id="cr-gate-toggle" class="cr-btn cr-toggle-btn${gateActive ? ' is-active' : ''}" data-action="toggle-gate" aria-pressed="${gateActive ? 'true' : 'false'}">
      Gate: ${gateActive ? 'MLP v4 Gate' : 'Rules Gate'}
    </button>
    ${
      badgeLabel
        ? `<span class="cr-pill cr-nemesis-badge${isD158Champion ? ' cr-verdict-promote' : ''}" title="${escapeHtml(aiTitle)}">${escapeHtml(badgeLabel)}</span>`
        : ''
    }
  </div>`;
}

export function renderTelemetryStrip(state: CommandRoomState): string {
  const resolvedDoc = state.resolvedDoctrine ?? state.aiDoctrine;
  const resolvedDigest = state.resolvedWeightDigest ?? 'scripted_0p';
  const doctrineText =
    state.aiDoctrine === 'neural_nemesis'
      ? 'Neural Nemesis (495p)'
      : state.aiDoctrine === 'distilled_v3'
        ? 'Distilled v3 (275p)'
        : state.aiDoctrine === 'attention_v2'
          ? 'Attention v2 (495p)'
          : state.aiDoctrine === 'attention_memory_v3'
            ? 'Attention v3 (495p)'
            : state.aiDoctrine === 'theater_meta_router_v1'
              ? `Meta-Router v1 → ${resolvedDoc} [${resolvedDigest}]`
              : state.aiDoctrine === 'theater_meta_router_v2'
                ? `Meta-Router v2 → ${resolvedDoc} [${resolvedDigest}]`
                : state.aiDoctrine === 'theater_meta_router_v3_hybrid'
                  ? `Meta-Router v3 Hybrid → ${resolvedDoc} [${resolvedDigest}]`
                  : state.aiDoctrine === 'theater_meta_router_v4'
                    ? `Meta-Router v4 [D158 ${D158_POOLED_VERDICT} ★] → ${resolvedDoc} [${resolvedDigest}]`
                    : 'Scripted (0p)';
  const rawLatency = state.lastAiDecisionLatencyMs ?? state.lastNeuralDecision?.latencyMs ?? null;
  const latencyText =
    typeof rawLatency === 'number' && Number.isFinite(rawLatency) && rawLatency >= 0
      ? `${Math.min(60_000, rawLatency).toFixed(2)} ms`
      : '— ms';
  const gateText = state.refusalGateMode === 'mlp_v4' ? 'MLP v4' : 'Rules';
  const refusalsCount = Array.isArray(state.refusalEvents) && Number.isFinite(state.refusalEvents.length)
    ? Math.min(10_000, Math.max(0, state.refusalEvents.length))
    : 0;
  const savedCount =
    typeof state.estimatedSoldiersSaved === 'number' && Number.isFinite(state.estimatedSoldiersSaved)
      ? Math.min(100_000, Math.max(0, Math.round(state.estimatedSoldiersSaved)))
      : 0;

  return `<section class="cr-telemetry-strip" id="cr-telemetry-strip" aria-label="Live Neural and Refusal Telemetry">
    <div class="cr-telemetry-item">
      <span class="cr-telemetry-label">Active Doctrine</span>
      <strong class="cr-telemetry-value">${escapeHtml(doctrineText)}</strong>
    </div>
    <div class="cr-telemetry-item">
      <span class="cr-telemetry-label">Weight Digest</span>
      <strong class="cr-telemetry-value">${escapeHtml(resolvedDigest)}</strong>
    </div>
    <div class="cr-telemetry-item">
      <span class="cr-telemetry-label">AI Latency</span>
      <strong class="cr-telemetry-value">${escapeHtml(latencyText)}</strong>
    </div>
    <div class="cr-telemetry-item">
      <span class="cr-telemetry-label">Refusal Gate</span>
      <strong class="cr-telemetry-value">${escapeHtml(gateText)}</strong>
    </div>
    <div class="cr-telemetry-item">
      <span class="cr-telemetry-label">Refusals Fired</span>
      <strong class="cr-telemetry-value">${escapeHtml(String(refusalsCount))}</strong>
    </div>
    <div class="cr-telemetry-item">
      <span class="cr-telemetry-label">Est. Soldiers Saved</span>
      <strong class="cr-telemetry-value">${escapeHtml(String(savedCount))}</strong>
    </div>
  </section>`;
}

export function renderCombinedOpsInspector(state: CommandRoomState): string {
  const subs = state.subsystems ?? {
    refusalGateEnabled: true,
    medicRescueEnabled: true,
    bridgeArbitrationEnabled: true,
  };
  const tel = state.combinedOpsTelemetry ?? {
    rescuesCount: 0,
    refusalsCount: 0,
    deadlocksCount: 0,
    supplyDeliveryRatio: 1,
  };
  const supplyPct = `${Math.round(Math.max(0, Math.min(1, tel.supplyDeliveryRatio)) * 100)}%`;

  return `<section class="cr-combined-ops-inspector" id="cr-combined-ops-inspector" aria-label="Combined-Ops Subsystem Telemetry and Toggle Inspector">
    <div class="cr-co-toggles" role="group" aria-label="Combined-Ops Subsystem Toggles">
      <button type="button" id="cr-sub-refusal" class="cr-btn cr-toggle-btn${subs.refusalGateEnabled ? ' is-active' : ''}" data-action="toggle-subsystem" data-subsystem="refusalGateEnabled" aria-pressed="${subs.refusalGateEnabled ? 'true' : 'false'}">
        Refusal Gate: ${subs.refusalGateEnabled ? 'ON' : 'OFF'}
      </button>
      <button type="button" id="cr-sub-medic" class="cr-btn cr-toggle-btn${subs.medicRescueEnabled ? ' is-active' : ''}" data-action="toggle-subsystem" data-subsystem="medicRescueEnabled" aria-pressed="${subs.medicRescueEnabled ? 'true' : 'false'}">
        Medic Rescue: ${subs.medicRescueEnabled ? 'ON' : 'OFF'}
      </button>
      <button type="button" id="cr-sub-bridge" class="cr-btn cr-toggle-btn${subs.bridgeArbitrationEnabled ? ' is-active' : ''}" data-action="toggle-subsystem" data-subsystem="bridgeArbitrationEnabled" aria-pressed="${subs.bridgeArbitrationEnabled ? 'true' : 'false'}">
        Bridge Arbitration: ${subs.bridgeArbitrationEnabled ? 'ON' : 'OFF'}
      </button>
    </div>
    <div class="cr-co-readouts" role="status" aria-live="polite">
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">Rescues</span>
        <strong class="cr-telemetry-value" id="cr-co-rescues">${escapeHtml(String(tel.rescuesCount))}</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">Refusals</span>
        <strong class="cr-telemetry-value" id="cr-co-refusals">${escapeHtml(String(tel.refusalsCount))}</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">Deadlocks</span>
        <strong class="cr-telemetry-value" id="cr-co-deadlocks">${escapeHtml(String(tel.deadlocksCount))}</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">Supply Ratio</span>
        <strong class="cr-telemetry-value" id="cr-co-supply">${escapeHtml(supplyPct)}</strong>
      </div>
    </div>
  </section>`;
}

const SYM_ARENA_LABELS: Record<TrueSymmetricArenaId, string> = {
  v4_true_symmetric_crossing: 'Crossing (180°)',
  v4_true_symmetric_ridge: 'Ridge (180°)',
  v4_true_symmetric_supply: 'Supply (180°)',
};

export function renderSymmetryHud(state: CommandRoomState): string {
  const sym = state.symmetryTelemetry ?? {
    modeLabel: state.symmetricArenaMode ? 'true-symmetric' : 'legacy',
    symmetricExecution: Boolean(state.symmetricArenaMode),
    arenaId: state.symmetricArenaId ?? 'v4_true_symmetric_ridge',
    seat0ControlTicks: 0,
    seat1ControlTicks: 0,
    controlTickDelta: 0,
    seat0Casualties: 0,
    seat1Casualties: 0,
    casualtyDelta: 0,
  };
  const ctrlDeltaStr = sym.controlTickDelta >= 0 ? `+${sym.controlTickDelta}` : String(sym.controlTickDelta);
  const casDeltaStr = sym.casualtyDelta >= 0 ? `+${sym.casualtyDelta}` : String(sym.casualtyDelta);
  const arenaIds: readonly TrueSymmetricArenaId[] = [
    'v4_true_symmetric_crossing',
    'v4_true_symmetric_ridge',
    'v4_true_symmetric_supply',
  ];

  return `<section class="cr-panel cr-symmetry-hud" id="cr-symmetry-hud" aria-label="True-Symmetric Arena Mode, D188 Full 3-Arena 10k Marathon Triad, D184 4,800-Tick Marathon Endurance Soak, D180 3-Arena Triad Combat Soak, D174 Shadow Challenger Soak, D176 Full-Engagement Combat Soak, D169 Final Promotion Dossier, D170 10k Division Stress, and D162 Telemetry HUD">
    <div class="cr-panel-head">
      <h2>True-Symmetric Arena &amp; Promotion Telemetry (v3.16)</h2>
      <span class="cr-pill ${sym.symmetricExecution ? 'is-friendly' : ''}" id="cr-sym-mode-label">Mode: ${escapeHtml(sym.modeLabel)} (symmetricExecution=${sym.symmetricExecution ? 'true' : 'false'})</span>
    </div>
    <div class="cr-d188-marathon-triad-badge" id="cr-d188-marathon-triad-badge" role="status" aria-label="D188 Crossing and Supply 10,000-Soldier Marathon Triad Completion Badge">
      <span class="cr-pill cr-verdict-promote" id="cr-d188-pill">D188 MARATHON TRIAD · 3/3 ARENAS</span>
      <span><code>${D188_CROSSING_ARENA}</code> (seed <code>${D188_CROSSING_SEED}</code>): victory tick <strong>${D188_CROSSING_DECISIVE_TICK.toLocaleString('en-US')}</strong>, <strong>${D188_CROSSING_CASUALTIES_PER_MATCH.toLocaleString('en-US')}</strong> casualties (${D188_CROSSING_CASUALTY_PCT.toFixed(2)}%), <strong>${D188_CROSSING_PEAK_ROUTING.toLocaleString('en-US')}</strong> peak routing, <strong>${D188_CROSSING_CHECKPOINT_LEGS_LABEL}</strong> chained checkpoints, sym <code>${D188_CROSSING_SYMMETRY_DIGEST}</code></span>
      <span><code>${D188_SUPPLY_ARENA}</code> (seed <code>${D188_SUPPLY_SEED}</code>): victory tick <strong>${D188_SUPPLY_DECISIVE_TICK.toLocaleString('en-US')}</strong>, <strong>${D188_SUPPLY_CASUALTIES_PER_MATCH.toLocaleString('en-US')}</strong> casualties (${D188_SUPPLY_CASUALTY_PCT.toFixed(2)}%), <strong>${D188_SUPPLY_PEAK_ROUTING.toLocaleString('en-US')}</strong> peak routing, <strong>${D188_SUPPLY_CHECKPOINT_LEGS_LABEL}</strong> chained checkpoints, sym <code>${D188_SUPPLY_SYMMETRY_DIGEST}</code></span>
      <span>D188 <strong>${D188_TOTAL_CASUALTIES.toLocaleString('en-US')}</strong> casualties (<strong>${D188_TRIAD_TOTAL_CASUALTIES.toLocaleString('en-US')}</strong> across full 3-arena triad D184 + D188)</span>
      <span>chained <strong>${D188_CHECKPOINT_LEGS_LABEL}</strong> (<strong>${D188_TRIAD_CHECKPOINT_LEGS_LABEL}</strong> across triad) · sym <strong>${D188_SYMMETRY_LABEL}</strong> · <strong>${D188_TOTAL_VIOLATIONS}</strong> violations</span>
      <span>RSS <strong>+${D188_MAX_RSS_DELTA_MB.toFixed(2)} MB</strong> · mean tick <strong>${D188_MEAN_TICK_MS.toFixed(2)} ms</strong> · digest <code>${D188_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-d184-marathon-soak-badge" id="cr-d184-marathon-soak-badge" role="status" aria-label="D184 10,000-Soldier 4,800-Tick Marathon Endurance Combat Soak Badge">
      <span class="cr-pill cr-verdict-promote" id="cr-d184-pill">D184 MARATHON SOAK · ${D184_TICKS_PER_MATCH.toLocaleString('en-US')} TICKS</span>
      <span><strong>${escapeHtml(D184_SERIES_LABEL)}</strong> on <code>${D184_ARENA}</code> (seed <code>${D184_SEED}</code>, ${D184_TICKS_PER_MATCH.toLocaleString('en-US')} ticks = 2x triad)</span>
      <span><strong>${D184_TOTAL_CASUALTIES.toLocaleString('en-US')}</strong> casualties (M1 <strong>${D184_MATCH1_CASUALTIES.toLocaleString('en-US')}</strong> / ${D184_MATCH1_CASUALTY_PCT.toFixed(2)}% + M2 <strong>${D184_MATCH2_CASUALTIES.toLocaleString('en-US')}</strong> / ${D184_MATCH2_CASUALTY_PCT.toFixed(2)}%; first kills ticks <code>${D184_MATCH1_FIRST_KILL_TICK}</code> &amp; <code>${D184_MATCH2_FIRST_KILL_TICK}</code>)</span>
      <span>chained checkpoints <strong>${D184_CHECKPOINT_LEGS_LABEL}</strong> legs bit-exact (<code>0 -&gt; 1,200 -&gt; 2,400 -&gt; 3,600 -&gt; 4,800</code>, digests <code>${D184_MATCH1_FINAL_DIGEST}</code> &amp; <code>${D184_MATCH2_FINAL_DIGEST}</code>)</span>
      <span><strong>${D184_TOTAL_VIOLATIONS}</strong> violations / ${D184_TOTAL_TICKS_SIMULATED.toLocaleString('en-US')} primary ticks (${D184_SOLDIERS_PER_MATCH.toLocaleString('en-US')} soldiers)</span>
      <span>mem RSS <strong>+${D184_MAX_RSS_DELTA_MB.toFixed(2)} MB</strong> / heap <strong>+${D184_MAX_HEAP_DELTA_MB.toFixed(2)} MB</strong></span>
      <span>tick <strong>${D184_MEAN_TICK_MS.toFixed(2)} ms</strong> mean / p95 <code>${D184_P95_TICK_MS.toFixed(2)} ms</code> / Q4 <code>${D184_Q4_MEAN_TICK_MS.toFixed(2)} ms</code></span>
      <span>inference <code>router_v4</code> <strong>${D184_ROUTER_V4_INFERENCE_MEAN_MS.toFixed(3)} ms</strong> / <code>router_v4_v3</code> <strong>${D184_ROUTER_V4_V3_INFERENCE_MEAN_MS.toFixed(3)} ms</strong></span>
      <span>digest <code>${D184_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-d180-triad-soak-badge" id="cr-d180-triad-soak-badge" role="status" aria-label="D180 10,000-Soldier Crossing and Supply 2,400-Tick Sustained-Combat Soak Badge">
      <span class="cr-pill cr-verdict-promote" id="cr-d180-pill">D180 TRIAD SOAK · ${D180_TICKS_PER_MATCH.toLocaleString('en-US')} TICKS</span>
      <span><strong>${D180_TOTAL_CASUALTIES.toLocaleString('en-US')}</strong> casualties (${D180_TOTAL_MATCHES} matches / ${D180_TOTAL_TICKS_SIMULATED.toLocaleString('en-US')} ticks / ${D180_SOLDIERS_PER_MATCH.toLocaleString('en-US')} soldiers)</span>
      <span>triad <strong>${D180_TRIAD_TOTAL_CASUALTIES.toLocaleString('en-US')}</strong> casualties (${D180_TRIAD_ARENAS_COUNT}-arena w/ D176)</span>
      <span>seat-swap <strong>${D180_SEAT_SWAP_SYMMETRY_LABEL}</strong> (<code>${D180_CROSSING_SEAT_SWAP_DIGEST}</code> &amp; <code>${D180_SUPPLY_SEAT_SWAP_DIGEST}</code>)</span>
      <span><strong>${D180_CHECKPOINTS_LABEL}</strong> mid-combat bit-exact checkpoints (tick <code>${D180_CHECKPOINT_TICK.toLocaleString('en-US')}</code> -&gt; <code>${D180_TICKS_PER_MATCH.toLocaleString('en-US')}</code>)</span>
      <span>tick <strong>${D180_MEAN_TICK_MS.toFixed(2)} ms</strong> mean / <code>${D180_P95_TICK_MS.toFixed(2)} ms</code> P95</span>
      <span><strong>${D180_TOTAL_VIOLATIONS}</strong> leaks/violations</span>
      <span>champion <code>${D180_CHAMPION_ROUTER_DIGEST}</code></span>
      <span>report <code>${D180_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-d174-challenger-soak-badge" id="cr-d174-challenger-soak-badge" role="status" aria-label="D174 10,000-Soldier Shadow Challenger Soak Badge">
      <span class="cr-pill is-friendly" id="cr-d174-pill">D174 CHALLENGER SOAK · ${D174_SOLDIERS_PER_MATCH.toLocaleString('en-US')} SOLDIERS</span>
      <span><strong>${D174_CHECKPOINTS_LABEL}</strong> bit-exact checkpoints (${D174_TOTAL_MATCHES} matches / ${D174_TOTAL_TICKS_SIMULATED.toLocaleString('en-US')} ticks)</span>
      <span><strong>${D174_TOTAL_VIOLATIONS}</strong> violations</span>
      <span>tick <strong>${D174_MEAN_TICK_MS.toFixed(2)} ms</strong> mean / <code>${D174_P95_TICK_MS.toFixed(2)} ms</code> P95</span>
      <span><code>${escapeHtml(D174_CHALLENGER_ROUTER_ID)}</code> inference <strong>${D174_CHALLENGER_INFERENCE_MEAN_MS.toFixed(3)} ms</strong> (<code>${D174_CHALLENGER_ROUTER_DIGEST}</code>)</span>
      <span>seat-swap symmetry <strong>${D174_SEAT_SWAP_SYMMETRY_LABEL}</strong></span>
      <span>report <code>${D174_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-d176-combat-soak-badge" id="cr-d176-combat-soak-badge" role="status" aria-label="D176 2,400-Tick Full-Engagement Division Combat Soak Badge">
      <span class="cr-pill cr-verdict-promote" id="cr-d176-pill">D176 COMBAT SOAK · ${D176_TICKS_PER_MATCH.toLocaleString('en-US')} TICKS</span>
      <span><strong>${D176_TOTAL_CASUALTIES.toLocaleString('en-US')}</strong> casualties (${D176_TOTAL_MATCHES} matches / ${D176_TOTAL_TICKS_SIMULATED.toLocaleString('en-US')} ticks / ${D176_SOLDIERS_PER_MATCH.toLocaleString('en-US')} soldiers)</span>
      <span><strong>${D176_CHECKPOINTS_LABEL}</strong> mid-combat bit-exact checkpoints (tick <code>${D176_CHECKPOINT_TICK.toLocaleString('en-US')}</code> -&gt; <code>${D176_TICKS_PER_MATCH.toLocaleString('en-US')}</code>)</span>
      <span>tick <strong>${D176_MEAN_TICK_MS.toFixed(2)} ms</strong> mean / <code>${D176_P95_TICK_MS.toFixed(2)} ms</code> P95</span>
      <span><strong>${D176_TOTAL_VIOLATIONS}</strong> violations</span>
      <span>champion <code>${D176_CHAMPION_ROUTER_DIGEST}</code></span>
      <span>report <code>${D176_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-d169-dossier-badge" id="cr-d169-dossier-badge" role="status" aria-label="D169 Astra Final Promotion Dossier Badge">
      <span class="cr-pill cr-verdict-promote" id="cr-d169-pill">D169 FINAL DOSSIER · ${escapeHtml(D169_PRIMARY_VERDICT)} ★</span>
      <span><code>${D169_PRIMARY_CHAMPION_DIGEST}</code></span>
      <span>${D169_SEED_COUNT}-seed H2H <code>${D169_RECORD_WDL}</code> (<code>${D169_SCORE_RATE_PCT.toFixed(2)}%</code>, Wilson <code>${D169_WILSON_WR_CI95}</code>, n=${D169_MATCH_COUNT})</span>
      <span>Rules-1500 Elo <strong>${D169_RULES_1500_ELO.toFixed(2)}</strong></span>
      <span><code>p = ${D169_EXACT_BINOMIAL_P}</code></span>
      <span><strong>${D169_TOTAL_SEEDS_DISJOINT}</strong> disjoint seeds</span>
      <span><strong>${D169_CROSS_CHECKS_LABEL}</strong> cross-checks</span>
      <span>shadow challenger <strong>${escapeHtml(D169_SHADOW_CHALLENGER)}</strong> (<code>${D169_SHADOW_CHALLENGER_DIGEST}</code>)</span>
      <span>dossier <code>${D169_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-d170-division-badge" id="cr-d170-division-badge" role="status" aria-label="D170 10,000-Soldier Division-Scale Stress Badge">
      <span class="cr-pill is-friendly" id="cr-d170-pill">D170 DIVISION STRESS · ${D170_SOLDIERS_PER_MATCH.toLocaleString('en-US')} SOLDIERS</span>
      <span><strong>${D170_CHECKPOINTS_LABEL}</strong> bit-exact checkpoints (${D170_TOTAL_MATCHES} matches / ${D170_TOTAL_TICKS_SIMULATED.toLocaleString('en-US')} ticks)</span>
      <span><strong>${D170_TOTAL_VIOLATIONS}</strong> violations</span>
      <span>tick <strong>${D170_MEAN_TICK_MS.toFixed(2)} ms</strong> mean / <code>${D170_P95_TICK_MS.toFixed(2)} ms</code> P95</span>
      <span>inference <strong>${D170_ROUTER_INFERENCE_MEAN_MS.toFixed(3)} ms</strong></span>
      <span>router <code>${D170_ROUTER_DIGEST}</code></span>
      <span>report <code>${D170_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-d162-card" id="cr-d162-scorecard" role="status" aria-label="D162 Pure 24-Seed Cluster-Bootstrap Promotion Scorecard">
      <span class="cr-pill cr-verdict-promote" id="cr-d162-pill">D162 PURE 24-SEED · ${D162_OVERALL_VERDICT} ★</span>
      <strong>${escapeHtml(D162_PROMOTED_COMMANDER)}</strong>
      <span><code>${D162_ROUTER_V4_DIGEST_LITERAL}</code></span>
      <span>H2H <code>${D162_RECORD_WDL}</code> (<code>${D162_SCORE_RATE_PCT.toFixed(2)}%</code>, decisive <code>${D162_DECISIVE_WIN_RATE_PCT.toFixed(2)}%</code>)</span>
      <span>Rules-1500 Elo <strong>${D162_RULES_1500_ELO.toFixed(2)}</strong> <code>${D162_RULES_1500_CI95}</code></span>
      <span>Diff <code>+${D162_ELO_DIFF_VS_RULES.toFixed(2)}</code> <code>${D162_ELO_DIFF_CI95}</code></span>
      <span><code>p = ${D162_EXACT_BINOMIAL_P}</code></span>
      <span><code>hybridApproximationUsed: ${String(D162_HYBRID_APPROXIMATION_USED)}</code></span>
      <span><strong>${D162_GATES_CLEARED} Astra Gates CLEARED</strong></span>
      <span>report <code>${D162_REPORT_DIGEST}</code></span>
    </div>
    <div class="cr-pooled-48-strip" id="cr-d162-pooled-48" role="note" aria-label="Secondary 48-Seed Grand-Pooled Reference">
      <strong>Secondary Reference — 48-Seed Grand-Pooled (D155 + D158 + D162, n = ${D162_GRAND_POOLED_48_SEED.totalH2HMatches} H2H):</strong>
      <code>${D162_GRAND_POOLED_48_SEED.recordWdl}</code> ·
      <code>${D162_GRAND_POOLED_48_SEED.scoreRatePct.toFixed(2)}%</code> (Wilson <code>${D162_GRAND_POOLED_48_SEED.wilson95ScoreRate}</code>) ·
      <strong>${D162_GRAND_POOLED_48_SEED.eloRulesAnchored.toFixed(2)} Elo</strong> (<code>+${D162_GRAND_POOLED_48_SEED.eloDiffVsRules.toFixed(2)}</code>) ·
      <code>p = ${D162_GRAND_POOLED_48_SEED.exactBinomialP}</code>
      <span class="cr-muted">[D155 <code>${D162_GRAND_POOLED_48_SEED.breakdown.d155.recordWdl}</code> + D158 <code>${D162_GRAND_POOLED_48_SEED.breakdown.d158.recordWdl}</code> + D162 <code>${D162_GRAND_POOLED_48_SEED.breakdown.d162.recordWdl}</code>]</span>
    </div>
    <div class="cr-champion-badge" id="cr-d158-champion-badge" role="status" aria-label="D158 Final PROMOTE Champion Badge">
      <span class="cr-pill cr-verdict-promote" id="cr-d158-pill">D158 FINAL · ${D158_POOLED_VERDICT} ★</span>
      <strong>${escapeHtml(D158_PROMOTED_COMMANDER)}</strong>
      <span><code>${D158_ROUTER_V4_DIGEST_LITERAL}</code></span>
      <span>1574.50 Elo <code>[1540.21, 1611.26]</code></span>
      <span>67.19% WR (<code>176-35-77</code>)</span>
      <span>seat0Bias <code>+0.0139</code></span>
      <span>vs rules <code>73-27-44</code> (<code>p = 0.009341</code>)</span>
      <span><strong>3/3 Astra Gates CLEARED</strong></span>
      <span>${D158_POOLED_SEED_COUNT} seeds / ${D158_POOLED_TOTAL_MATCHES} pooled matches</span>
    </div>
    <div class="cr-sym-row" role="group" aria-label="True-Symmetric Arena Controls">
      <button type="button" id="cr-sym-toggle" class="cr-btn cr-toggle-btn${sym.symmetricExecution ? ' is-active' : ''}" data-action="toggle-symmetric-arena" aria-pressed="${sym.symmetricExecution ? 'true' : 'false'}">
        True-Symmetric Mode: ${sym.symmetricExecution ? 'ON' : 'OFF (default)'}
      </button>
      ${arenaIds
        .map((id) => {
          const shortKey = id.replace('v4_true_symmetric_', '');
          const active = sym.symmetricExecution && sym.arenaId === id;
          return `<button type="button" id="cr-sym-arena-${shortKey}" class="cr-btn cr-chip-btn${active ? ' is-active' : ''}" data-action="select-symmetric-arena" data-arena="${id}" aria-pressed="${active ? 'true' : 'false'}">${escapeHtml(SYM_ARENA_LABELS[id])}</button>`;
        })
        .join('')}
    </div>
    <div class="cr-co-readouts" role="status" aria-live="polite">
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">Active Arena</span>
        <strong class="cr-telemetry-value" id="cr-sym-active-arena">${escapeHtml(sym.symmetricExecution ? sym.arenaId : `${state.missionId} (legacy)`)}</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">Control Ticks (S0 − S1)</span>
        <strong class="cr-telemetry-value" id="cr-sym-ctrl-delta">${sym.seat0ControlTicks} vs ${sym.seat1ControlTicks} (${ctrlDeltaStr})</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">Casualties (S0 − S1)</span>
        <strong class="cr-telemetry-value" id="cr-sym-cas-delta">${sym.seat0Casualties} vs ${sym.seat1Casualties} (${casDeltaStr})</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">D162 Pure 24-Seed</span>
        <strong class="cr-telemetry-value" id="cr-d162-verdict">${D162_OVERALL_VERDICT} · ${D162_RECORD_WDL} · ${D162_SCORE_RATE_PCT.toFixed(2)}% · ${D162_RULES_1500_ELO.toFixed(2)} Elo · p = ${D162_EXACT_BINOMIAL_P} · ${D162_GATES_CLEARED} Gates</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">48-Seed Grand-Pooled</span>
        <strong class="cr-telemetry-value" id="cr-d162-pooled-verdict">${D162_GRAND_POOLED_48_SEED.recordWdl} · ${D162_GRAND_POOLED_48_SEED.scoreRatePct.toFixed(2)}% · ${D162_GRAND_POOLED_48_SEED.eloRulesAnchored.toFixed(2)} Elo · p = ${D162_GRAND_POOLED_48_SEED.exactBinomialP} (n = ${D162_GRAND_POOLED_48_SEED.totalH2HMatches})</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">D158 Final Verdict</span>
        <strong class="cr-telemetry-value" id="cr-d158-verdict">${D158_POOLED_VERDICT} · ${escapeHtml(D158_PROMOTED_COMMANDER)} · 1574.50 Elo · 67.19% WR · +0.0139 bias · 3/3 Gates (${D158_POOLED_SEED_COUNT}s/${D158_POOLED_TOTAL_MATCHES}m)</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">D155 #1 Specialist</span>
        <strong class="cr-telemetry-value" id="cr-d155-verdict">${escapeHtml(D155_TOP_COMMANDER)} · 1575.30 Elo · 61.81% WR · +0.0556 bias (${D155_OVERALL_VERDICT}, ${D155_SEED_COUNT}s/${D155_MATCH_COUNT}m)</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">D157 Ridge 24-Seed</span>
        <strong class="cr-telemetry-value" id="cr-d157-verdict">${D157_OVERALL_SEAT0_BIAS} bias · 78.13% vs rules · p = 4.20e-5 (${D157_SEED_COUNT}s/${D157_MATCH_COUNT}m)</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">D151 Champion Verdict</span>
        <strong class="cr-telemetry-value" id="cr-d151-verdict">${D151_OVERALL_VERDICT} · ${escapeHtml(D151_PROMOTED_COMMANDER)} (${D151_SEED_COUNT} seeds / ${D151_MATCH_COUNT} matches)</strong>
      </div>
      <div class="cr-telemetry-item">
        <span class="cr-telemetry-label">D145 Gate Verdict</span>
        <strong class="cr-telemetry-value" id="cr-d145-verdict">${D145_OVERALL_VERDICT} (${D145_SEED_COUNT} seeds / ${D145_MATCH_COUNT} matches)</strong>
      </div>
    </div>
    <details class="cr-token-details" id="cr-d162-benchmarks">
      <summary>Verified D162 Pure 24-Seed Cluster-Bootstrap Scorecard (report ${D162_REPORT_DIGEST}, ${D162_SEED_COUNT} seeds / ${D162_MATCH_COUNT} H2H, ${D162_BOOTSTRAP_REPLICATES.toLocaleString('en-US')} resamples, hybridApproximationUsed=${String(D162_HYBRID_APPROXIMATION_USED)}, V3 parity ${D162_V3_PARITY_DIGEST})</summary>
      <table class="cr-table cr-sym-table" id="cr-d162-arena-breakdown">
        <thead><tr><th>Arena (n=48)</th><th>W-D-L</th><th>Score Rate</th><th>Cluster 95% CI</th><th>Elo Diff</th><th>Rules-1500 Elo</th><th>Exact p</th><th>seat0Bias (S0/S1)</th></tr></thead>
        <tbody>
          ${D162_ARENA_BREAKDOWN.map(
            (a) => `<tr>
              <td><code>${escapeHtml(a.arena)}</code></td>
              <td>${escapeHtml(a.recordWdl)}</td>
              <td>${escapeHtml(a.scoreRatePct)}</td>
              <td>${escapeHtml(a.clusterBootstrapWrCi95)}</td>
              <td>${escapeHtml(a.eloDiffVsRules)}</td>
              <td>${escapeHtml(a.eloRulesAnchored)}</td>
              <td><strong>${escapeHtml(a.exactBinomialP)}</strong></td>
              <td>${escapeHtml(a.seat0Bias)} (${escapeHtml(a.seatSplit)})</td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>D162 Astra Promotion Gate</th><th>Status</th><th>Measured Value</th><th>Threshold</th></tr></thead>
        <tbody>
          ${D162_PROMOTION_GATES.map(
            (g) => `<tr>
              <td>${escapeHtml(g.gate)}</td>
              <td><strong class="cr-verdict-promote">${escapeHtml(g.status)}</strong></td>
              <td>${escapeHtml(g.value)}</td>
              <td>${escapeHtml(g.threshold)}</td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <p class="cr-muted">Bootstrap: <code>${escapeHtml(D162_BOOTSTRAP_METHOD)}</code> · Cluster WR 95% CI <code>${D162_CLUSTER_BOOTSTRAP_WR_CI95}</code> · Wilson 95% CI <code>${D162_WILSON_WR_CI95}</code> · seat0Bias <code>${D162_SEAT0_BIAS}</code> <code>${D162_SEAT0_BIAS_CI95}</code> · 3-Arena 9-Doctrine Soak Audit: <code>27/27</code> (<code>235M</code>)</p>
    </details>
    <details class="cr-token-details" id="cr-d158-benchmarks">
      <summary>Verified D158 24-Seed Pooled Promotion Scorecard (report ${D158_REPORT_DIGEST}, pooled ${D158_POOLED_REPORT_DIGEST}, ${D158_POOLED_TOTAL_MATCHES} live / ${D158_POOLED_SHARED_PAIR_MATCHES} shared-pair, V3 parity ${D158_POOLED_V3_PARITY_DIGEST})</summary>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>#</th><th>Commander</th><th>Rules-1500 Elo (95% CI)</th><th>Mean-1500 Elo (95% CI)</th><th>WR (n=288)</th><th>W-D-L</th><th>seat0Bias</th><th>H2H vs Rules</th><th>p</th><th>Gates</th><th>Verdict</th></tr></thead>
        <tbody>
          ${D158_POOLED_STANDINGS.map(
            (r) => `<tr>
              <td>${r.rank}</td>
              <td><code>${escapeHtml(r.commander)}</code></td>
              <td>${r.rules1500Elo.toFixed(2)} ${escapeHtml(r.rules1500Ci)}</td>
              <td>${r.mean1500Elo.toFixed(2)} ${escapeHtml(r.mean1500Ci)}</td>
              <td>${r.winRatePct.toFixed(2)}%</td>
              <td>${escapeHtml(r.recordWdl)}</td>
              <td>${escapeHtml(r.seat0Bias)}</td>
              <td>${escapeHtml(r.recordVsRules)}</td>
              <td>${escapeHtml(r.exactBinomialP)}</td>
              <td>${escapeHtml(r.gatesCleared)}</td>
              <td><strong${r.verdict === 'PROMOTE' ? ' class="cr-verdict-promote"' : ''}>${escapeHtml(r.verdict)}</strong></td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>Pooled H2H (n=144)</th><th>W-D-L</th><th>Score Rate</th><th>Exact Binomial p</th></tr></thead>
        <tbody>
          ${D158_POOLED_HEAD_TO_HEAD.map(
            (h) => `<tr>
              <td><code>${escapeHtml(h.matchup)}</code></td>
              <td>${escapeHtml(h.recordWdl)}</td>
              <td>${escapeHtml(h.scoreRatePct)}</td>
              <td><strong>${escapeHtml(h.exactBinomialP)}</strong></td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>Astra Promotion Gate (theater_meta_router_v4)</th><th>Status</th><th>Measured Value</th><th>Threshold</th></tr></thead>
        <tbody>
          ${D158_PROMOTION_GATES.map(
            (g) => `<tr>
              <td>${escapeHtml(g.gate)}</td>
              <td><strong class="cr-verdict-promote">${escapeHtml(g.status)}</strong></td>
              <td>${escapeHtml(g.value)}</td>
              <td>${escapeHtml(g.threshold)}</td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <p class="cr-muted">D158 Pooled Arena seat0Bias: ${D158_POOLED_ARENA_SEAT_BIAS.map((a) => `${a.label} ${a.seat0Bias} (${a.record})`).join(' · ')} · Bootstrap: <code>${escapeHtml(D158_POOLED_BOOTSTRAP_METHOD)}</code></p>
    </details>
    <p class="cr-muted" id="cr-d155-routing"><strong>Router v4 (Zero-Bias Specialist)</strong> (<code>${D155_ROUTER_V4_DIGEST_LITERAL}</code>): ${D155_ROUTER_V4_ROUTES.map((r) => `${r.label} → <code>${r.subPolicy}</code>`).join(' · ')}</p>
    <details class="cr-token-details" id="cr-d155-benchmarks">
      <summary>Verified D155 Router v4 Championship Benchmarks (report ${D155_REPORT_DIGEST}, D143+D149 active)</summary>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>#</th><th>Commander</th><th>Rules-1500 Elo (95% CI)</th><th>WR</th><th>W-D-L</th><th>seat0Bias</th><th>H2H vs Rules</th><th>p</th><th>Gates</th><th>Verdict</th></tr></thead>
        <tbody>
          ${D155_BENCHMARKS.map(
            (r) => `<tr>
              <td>${r.rank}</td>
              <td><code>${escapeHtml(r.commander)}</code></td>
              <td>${r.rules1500Elo.toFixed(2)} ${escapeHtml(r.rules1500Ci)}</td>
              <td>${r.winRatePct.toFixed(2)}%</td>
              <td>${escapeHtml(r.recordWdl)}</td>
              <td>${escapeHtml(r.seat0Bias)}</td>
              <td>${escapeHtml(r.recordVsRules)}</td>
              <td>${escapeHtml(r.exactBinomialP)}</td>
              <td>${escapeHtml(r.gatesPassed)}</td>
              <td><strong>${escapeHtml(r.verdict)}</strong></td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <p class="cr-muted">D155 Arena seat0Bias: ${D155_ARENA_SEAT_BIAS.map((a) => `${a.label} ${a.seat0Bias} (${a.record})`).join(' · ')}</p>
    </details>
    <details class="cr-token-details" id="cr-d157-benchmarks">
      <summary>Verified D157 24-Seed Ridge Deep-Dive (report ${D157_REPORT_DIGEST}, ${D157_MATCH_COUNT} matches, seat0Bias ${D157_OVERALL_SEAT0_BIAS} / ${D157_OVERALL_SEAT_RECORD})</summary>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>Matchup</th><th>W-D-L</th><th>Score %</th><th>Decisive WR</th><th>Exact p</th><th>Elo Diff</th></tr></thead>
        <tbody>
          ${D157_RIDGE_H2H_BENCHMARKS.map(
            (r) => `<tr>
              <td><code>${escapeHtml(r.matchup)}</code></td>
              <td>${escapeHtml(r.recordWdl)}</td>
              <td>${escapeHtml(r.scorePct)}</td>
              <td>${escapeHtml(r.decisiveWrPct)}</td>
              <td><strong>${escapeHtml(r.exactBinomialP)}</strong></td>
              <td>${escapeHtml(r.eloDiff)}</td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
    </details>
    <p class="cr-muted" id="cr-d151-routing"><strong>Router v3 Hybrid</strong> (<code>${D151_ROUTER_DIGEST}</code>): ${D151_ROUTER_ROUTES.map((r) => `${r.label} → <code>${r.subPolicy}</code>`).join(' · ')}</p>
    <details class="cr-token-details" id="cr-d151-benchmarks">
      <summary>Verified D151 Promotion Champion Benchmarks (report ${D151_REPORT_DIGEST})</summary>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>#</th><th>Commander</th><th>Rules-1500 Elo (95% CI)</th><th>WR</th><th>H2H vs Rules</th><th>p</th><th>Gates</th><th>Verdict</th></tr></thead>
        <tbody>
          ${D151_PROMOTION_BENCHMARKS.map(
            (r) => `<tr>
              <td>${r.rank}</td>
              <td><code>${escapeHtml(r.commander)}</code></td>
              <td>${r.rules1500Elo.toFixed(2)} ${escapeHtml(r.rules1500Ci)}</td>
              <td>${r.winRatePct.toFixed(2)}%</td>
              <td>${escapeHtml(r.recordVsRules)}</td>
              <td>${escapeHtml(r.exactBinomialP)}</td>
              <td>${escapeHtml(r.gatesPassed)}</td>
              <td><strong>${escapeHtml(r.verdict)}</strong></td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <p class="cr-muted">D151 Arena seat0Bias: ${D151_ARENA_SEAT_BIAS.map((a) => `${a.label} ${a.seat0Bias} (${a.record})`).join(' · ')}</p>
    </details>
    <details class="cr-token-details" id="cr-d145-benchmarks">
      <summary>Verified D145 Promotion-Gate Benchmarks (report ${D145_REPORT_DIGEST})</summary>
      <table class="cr-table cr-sym-table">
        <thead><tr><th>#</th><th>Commander</th><th>Rules-1500 Elo (95% CI)</th><th>WR</th><th>H2H vs Rules</th><th>p</th><th>Gates</th><th>Verdict</th></tr></thead>
        <tbody>
          ${D145_PROMOTION_BENCHMARKS.map(
            (r) => `<tr>
              <td>${r.rank}</td>
              <td><code>${escapeHtml(r.commander)}</code></td>
              <td>${r.rules1500Elo.toFixed(2)} ${escapeHtml(r.rules1500Ci)}</td>
              <td>${r.winRatePct.toFixed(2)}%</td>
              <td>${escapeHtml(r.recordVsRules)}</td>
              <td>${escapeHtml(r.exactBinomialP)}</td>
              <td>${escapeHtml(r.gatesPassed)}</td>
              <td><strong>${escapeHtml(r.verdict)}</strong></td>
            </tr>`,
          ).join('')}
        </tbody>
      </table>
      <p class="cr-muted">D145 Arena seat0Bias: ${D145_ARENA_SEAT_BIAS.map((a) => `${a.label} ${a.seat0Bias} (${a.record})`).join(' · ')}</p>
    </details>
  </section>`;
}

export function renderRefusalBadges(state: CommandRoomState, limit = 4): string {
  if (!Array.isArray(state.refusalEvents) || state.refusalEvents.length === 0) return '';
  return `<div class="cr-refusal-list" aria-label="Subordinate refusal rationale badges">
    ${state.refusalEvents
      .slice(0, limit)
      .map((ev) => {
        const safeProb = typeof ev.refuseProb === 'number' && Number.isFinite(ev.refuseProb)
          ? Math.max(0, Math.min(1, ev.refuseProb))
          : 0;
        return `<span class="cr-pill cr-refusal-badge">
          REFUSED (${escapeHtml(ev.gateMode === 'mlp_v4' ? 'MLP v4' : 'Rules')} p=${safeProb.toFixed(2)}): ${escapeHtml(ev.formationName)} — ${escapeHtml(ev.reasonLabel)}
        </span>`;
      })
      .join('')}
  </div>`;
}

export function renderAarModal(state: CommandRoomState, aarExportDraft = ''): string {
  if (!state.aarOpen) return '';
  const { aar } = state;
  const own = aar.sides[aar.activeSide];
  const opp = aar.sides[aar.activeSide === 0 ? 1 : 0];
  const safeRefusalCount =
    typeof aar.refusalCount === 'number' && Number.isFinite(aar.refusalCount)
      ? Math.min(10_000, Math.max(0, Math.round(aar.refusalCount)))
      : Array.isArray(state.refusalEvents)
        ? Math.min(10_000, Math.max(0, state.refusalEvents.length))
        : 0;
  return `<div class="cr-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cr-aar-title" id="cr-aar-modal">
    <div class="cr-modal">
      <div class="cr-modal-head">
        <h2 id="cr-aar-title">After-Action Review (AAR)</h2>
        <button type="button" class="cr-btn cr-close-btn" data-action="close-aar" aria-label="Close AAR">×</button>
      </div>
      <p class="cr-aar-outcome">Mode: <strong>${escapeHtml(aar.mode.toUpperCase())}</strong> · Outcome: <strong>${escapeHtml(aar.outcome.toUpperCase())}</strong> · Seed ${aar.seed} (${aar.partition})</p>
      <p class="cr-muted">AI Doctrine: <strong>${escapeHtml(aar.aiDoctrine ?? state.aiDoctrine)}</strong> · Refusal Gate: <strong>${escapeHtml(aar.refusalGateMode ?? state.refusalGateMode)}</strong> · Refusals: <strong>${escapeHtml(String(safeRefusalCount))}</strong></p>
      <p class="cr-muted">${escapeHtml(aar.modeSummary)}</p>
      ${renderRefusalBadges(state, 6)}
      <table class="cr-table">
        <thead><tr><th>Side</th><th>On field</th><th>Withdrawn</th><th>Casualties</th><th>Morale</th><th>Cohesion</th></tr></thead>
        <tbody>
          <tr><td>Own (Side ${own.side})</td><td>${own.alive}/${own.initial}</td><td>${own.withdrawn}</td><td>${own.casualties}</td><td>${own.avgMorale}</td><td>${own.avgCohesion}</td></tr>
          <tr><td>Opp (Side ${opp.side})</td><td>${opp.alive}/${opp.initial}</td><td>${opp.withdrawn}</td><td>${opp.casualties}</td><td>${opp.avgMorale}</td><td>${opp.avgCohesion}</td></tr>
        </tbody>
      </table>
      <p class="cr-muted">Tick ${aar.elapsedTicks} (${aar.elapsedSeconds.toFixed(1)}s) · Decisions: ${aar.decisionsIssued} · Spectator used: ${aar.spectatorUsed ? 'Yes' : 'No'} · Replay Frames: ${state.replay.frameCount} · Hash: <code>${escapeHtml(aar.stateHash)}</code></p>
      <details class="cr-token-details" id="cr-aar-export-panel">
        <summary>Portable AAR Export &amp; FNV-1a Verifier</summary>
        <div class="cr-utility-tools">
          <button type="button" class="cr-btn" data-action="aar-export-json">Export JSON</button>
          <button type="button" class="cr-btn" data-action="aar-export-md">Export Markdown</button>
          <button type="button" class="cr-btn" data-action="aar-verify-json">Verify JSON</button>
        </div>
        <textarea id="cr-aar-io" class="cr-textarea" rows="5" spellcheck="false" aria-label="Portable AAR JSON or Markdown">${escapeHtml(aarExportDraft)}</textarea>
      </details>
      <div class="cr-modal-actions">
        <button type="button" class="cr-btn cr-primary" data-action="open-compare">Equal-Time Compare</button>
        <button type="button" class="cr-btn" data-action="close-aar">Return to Map</button>
      </div>
    </div>
  </div>`;
}

export function renderComparisonView(state: CommandRoomState): string {
  if (!state.compareOpen || !state.comparison) return '';
  const c = state.comparison;
  return `<section class="cr-panel cr-compare-panel" aria-label="Equal-time comparison" id="cr-compare-panel">
    <div class="cr-panel-head">
      <h2>Equal-Time Comparison (${c.ticks} ticks)</h2>
      <button type="button" class="cr-btn cr-close-btn" data-action="close-compare" aria-label="Close comparison">×</button>
    </div>
    <p class="cr-muted">Mode ${escapeHtml(c.mode)} · Seed ${c.seed} (${c.partition}) · Mission ${escapeHtml(c.missionId)}</p>
    <table class="cr-table">
      <thead><tr><th>Plan</th><th>Own Alive</th><th>Casualties</th><th>Morale</th><th>Cohesion</th><th>Score Δ</th></tr></thead>
      <tbody>
        <tr><td>${escapeHtml(c.baseline.intentPlan)}</td><td>${c.baseline.own.alive}</td><td>${c.baseline.own.casualties}</td><td>${c.baseline.own.avgMorale}</td><td>${c.baseline.own.avgCohesion}</td><td>${c.baseline.scoreDelta}</td></tr>
        <tr><td>${escapeHtml(c.candidate.intentPlan)}</td><td>${c.candidate.own.alive}</td><td>${c.candidate.own.casualties}</td><td>${c.candidate.own.avgMorale}</td><td>${c.candidate.own.avgCohesion}</td><td>${c.candidate.scoreDelta}</td></tr>
      </tbody>
    </table>
    <p class="cr-delta-line">Delta (candidate − baseline): Alive <strong>${c.aliveDelta >= 0 ? '+' : ''}${c.aliveDelta}</strong> · Casualties <strong>${c.casualtyDelta >= 0 ? '+' : ''}${c.casualtyDelta}</strong> · Morale <strong>${c.moraleDelta >= 0 ? '+' : ''}${c.moraleDelta}</strong> · Cohesion <strong>${c.cohesionDelta >= 0 ? '+' : ''}${c.cohesionDelta}</strong></p>
  </section>`;
}

export function renderChallengeDrawer(state: CommandRoomState, challengeText = ''): string {
  if (!state.challengeOpen) return '';
  return `<div class="cr-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cr-challenge-title" id="cr-challenge-modal">
    <div class="cr-modal">
      <div class="cr-modal-head">
        <h2 id="cr-challenge-title">Shareable Challenge (v2)</h2>
        <button type="button" class="cr-btn cr-close-btn" data-action="close-challenge" aria-label="Close challenge">×</button>
      </div>
      <p class="cr-muted">Challenge codes share an opening position. Use a checkpoint to resume a battle in progress.</p>
      <label class="cr-label" for="cr-challenge-io">Challenge Code</label>
      <textarea id="cr-challenge-io" class="cr-textarea" rows="5" spellcheck="false">${escapeHtml(challengeText)}</textarea>
      <div class="cr-modal-actions">
        <button type="button" class="cr-btn" data-action="challenge-export">Export Current</button>
        <button type="button" class="cr-btn" data-action="challenge-copy">Copy</button>
        <button type="button" class="cr-btn cr-primary" data-action="challenge-import">Import Code</button>
      </div>
    </div>
  </div>`;
}

const opponentName: Record<AiDoctrine, string> = {
  theater_meta_router_v4: 'V4 · Map specialist',
  scripted: 'Local commanders',
  attention_v2: 'Attention II',
  attention_memory_v3: 'Attention III',
  neural_nemesis: 'Nemesis',
  distilled_v3: 'Distilled III',
  theater_meta_router_v1: 'Map specialist I',
  theater_meta_router_v2: 'Map specialist II',
  theater_meta_router_v3_hybrid: 'Map specialist III',
};

export function deskTime(seconds: number): string {
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' +
    String(Math.floor(seconds % 60)).padStart(2, '0');
}

function guidance(state: CommandRoomState): string {
  if (!state.symmetricArenaMode) return ({
    standard: 'Issue a plan or place a destination on the map. Your commanders act between orders.',
    rescue: 'A timed convoy drill. Escort five groups and react to the courier before the deadline.',
    campaign: 'Campaign exercise. Resolve each day to carry supplies, losses and territory into the next decision.',
    puzzle: 'Choose a move, then reveal how it did in the recorded battle.',
  })[state.mode];
  if (state.symmetricArenaId === 'v4_true_symmetric_supply') return 'Reach 460 points. Hold your depot and a forward post for a 50% bonus.';
  return state.symmetricArenaId === 'v4_true_symmetric_crossing'
    ? 'Control the bridge for 120 seconds in total. Both banks have access to two fords.'
    : 'Control the ridge for 120 seconds in total. Time already earned stays yours.';
}

export function scoreStrip(state: CommandRoomState): string {
  const { field, tick, simTime } = state.snapshot;
  const clock = `<time class="desk-time" data-tick="${tick}" title="Battle time">${deskTime(simTime)}</time>`;
  if (!field) return `${clock} <span>${state.replay.scrubbing ? 'Replay' : 'Battle time'} · Tick ${tick}</span>`;
  const measure = field.phase === undefined ? 's' : ' pts';
  const count = (side: number) => field.score[side].toFixed(1) + measure;
  const actor = state.activeSide, opponent = 1 - actor;
  const bar = (side: number) => `<i><b style="width:${Math.min(100, 100 * field.score[side] / field.target)}%"></b></i>`;
  return `<div class="score-team"><span>You</span><strong>${count(actor)}</strong>${bar(actor)}</div>
    <div class="score-center">${clock}<small>of ${deskTime(field.limit)}</small></div>
    <div class="score-team opposing"><strong>${count(opponent)}</strong><span>Rival</span>${bar(opponent)}</div>`;
}

function fieldOrderButton(order: FieldOrder, group: number | null, disabled: boolean, active = false): string {
  return `<button type="button" class="cr-btn order-btn${active ? ' is-active' : ''}" data-action="field-order"
    data-order="${order}" data-group="${group ?? 'army'}"${disabled ? ' disabled' : ''}>${fieldLabels[order]}</button>`;
}

export function orderPanel(state: CommandRoomState): string {
  const selected = state.snapshot.units.find(u => u.index === state.selectedUnitIndex);
  const enemy = selected && selected.side !== state.activeSide;
  const missing = state.selectedUnitIndex !== null && !selected;
  const group = selected?.index ?? null;
  const busy = state.aar.outcome !== 'ongoing' || state.replay.scrubbing;
  const header = `<div class="desk-overline">Orders ${group !== null || missing ? '<button class="desk-text-button" data-action="clear-selection">Select whole army</button>' : ''}</div>`;
  if (enemy) return header + renderSelectedUnit(state);
  if (missing) return header + '<p>Formation out of view. Select the army or another formation.</p>';
  const name = selected ? selected.name.replace(/^(Vermilion|Indigo) /, '') : 'Whole army';
  const lock = selected?.waitingOrder ?? selected?.fieldOrder;
  const count = state.aar.sides[state.activeSide];
  const us = state.snapshot.units.filter(u => u.side === state.activeSide);
  const descriptor = selected
    ? `${selected.alive} on field · ${selected.routing} routing · ${selected.inReserve ? 'Reserve' : 'Deployed'}`
    : `${state.replay.scrubbing ? us.reduce((n, u) => n + u.alive, 0) : count.alive} on field · ${us.filter(u => u.inReserve).length} in reserve`;
  return `${header}
    <div class="desk-unit-name">${escapeHtml(name)}</div>
    <div class="desk-strength">${descriptor}</div>
    <div class="desk-orders">${(['join', 'hold', 'return', 'release'] as const)
      .map(o => fieldOrderButton(o, group, busy, lock === o)).join('')}</div>
    ${state.symmetricArenaId === 'v4_true_symmetric_supply' ?
    `<div class="desk-posts" aria-label="Send to a post">${FIELD_ORDERS.slice(4).map(o => fieldOrderButton(o, group, busy, lock === o)).join('')}</div>` : ''}
    <p class="desk-hint">${state.replay.scrubbing ? 'Return to Live to issue orders.' : selected
     ? 'Orders apply to this formation. Delegate returns control to its commander.'
     : 'Tap a formation on the map or in the list to give it a separate order.'}</p>`;
}

export function formationRows(state: CommandRoomState): string {
  return state.snapshot.units.filter(u => u.side === state.activeSide).map(u => {
    const order = u.waitingOrder ?? u.fieldOrder;
    const current = order && FIELD_ORDERS.includes(order as FieldOrder) ? fieldLabels[order as FieldOrder] :
      u.routing > u.alive / 2 ? 'Routing' : u.inReserve ? 'Reserve' : 'Auto';
    return `<button type="button" class="desk-row" data-action="select-group" data-group="${u.index}" aria-pressed="${state.selectedUnitIndex === u.index}">
      <span class="desk-num">${String(u.index % 10 + 1).padStart(2, '0')}</span>
      <span>${escapeHtml(u.name.replace(/^(Vermilion|Indigo) /, ''))}</span>
      <span class="desk-current">${u.waitingOrder ? '→ ' : ''}${current}</span>
      <b>${u.alive}</b></button>`;
  }).join('');
}

export function mapLegend(state: CommandRoomState): string {
  const units = state.snapshot.units;
  const enemy = units.filter(u => u.side !== state.activeSide && !u.isGhost).length;
  const known = units.filter(u => u.isGhost).length;
  return `<span><i></i>Your army</span><span><i></i>${enemy} enemy formations in view</span>${known ? `<span>${known} last seen</span>` : ''}`;
}
export function renderCommandRoomMarkup(
  state: CommandRoomState,
  challengeText = '',
  campaignTokenDraft = '',
  aarExportDraft = '',
  checkpointDraft = '',
): string {
  const field = state.fieldOrders;
  const board = state.symmetricArenaMode ? state.symmetricArenaId : state.mode;
  const opponent = state.resolvedDoctrine === 'rules_baseline' ? 'Uses hand-written rules' :
    state.resolvedDoctrine === 'scripted' ? 'Local commanders' :
    'Learned opponent · ' + opponentName[state.resolvedDoctrine];
  const options = [...Object.entries(arenaNames), ...COMMAND_ROOM_MODES.map(m => [m.id, m.label])];
  const title = options.find(([id]) => id === board)?.[1] ?? 'Battle';
  const rescueDone = state.mode === 'rescue' && state.aar.elapsedTicks >= state.rescue.extractionDeadlineTick;
  const isOver = state.aar.outcome !== 'ongoing' || rescueDone;
  const privateView = field && !state.spectator && !isOver;
  return `<header class="desk-head">
    <div class="desk-brand"><span class="desk-mark" aria-hidden="true"><i></i><i></i><i></i></span>
      <span>BattleLab <b>V4</b><small>Command Room</small></span></div>
    <div class="desk-setting"><label for="desk-map-select">Battlefield</label>
      <select id="desk-map-select">${options.map(([id, label]) =>
        `<option value="${id}"${board === id ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('')}</select></div>
    <div class="desk-setting"><label for="desk-ai-select">Rival general</label>
      <select id="desk-ai-select">${Object.entries(opponentName).map(([id, label]) =>
        `<option value="${id}"${state.aiDoctrine === id ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('')}</select></div>
    <a href="./" class="desk-return">All battles</a>
  </header>

  <div class="desk-lead">
    <div><h1>${escapeHtml(title)}</h1><p>${guidance(state)}</p></div>
    <span class="desk-opponent">${escapeHtml(opponent)}</span>
  </div>
  <main class="desk-main">
    <section class="desk-board" aria-label="Battlefield">
      <div class="desk-score" id="desk-score">${scoreStrip(state)}</div>
      <div class="desk-canvas"><canvas id="cr-map" width="840" height="510" aria-label="Battlefield map. Choose a formation on the map or in the army list."></canvas></div>
      <div class="desk-transport">
        <button type="button" class="cr-btn cr-primary" data-action="${isOver ? 'open-aar' : 'toggle-pause'}">${isOver ? 'Result' : state.paused ? 'Play' : 'Pause'}</button>
        <button type="button" class="cr-btn" data-action="next-decision"${isOver ? ' disabled' : ''}>+${state.decisionStepTicks / 20}s</button>
        <div class="desk-speeds" role="group" aria-label="Playback speed">${renderSpeedControls(state)}</div>
        <button type="button" class="cr-btn desk-reset" data-action="new-battle">Restart</button>
      </div>
      <div class="desk-foot"><div id="desk-legend" class="desk-legend">${mapLegend(state)}</div>
        <button type="button" class="desk-text-button" data-action="toggle-spectator" aria-pressed="${state.spectator}">${state.spectator ? 'Return to fog' : 'Watch both sides'}</button>
      </div>
      <details id="desk-replay"><summary>Replay &amp; map layers</summary>
        <div id="desk-replay-info">${renderReplayScrubber(state)}</div>${renderHeatmapControls(state)}
      </details>
    </section>

    <aside class="desk-command">
      ${field ? `<section id="desk-commands">${orderPanel(state)}</section>` :
        `<section><div class="desk-overline">Army orders</div>
          <div class="cr-plan-list">${renderPlanButtons(state)}</div>
          <div class="cr-route-tools"><button type="button" class="cr-btn${state.drawingRoute ? ' is-active' : ''}" data-action="toggle-draw" aria-pressed="${state.drawingRoute}">${state.drawingRoute ? 'Finish Route' : 'Draw Route'}</button>
            <button type="button" class="cr-btn" data-action="clear-route">Clear Waypoints (${state.snapshot.waypoints.length})</button></div>
          <div id="cr-inspector">${renderSelectedUnit(state)}</div></section>`}
      <p class="desk-status" id="desk-status" role="status" aria-live="polite">${escapeHtml(state.statusBanner)}</p>
      ${field ? `<section class="desk-roster"><div class="desk-overline">Your formations <span>On field</span></div>
        <div id="desk-roster">${formationRows(state)}</div></section>` : ''}
      <div id="desk-refusals">${renderRefusalBadges(state, 4)}</div>
      <div id="desk-rescue">${renderRescueHud(state)}</div>
    </aside>
  </main>

  ${renderCampaignHud(state, campaignTokenDraft)}
  ${renderPuzzleHud(state)}
  ${renderComparisonView(state)}

  <section class="desk-tools" aria-label="Battle tools">
    <details id="cr-checkpoint-panel">
      <summary>Save or resume</summary>
      <p class="cr-muted">Save a copy on this device. To resume, choose your file or paste a saved battle below and select Import.</p>
      <div class="desk-actions">
        <button type="button" id="cr-export-checkpoint" class="cr-btn" data-action="checkpoint-export">Export Checkpoint</button>
        <button type="button" class="cr-btn" data-action="checkpoint-download">Download</button>
        <label class="cr-btn desk-file">Choose file<input type="file" id="desk-upload" accept=".json,application/json"></label>
        <button type="button" id="desk-cancel-restore" class="cr-btn" data-action="cancel-restore" hidden>Cancel restore</button>
        <button type="button" id="cr-import-checkpoint" class="cr-btn cr-primary" data-action="checkpoint-import">Import Checkpoint</button>
      </div>
      <textarea id="cr-checkpoint-io" class="cr-textarea" rows="4" spellcheck="false" aria-label="Saved battle JSON">${escapeHtml(checkpointDraft)}</textarea>
      <p id="cr-checkpoint-status" class="cr-muted" role="status" aria-live="polite">${escapeHtml(state.checkpointStatus ?? 'A save contains the opening setup and every order issued so far.')}</p>
    </details>
    <div class="desk-actions">
      <button type="button" class="cr-btn" data-action="open-aar">${privateView ? 'Reveal both sides &amp; view report' : 'Battle report'}</button>
      ${!state.symmetricArenaMode ? '<button type="button" class="cr-btn" data-action="open-compare">Compare plans</button>' : ''}
      <button type="button" class="cr-btn" data-action="open-challenge">Share opening</button>
      <button type="button" class="cr-btn" data-action="toggle-gate">Order checks · ${state.refusalGateMode === 'rules' ? 'Rules' : 'Learned'}</button>
    </div>
  </section>

  <details class="desk-box" id="desk-messages"><summary>Field messages</summary>
    <ol class="cr-feed" aria-label="Dated Message Feed" id="desk-feed">${renderMessageFeed(state)}</ol>
  </details>
  <details class="desk-box" id="desk-research">
    <summary>Research archive &amp; advanced settings</summary>
    <p>Recorded tournament results and stress tests. These figures describe other runs. The 10,000-person tests ran offline. Ridge used a learned opponent in the V4 comparison. Crossing and Supply used the reference rules. Some older reports use the original promotion labels.</p>
    <p class="cr-muted">Seed ${state.seed} (${escapeHtml(state.partition)}) · Command Room v3.16 · Earlier versions ${Array.from({length:15}, (_, i) => 'Command Room v3.' + (15 - i)).join(' / ')}</p>
    ${renderModeSwitcher(state)}
    ${privateView
      ? '<p>Choose “Watch both sides” to inspect the rival general’s decisions and live statistics.</p>'
      : renderNeuralControls(state) + renderTelemetryStrip(state) + renderCombinedOpsInspector(state) + renderSymmetryHud(state)}
  </details>
  ${renderAarModal(state, aarExportDraft)}
  ${renderChallengeDrawer(state, challengeText)}`;
}
