import { FORMATION_TEMPLATES, type FormationShape, type ScenarioV1 } from '@battlelab/scenario-schema';
import type { DeploymentOverlay } from '../setupMap.js';
import {
  computeFootprint,
  type DeploymentEditorController,
  type DeploymentMutationResult,
} from './DeploymentEditorController.js';
import {
  DeploymentSetController,
  type SetMutationResult,
  type SetSelectionChange,
} from './sets/index.js';

export interface MapProjection {
  worldToCanvas(wx: number, wz: number): { cx: number; cy: number };
  canvasToWorld(cx: number, cy: number): { wx: number; wz: number };
}

export function createSetupMapProjection(
  canvasWidth: number,
  canvasHeight: number,
  terrainWidth: number,
  terrainDepth: number,
): MapProjection {
  const sx = canvasWidth / Math.max(1, terrainWidth);
  const sz = canvasHeight / Math.max(1, terrainDepth);
  return {
    worldToCanvas(wx, wz) {
      return { cx: canvasWidth * 0.5 + wx * sx, cy: canvasHeight * 0.5 + wz * sz };
    },
    canvasToWorld(cx, cy) {
      return { wx: (cx - canvasWidth * 0.5) / sx, wz: (cy - canvasHeight * 0.5) / sz };
    },
  };
}

interface ActiveDrag {
  id: number;
  x: number;
  y: number;
  dx: number;
  dz: number;
  picked: boolean;
  pickedIndex: number;
  toggleOnTap: boolean;
  startSelected: boolean;
  originX: number;
  originZ: number;
  moved: boolean;
}

/** Owns listeners only while the draft is open. Drags preview translated
 * footprints and commit once on release. A cancelled gesture never writes. */
export class DeploymentEditorView {
  private readonly lifetime = new AbortController();
  private readonly sets: DeploymentSetController;
  private drag?: ActiveDrag;
  private readonly group = document.createElement('select');
  private readonly shape = document.createElement('select');
  private readonly spacing = document.createElement('input');
  private readonly label = document.createElement('output');
  private readonly message = document.createElement('p');
  private readonly undo = document.createElement('button');
  private readonly redo = document.createElement('button');
  private readonly reset = document.createElement('button');
  private readonly multiToggle = document.createElement('button');
  private readonly selectSide = document.createElement('button');
  private readonly clearSet = document.createElement('button');
  private readonly cancelDrag = document.createElement('button');
  private readonly setList = document.createElement('div');
  private overlay: DeploymentOverlay;
  private draft: ScenarioV1;

