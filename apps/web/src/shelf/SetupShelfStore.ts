import { storageKey } from '../storageKey.js';
import {
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';

export const SHELF_STORAGE_KEY = storageKey('battlelab:setup-shelf:v1');
export const MAX_SHELF_RECIPES = 40;
export const MAX_SHELF_BYTES = 1_500_000;

export type ConflictPolicy = 'rename' | 'overwrite' | 'error';

export interface SetupRecipeEntry {
  id: string;
  kind: 'setup-recipe';
  name: string;
  createdAt: number;
  updatedAt: number;
  scenarioJson: string;
  excludedNotes: string[];
  corrupt?: boolean;
  corruptReason?: string;
}

export interface SemanticDiffItem {
  field: 'terrain' | 'seed' | 'sides' | 'roster' | 'placement' | 'goal' | 'rules';
  label: string;
  left: string;
  right: string;
}

export interface ShelfStorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SaveRecipeResult {
  ok: boolean;
  entry?: SetupRecipeEntry;
  persistedToStorage: boolean;
  downloadFallbackJson?: string;
  error?: string;
}

export interface ImportRecipeResult extends SaveRecipeResult {
  detectedKind?: 'setup' | 'replay-with-orders' | 'legacy-v2';
}

const byteSize = (s: string) => new TextEncoder().encode(s).length;
const capName = (s: string) => Array.from(s.trim()).slice(0, 96).join('');

export function safeRecipeFilename(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return (cleaned || 'custom-setup') + '.battlelab.json';
}

/** Strip live order tape when saving a clean starting setup recipe, recording
 * explicitly what was excluded so setups are never conflated with replays. */
export function normalizeCleanSetup(scenario: ScenarioV1): { clean: ScenarioV1; excludedNotes: string[] } {
  const clean = structuredClone(scenario);
  const excludedNotes: string[] = [];
  if (clean.mission && clean.mission.orders.length > 0) {
    excludedNotes.push(
      `Excluded ${clean.mission.orders.length} dated live order(s) to save a clean starting setup.`,
    );
    clean.mission.orders = [];
  }
  return { clean, excludedNotes };
}

function pretty(key: string) {
  return key
    .replace(/_/g, ' ')
    .replace(/[A-Z]/g, (x) => ' ' + x.toLowerCase())
    .replace(/^./, (c) => c.toUpperCase());
}

/** Compare the game setup. Dated commands and checkpoints are kept separately. */
export function compareSetups(left: ScenarioV1, right: ScenarioV1): SemanticDiffItem[] {
  const diffs: SemanticDiffItem[] = [];
  const add = (field: SemanticDiffItem['field'], label: string, a: string, b: string) => {
    if (a !== b) diffs.push({ field, label, left: a, right: b });
  };

  add(
    'terrain',
    'Terrain',
    `${left.terrain.preset} (${left.terrain.size}, seed ${left.terrain.seed})`,
    `${right.terrain.preset} (${right.terrain.size}, seed ${right.terrain.seed})`,
  );
  add('seed', 'Battle seed', String(left.seed), String(right.seed));
  add(
    'sides',
    'Sides',
    `${left.armies[0]?.name} vs ${left.armies[1]?.name}`,
    `${right.armies[0]?.name} vs ${right.armies[1]?.name}`,
  );

  for (const k of ['hillHeight', 'forestDensity', 'riverWidth', 'fortificationStrength'] as const)
    add('terrain', pretty(k), String(left.terrain[k]), String(right.terrain[k]));
  for (const k of Object.keys(left.assumptions) as (keyof ScenarioV1['assumptions'])[])
    add('rules', pretty(k), String(left.assumptions[k]), String(right.assumptions[k]));
  for (const side of [0, 1] as const) {
    const label = side ? 'Side B' : 'Side A';
    const traits = (s: ScenarioV1) => {
      const c = s.commanders?.sides[side];
      return (
        (s.mission?.generals?.[side] ?? 'original') +
        (c
          ? ' · aggression ' + c.aggression + ', creativity ' + c.creativity + ', discipline ' + c.discipline
          : ' · authored')
      );
    };
    const team = (s: ScenarioV1) => {
      const a = s.armies[side];
      return [a.factionId, a.primaryColor, a.secondaryColor].join(' · ');
    };
    add('sides', label + ' · faction and colors', team(left), team(right));
    add('rules', label + ' · command', traits(left), traits(right));
  }
  const goal = (s: ScenarioV1) => {
    const m = s.mission;
    if (!m) return 'Classic V2.1';
    if (m.kind === 'deathmatch') return 'Last side standing · untimed';
    const target = m.scoring === 'cumulative' ? m.sustain + ' points' : m.sustain + 's continuous';
    return [m.kind, m.seconds + 's', target, 'X ' + m.x + ' Z ' + m.z + ' R ' + m.radius].join(' · ');
  };
  const rules = (s: ScenarioV1) => {
    const m = s.mission;
    if (!m) return 'Classic';
    return [
      m.engine ?? 'marker',
      'revision ' + (m.revision ?? 'legacy'),
      m.scoring ?? 'original clock',
      m.district
        ? [m.expanded ? 'expanded' : 'district', m.streets ?? 'original streets'].join(' ')
        : 'field',
      m.opening,
      'stock ' + m.stock,
    ].join(' · ');
  };
  add('goal', 'Objective', goal(left), goal(right));
  add('rules', 'Board rules', rules(left), rules(right));

  // Match by stable id. An insertion must not imply that every later group moved.
  type Group = ScenarioV1['formations'][number];
  const roster = (f?: Group) =>
    f
      ? [
          f.armyId ? 'B' : 'A',
          f.name,
          f.count + ' × ' + pretty(f.unitType),
          f.duty,
          f.stance,
          f.drill,
          f.protection,
          f.rider,
          f.platforms ? f.platforms + ' platforms' : null,
          f.model,
          f.tempo === undefined ? null : 'tempo ' + f.tempo,
        ]
          .filter(Boolean)
          .join(' · ')
      : 'Absent';
  const placed = (f: Group) =>
    [
      'X ' + f.x + ' Z ' + f.z,
      f.shape,
      f.facing + ' rad',
      'spacing ' + (f.spacing ?? 1),
      f.pinned ? 'pinned' : 'automatic',
    ].join(' · ');
  const a = new Map(left.formations.map((f) => [f.id, f]));
  const b = new Map(right.formations.map((f) => [f.id, f]));
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const l = a.get(id),
      r = b.get(id);
    add('roster', 'Roster · ' + id, roster(l), roster(r));
    if (l && r) add('placement', l.name + ' · deployment', placed(l), placed(r));
  }
  const shared = (s: ScenarioV1) => s.formations.filter((f) => a.has(f.id) && b.has(f.id)).map((f) => f.id);
  const l = shared(left),
    r = shared(right);
  const first = l.findIndex((id, i) => r[i] !== id);
  if (first >= 0) add('roster', 'First reordered group', l[first], r[first]);
  return diffs;
}

