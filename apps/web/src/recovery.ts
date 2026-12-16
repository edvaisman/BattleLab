import type { ContinuityUiState } from './continuity/index.js';
import { digestState, type BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';
import {
  validateScenario,
  RULES_REVISION,
  FIRST_RULES_REVISION,
  type ScenarioV1,
} from '@battlelab/scenario-schema';

// Local checkpoints retain the typed representation. Only scenario JSON with
// validated, dated orders is portable across builds. Never import a snapshot.
const PREFIX = 'battlelab-v3.0-candidate.';
const FORMAT = PREFIX + RULES_REVISION;
const slot = (version: number) =>
  version === 4 ? 'latest' : version === 5 ? 'current-v3' : 'current-v3-r' + version;
export interface Checkpoint {
  format: string;
  written: number;
  scenario: ScenarioV1;
  snapshot: SimSnapshot;
  fingerprint: string;
  ui?: ContinuityUiState;
}

/** A saved view can refer only to groups belonging to this exact setup. */
export function validSelection(ui: ContinuityUiState, scenario: ScenarioV1) {
  const { selectedSide, selectedGroupId, controlledSide, selectedGroupIds, paused, layout } = ui;
  const side = (x: unknown) => x === 0 || x === 1 || x === null;
  if (
    !side(selectedSide) ||
    !side(controlledSide ?? null) ||
    typeof paused !== 'boolean' ||
    (layout !== 'compact' && layout !== 'full')
  )
    return false;
  if (
    selectedGroupId !== null &&
    !scenario.formations.some(
      (f) => f.id === selectedGroupId && (selectedSide === null || f.armyId === selectedSide),
    )
  )
    return false;
  if (selectedGroupIds === undefined) return true;
  return (
    Array.isArray(selectedGroupIds) &&
    selectedGroupIds.length <= scenario.formations.length &&
    new Set(selectedGroupIds).size === selectedGroupIds.length &&
    selectedGroupIds.every((id) =>
      scenario.formations.some((f) => f.id === id && (controlledSide == null || f.armyId === controlledSide)),
    )
  );
}

export function checkpoint(w: BattleSimulation, ui?: ContinuityUiState): Checkpoint {
  if (!w.mission) throw new Error('This checkpoint format requires a mission');
  const data = {
    format: FORMAT,
    written: Date.now(),
    ...(ui && validSelection(ui, w.scenario) ? { ui: structuredClone(ui) } : {}),
    scenario: structuredClone(w.scenario),
    snapshot: w.captureSnapshot(),
  };
  return { ...data, fingerprint: digestState(data) };
}
export function validCheckpoint(entry: Checkpoint): boolean {
  try {
    if (entry?.format !== FORMAT || !Number.isSafeInteger(entry.written)) return false;
    const { fingerprint, ...data } = entry;
    const { scenario, snapshot } = entry;
    const m = scenario.mission;
    if (
      !m ||
      !validateScenario(scenario).ok ||
      (entry.ui !== undefined && !validSelection(entry.ui, scenario)) ||
      snapshot?.mission?.score.winner !== -1 ||
      !Number.isInteger(snapshot.tick) ||
      snapshot.tick <= 0 ||
      (m.kind !== 'deathmatch' && snapshot.tick >= 20 * m.seconds) ||
      snapshot.identityPacked.length !== scenario.formations.reduce((n, f) => n + f.count, 0) ||
      snapshot.formations.length !== scenario.formations.length
    )
      return false;
    return fingerprint === digestState(data);
  } catch {
    return false;
  }
}

/** Recover only validated scenario data from the previous preview. The
 * old local snapshot remains in its original key and cannot be resumed
 * by the new rules, even when the entire entry passes its checksum. */
export function earlierSetup(entry?: Checkpoint): ScenarioV1 | undefined {
  if (!entry || typeof entry.format !== 'string') return;
  const revision = Number(entry.format.slice(PREFIX.length));
  if (
    !Number.isInteger(revision) ||
    revision < FIRST_RULES_REVISION ||
    revision >= RULES_REVISION ||
    entry.format !== PREFIX + revision
  )
    return;
  try {
    const { fingerprint, ...data } = entry;
    if (fingerprint !== digestState(data)) return;
    const checked = validateScenario(data.scenario);
    if (checked.ok && checked.value?.mission) return checked.value;
  } catch {
    return;
  }
}
function storage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('battlelab-recovery', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('sessions');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('Storage waiting for another window'));
  });
}

/** One bounded slot. IDB commits the replacement atomically. A quota error
 * cannot erase the previous session. Serialize requests and retain at most
 * the newest pending checkpoint if storage takes longer than the cadence. */
export class Recovery {
  available?: Checkpoint;
  earlier?: ScenarioV1;
  error = '';
  private pending?: Checkpoint;
  private writing?: Promise<void>;

  async inspect() {
    try {
      const db = await storage();
      try {
        const get = (key: string) =>
          new Promise<Checkpoint | undefined>((resolve, reject) => {
            const read = db.transaction('sessions', 'readonly').objectStore('sessions').get(key);
            read.onsuccess = () => resolve(read.result);
            read.onerror = () => reject(read.error);
          });
        const data = await get(slot(RULES_REVISION));
        // Older snapshots may each contain 10,000 people. Examine at most
        // one at a time. Only keep the newest usable setup and order tape.
        this.earlier = undefined;
        for (let v = RULES_REVISION - 1; v >= FIRST_RULES_REVISION; v--) {
          this.earlier = earlierSetup(await get(slot(v)));
          if (this.earlier) break;
        }
        if (data && !validCheckpoint(data)) this.error = 'Previous checkpoint is incompatible or damaged.';
        else if (data && (!this.available || data.written > this.available.written)) this.available = data;
      } finally {
        db.close();
      }
    } catch {
      this.error = 'Local storage is unavailable. Export your replay before leaving.';
    }
  }

  save(data: Checkpoint) {
    this.pending = data;
    this.writing ??= this.flush();
    return this.writing;
  }
  private async flush() {
    while (this.pending) {
      const data = this.pending;
      this.pending = undefined;
      try {
        const db = await storage();
        try {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('sessions', 'readwrite');
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
            tx.objectStore('sessions').put(data, slot(RULES_REVISION));
          });
          this.error = '';
          this.available = data;
        } finally {
          db.close();
        }
      } catch {
        // A live tab can still continue the latest valid match. Keep the
        // previous on-disk checkpoint intact when quota or privacy settings refuse.
        if (validCheckpoint(data)) this.available = data;
        this.error = 'Saved in this tab only. Export your replay before leaving.';
      }
    }
    this.writing = undefined;
  }
}
