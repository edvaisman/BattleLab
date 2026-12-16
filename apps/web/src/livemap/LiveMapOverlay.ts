import type { BattleSimulation } from '@battlelab/simulation-core';
import type { LiveMapController, LiveMapSnapshot } from './LiveMapController.js';

/** Phone-ready accessible overlay companion for the upgraded live spectator map.
 * Stops pointer propagation so map taps never pass through the HUD or hijack main camera gestures. */
export class LiveMapOverlay {
  constructor(
    private readonly root: HTMLElement,
    private readonly controller: LiveMapController,
  ) {
    this.root.classList.add('bl-livemap-overlay');
    const stop = (e: Event) => e.stopPropagation();
    this.root.addEventListener('pointerdown', stop);
    this.root.addEventListener('touchstart', stop, { passive: true });
    this.root.addEventListener('wheel', stop, { passive: true });
  }

  render(sim: BattleSimulation, snap: LiveMapSnapshot): void {
    const doc = this.root.ownerDocument;
    this.root.replaceChildren();

    const controls = doc.createElement('div');
    controls.className = 'bl-livemap-controls';

    const makeBtn = (label: string, onClick: () => void, pressed?: boolean) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.minHeight = '44px';
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
      b.onclick = (e) => {
        e.stopPropagation();
        onClick();
      };
      controls.appendChild(b);
    };

    makeBtn(snap.expanded ? 'Back to play (Esc)' : 'Expand map', () => {
      this.controller.toggleExpanded();
    }, snap.expanded);
    makeBtn('Recenter', () => this.controller.recenter());
    if (snap.selectedGroupIndex !== null) {
      makeBtn('Follow selected', () => {
        this.controller.returnToFollow();
      }, snap.followingGroupIndex === snap.selectedGroupIndex);
    }
    this.root.appendChild(controls);

    // Legend
    const legend = doc.createElement('div');
    legend.className = 'bl-livemap-legend';
    legend.setAttribute('aria-label', 'Map legend');
    for (const item of snap.legend) {
      const span = doc.createElement('span');
      span.textContent = `${item.symbol} ${item.label}`;
      legend.appendChild(span);
    }
    this.root.appendChild(legend);

    // Keyboard-accessible group list
    const list = doc.createElement('ul');
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Live groups on map');
    snap.groups.forEach((g, idx) => {
      const li = doc.createElement('li');
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.style.minHeight = '44px';
      btn.setAttribute('aria-pressed', String(snap.selectedGroupIndex === g.index));
      const shape = g.shapeToken === 'circle' ? '●' : '◆';
      const rally = g.rallyPhase ? ` · ${g.rallyPhase}` : '';
      btn.textContent = `${shape} ${g.name} (${g.aliveCount}/${g.initialCount})${rally}`;
      btn.onclick = (e) => {
        e.stopPropagation();
        this.controller.selectAndFollow(sim, g.index);
      };
      btn.onkeydown = (ev) => {
        const btns = Array.from(list.querySelectorAll<HTMLButtonElement>('button'));
        if (ev.key === 'Escape') {
          ev.preventDefault();
          this.controller.collapseToPlay();
        } else if (ev.key === 'ArrowDown' && idx + 1 < btns.length) {
          ev.preventDefault();
          btns[idx + 1].focus();
        } else if (ev.key === 'ArrowUp' && idx > 0) {
          ev.preventDefault();
          btns[idx - 1].focus();
        }
      };
      li.appendChild(btn);
      list.appendChild(li);
    });
    this.root.appendChild(list);
  }
}
