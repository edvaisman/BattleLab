import {
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';

export const SHELF_STORAGE_KEY = 'battlelab:setup-shelf:v1';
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

export interface ImportRecipeResult {
  ok: boolean;
  entry?: SetupRecipeEntry;
  detectedKind?: 'setup' | 'replay-with-orders' | 'legacy-v2';
  error?: string;
}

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

/** Compute a compact, honest semantic diff between two complete custom setups. */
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

  const rosterSummary = (s: ScenarioV1) =>
    `${s.formations.length} groups (${s.formations.reduce((n, f) => n + f.count, 0)} total): ` +
    s.formations.map((f) => `${f.name}:${f.unitType}×${f.count}`).join(', ');
  add('roster', 'Rosters', rosterSummary(left), rosterSummary(right));

  const placementSummary = (s: ScenarioV1) =>
    s.formations
      .map((f) => `${f.id}@(${f.x.toFixed(1)},${f.z.toFixed(1)},${f.facing.toFixed(2)},${f.shape})`)
      .join('; ');
  if (placementSummary(left) !== placementSummary(right)) {
    const moved = left.formations.filter((lf, i) => {
      const rf = right.formations[i];
      return !rf || lf.x !== rf.x || lf.z !== rf.z || lf.facing !== rf.facing || lf.shape !== rf.shape;
    }).length;
    add(
      'placement',
      'Placements',
      `${left.formations.length} starting positions`,
      `${moved} formation(s) changed position, facing, or shape`,
    );
  }

  const goalSummary = (s: ScenarioV1) =>
    s.mission
      ? `${s.mission.kind} · ${s.mission.seconds}s · sustain ${s.mission.sustain}s · ${s.mission.engine ?? 'marker'}`
      : 'Classic V2.1 (no V3 mission)';
  add('goal', 'Goal & rules', goalSummary(left), goalSummary(right));

  const extraRules = (s: ScenarioV1) =>
    s.mission
      ? `district=${!!s.mission.district}, opening=${s.mission.opening}, stock=${s.mission.stock}`
      : 'classic';
  add('rules', 'Board rules', extraRules(left), extraRules(right));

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

  reload(): void {
    this.entries = [];
    if (!this.backend) {
      this.storageFailed = true;
      return;
    }
    try {
      const raw = this.backend.getItem(SHELF_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.name !== 'string') {
          continue;
        }
        if (typeof item.scenarioJson !== 'string') {
          this.entries.push({
            id: item.id,
            kind: 'setup-recipe',
            name: item.name,
            createdAt: Number(item.createdAt) || 0,
            updatedAt: Number(item.updatedAt) || 0,
            scenarioJson: '',
            excludedNotes: [],
            corrupt: true,
            corruptReason: 'Missing scenario payload',
          });
          continue;
        }
        const check = parseScenarioJson(item.scenarioJson);
        this.entries.push({
          id: item.id,
          kind: 'setup-recipe',
          name: item.name,
          createdAt: Number(item.createdAt) || 0,
          updatedAt: Number(item.updatedAt) || 0,
          scenarioJson: item.scenarioJson,
          excludedNotes: Array.isArray(item.excludedNotes) ? item.excludedNotes.map(String) : [],
          ...(check.ok ? {} : { corrupt: true, corruptReason: check.errors[0] ?? 'Invalid scenario JSON' }),
        });
      }
      this.storageFailed = false;
    } catch {
      this.storageFailed = true;
    }
  }

  private persist(): boolean {
    if (!this.backend) {
      this.storageFailed = true;
      return false;
    }
    try {
      const serialized = JSON.stringify(this.entries);
      if (serialized.length > MAX_SHELF_BYTES) {
        this.storageFailed = true;
        return false;
      }
      this.backend.setItem(SHELF_STORAGE_KEY, serialized);
      this.storageFailed = false;
      return true;
    } catch {
      this.storageFailed = true;
      return false;
    }
  }

  private resolveUniqueName(desired: string): string {
    const trimmed = desired.trim() || 'Untitled Setup';
    const existing = new Set(this.entries.map((e) => e.name.toLowerCase()));
    if (!existing.has(trimmed.toLowerCase())) return trimmed;
    let n = 2;
    while (existing.has(`${trimmed} (${n})`.toLowerCase())) n++;
    return `${trimmed} (${n})`;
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

    const trimmed = name.trim() || checked.value.name || 'Untitled Setup';
    const scenarioJson = serializeScenario(checked.value);
    const dupIdx = this.entries.findIndex((e) => e.name.toLowerCase() === trimmed.toLowerCase());

    if (dupIdx >= 0 && conflictPolicy === 'error') {
      return {
        ok: false,
        persistedToStorage: false,
        error: `A setup named "${trimmed}" already exists.`,
      };
    }

    const now = Date.now();
    let entry: SetupRecipeEntry;
    if (dupIdx >= 0 && conflictPolicy === 'overwrite') {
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
      entry = {
        id: `recipe-${now}-${this.seq++}`,
        kind: 'setup-recipe',
        name: finalName,
        createdAt: now,
        updatedAt: now,
        scenarioJson,
        excludedNotes,
      };
      this.entries.unshift(entry);
      if (this.entries.length > MAX_SHELF_RECIPES) this.entries.pop();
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
    const trimmed = nextName.trim();
    if (!trimmed) return { ok: false, error: 'Name cannot be empty' };
    entry.name = trimmed;
    entry.updatedAt = Date.now();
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
    if (!this.lastRemoved) return null;
    const { entry, index } = this.lastRemoved;
    this.lastRemoved = null;
    const pos = Math.min(index, this.entries.length);
    this.entries.splice(pos, 0, entry);
    this.persist();
    return { ...entry, excludedNotes: [...entry.excludedNotes] };
  }

  exportRecipeJson(id: string): { ok: boolean; filename?: string; json?: string; error?: string } {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry || entry.corrupt) return { ok: false, error: 'Setup unavailable for export' };
    return { ok: true, filename: safeRecipeFilename(entry.name), json: entry.scenarioJson };
  }

  importRecipeJson(rawJson: string, conflictPolicy: ConflictPolicy = 'rename'): ImportRecipeResult {
    if (typeof rawJson !== 'string' || !rawJson.trim()) {
      return { ok: false, error: 'Import payload is empty' };
    }
    const parsed = parseScenarioJson(rawJson);
    if (!parsed.ok || !parsed.value) {
      return { ok: false, error: parsed.errors[0] ?? 'Invalid setup JSON' };
    }
    const sc = parsed.value;
    const detectedKind: ImportRecipeResult['detectedKind'] = !sc.mission
      ? 'legacy-v2'
      : sc.mission.orders.length > 0
        ? 'replay-with-orders'
        : 'setup';
    const saved = this.saveRecipe(sc.name || 'Imported Setup', sc, conflictPolicy);
    if (!saved.ok || !saved.entry) {
      return { ok: false, error: saved.error };
    }
    return { ok: true, entry: saved.entry, detectedKind };
  }
}
