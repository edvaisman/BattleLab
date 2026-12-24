import {
  COMMAND_ROOM_MODES,
  INTENT_PLANS,
  PLAYBACK_SPEEDS,
  type CommandRoomState,
  type HeatmapLayer,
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
      const active = state.mode === m.id;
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
  return `<section class="cr-panel cr-mode-hud" aria-label="Bridge Rescue HUD" id="cr-rescue-hud">
    <div class="cr-panel-head">
      <h2>Bridge Rescue · no_one_left_behind_300</h2>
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
      <span class="cr-pill">Deadline tick ${r.extractionDeadlineTick}</span>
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
                : 'Click to cycle AI doctrine (Scripted -> Neural Nemesis -> Distilled v3 -> Attention v2 -> Attention v3 -> Meta-Router v1 -> Meta-Router v2)';
  const safeSpotted =
    last && typeof last.visibleEnemyCount === 'number' && Number.isFinite(last.visibleEnemyCount)
      ? Math.max(0, Math.round(last.visibleEnemyCount))
      : 0;
  const badgeLabel =
    state.aiDoctrine === 'theater_meta_router_v2'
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
  return `<div class="cr-neural-bar" role="group" aria-label="Neural AI and Refusal Gate controls">
    <button type="button" id="cr-ai-toggle" class="cr-btn cr-toggle-btn${aiActive ? ' is-active' : ''}" data-action="toggle-ai" aria-pressed="${aiActive ? 'true' : 'false'}" data-doctrine="${escapeHtml(state.aiDoctrine)}" data-resolved-doctrine="${escapeHtml(resolvedDoc)}" data-weight-digest="${escapeHtml(resolvedDigest)}" title="${escapeHtml(aiTitle)}">
      ${escapeHtml(aiLabel)}
    </button>
    <button type="button" id="cr-gate-toggle" class="cr-btn cr-toggle-btn${gateActive ? ' is-active' : ''}" data-action="toggle-gate" aria-pressed="${gateActive ? 'true' : 'false'}">
      Gate: ${gateActive ? 'MLP v4 Gate' : 'Rules Gate'}
    </button>
    ${
      badgeLabel
        ? `<span class="cr-pill cr-nemesis-badge" title="${escapeHtml(aiTitle)}">${escapeHtml(badgeLabel)}</span>`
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
        <thead><tr><th>Side</th><th>Alive</th><th>Casualties</th><th>Morale</th><th>Cohesion</th></tr></thead>
        <tbody>
          <tr><td>Own (Side ${own.side})</td><td>${own.alive}/${own.initial}</td><td>${own.casualties}</td><td>${own.avgMorale}</td><td>${own.avgCohesion}</td></tr>
          <tr><td>Opp (Side ${opp.side})</td><td>${opp.alive}/${opp.initial}</td><td>${opp.casualties}</td><td>${opp.avgMorale}</td><td>${opp.avgCohesion}</td></tr>
        </tbody>
      </table>
      <p class="cr-muted">Tick ${aar.elapsedTicks} (${aar.elapsedSeconds.toFixed(1)}s) · Decisions: ${aar.decisionsIssued} · Spectator used: ${aar.spectatorUsed ? 'Yes' : 'No'} · Replay Frames: ${state.replay.frameCount} · Hash: <code>${escapeHtml(aar.stateHash)}</code></p>
      <details class="cr-token-details">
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
      <p class="cr-muted">Copy/paste deterministic v2 challenge JSON across all 4 modes (seeds 139,000,000–139,999,999 only, FNV-1a verified).</p>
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

export function renderCommandRoomMarkup(
  state: CommandRoomState,
  challengeText = '',
  campaignTokenDraft = '',
  aarExportDraft = '',
  checkpointDraft = '',
): string {
  const friendlyVisible = state.snapshot.units.filter((u) => u.side === state.activeSide).length;
  const enemyVisible = state.snapshot.units.filter((u) => u.side !== state.activeSide && !u.isGhost).length;
  const ghosts = state.snapshot.units.filter((u) => u.isGhost).length;

  return `<header class="cr-header">
    <div class="cr-brand">
      <span class="cr-kicker">BattleLab · Command Room v3.5 · Post-Command Room v3.4 / Command Room v3.3 / Command Room v3.2 / Command Room v3.1 Hardened</span>
      <h1>D125 Command Room v3.5 · 6-Way AI Meta-Router &amp; Checkpoint Desk</h1>
    </div>
    <div class="cr-header-meta">
      <span class="cr-pill">Seed ${state.seed} (${state.partition})</span>
      <span class="cr-pill">Tick ${state.snapshot.tick}</span>
      <button type="button" class="cr-btn cr-spectator-btn${state.spectator ? ' is-active' : ''}" data-action="toggle-spectator" aria-pressed="${state.spectator ? 'true' : 'false'}">
        Spectator: ${state.spectator ? 'ON' : 'OFF'}
      </button>
    </div>
  </header>

  ${renderModeSwitcher(state)}
  ${renderNeuralControls(state)}
  ${renderTelemetryStrip(state)}
  ${renderCombinedOpsInspector(state)}

  <p class="cr-status" role="status" aria-live="polite">${escapeHtml(state.statusBanner)}</p>
  ${renderRefusalBadges(state, 4)}

  ${renderRescueHud(state)}
  ${renderCampaignHud(state, campaignTokenDraft)}
  ${renderPuzzleHud(state)}

  <main class="cr-grid">
    <section class="cr-panel cr-plans-panel" aria-label="One-tap intent plans">
      <h2>Intent Plans</h2>
      <div class="cr-plan-list">${renderPlanButtons(state)}</div>
      <div class="cr-route-tools">
        <button type="button" class="cr-btn${state.drawingRoute ? ' is-active' : ''}" data-action="toggle-draw" aria-pressed="${state.drawingRoute ? 'true' : 'false'}">
          ${state.drawingRoute ? 'Finish Route' : 'Draw Route'}
        </button>
        <button type="button" class="cr-btn" data-action="clear-route">Clear Waypoints (${state.snapshot.waypoints.length})</button>
      </div>
      <div class="cr-utility-tools">
        <button type="button" class="cr-btn" data-action="open-aar">AAR Modal</button>
        <button type="button" class="cr-btn" data-action="open-compare">Equal-Time Compare</button>
        <button type="button" class="cr-btn" data-action="open-challenge">Share Challenge</button>
      </div>
      <details class="cr-token-details" id="cr-checkpoint-panel">
        <summary>Crash-Recovery Checkpoint (FNV-1a)</summary>
        <div class="cr-utility-tools">
          <button type="button" id="cr-export-checkpoint" class="cr-btn" data-action="checkpoint-export">Export Checkpoint</button>
          <button type="button" id="cr-import-checkpoint" class="cr-btn cr-primary" data-action="checkpoint-import">Import Checkpoint</button>
        </div>
        <textarea id="cr-checkpoint-io" class="cr-textarea" rows="4" spellcheck="false" aria-label="Crash-recovery checkpoint JSON">${escapeHtml(checkpointDraft)}</textarea>
        <p id="cr-checkpoint-status" class="cr-muted" role="status" aria-live="polite">${escapeHtml(state.checkpointStatus ?? 'Ready to save or restore a verified mid-battle checkpoint.')}</p>
      </details>
    </section>

    <section class="cr-panel cr-map-panel" aria-label="Tactical map">
      <div class="cr-transport">
        <button type="button" class="cr-btn cr-primary" data-action="toggle-pause">${state.paused ? 'Play' : 'Pause'}</button>
        <button type="button" class="cr-btn" data-action="next-decision">Next Decision</button>
        <div class="cr-speed-group" role="group" aria-label="Playback speed">${renderSpeedControls(state)}</div>
      </div>
      ${renderHeatmapControls(state)}
      <div class="cr-canvas-wrap">
        <canvas id="cr-map" width="640" height="440" aria-label="2D top-down fog-safe tactical map with clickable units, heatmap overlay, and drawable waypoints"></canvas>
      </div>
      ${renderReplayScrubber(state)}
      <div class="cr-legend">
        <span>Friendly: ${friendlyVisible}</span>
        <span>Enemy Visible: ${enemyVisible}</span>
        <span>Ghosts: ${ghosts}</span>
        <span>Waypoints: ${state.snapshot.waypoints.length}</span>
      </div>
      <div id="cr-inspector">${renderSelectedUnit(state)}</div>
    </section>

    <section class="cr-panel cr-feed-panel" aria-label="Dated message feed">
      <h2>Dated Message Feed</h2>
      <ol class="cr-feed">${renderMessageFeed(state)}</ol>
    </section>
  </main>

  ${renderComparisonView(state)}
  ${renderAarModal(state, aarExportDraft)}
  ${renderChallengeDrawer(state, challengeText)}`;
}
