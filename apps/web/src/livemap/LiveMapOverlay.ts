import type {
  LiveMapController,
  LiveMapGroupMarker,
  LiveMapHooks,
  LiveMapSnapshot,
} from './LiveMapController.js';
import './liveMap.css';

const element = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById('live-map-' + id) as T;
const caption = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};
const symbol = (g: LiveMapGroupMarker) => (g.armyId ? '◆' : '●');

/** The same canvas moves into a modal for touch and keyboard inspection.
 * Preserve focus and scrolling when a live count changes. */
export class LiveMapOverlay {
  private readonly dialog = element<HTMLDialogElement>('dialog');
  private readonly open = element<HTMLButtonElement>('open');
  private readonly picker = element<HTMLSelectElement>('groups');
  private readonly follow = element<HTMLButtonElement>('follow');
  private readonly inspect = element<HTMLButtonElement>('inspect');
  private readonly center = element<HTMLButtonElement>('center');
  private readonly status = element('status');
  private readonly legend = element('legend');
  private readonly active = element('selected');
  private readonly home: HTMLElement;
  private groups: LiveMapGroupMarker[] = [];
  private listKey = '';
  constructor(
    private readonly canvas: HTMLCanvasElement,
    controller: LiveMapController,
    hooks: LiveMapHooks,
  ) {
    this.home = canvas.parentElement!;
    this.open.onclick = () => controller.toggleExpanded();
    this.open.setAttribute('aria-expanded', 'false');
    this.dialog.oncancel = (e) => {
      e.preventDefault();
      controller.collapseToPlay();
    };
    this.dialog.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.dialog.addEventListener('keydown', (e) => e.stopPropagation());
    element('close').onclick = () => controller.collapseToPlay();
    this.center.onclick = () => {
      controller.recenter();
      caption(this.status, 'Centered on the map.');
    };
    this.picker.onchange = () => {
      const g = this.groups.find((g) => g.index === Number(this.picker.value));
      if (!g) return;
      controller.syncSelection(g.index, null);
      hooks.onSelectGroup?.(g.index);
      hooks.onJumpCamera?.(g.x, g.z);
      this.announce(g, 1);
    };
    this.follow.onclick = () => {
      if (!controller.returnToFollow()) return;
      controller.collapseToPlay();
    };
    this.inspect.onclick = () => {
      const index = controller.selected;
      if (index === null) return;
      controller.collapseToPlay();
      hooks.onInspect?.(index);
    };
  }

  expand(expanded: boolean) {
    this.open.setAttribute('aria-expanded', String(expanded));
    if (expanded) {
      element('stage').append(this.canvas);
      this.listKey = '';
      this.groups = [];
      this.picker.replaceChildren();
      this.picker.disabled = this.inspect.disabled = this.follow.disabled = true;
      this.active.textContent = '';
      this.dialog.showModal();
      this.dialog.scrollTop = 0;
      caption(this.status, 'Tap a marker to focus. Tap a stack again to cycle.');
    } else {
      this.dialog.close();
      this.home.append(this.canvas);
    }
  }

  announce(group: LiveMapGroupMarker | undefined, stack: number) {
    if (!group) {
      caption(this.status, 'Camera moved.');
      return;
    }
    const text = group.name + (stack > 1 ? ' · ' + stack + ' nearby. Tap again to cycle.' : ' selected.');
    caption(this.status, text);
    if (!this.dialog.open) caption(element('notice'), text);
  }

  render(snap: LiveMapSnapshot) {
    const { groups } = snap;
    this.groups = groups;
    const key = JSON.stringify(groups.map((g) => [g.index, g.id, g.name, g.armyId]));
    if (key !== this.listKey) {
      this.listKey = key;
      this.picker.replaceChildren(
        ...groups.map((g) => new Option(symbol(g) + ' ' + g.name, String(g.index))),
      );
    }
    const selected = groups.find((g) => g.index === snap.selectedGroupIndex);
    const id = selected ? String(selected.index) : '';
    if (this.picker.value !== id) this.picker.value = id;
    this.picker.disabled = !groups.length;
    this.follow.disabled = this.inspect.disabled = !selected;
    this.inspect.hidden = snap.mode === 'legacy-v2';
    const info = selected
      ? [
          symbol(selected) + ' ' + selected.name,
          selected.aliveCount + ' of ' + selected.initialCount,
          selected.rallyPhase || '',
          'X ' + Math.round(selected.x) + ' Z ' + Math.round(selected.z),
          selected.goalX !== undefined
            ? 'Goal ' + Math.round(selected.goalX) + ', ' + Math.round(selected.goalZ!)
            : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : 'No active group selected';
    caption(this.active, info);
    caption(this.legend, snap.legend.map((l) => l.symbol + ' ' + l.label).join('   ·   '));
    caption(
      element('objectives'),
      snap.objectives
        .map(
          (o) =>
            o.label +
            ' at ' +
            Math.round(o.x) +
            ', ' +
            Math.round(o.z) +
            (o.contested ? ' · both sides present' : ''),
        )
        .join(' / '),
    );
  }
}
