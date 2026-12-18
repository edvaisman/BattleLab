import { storageKey } from './storageKey.js';
import {
  applyDesign,
  designOf,
  parseLibrary,
  MAX_JSON_BYTES,
  MODEL_NAMES,
  supportsModel,
  type Design,
  type DesignPart,
  type ModelId,
  type ScenarioV1,
} from '@battlelab/scenario-schema';

const key = storageKey('battlelab.library.v1');
export class Library {
  private designs: Design[] = [];
  private list = document.querySelector<HTMLSelectElement>('#library-list')!;
  private status = document.querySelector<HTMLElement>('#library-status')!;
  private model = document.querySelector<HTMLSelectElement>('#model')!;
  private tempo = document.querySelector<HTMLInputElement>('#tempo')!;
  private spacing = document.querySelector<HTMLInputElement>('#spacing')!;
  private trim = document.querySelector<HTMLInputElement>('#trim')!;
  constructor(
    private current: () => [ScenarioV1, number],
    private edit: (scenario: ScenarioV1) => void,
    download: (name: string, content: string, mime: string) => void,
  ) {
    for (const [id, name] of Object.entries(MODEL_NAMES)) this.model.add(new Option(name, id));
    const update = (event?: Event) => {
      const [s, i] = this.current(),
        f = s.formations[i];
      if (event?.target === this.tempo || event?.target === this.spacing) f.pinned = true;
      f.model = this.model.value as ModelId;
      f.tempo = this.tempo.valueAsNumber;
      f.spacing = this.spacing.valueAsNumber;
      s.armies[f.armyId].secondaryColor = this.trim.value;
      this.edit(s);
    };
    for (const el of [this.model, this.tempo, this.spacing, this.trim]) el.onchange = update;
    const click = (id: string, fn: () => void) =>
      (document.getElementById(id)!.onclick = () => {
        try {
          fn();
        } catch (error) {
          this.error(error);
        }
      });
    click('save-template', () => this.store([...this.designs, designOf(...this.current())]));
    click('copy-template', () => {
      const d = structuredClone(this.selected());
      d.formation.name = d.formation.name.slice(0, 73) + ' (copy)';
      this.store([...this.designs, d]);
    });
    click('remove-template', () => this.store(this.designs.filter((d) => d !== this.selected())));
    click('reset-template', () => {
      this.model.value = 'auto';
      this.tempo.value = this.spacing.value = '1';
      update();
    });
    click('apply-template', () => {
      const part = document.querySelector<HTMLSelectElement>('#apply-part')!.value as DesignPart;
      const result = applyDesign(...this.current(), this.selected(), part);
      if (!result.ok || !result.value) throw Error(result.errors[0]);
      if (part === 'layout' || part === 'all') result.value.formations[this.current()[1]].pinned = true;
      this.edit(result.value);
      this.status.textContent = 'Template applied';
    });
    click('export-library', () =>
      download(
        'battlelab-library.json',
        JSON.stringify({ version: 1, designs: this.designs }),
        'application/json',
      ),
    );
    const upload = document.querySelector<HTMLInputElement>('#library-file')!;
    click('import-library', () => upload.click());
    upload.onchange = async () => {
      const file = upload.files?.[0];
      upload.value = '';
      if (!file) return;
      try {
        if (file.size > MAX_JSON_BYTES) throw Error('Library exceeds 256 KiB');
        this.store([...this.designs, ...parseLibrary(await file.text())]);
      } catch (error) {
        this.error(error);
      }
    };
    try {
      const saved = localStorage.getItem(key);
      if (saved) this.designs = parseLibrary(saved);
    } catch (error) {
      this.error(error);
    }
    this.render();
  }
  sync() {
    const [s, i] = this.current(),
      f = s.formations[i];
    for (const opt of this.model.options) {
      opt.disabled = !supportsModel(f.unitType, opt.value as ModelId);
    }
    this.model.value = f.model ?? 'auto';
    this.tempo.value = String(f.tempo ?? 1);
    this.spacing.value = String(f.spacing ?? 1);
    this.trim.value = s.armies[f.armyId].secondaryColor;
  }
  private selected() {
    const item = this.designs[this.list.selectedIndex];
    if (!item) throw Error('Save or import a template first');
    return item;
  }
  private error(error: unknown) {
    this.status.textContent = error instanceof Error ? error.message : 'Library unavailable';
  }
  private store(designs: Design[]) {
    const text = JSON.stringify({ version: 1, designs });
    this.designs = parseLibrary(text);
    this.render();
    try {
      localStorage.setItem(key, text);
      this.status.textContent = 'Saved on this device · ' + designs.length + ' / 64';
    } catch {
      this.status.textContent = 'Session only. Export to keep your library.';
    }
  }
  private render() {
    this.list.replaceChildren(...this.designs.map((d) => new Option(d.formation.name + ' · ' + d.army.name)));
    this.list.selectedIndex = this.designs.length - 1;
    if (!this.designs.length) this.list.add(new Option('No saved templates'));
  }
}
