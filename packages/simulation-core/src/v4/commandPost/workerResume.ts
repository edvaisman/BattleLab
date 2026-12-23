/** V4 Build III · Team 8 — Worker/Resume serialization, speed budget helpers,
 * 390px/1280px layout contracts, and Helium real-device checklist.
 */
import { digestState } from '../../digest.js';
import type { GuidedMissionSnapshot } from './guidedMission.js';

export interface WorkerPayloadMetrics {
  readonly jsonBytes: number;
  readonly serializeMs: number;
  readonly deserializeMs: number;
  readonly structuredCloneMs: number;
  readonly roundTripDigestMatch: boolean;
  readonly digest: string;
}

export interface SerializedWorkerMessage {
  readonly kind: 'command-post-snapshot';
  readonly schemaVersion: 'v4-s3-t8-guided-v1';
  readonly json: string;
  readonly digest: string;
}

export function serializeForWorker(snapshot: GuidedMissionSnapshot): {
  message: SerializedWorkerMessage;
  metrics: WorkerPayloadMetrics;
} {
  const t0 = performance.now();
  const json = JSON.stringify(snapshot);
  const t1 = performance.now();
  const parsed = JSON.parse(json) as GuidedMissionSnapshot;
  const t2 = performance.now();
  const cloned = structuredClone(snapshot);
  const t3 = performance.now();

  const encoder = new TextEncoder();
  const jsonBytes = encoder.encode(json).byteLength;
  const baseDigest = digestState(snapshot);
  const parsedDigest = digestState(parsed);
  const clonedDigest = digestState(cloned);

  return {
    message: {
      kind: 'command-post-snapshot',
      schemaVersion: snapshot.schemaVersion,
      json,
      digest: baseDigest,
    },
    metrics: {
      jsonBytes,
      serializeMs: Number((t1 - t0).toFixed(3)),
      deserializeMs: Number((t2 - t1).toFixed(3)),
      structuredCloneMs: Number((t3 - t2).toFixed(3)),
      roundTripDigestMatch: baseDigest === parsedDigest && baseDigest === clonedDigest,
      digest: baseDigest,
    },
  };
}

export function deserializeFromWorker(message: SerializedWorkerMessage): GuidedMissionSnapshot {
  if (message.kind !== 'command-post-snapshot') {
    throw new Error(`Unexpected worker message kind: ${String(message.kind)}`);
  }
  const parsed = JSON.parse(message.json) as GuidedMissionSnapshot;
  const actualDigest = digestState(parsed);
  if (actualDigest !== message.digest) {
    throw new Error(`Worker payload digest mismatch: expected ${message.digest}, got ${actualDigest}`);
  }
  return parsed;
}

export interface CommandPostLayoutContract {
  readonly profile: 'phone-390' | 'desktop-1280';
  readonly viewportWidthPx: number;
  readonly minTapTargetPx: number;
  readonly panelMode: 'bottom-sheet' | 'side-dock';
  readonly maxMapHeightRatio: number;
  readonly horizontalOverflowAllowed: false;
  readonly fogBadgeRequired: true;
  readonly observerSwitchDefault: false;
  readonly observerSwitchExplicitOptIn: true;
  readonly singleColumnControls: boolean;
}

export const COMMAND_POST_LAYOUT_CONTRACTS: Record<'phone-390' | 'desktop-1280', CommandPostLayoutContract> = {
  'phone-390': {
    profile: 'phone-390',
    viewportWidthPx: 390,
    minTapTargetPx: 44,
    panelMode: 'bottom-sheet',
    maxMapHeightRatio: 0.42,
    horizontalOverflowAllowed: false,
    fogBadgeRequired: true,
    observerSwitchDefault: false,
    observerSwitchExplicitOptIn: true,
    singleColumnControls: true,
  },
  'desktop-1280': {
    profile: 'desktop-1280',
    viewportWidthPx: 1280,
    minTapTargetPx: 44,
    panelMode: 'side-dock',
    maxMapHeightRatio: 0.72,
    horizontalOverflowAllowed: false,
    fogBadgeRequired: true,
    observerSwitchDefault: false,
    observerSwitchExplicitOptIn: true,
    singleColumnControls: false,
  },
};