  constructor(
    root: HTMLElement,
    private readonly controller: DeploymentEditorController,
    private readonly canvas: HTMLCanvasElement,
    private readonly draw: (draft: ScenarioV1, overlay: DeploymentOverlay) => void,
    private readonly onDirtyConfirm: () => boolean,
  ) {
    this.sets = new DeploymentSetController(controller);
    const action = (name: string, run: () => void, button = document.createElement('button')) => {
      button.type = 'button';
      button.textContent = name;
      button.onclick = run;
      return button;
    };
    this.draft = controller.getDraftSnapshot();
    this.overlay = { groups: [], selected: controller.selected };
    this.group.setAttribute('aria-label', 'Select formation to deploy');
    for (const [i, f] of this.draft.formations.entries())
      this.group.add(new Option(this.draft.armies[f.armyId].name + ' · ' + f.name, String(i)));
    this.group.onchange = () => {
      this.sets.selectSingle(Number(this.group.value));
      this.render();
    };
    this.shape.setAttribute('aria-label', 'Formation shape');
    for (const template of Object.values(FORMATION_TEMPLATES))
      this.shape.add(new Option(template.name, template.id));
    this.shape.onchange = () =>
      this.report(
        controller.resizeFrontage(
          this.sets.getPrimaryIndex(),
          this.spacing.valueAsNumber,
          this.shape.value as FormationShape,
        ),
      );
    this.spacing.type = 'range';
    this.spacing.setAttribute('aria-label', 'Formation spacing');
    this.spacing.min = '0.9';
    this.spacing.max = '1.5';
    this.spacing.step = '0.01';
    this.spacing.oninput = () => {
      this.label.textContent = 'Spacing ×' + this.spacing.value;
    };
    this.spacing.onchange = () =>
      this.report(controller.resizeFrontage(this.sets.getPrimaryIndex(), this.spacing.valueAsNumber));
    const rotate = (sign: number) => {
      const delta = (sign * Math.PI) / 12;
      if (this.sets.isMultiSelected) this.reportSet(this.sets.rotateSelection(delta));
      else this.report(controller.rotateGroup(this.sets.getPrimaryIndex(), delta));
    };

    const setBar = document.createElement('div');
    setBar.className = 'bl-deploy-set-bar';
    this.multiToggle.id = 'deploy-multi-toggle';
    this.multiToggle.setAttribute('aria-pressed', 'false');
    action(
      'Multi-select',
      () => {
        const next = !this.sets.isMultiSelectMode;
        this.sets.setMultiSelectMode(next);
        this.render(
          next
            ? 'Tap same-side groups on the map or list to select several together.'
            : 'Single-group selection active.',
        );
      },
      this.multiToggle,
    );
    this.selectSide.id = 'deploy-select-side';
    action(
      'Select side',
      () => {
        const side = this.sets.getSelectedSide() ?? 0;
        this.sets.setMultiSelectMode(true);
        const res = this.sets.selectAllOnSide(side);
        this.reportSelection(res, `Selected all ${this.draft.armies[side].name} groups.`);
      },
      this.selectSide,
    );
    this.clearSet.id = 'deploy-clear-set';
    this.clearSet.hidden = true;
    action(
      'Single',
      () => {
        this.sets.clearToPrimary();
        this.render('Returned to single-group selection.');
      },
      this.clearSet,
    );
    this.cancelDrag.id = 'deploy-cancel-drag';
    this.cancelDrag.hidden = true;
    action('Cancel move', () => this.cancelPointer('Move cancelled.'), this.cancelDrag);
    this.setList.id = 'deploy-set-list';
    this.setList.className = 'bl-deploy-set-list';
    this.setList.setAttribute('role', 'group');
    this.setList.setAttribute('aria-label', 'Same-side formations');
    this.setList.hidden = true;
    setBar.append(this.multiToggle, this.selectSide, this.clearSet, this.cancelDrag, this.setList);

    const bar = document.createElement('div');
    bar.className = 'bl-deploy-bar';
    this.group.id = 'deploy-group';
    this.label.id = 'deploy-position';
    this.message.setAttribute('role', 'status');
    const title = document.createElement('h2');
    title.id = 'deploy-title';
    title.textContent = 'Deploy formations';
    const apply = action('Apply deployment', () => {
      const result = controller.commit();
      if (!result.ok) this.render(result.errors?.[0] ?? 'Check this placement.');
    });
    apply.id = 'deploy-apply';
    const cancel = action('Cancel', () => this.cancel());
    cancel.id = 'deploy-cancel';
    bar.append(
      this.group,
      setBar,
      this.label,
      this.shape,
      this.spacing,
      action('Rotate −15°', () => rotate(-1)),
      action('Rotate +15°', () => rotate(1)),
      action(
        'Undo',
        () => {
          controller.undo();
          this.sets.reconcileSelection();
          this.render('Last change undone.');
        },
        this.undo,
      ),
      action(
        'Redo',
        () => {
          controller.redo();
          this.sets.reconcileSelection();
          this.render('Change restored.');
        },
        this.redo,
      ),
      action(
        'Reset',
        () => {
          controller.resetToUnedited();
          this.sets.reconcileSelection();
          this.render('Original positions restored.');
        },
        this.reset,
      ),
      this.message,
      cancel,
      apply,
    );
    root.replaceChildren(title, bar);
    const opts = { signal: this.lifetime.signal };
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute(
      'aria-label',
      'Deploy. Select one or more same-side groups and drag, use arrows to move or Q and E to rotate.',
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && this.drag) {
          event.preventDefault();
          event.stopPropagation();
          this.cancelPointer('Move cancelled.');
        }
      },
      { signal: this.lifetime.signal, capture: true },
    );
    canvas.addEventListener(
      'keydown',
      (event) => {
        const step = event.shiftKey ? 8 : 2;
        const dir = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(event.key);
        const key = event.key.toLowerCase();
        if (this.drag) return;
        if ((event.ctrlKey || event.metaKey) && key === 'z') {
          if (event.shiftKey) this.redo.click();
          else this.undo.click();
        } else if (event.metaKey || event.ctrlKey || event.altKey) return;
        else if (key === 'q' || key === 'e') rotate(key === 'q' ? -1 : 1);
        else if (dir >= 0) {
          const dx = [-step, step, 0, 0][dir];
          const dz = [0, 0, -step, step][dir];
          if (this.sets.isMultiSelected) this.reportSet(this.sets.nudgeSelection(dx, dz));
          else this.report(controller.nudgeGroup(this.sets.getPrimaryIndex(), dx, dz));
        } else return;
        event.preventDefault();
        event.stopPropagation();
      },
      opts,
    );
    canvas.addEventListener('pointerdown', (e) => this.start(e), opts);
    canvas.addEventListener('pointermove', (e) => this.move(e, false), opts);
    canvas.addEventListener('pointerup', (e) => this.move(e, true), opts);
    for (const name of ['pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(
        name,
        (e) => {
          if (this.drag?.id === e.pointerId) this.cancelPointer('Move cancelled.');
        },
        opts,
      );
    }
    this.render();
    this.group.focus({ preventScroll: true });
  }

  private point(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const t = this.controller.getTerrain();
    const p = createSetupMapProjection(rect.width, rect.height, t.width, t.depth);
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    return { p, x, y, ...p.canvasToWorld(x, y) };
  }

  private start(e: PointerEvent) {
    if (!e.isPrimary) {
      if (this.drag) this.cancelPointer('Move cancelled.');
      return;
    }
    if (e.button !== 0 || this.drag) return;
    const { p, x, y, wx, wz } = this.point(e);
    let picked = -1;
    let closest = e.pointerType === 'touch' ? 20 : 13;
    for (const f of this.overlay.groups) {
      const { cx, cy } = p.worldToCanvas(f.x, f.z);
      const distance = Math.hypot(x - cx, y - cy);
      if (distance < closest) {
        closest = distance;
        picked = f.index;
      }
    }
    const multiGesture = this.sets.isMultiSelectMode || e.shiftKey;
    let startSelected = true;
    let toggleOnTap = false;

    if (picked >= 0) {
      if (multiGesture) {
        toggleOnTap = true;
        startSelected = this.sets.getSelectedIndices().includes(picked);
      } else {
        if (!this.sets.getSelectedIndices().includes(picked)) {
          this.sets.selectSingle(picked);
          this.render();
        }
        startSelected = true;
      }
    }

    const pivot = this.sets.getPivot();
    const primaryIdx = this.sets.getPrimaryIndex();
    const anchor =
      picked >= 0
        ? this.overlay.groups[picked]
        : this.sets.isMultiSelected && pivot
          ? { x: pivot.x, z: pivot.z }
          : this.overlay.groups[primaryIdx];
    if (!anchor) return;

    this.drag = {
      id: e.pointerId,
      x,
      y,
      dx: picked < 0 ? 0 : anchor.x - wx,
      dz: picked < 0 ? 0 : anchor.z - wz,
      picked: picked >= 0,
      pickedIndex: picked,
      toggleOnTap,
      startSelected,
      originX: anchor.x,
      originZ: anchor.z,
      moved: false,
    };
    this.cancelDrag.hidden = false;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      this.cancelPointer();
      return;
    }
    this.canvas.focus({ preventScroll: true });
  }

  private move(e: PointerEvent, release: boolean) {
    const drag = this.drag;
    if (!drag || drag.id !== e.pointerId) return;
    const { x, y, wx, wz } = this.point(e);
    if (drag.picked && Math.hypot(x - drag.x, y - drag.y) < 3) {
      if (release) {
        this.drag = undefined;
        this.cancelDrag.hidden = true;
        if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
        if (drag.toggleOnTap) {
          this.reportSelection(this.sets.toggleMember(drag.pickedIndex));
        } else {
          this.redraw();
        }
      }
      return;
    }

    if (drag.picked && !drag.startSelected) {
      if (!release) {
        if (!drag.moved) {
          drag.moved = true;
          this.message.textContent = 'Tap to add that group before dragging the set.';
        }
        return;
      }
      this.cancelPointer('Tap to add that group before dragging the set.');
      return;
    }

    drag.moved = true;

    if (this.sets.isMultiSelected) {
      const targetX = wx + drag.dx;
      const targetZ = wz + drag.dz;
      const deltaX = targetX - drag.originX;
      const deltaZ = targetZ - drag.originZ;
      if (!release) {
        const previewGroups = this.sets.previewTranslate(deltaX, deltaZ);
        this.draw(this.draft, { ...this.overlay, previewGroups });
        return;
      }
      this.drag = undefined;
      this.cancelDrag.hidden = true;
      this.reportSet(this.sets.translateSelection(deltaX, deltaZ));
      return;
    }

    const preview = { x: wx + drag.dx, z: wz + drag.dz };
    if (!release) {
      this.draw(this.draft, { ...this.overlay, preview });
      return;
    }
    this.drag = undefined;
    this.cancelDrag.hidden = true;
    this.report(this.controller.moveGroup(this.sets.getPrimaryIndex(), preview.x, preview.z));
  }

  private cancelPointer(status?: string) {
    const current = this.drag;
    this.drag = undefined;
    this.cancelDrag.hidden = true;
    if (current && this.canvas.hasPointerCapture(current.id)) this.canvas.releasePointerCapture(current.id);
    if (status) {
      this.message.textContent = status;
      this.message.classList.remove('invalid');
    }
    this.redraw();
  }

  cancel() {
    this.cancelPointer();
    this.controller.requestCancel(this.onDirtyConfirm);
  }

  dispose() {
    this.lifetime.abort();
    this.cancelPointer();
    this.canvas.removeAttribute('tabindex');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Map and starting formations');
  }

  private report(result: DeploymentMutationResult) {
    this.render(
      result.ok ? 'Placement updated.' : (result.validation.issues[0]?.message ?? 'Invalid placement.'),
      !result.ok,
    );
  }

  private reportSet(result: SetMutationResult) {
    if (!result.ok) {
      this.render(result.validation.issues[0]?.message ?? 'Invalid set placement.', true);
      return;
    }
    const n = result.affectedIds.length || this.sets.getSelectedIds().length;
    this.render(result.changed ? `Moved ${n} groups together.` : 'Placement unchanged.', false);
  }

  private reportSelection(res: SetSelectionChange, okMessage?: string) {
    if (!res.ok) {
      this.render(res.message ?? 'Cannot update selection.', true);
      return;
    }
    const n = res.selectedIds.length;
    this.render(
      okMessage ?? (n > 1 ? `${n} groups selected.` : '1 group selected.'),
      false,
    );
  }

  private renderSetList(placements: ScenarioV1['formations']) {
    const showList = this.sets.isMultiSelectMode || this.sets.isMultiSelected;
    this.setList.hidden = !showList;
    if (!showList) return;
    const activeSide = this.sets.getSelectedSide() ?? 0;
    const selectedSet = new Set(this.sets.getSelectedIds());
    const buttons: HTMLButtonElement[] = [];
    for (const f of placements) {
      if (f.armyId !== activeSide) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'bl-deploy-chip';
      chip.dataset.formationId = f.id;
      const isSelected = selectedSet.has(f.id);
      chip.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      chip.textContent = f.name;
      chip.onclick = () => this.reportSelection(this.sets.toggleMember(f.id));
      buttons.push(chip);
    }
    this.setList.replaceChildren(...buttons);
  }

  redraw() {
    this.draw(this.draft, this.overlay);
  }

  private render(
    status = 'Drag a group or tap clear ground. Use arrows to move and Q or E to turn.',
    error = false,
  ) {
    this.sets.reconcileSelection();
    this.draft = this.controller.getDraftSnapshot();
    const placements = this.controller.getPlacements();
    const selected = this.sets.getPrimaryIndex();
    const selectedIndices = this.sets.getSelectedIndices();
    const pivot = this.sets.getPivot();
    const multi = this.sets.isMultiSelected;

    this.overlay = {
      groups: placements.map(computeFootprint),
      selected,
      selectedIndices,
      pivot: multi ? pivot : null,
    };

    const f = placements[selected];
    this.group.value = String(selected);
    this.shape.value = f.shape;
    this.spacing.value = String(f.spacing ?? 1);
    this.shape.disabled = multi;
    this.spacing.disabled = multi;
    this.multiToggle.setAttribute('aria-pressed', this.sets.isMultiSelectMode ? 'true' : 'false');
    this.clearSet.hidden = !multi && !this.sets.isMultiSelectMode;
    this.renderSetList(placements);

    if (multi && pivot) {
      this.label.textContent = `Set (${selectedIndices.length}) · Pivot X ${Math.round(pivot.x)} · Z ${Math.round(pivot.z)}`;
    } else {
      this.label.textContent =
        'X ' +
        Math.round(f.x) +
        ' · Z ' +
        Math.round(f.z) +
        ' · ' +
        Math.round((f.facing * 180) / Math.PI) +
        '° · Spacing ×' +
        this.spacing.value;
    }
    this.undo.disabled = !this.controller.canUndo;
    this.redo.disabled = !this.controller.canRedo;
    this.reset.disabled = !this.controller.isDirty;
    this.message.textContent = status;
    this.message.classList.toggle('invalid', error);
    this.redraw();
  }
}
