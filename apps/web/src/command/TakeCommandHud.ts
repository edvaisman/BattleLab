import type { Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import {
  TakeCommandController,
  type PlayControlMode,
  type TakeCommandHost,
} from './TakeCommandController.js';

/** Compact, phone-first (390x844) and desktop Take Command in-match bar.
 * Operates strictly through TakeCommandController + TakeCommandHost without
 * opening the Mission dialog or touching camera input handlers. */
export class TakeCommandHud {
  readonly root: HTMLElement;
  private readonly modeBar: HTMLElement;
  private readonly infoBadge: HTMLElement;
  private readonly groupRow: HTMLElement;
  private readonly orderRow: HTMLElement;
  private readonly previewEl: HTMLElement;
  private readonly receiptsEl: HTMLElement;
  private readonly debriefEl: HTMLElement;
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private sim: BattleSimulation | null = null;

  constructor(
    readonly controller: TakeCommandController,
    private readonly host: TakeCommandHost,
    mountParent: HTMLElement,
  ) {
    this.root = document.createElement('section');
    this.root.id = 'take-command-hud';
    this.root.setAttribute('aria-label', 'Take Command controls');
    this.root.style.cssText =
      'position:fixed;left:8px;right:8px;bottom:8px;z-index:22;max-width:680px;margin:0 auto;' +
      'background:rgba(16,20,28,0.92);color:#eef2f7;border:1px solid rgba(255,255,255,0.16);' +
      'border-radius:12px;padding:8px 10px;font:12px/1.35 system-ui,sans-serif;backdrop-filter:blur(6px);' +
      'display:flex;flex-direction:column;gap:6px;pointer-events:auto;';

    const top = document.createElement('div');
    top.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;';
    this.modeBar = document.createElement('div');
    this.modeBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;';
    this.infoBadge = document.createElement('span');
    this.infoBadge.style.cssText = 'font-size:11px;opacity:0.85;padding:2px 6px;border-radius:6px;background:rgba(255,255,255,0.08);';
    top.append(this.modeBar, this.infoBadge);

    this.groupRow = document.createElement('div');
    this.groupRow.style.cssText = 'display:flex;flex-wrap:nowrap;overflow-x:auto;gap:4px;padding-bottom:2px;';

    this.orderRow = document.createElement('div');
    this.orderRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;';

    this.previewEl = document.createElement('div');
    this.previewEl.style.cssText = 'font-size:11px;color:#b8d4ff;';

    this.receiptsEl = document.createElement('div');
    this.receiptsEl.style.cssText = 'font-size:11px;display:flex;flex-wrap:wrap;gap:4px;';

    this.debriefEl = document.createElement('div');
    this.debriefEl.hidden = true;
    this.debriefEl.style.cssText =
      'padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.08);display:flex;flex-direction:column;gap:4px;';

    this.root.append(top, this.groupRow, this.orderRow, this.previewEl, this.receiptsEl, this.debriefEl);
    mountParent.appendChild(this.root);

    this.onKeyDown = (e: KeyboardEvent) => this.handleKey(e);
    window.addEventListener('keydown', this.onKeyDown);
  }

  private btn(label: string, active: boolean, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText =
      `border:1px solid ${active ? '#7cc4ff' : 'rgba(255,255,255,0.2)'};` +
      `background:${active ? 'rgba(66,133,244,0.35)' : 'rgba(255,255,255,0.07)'};` +
      'color:#eef2f7;border-radius:8px;padding:4px 8px;font:inherit;cursor:pointer;white-space:nowrap;';
    b.onclick = onClick;
    return b;
  }

  private handleKey(e: KeyboardEvent): void {
    if (!this.sim || this.root.hidden) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'Escape') {
      this.controller.clearSelection();
      this.render(this.sim);
      return;
    }
    if (this.controller.controlledSide === null || this.controller.selectedIds.size === 0) return;
    const keyMap: Record<string, Directive> = {
      h: 'hold',
      j: 'join',
      r: 'return',
      x: 'release',
      '1': 'plaza-a',
      '2': 'plaza-b',
      '3': 'plaza-c',
      '4': 'plaza-d',
    };
    const dir = keyMap[e.key.toLowerCase()];
    if (dir && this.controller.legalDirectives(this.sim).includes(dir)) {
      e.preventDefault();
      this.controller.issueOrder(this.sim, dir, this.host);
      this.render(this.sim);
    }
  }

  render(sim: BattleSimulation): void {
    this.sim = sim;
    const isCommand = sim.scenario.mission?.engine === 'command-v1';
    this.root.hidden = !isCommand;
    if (!isCommand) return;

    this.controller.sync(sim);
    this.controller.pruneStaleSelection(sim);

    // Mode bar: Watch both | Play A | Play B | Fair/Full-board AI toggle | Pause
    this.modeBar.replaceChildren();
    const modes: Array<[PlayControlMode, string]> = [
      ['watch', 'Watch both'],
      ['play-0', 'Play ' + sim.scenario.armies[0].name],
      ['play-1', 'Play ' + sim.scenario.armies[1].name],
    ];
    for (const [m, label] of modes) {
      this.modeBar.appendChild(
        this.btn(label, this.controller.playMode === m, () => {
          this.controller.setPlayMode(m, sim);
          this.render(sim);
        }),
      );
    }
    this.modeBar.appendChild(
      this.btn(
        this.controller.aiMode === 'full-board' ? 'AI: Full board (HQ)' : 'AI: Fair (reports)',
        this.controller.aiMode === 'full-board',
        () => {
          this.controller.setAiMode(this.controller.aiMode === 'full-board' ? 'fair' : 'full-board', sim);
          this.render(sim);
        },
      ),
    );
    if (this.host.setPaused) {
      this.modeBar.appendChild(
        this.btn('Pause to plan', false, () => {
          this.host.setPaused!(true);
        }),
      );
    }

    const oppSide = this.controller.opponentSide ?? 1;
    const oppMem = sim.mission?.current.generalDecision?.sides[oppSide];
    const visionText =
      oppMem?.vision === 'full-board'
        ? 'Opponent HQ: Full-board experiment'
        : oppMem?.vision === 'fair-reports'
          ? 'Opponent HQ: Fair (dated reports)'
          : 'Opponent HQ: Current commander';
    this.infoBadge.textContent = visionText;

    // Group selection chips (for controlled side)
    this.groupRow.replaceChildren();
    const side = this.controller.controlledSide;
    if (side !== null) {
      for (const f of sim.formations) {
        if (f.armyId !== side) continue;
        const selected = this.controller.selectedIds.has(f.id);
        const lock = sim.mission?.current.groups[f.index]?.lock;
        const status = !f.aliveCount ? ' (out)' : f.isRouting ? ' (retreat)' : lock ? ` [${lock}]` : '';
        this.groupRow.appendChild(
          this.btn(`${f.name} (${f.aliveCount})${status}`, selected, () => {
            this.controller.selectGroup(f.id, true, sim);
            this.render(sim);
          }),
        );
      }
    }

    // Legal order buttons
    this.orderRow.replaceChildren();
    if (side !== null && this.controller.selectedIds.size > 0) {
      for (const dir of this.controller.legalDirectives(sim)) {
        const prev = this.controller.previewOrder(sim, dir);
        const label = dir.startsWith('plaza-') ? 'Plaza ' + dir.at(-1)!.toUpperCase() : dir;
        const b = this.btn(`${label} (${prev.eligible.length})`, false, () => {
          this.controller.issueOrder(sim, dir, this.host);
          this.render(sim);
        });
        b.onmouseenter = () => {
          this.previewEl.textContent =
            `${label}: ${prev.eligible.length} eligible` +
            (prev.ineligible.length ? `, ${prev.ineligible.length} skipped (${prev.ineligible[0].reason})` : '');
        };
        this.orderRow.appendChild(b);
      }
      this.orderRow.appendChild(
        this.btn('Cancel', false, () => {
          this.controller.clearSelection();
          this.render(sim);
        }),
      );
      this.previewEl.textContent = `${this.controller.selectedIds.size} selected · choose an order or press Esc`;
    } else {
      this.previewEl.textContent =
        side === null ? 'Spectator mode · pick a side to take command' : 'Tap groups above to select';
    }

    // Recent receipts (last 4)
    this.receiptsEl.replaceChildren();
    for (const r of this.controller.receipts.slice(-4).reverse()) {
      const pill = document.createElement('span');
      pill.style.cssText = 'padding:2px 6px;border-radius:6px;background:rgba(255,255,255,0.09);';
      pill.textContent = `${r.groupName}: ${r.order} [${r.status}]`;
      this.receiptsEl.appendChild(pill);
    }

    // Debrief & Rematch / Swap sides
    if (sim.winnerArmyId >= 0) {
      const db = this.controller.buildDebrief(sim);
      this.debriefEl.hidden = false;
      this.debriefEl.replaceChildren();
      const summary = document.createElement('div');
      const winnerLabel =
        db.winnerArmyId === 2 ? 'Draw' : sim.scenario.armies[db.winnerArmyId]?.name + ' wins';
      summary.textContent =
        `Debrief: ${winnerLabel} (${db.reason}) at ${(db.endTick / 20).toFixed(1)}s · ` +
        `Orders: ${db.acceptedCount} accepted, ${db.achievedCount} achieved, ${db.rejectedCount} rejected · ` +
        `${db.transitions.length} lead changes`;
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;';
      if (this.host.loadScenario) {
        actions.appendChild(
          this.btn('Swap sides & rematch', false, () => {
            const rematch = this.controller.createSwappedRematch(sim);
            this.host.loadScenario!(rematch);
          }),
        );
        if (db.decisionTicks.length > 0) {
          const tick = db.decisionTicks[db.decisionTicks.length - 1];
          actions.appendChild(
            this.btn(`Branch from ${(tick / 20).toFixed(1)}s`, false, () => {
              const { branchedScenario } = this.controller.createBranchedScenario(sim, tick);
              this.host.loadScenario!(branchedScenario);
            }),
          );
        }
      }
      this.debriefEl.append(summary, actions);
    } else {
      this.debriefEl.hidden = true;
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }
}