export function selectLayoutContract(viewportWidthPx: number): CommandPostLayoutContract {
  return viewportWidthPx < 900
    ? COMMAND_POST_LAYOUT_CONTRACTS['phone-390']
    : COMMAND_POST_LAYOUT_CONTRACTS['desktop-1280'];
}

export interface HeliumChecklistItem {
  readonly id: string;
  readonly category: 'fog-of-war' | 'why-timeline' | 'worker-resume' | 'layout' | 'touch-input' | 'webkit-dpr' | 'thermal-perf';
  readonly title: string;
  readonly verificationMode: 'headless_verified' | 'requires_physical_device';
  readonly criteria: string;
}

/** Explicitly separates headless automated verification from checks requiring real Helium hardware. */
export const HELIUM_REAL_DEVICE_CHECKLIST: readonly HeliumChecklistItem[] = [
  {
    id: 'cp-fog-default',
    category: 'fog-of-war',
    title: 'Army-only fog-of-war active by default',
    verificationMode: 'headless_verified',
    criteria: 'observerEnemies is null unless observerOptIn === true; zero enemy coords in snapshot.',
  },
  {
    id: 'cp-observer-optin',
    category: 'fog-of-war',
    title: 'Observer camera requires explicit opt-in switch',
    verificationMode: 'headless_verified',
    criteria: 'Switching to observer mode requires explicit user toggle and restores fog mode cleanly.',
  },
  {
    id: 'cp-contact-meta',
    category: 'fog-of-war',
    title: 'Contact source, uncertainty radius, and age metadata present',
    verificationMode: 'headless_verified',
    criteria: 'Every delivered contact reports sourceName, observedTick, receivedTick, ageTicks, staleness, uncertaintyRadiusM.',
  },
  {
    id: 'cp-why-jump-override',
    category: 'why-timeline',
    title: 'Why timeline jump + ordinary legal player override',
    verificationMode: 'headless_verified',
    criteria: 'Restores checkpoint digest identically; override queues strictly through mission.queue() with no council injection.',
  },
  {
    id: 'cp-worker-roundtrip',
    category: 'worker-resume',
    title: 'Worker JSON serialization & structuredClone parity',
    verificationMode: 'headless_verified',
    criteria: 'Digest matches across original, JSON parse, and structuredClone; payload well within budget.',
  },
  {
    id: 'cp-layout-contract-390-1280',
    category: 'layout',
    title: '390px phone / 1280px desktop layout contract tokens',
    verificationMode: 'headless_verified',
    criteria: 'minTapTargetPx >= 44, no horizontal overflow, bottom-sheet at 390px, side-dock at 1280px.',
  },
  {
    id: 'cp-touch-route-draw',
    category: 'touch-input',
    title: 'Physical finger route drawing & pinch-pan conflict check',
    verificationMode: 'requires_physical_device',
    criteria: 'Draw 4+ waypoints on 390px screen without accidental page scroll or map zoom hijack.',
  },
  {
    id: 'cp-webkit-safe-area',
    category: 'webkit-dpr',
    title: 'iOS Safari / WebKit safe-area insets & overscroll containment',
    verificationMode: 'requires_physical_device',
    criteria: 'Bottom sheet clears home indicator; rubber-band scroll does not dismiss command HUD.',
  },
  {
    id: 'cp-dpr-canvas-sharpness',
    category: 'webkit-dpr',
    title: 'DPR 2x/3x uncertainty circle & waypoint legibility',
    verificationMode: 'requires_physical_device',
    criteria: 'Dashed uncertainty ring, ? marker, and route arrows crisp at physical DPR 2x and 3x.',
  },
  {
    id: 'cp-thermal-300-sustained',
    category: 'thermal-perf',
    title: 'Sustained 300-person frame pacing under mobile thermal load',
    verificationMode: 'requires_physical_device',
    criteria: 'Verify 5-minute continuous command play stays responsive without thermal throttling or audio crackle.',
  },
];
