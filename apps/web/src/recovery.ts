import { digestState, type BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';
import { validateScenario, type ScenarioV1 } from '@battlelab/scenario-schema';

// Local checkpoints retain the typed representation. Only scenario JSON with
// validated, dated orders is portable across builds. Never import a snapshot.
const FORMAT = 'battlelab-v3.0-candidate.6';
export interface Checkpoint {
  format: string;
  written: number;
  scenario: ScenarioV1;
  snapshot: SimSnapshot;
  fingerprint: string;
}
export function checkpoint(w: BattleSimulation): Checkpoint {
  if (!w.mission) throw new Error('This checkpoint format requires a mission');
  const data = {
    format: FORMAT,
    written: Date.now(),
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
      snapshot?.mission?.score.winner !== -1 ||
      !Number.isInteger(snapshot.tick) ||
      snapshot.tick <= 0 ||
      snapshot.tick >= 20 * m.seconds ||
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
  if (entry?.format !== 'battlelab-v3.0-candidate.4' && entry?.format !== 'battlelab-v3.0-candidate.5')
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
        const store = db.transaction('sessions', 'readonly').objectStore('sessions');
        const get = (key: string) =>
          new Promise<Checkpoint | undefined>((resolve, reject) => {
            const read = store.get(key);
            read.onsuccess = () => resolve(read.result);
            read.onerror = () => reject(read.error);
          });
        const [data, recent, prior] = await Promise.all([
          get('current-v3-r6'),
          get('current-v3'),
          get('latest'),
        ]);
        this.earlier = earlierSetup(recent) ?? earlierSetup(prior);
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
            tx.objectStore('sessions').put(data, 'current-v3-r6');
          });
          this.error = '';
          this.available = data;
        } finally {
          db.close();
        }
      } catch {
        this.error = 'Could not write a checkpoint. Export your replay before leaving.';
      }
    }
    this.writing = undefined;
  }
}
