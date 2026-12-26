/** Shareable challenge encoding/decoding & deterministic input tape round-trip.
 *
 * Zero external dependencies and zero `process.env` flags.
 */
import { digestState } from '../../../digest.js';
import {
  D59_SCHEMA_VERSION,
  assertValidD59Seed,
  type EncodedChallengeToken,
  type InputTapeEvent,
  type ShareableChallenge,
} from './types.js';

const TOKEN_PREFIX = 'bl-d59-';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = padded + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export function computeInputTapeDigest(tape: readonly InputTapeEvent[]): string {
  return digestState(tape);
}

export function createShareableChallenge(params: {
  id?: string;
  title: string;
  presetId: ShareableChallenge['presetId'];
  seed: number;
  playerSide: ShareableChallenge['playerSide'];
  endTick: number;
  inputTape: readonly InputTapeEvent[];
  outcomeDigest: string;
}): ShareableChallenge {
  assertValidD59Seed(params.seed);
  const normalizedTape = JSON.parse(JSON.stringify(params.inputTape)) as InputTapeEvent[];
  const tapeDigest = computeInputTapeDigest(normalizedTape);
  const id =
    params.id ??
    `ch-${params.presetId}-${params.seed}-${tapeDigest.slice(0, 8)}`;
  return {
    schemaVersion: D59_SCHEMA_VERSION,
    id,
    title: params.title,
    presetId: params.presetId,
    seed: params.seed,
    playerSide: params.playerSide,
    endTick: params.endTick,
    inputTape: normalizedTape,
    tapeDigest,
    outcomeDigest: params.outcomeDigest,
  };
}

export function encodeShareableChallenge(challenge: ShareableChallenge): EncodedChallengeToken {
  assertValidD59Seed(challenge.seed);
  const canonical = JSON.stringify(challenge);
  const checksum = digestState(canonical);
  const envelope = JSON.stringify({ payload: challenge, checksum });
  const bytes = new TextEncoder().encode(envelope);
  const token = `${TOKEN_PREFIX}${toBase64Url(bytes)}`;
  return {
    token,
    byteLength: bytes.byteLength,
    checksum,
  };
}

export function decodeShareableChallenge(token: string): ShareableChallenge {
  if (!token.startsWith(TOKEN_PREFIX)) {
    throw new Error(`Invalid shareable challenge token prefix (expected ${TOKEN_PREFIX})`);
  }
  const encoded = token.slice(TOKEN_PREFIX.length);
  const bytes = fromBase64Url(encoded);
  const envelopeJson = new TextDecoder().decode(bytes);
  const envelope = JSON.parse(envelopeJson) as {
    payload?: ShareableChallenge;
    checksum?: string;
  };
  if (!envelope.payload || !envelope.checksum) {
    throw new Error('Malformed shareable challenge envelope');
  }
  const canonical = JSON.stringify(envelope.payload);
  const actualChecksum = digestState(canonical);
  if (actualChecksum !== envelope.checksum) {
    throw new Error(
      `Challenge checksum mismatch: expected ${envelope.checksum}, got ${actualChecksum}`,
    );
  }
  if (envelope.payload.schemaVersion !== D59_SCHEMA_VERSION) {
    throw new Error(`Unsupported challenge schema version: ${envelope.payload.schemaVersion}`);
  }
  assertValidD59Seed(envelope.payload.seed);
  const expectedTapeDigest = computeInputTapeDigest(envelope.payload.inputTape);
  if (expectedTapeDigest !== envelope.payload.tapeDigest) {
    throw new Error('Challenge input tape digest mismatch');
  }
  return envelope.payload;
}
