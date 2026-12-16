import { FORMATION_TEMPLATES, type FormationShape, type ScenarioV1 } from '@battlelab/scenario-schema';
import type { DeploymentOverlay } from '../setupMap.js';
import {
  computeFootprint,
  type DeploymentEditorController,
  type DeploymentMutationResult,
} from './DeploymentEditorController.js';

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

/** Owns listeners only while the draft is open. Drags preview a translated
 * footprint and commit once on release. A cancelled gesture never writes. */
export class DeploymentEditorView {
  private readonly lifetime = new AbortController();
  private drag?: { id: number; x: number; y: number; dx: number; dz: number; picked: boolean };
  private readonly group = document.createElement('select');
  private readonly shape = document.createElement('select');
  private readonly spacing = document.createElement('input');
  private readonly label = document.createElement('output');
  private readonly message = document.createElement('p');
  private readonly undo = document.createElement('button');
  private readonly redo = document.createElement('button');
  private readonly reset = document.createElement('button');
  private overlay: DeploymentOverlay;
  private draft: ScenarioV1;

  constructor(
    root: HTMLElement,
    private readonly controller: DeploymentEditorController,
    private readonly canvas: HTMLCanvasElement,
    private readonly draw: (draft: ScenarioV1, overlay: DeploymentOverlay) => void,
    private readonly onDirtyConfirm: () => boolean,
  ) {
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
      controller.selectGroup(Number(this.group.value));
      this.render();
    };
    this.shape.setAttribute('aria-label', 'Formation shape');
    for (const template of Object.values(FORMATION_TEMPLATES))
      this.shape.add(new Option(template.name, template.id));
    this.shape.onchange = () =>
      this.report(
        controller.resizeFrontage(
          controller.selected,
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
      this.report(controller.resizeFrontage(controller.selected, this.spacing.valueAsNumber));
    const rotate = (sign: number) =>
      this.report(controller.rotateGroup(controller.selected, (sign * Math.PI) / 12));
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
      this.label,
      this.shape,
      this.spacing,
      action('Rotate −15°', () => rotate(-1)),
      action('Rotate +15°', () => rotate(1)),
      action(
        'Undo',
        () => {
          controller.undo();
          this.render('Last change undone.');
        },
        this.undo,
      ),
      action(
        'Redo',
        () => {
          controller.redo();
          this.render('Change restored.');
        },
        this.redo,
      ),
      action(
        'Reset',
        () => {
          controller.resetToUnedited();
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
      'Deploy. Select a group and drag, use arrows to move or Q and E to rotate.',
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
        else if (dir >= 0)
          this.report(
            controller.nudgeGroup(controller.selected, [-step, step, 0, 0][dir], [0, 0, -step, step][dir]),
          );
        else return;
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
          if (this.drag?.id === e.pointerId) this.cancelPointer();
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
    if (e.button !== 0 || this.drag || !e.isPrimary) return;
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
    if (picked >= 0) {
      this.controller.selectGroup(picked);
      this.render();
    }
    const f = this.overlay.groups[this.controller.selected];
    this.drag = {
      id: e.pointerId,
      x,
      y,
      dx: picked < 0 ? 0 : f.x - wx,
      dz: picked < 0 ? 0 : f.z - wz,
      picked: picked >= 0,
    };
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
      this.redraw();
      if (release) this.cancelPointer();
      return;
    }
    const preview = { x: wx + drag.dx, z: wz + drag.dz };
    if (!release) {
      this.draw(this.draft, { ...this.overlay, preview });
      return;
    }
    this.drag = undefined;
    this.report(this.controller.moveGroup(this.controller.selected, preview.x, preview.z));
  }
  private cancelPointer() {
    const current = this.drag;
    this.drag = undefined;
    if (current && this.canvas.hasPointerCapture(current.id)) this.canvas.releasePointerCapture(current.id);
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
  redraw() {
    this.draw(this.draft, this.overlay);
  }
  private render(
    status = 'Drag a group or tap clear ground. Use arrows to move and Q or E to turn.',
    error = false,
  ) {
    this.draft = this.controller.getDraftSnapshot();
    const placements = this.controller.getPlacements();
    const selected = this.controller.selected;
    this.overlay = { groups: placements.map(computeFootprint), selected };
    const f = placements[selected];
    this.group.value = String(selected);
    this.shape.value = f.shape;
    this.spacing.value = String(f.spacing ?? 1);
    this.label.textContent =
      'X ' +
      Math.round(f.x) +
      ' · Z ' +
      Math.round(f.z) +
      ' · ' +
      Math.round((f.facing * 180) / Math.PI) +
      '° · Spacing ×' +
      this.spacing.value;
    this.undo.disabled = !this.controller.canUndo;
    this.redo.disabled = !this.controller.canRedo;
    this.reset.disabled = !this.controller.isDirty;
    this.message.textContent = status;
    this.message.classList.toggle('invalid', error);
    this.redraw();
  }
}
