import type { DeploymentEditorController } from './DeploymentEditorController.js';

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

/** Keyboard & touch-friendly toolbar + canvas binding for the optional Deploy
 * editor inside Customize. Keeps touch targets >= 44px on narrow portrait phones. */
export class DeploymentEditorView {
  private status = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly controller: DeploymentEditorController,
    private readonly onDirtyConfirm?: () => boolean,
  ) {
    this.root.classList.add('bl-deploy-editor');
    this.render();
  }

  handleKeyDown(ev: KeyboardEvent): boolean {
    const idx = this.controller.selected;
    const step = ev.shiftKey ? 8 : 3;
    if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      this.report(this.controller.nudgeGroup(idx, -step, 0));
      return true;
    }
    if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      this.report(this.controller.nudgeGroup(idx, step, 0));
      return true;
    }
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.report(this.controller.nudgeGroup(idx, 0, -step));
      return true;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.report(this.controller.nudgeGroup(idx, 0, step));
      return true;
    }
    if (ev.key === 'q' || ev.key === 'Q') {
      ev.preventDefault();
      this.report(this.controller.rotateGroup(idx, -Math.PI / 12));
      return true;
    }
    if (ev.key === 'e' || ev.key === 'E') {
      ev.preventDefault();
      this.report(this.controller.rotateGroup(idx, Math.PI / 12));
      return true;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      this.controller.undo();
      this.render();
      return true;
    }
    return false;
  }

  private report(res: { ok: boolean; validation: { issues: Array<{ message: string }> } }): void {
    this.status = res.ok
      ? 'Placement updated.'
      : (res.validation.issues[0]?.message ?? 'Invalid placement.');
    this.render();
  }

  render(): void {
    const doc = this.root.ownerDocument;
    this.root.replaceChildren();
    const footprints = this.controller.getFootprints();

    const bar = doc.createElement('div');
    bar.className = 'bl-deploy-bar';

    const select = doc.createElement('select');
    select.setAttribute('aria-label', 'Select formation to deploy');
    select.style.minHeight = '44px';
    footprints.forEach((fp) => {
      const opt = doc.createElement('option');
      opt.value = String(fp.index);
      opt.textContent = `${fp.name} (${fp.frontage}×${fp.rows})`;
      if (fp.index === this.controller.selected) opt.selected = true;
      select.appendChild(opt);
    });
    select.onchange = () => {
      this.controller.selectGroup(Number(select.value));
      this.render();
    };
    bar.appendChild(select);

    const addBtn = (label: string, onclick: () => void, disabled = false) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.minHeight = '44px';
      b.disabled = disabled;
      b.onclick = onclick;
      bar.appendChild(b);
    };

    const sel = this.controller.selected;
    addBtn('Rotate −15°', () => this.report(this.controller.rotateGroup(sel, -Math.PI / 12)));
    addBtn('Rotate +15°', () => this.report(this.controller.rotateGroup(sel, Math.PI / 12)));
    addBtn('Undo', () => {
      this.controller.undo();
      this.render();
    }, !this.controller.canUndo);
    addBtn('Redo', () => {
      this.controller.redo();
      this.render();
    }, !this.controller.canRedo);
    addBtn('Reset', () => {
      this.controller.resetToUnedited();
      this.render();
    }, !this.controller.isDirty);
    addBtn('Apply Deploy', () => {
      const res = this.controller.commit();
      this.status = res.ok ? 'Deployment saved.' : (res.errors?.[0] ?? 'Validation failed.');
      this.render();
    });
    addBtn('Cancel', () => {
      const res = this.controller.requestCancel(this.onDirtyConfirm);
      if (res.needsConfirmation) this.status = 'Unsaved deployment changes — confirm discard to cancel.';
      this.render();
    });

    this.root.appendChild(bar);

    if (this.status) {
      const msg = doc.createElement('p');
      msg.setAttribute('aria-live', 'polite');
      msg.textContent = this.status;
      this.root.appendChild(msg);
    }
  }
}