function defaultStorageBackend(): ShelfStorageBackend | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Storage blocked
  }
  return null;
}

/** Bounded local library of user-created custom setup recipes.
 * Never overwrites active recovery slots or duplicates live checkpoints. */
export class SetupShelfStore {
  private entries: SetupRecipeEntry[] = [];
  private lastRemoved: { entry: SetupRecipeEntry; index: number } | null = null;
  private storageFailed = false;
  private readonly backend: ShelfStorageBackend | null;
  private seq = 1;

  constructor(backend?: ShelfStorageBackend | null) {
    this.backend = backend === undefined ? defaultStorageBackend() : backend;
    this.reload();
  }

  get isStorageUnavailable(): boolean {
    return this.storageFailed || this.backend === null;
  }

  get canUndoRemove(): boolean {
    return this.lastRemoved !== null;
  }

  list(): SetupRecipeEntry[] {
    return this.entries.map((e) => ({ ...e, excludedNotes: [...e.excludedNotes] }));
  }

  search(query: string): SetupRecipeEntry[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.list();
    return this.list().filter((e) => {
      if (e.name.toLowerCase().includes(q)) return true;
      if (e.corrupt) return false;
      try {
        const sc = JSON.parse(e.scenarioJson) as Partial<ScenarioV1>;
        const hay = [
          sc.name ?? '',
          sc.terrain?.preset ?? '',
          sc.mission?.kind ?? 'classic',
          sc.armies?.[0]?.name ?? '',
          sc.armies?.[1]?.name ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      } catch {
        return false;
      }
    });
  }

  // If another tab writes or an old library cannot be read, keep that
  // storage untouched. In-memory additions remain individually exportable.
  private readBack: string | null | undefined;
  reload(): void {
    this.entries = [];
    this.lastRemoved = null;
    this.storageFailed = true;
    this.readBack = undefined;
    if (!this.backend) return;
    try {
      const raw = this.backend.getItem(SHELF_STORAGE_KEY);
      if (raw === null) {
        this.readBack = null;
        this.storageFailed = false;
        return;
      }
      if (raw.length > MAX_SHELF_BYTES || byteSize(raw) > MAX_SHELF_BYTES) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length > MAX_SHELF_RECIPES) return;

      const ids = new Set<string>();
      for (const [index, item] of parsed.entries()) {
        let id = typeof item?.id === 'string' ? item.id : '';
        while (!id || ids.has(id)) id = 'recovered-' + index + '-' + this.seq++;
        ids.add(id);
        const name = typeof item?.name === 'string' ? capName(item.name) : '';
        const json = typeof item?.scenarioJson === 'string' ? item.scenarioJson : '';
        const check = parseScenarioJson(json);
        const badKind = item?.kind !== undefined && item.kind !== 'setup-recipe';
        const clean = !badKind && check.ok && check.value ? normalizeCleanSetup(check.value) : null;
        const notes = Array.isArray(item?.excludedNotes)
          ? (item.excludedNotes.filter((v: unknown) => typeof v === 'string').slice(0, 4) as string[])
          : [];
        this.entries.push({
          id,
          kind: 'setup-recipe',
          name: name || 'Unnamed setup ' + (index + 1),
          createdAt: Number(item?.createdAt) || 0,
          updatedAt: Number(item?.updatedAt) || 0,
          scenarioJson: clean ? serializeScenario(clean.clean) : json,
          excludedNotes: [...notes, ...(clean?.excludedNotes ?? [])],
          ...(clean
            ? {}
            : {
                corrupt: true,
                corruptReason: badKind ? 'Unknown setup version' : (check.errors[0] ?? 'Invalid setup'),
              }),
        });
      }
      this.readBack = raw;
      this.storageFailed = false;
    } catch {
      // A blocked store or unreadable root must never be overwritten.
    }
  }

  private persist(): boolean {
    this.storageFailed = true;
    if (!this.backend || this.readBack === undefined) return false;
    try {
      const serialized = JSON.stringify(this.entries);
      if (byteSize(serialized) > MAX_SHELF_BYTES || this.backend.getItem(SHELF_STORAGE_KEY) !== this.readBack)
        return false;
      this.backend.setItem(SHELF_STORAGE_KEY, serialized);
      this.readBack = serialized;
      this.storageFailed = false;
      return true;
    } catch {
      return false;
    }
  }

  private resolveUniqueName(desired: string): string {
    const trimmed = desired.trim() || 'Untitled Setup';
    const existing = new Set(this.entries.map((e) => e.name.toLowerCase()));
    if (!existing.has(trimmed.toLowerCase())) return trimmed;
    let n = 2;
    const prefix = Array.from(trimmed).slice(0, 90).join('');
    while (existing.has((prefix + ' (' + n + ')').toLowerCase())) n++;
    return prefix + ' (' + n + ')';
  }

  saveRecipe(
    name: string,
    scenario: ScenarioV1,
    conflictPolicy: ConflictPolicy = 'rename',
  ): SaveRecipeResult {
    const { clean, excludedNotes } = normalizeCleanSetup(scenario);
    const checked = validateScenario(clean);
    if (!checked.ok || !checked.value) {
      return {
        ok: false,
        persistedToStorage: false,
        error: checked.errors[0] ?? 'Scenario failed validation',
      };
    }

    const trimmed = capName(name) || capName(checked.value.name) || 'Untitled Setup';
    const scenarioJson = serializeScenario(checked.value);
    const dupIdx = this.entries.findIndex((e) => e.name.toLowerCase() === trimmed.toLowerCase());

    if (dupIdx >= 0 && conflictPolicy === 'error') {
      return {
        ok: false,
        persistedToStorage: false,
        error: `A setup named "${trimmed}" already exists.`,
      };
    }

    const replacing = dupIdx >= 0 && conflictPolicy === 'overwrite';
    const full: SaveRecipeResult = {
      ok: false,
      persistedToStorage: false,
      downloadFallbackJson: scenarioJson,
      error: 'Setup library is full. Download this setup or remove an entry first.',
    };
    if (!replacing && this.entries.length >= MAX_SHELF_RECIPES) return full;
    const before = this.entries.slice();
    const now = Date.now();
    let entry: SetupRecipeEntry;
    if (replacing) {
      entry = {
        ...this.entries[dupIdx],
        name: trimmed,
        updatedAt: now,
        scenarioJson,
        excludedNotes,
        corrupt: undefined,
        corruptReason: undefined,
      };
      this.entries[dupIdx] = entry;
    } else {
      const finalName = dupIdx >= 0 ? this.resolveUniqueName(trimmed) : trimmed;
      let id: string;
      do {
        id = 'recipe-' + now + '-' + this.seq++;
      } while (this.entries.some((e) => e.id === id));
      entry = {
        id,
        kind: 'setup-recipe',
        name: finalName,
        createdAt: now,
        updatedAt: now,
        scenarioJson,
        excludedNotes,
      };
      this.entries.unshift(entry);
    }
    if (byteSize(JSON.stringify(this.entries)) > MAX_SHELF_BYTES) {
      this.entries = before;
      return full;
    }

    const persisted = this.persist();
    return {
      ok: true,
      entry: { ...entry, excludedNotes: [...entry.excludedNotes] },
      persistedToStorage: persisted,
      ...(persisted ? {} : { downloadFallbackJson: scenarioJson }),
    };
  }

  loadScenario(id: string): { ok: boolean; scenario?: ScenarioV1; error?: string } {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return { ok: false, error: 'Setup recipe not found' };
    if (entry.corrupt) return { ok: false, error: `Corrupt setup: ${entry.corruptReason ?? 'invalid JSON'}` };
    const parsed = parseScenarioJson(entry.scenarioJson);
    if (!parsed.ok || !parsed.value) {
      return { ok: false, error: parsed.errors[0] ?? 'Failed to parse setup JSON' };
    }
    return { ok: true, scenario: parsed.value };
  }

  renameRecipe(id: string, nextName: string): { ok: boolean; name?: string; error?: string } {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return { ok: false, error: 'Setup recipe not found' };
    const trimmed = capName(nextName);
    if (this.entries.some((e) => e.id !== id && e.name.toLowerCase() === trimmed.toLowerCase()))
      return { ok: false, error: 'Another setup already has that name.' };
    if (!trimmed) return { ok: false, error: 'Name cannot be empty' };
    const original = { ...entry };
    entry.name = trimmed;
    entry.updatedAt = Date.now();
    if (byteSize(JSON.stringify(this.entries)) > MAX_SHELF_BYTES) {
      Object.assign(entry, original);
      return { ok: false, error: 'Setup library is full. Choose a shorter name.' };
    }
    this.persist();
    return { ok: true, name: entry.name };
  }

  duplicateRecipe(id: string): SaveRecipeResult {
    const loaded = this.loadScenario(id);
    const orig = this.entries.find((e) => e.id === id);
    if (!loaded.ok || !loaded.scenario || !orig) {
      return { ok: false, persistedToStorage: false, error: loaded.error ?? 'Cannot duplicate setup' };
    }
    return this.saveRecipe(`${orig.name} copy`, loaded.scenario, 'rename');
  }

  removeRecipe(id: string): boolean {
    const idx = this.entries.findIndex((e) => e.id === id);
    if (idx < 0) return false;
    const [removed] = this.entries.splice(idx, 1);
    this.lastRemoved = { entry: removed, index: idx };
    this.persist();
    return true;
  }

  undoLastRemove(): SetupRecipeEntry | null {
    if (!this.lastRemoved || this.entries.length >= MAX_SHELF_RECIPES) return null;
    const { entry, index } = this.lastRemoved;
    const originalName = entry.name;
    entry.name = this.resolveUniqueName(entry.name);
    const pos = Math.min(index, this.entries.length);
    this.entries.splice(pos, 0, entry);
    if (byteSize(JSON.stringify(this.entries)) > MAX_SHELF_BYTES) {
      this.entries.splice(pos, 1);
      entry.name = originalName;
      return null;
    }
    this.lastRemoved = null;
    this.persist();
    return { ...entry, excludedNotes: [...entry.excludedNotes] };
  }

  exportRecipeJson(id: string): { ok: boolean; filename?: string; json?: string; error?: string } {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry || entry.corrupt) return { ok: false, error: 'Setup unavailable for export' };
    return { ok: true, filename: safeRecipeFilename(entry.name), json: entry.scenarioJson };
  }

  importRecipeJson(rawJson: string, conflictPolicy: ConflictPolicy = 'rename'): ImportRecipeResult {
    const parsed = parseScenarioJson(rawJson);
    if (!parsed.ok || !parsed.value)
      return { ok: false, persistedToStorage: false, error: parsed.errors[0] ?? 'Invalid setup JSON' };
    const sc = parsed.value;
    const detectedKind = !sc.mission
      ? 'legacy-v2'
      : sc.mission.orders.length
        ? 'replay-with-orders'
        : 'setup';
    return { ...this.saveRecipe(sc.name || 'Imported Setup', sc, conflictPolicy), detectedKind };
  }
}
