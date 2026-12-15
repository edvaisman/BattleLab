/**
 * Deterministic in-memory generators for large near-limit valid and invalid
 * scenario compatibility edge cases (80/81 formations, 30,000/30,001 agents,
 * 256 KiB UTF-8 byte boundary with multibyte text, and legacy defaults pushing
 * over 256 KiB). Generated in memory to keep git fixtures compact.
 *
 * License: MIT.
 */

import { MAX_FORMATIONS, MAX_JSON_BYTES, MAX_TOTAL_AGENTS } from '@battlelab/scenario-schema';
import type { FormationPlacement, ScenarioV1 } from '@battlelab/scenario-schema';
import {
  deriveExpectedInvalidRecord,
  deriveExpectedValidRecord,
  utf8ByteLength,
  type LoadedCorpusCase,
} from './checker';

function baseLargeScenario(id: string, name: string): ScenarioV1 {
  return {
    schemaVersion: 1,
    id,
    name,
    description: 'Generated in-memory boundary fixture.',
    era: 'Classical Antiquity',
    seed: 202601,
    terrain: {
      preset: 'open_plains',
      size: 'large',
      seed: 202602,
      hillHeight: 0.2,
      forestDensity: 0.1,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'South Host — 漢軍',
        factionId: 'han_dynasty',
        primaryColor: '#a62626',
        secondaryColor: '#d4af37',
      },
      {
        id: 1,
        name: 'North Host — Σπάρτη',
        factionId: 'classical_greece',
        primaryColor: '#2f4f8f',
        secondaryColor: '#d4af37',
      },
    ],
    formations: [
      {
        id: 'south_0',
        name: 'South Guard',
        armyId: 0,
        unitType: 'han_infantry',
        count: 100,
        x: 0,
        z: 100,
        facing: 3.141592653589793,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'north_0',
        name: 'North Guard',
        armyId: 1,
        unitType: 'spear_phalanx',
        count: 100,
        x: 0,
        z: -100,
        facing: 0,
        shape: 'phalanx',
        stance: 'advance',
      },
    ],
    assumptions: {
      moraleImpact: 1,
      fatigueRate: 1,
      chargeMultiplier: 2.5,
      flankingBonus: 1.5,
      arrowLethality: 1,
      cohesionStrength: 1,
      terrainSlopeEffect: 1,
      friendlyFire: false,
    },
  };
}

function makeFormationGrid(count: number, agentsPerFormation: number): FormationPlacement[] {
  const list: FormationPlacement[] = [];
  for (let i = 0; i < count; i++) {
    const armyId: 0 | 1 = i % 2 === 0 ? 0 : 1;
    const col = Math.floor(i / 2) % 10;
    const row = Math.floor(Math.floor(i / 2) / 10);
    list.push({
      id: `f_${i}`,
      name: `Unit ${i}`,
      armyId,
      unitType: armyId === 0 ? 'han_infantry' : 'spear_phalanx',
      count: agentsPerFormation,
      x: -180 + col * 40,
      z: armyId === 0 ? 60 + row * 40 : -60 - row * 40,
      facing: armyId === 0 ? 3.141592653589793 : 0,
      shape: 'line',
      stance: 'advance',
    });
  }
  return list;
}

/**
 * Build deterministic near-limit valid and invalid scenarios in memory.
 */
export function buildInMemoryEdgeCases(): LoadedCorpusCase[] {
  const cases: LoadedCorpusCase[] = [];

  // 1. Valid exact collection & agent cap: 80 formations × 375 = 30,000 agents (15k vs 15k).
  {
    const s = baseLargeScenario('inmem_max_80_30k', 'Boundary · 80 Formations & 30,000 Agents');
    s.formations = makeFormationGrid(MAX_FORMATIONS, MAX_TOTAL_AGENTS / MAX_FORMATIONS);
    const rawBuf = Buffer.from(JSON.stringify(s, null, 2), 'utf8');
    const expected = deriveExpectedValidRecord(
      'inmem_valid_80_formations_30000_agents',
      'in_memory_valid',
      rawBuf,
      'Exact published maxima: 80 formations and 30,000 total agents (15,000 per army).',
    );
    cases.push({
      caseId: expected.caseId,
      kind: 'in_memory_valid',
      sourcePath: '<in-memory:inmem_valid_80_formations_30000_agents>',
      rawBuffer: rawBuf,
      expected,
    });
  }

  // 2. Valid near 256 KiB UTF-8 limit using multibyte UTF-8 text: pretty JSON > 262,144 B,
  //    compact JSON <= 262,144 UTF-8 bytes so serializeScenario must switch to compact output.
  {
    const s = baseLargeScenario('inmem_near_256k_utf8', 'Boundary · Near 256 KiB Multibyte UTF-8');
    // 12 entries × 4 lists = 48 strings. Each '漢' is 3 UTF-8 bytes (1 UTF-16 code unit).
    // Fill 48 strings of 1,000 chars: wait, each entry max length is 1024 UTF-16 chars!
    // 48 × 1024 × 3 bytes = 147,456 bytes. Add 80 formations with long multibyte names (80 chars × 3B)
    // and 4-byte emoji '⚔️' or '𐌀' (length 2 in UTF-16, 4 bytes in UTF-8) + JSON-escaped control chars
    // if needed to push pretty > 262,144 while compact <= 262,144.
    // Using '\u0000' (6 JSON bytes per 1 UTF-16 char) combined with '漢' (3 UTF-8 bytes per char):
    const makeNotes = (fill: string) => Array.from({ length: 12 }, () => fill);
    const baseFill = '漢'.repeat(200) + '\u0000'.repeat(700); // length 900 <= 1024; 200*3 + 700*6 = 4800 UTF-8 JSON bytes/item -> 48*4800 = 230,400 B
    s.historicalNote = {
      facts: makeNotes(baseFill),
      disputed: makeNotes(baseFill),
      reconstruction: makeNotes(baseFill),
      abstractions: makeNotes(baseFill),
    };
    s.formations = makeFormationGrid(MAX_FORMATIONS, 50);
    for (let i = 0; i < s.formations.length; i++) {
      s.formations[i].name = `漢軍第${i}隊·${'Σ'.repeat(20)}`;
    }
    // Top up historicalNote.facts entries until compact JSON is within [261500, 262100] bytes
    // while pretty JSON exceeds 262,144 bytes.
    let idx = 0;
    while (utf8ByteLength(JSON.stringify(s)) < MAX_JSON_BYTES - 250 && idx < 48) {
      const lists = [
        s.historicalNote.facts,
        s.historicalNote.disputed,
        s.historicalNote.reconstruction,
        s.historicalNote.abstractions,
      ];
      const arr = lists[Math.floor(idx / 12)];
      const itemIdx = idx % 12;
      const roomChars = 1024 - arr[itemIdx].length;
      const needBytes = MAX_JSON_BYTES - 120 - utf8ByteLength(JSON.stringify(s));
      const addChars = Math.min(roomChars, Math.floor(needBytes / 3));
      if (addChars > 0) arr[itemIdx] += '漢'.repeat(addChars);
      idx++;
    }
    const compact = JSON.stringify(s);
    const pretty = JSON.stringify(s, null, 2);
    if (utf8ByteLength(compact) > MAX_JSON_BYTES || utf8ByteLength(pretty) <= MAX_JSON_BYTES) {
      throw new Error(
        `Unexpected 256 KiB boundary sizes: compact=${utf8ByteLength(compact)}, pretty=${utf8ByteLength(pretty)}`,
      );
    }
    const rawBuf = Buffer.from(compact, 'utf8');
    const expected = deriveExpectedValidRecord(
      'inmem_valid_near_256kib_multibyte_utf8',
      'in_memory_valid',
      rawBuf,
      'Valid multibyte UTF-8 save whose compact serialization fits <= 262,144 bytes while pretty JSON exceeds 262,144 bytes.',
    );
    cases.push({
      caseId: expected.caseId,
      kind: 'in_memory_valid',
      sourcePath: '<in-memory:inmem_valid_near_256kib_multibyte_utf8>',
      rawBuffer: rawBuf,
      expected,
    });
  }

  // 3. Invalid: 81 formations (> MAX_FORMATIONS = 80)
  {
    const s = baseLargeScenario('inmem_over_80_formations', 'Invalid · 81 Formations');
    s.formations = makeFormationGrid(MAX_FORMATIONS + 1, 20);
    const rawBuf = Buffer.from(JSON.stringify(s), 'utf8');
    const expected = deriveExpectedInvalidRecord(
      'inmem_invalid_81_formations',
      'in_memory_invalid',
      rawBuf,
      'Exceeds MAX_FORMATIONS (81 > 80).',
      ['exceeds maximum of 80'],
    );
    cases.push({
      caseId: expected.caseId,
      kind: 'in_memory_invalid',
      sourcePath: '<in-memory:inmem_invalid_81_formations>',
      rawBuffer: rawBuf,
      expected,
    });
  }

  // 4. Invalid: 30,001 total agents (> MAX_TOTAL_AGENTS = 30,000)
  {
    const s = baseLargeScenario('inmem_over_30k_agents', 'Invalid · 30,001 Agents');
    s.formations = makeFormationGrid(10, 3000);
    s.formations[0].count = 3001;
    const rawBuf = Buffer.from(JSON.stringify(s), 'utf8');
    const expected = deriveExpectedInvalidRecord(
      'inmem_invalid_30001_agents',
      'in_memory_invalid',
      rawBuf,
      'Exceeds MAX_TOTAL_AGENTS (30,001 > 30,000).',
      ['30000'],
    );
    cases.push({
      caseId: expected.caseId,
      kind: 'in_memory_invalid',
      sourcePath: '<in-memory:inmem_invalid_30001_agents>',
      rawBuffer: rawBuf,
      expected,
    });
  }

  // 5. Invalid: Multibyte UTF-8 text whose JS UTF-16 string length < 262,144
  //    but UTF-8 encoded byte length > 262,144 bytes!
  {
    const s = baseLargeScenario('inmem_over_256k_multibyte', 'Invalid · >256 KiB UTF-8 Multibyte');
    // 100,000 '漢' chars => UTF-16 length ~100k (< 262,144), UTF-8 bytes ~300,000 (> 262,144).
    const payload = JSON.stringify({ ...s, description: '漢'.repeat(90_000) });
    if (payload.length >= MAX_JSON_BYTES || utf8ByteLength(payload) <= MAX_JSON_BYTES) {
      throw new Error(
        `Unexpected multibyte overflow fixture: utf16=${payload.length}, utf8=${utf8ByteLength(payload)}`,
      );
    }
    const rawBuf = Buffer.from(payload, 'utf8');
    const expected = deriveExpectedInvalidRecord(
      'inmem_invalid_over_256kib_multibyte_utf8',
      'in_memory_invalid',
      rawBuf,
      'UTF-16 string length < 262,144 yet UTF-8 byte count > 262,144 bytes (proves UTF-8 byte enforcement).',
      ['262144', 'byte'],
    );
    cases.push({
      caseId: expected.caseId,
      kind: 'in_memory_invalid',
      sourcePath: '<in-memory:inmem_invalid_over_256kib_multibyte_utf8>',
      rawBuffer: rawBuf,
      expected,
    });
  }

  // 6. Invalid: Legacy save without assumptions that fits <= 262,144 B raw,
  //    but exceeds 262,144 B once migration adds DEFAULT_ASSUMPTIONS.
  {
    const base = baseLargeScenario('inmem_defaults_overflow', 'Invalid · Defaults Push Over 256 KiB');
    const legacyRaw: Record<string, unknown> = { ...base };
    delete legacyRaw.assumptions;
    const baseFill = '漢'.repeat(200) + '\u0000'.repeat(700);
    const hn = {
      facts: Array.from({ length: 12 }, () => baseFill),
      disputed: Array.from({ length: 12 }, () => baseFill),
      reconstruction: Array.from({ length: 12 }, () => baseFill),
      abstractions: Array.from({ length: 12 }, () => baseFill),
    };
    legacyRaw.historicalNote = hn;
    legacyRaw.formations = makeFormationGrid(MAX_FORMATIONS, 50);
    for (let i = 0; i < (legacyRaw.formations as FormationPlacement[]).length; i++) {
      (legacyRaw.formations as FormationPlacement[])[i].name = `漢軍第${i}隊·${'Σ'.repeat(20)}`;
    }
    let idx = 0;
    while (utf8ByteLength(JSON.stringify(legacyRaw)) < MAX_JSON_BYTES - 40 && idx < 48) {
      const lists = [hn.facts, hn.disputed, hn.reconstruction, hn.abstractions];
      const arr = lists[Math.floor(idx / 12)];
      const itemIdx = idx % 12;
      const roomChars = 1024 - arr[itemIdx].length;
      const needBytes = MAX_JSON_BYTES - 20 - utf8ByteLength(JSON.stringify(legacyRaw));
      const addChars = Math.min(roomChars, Math.floor(needBytes / 3));
      if (addChars > 0) arr[itemIdx] += '漢'.repeat(addChars);
      idx++;
    }
    const rawStr = JSON.stringify(legacyRaw);
    if (utf8ByteLength(rawStr) > MAX_JSON_BYTES) {
      throw new Error(`Expected raw legacy save <= 262144 B, got ${utf8ByteLength(rawStr)}`);
    }
    const rawBuf = Buffer.from(rawStr, 'utf8');
    const expected = deriveExpectedInvalidRecord(
      'inmem_invalid_defaults_push_over_256kib',
      'in_memory_invalid',
      rawBuf,
      'Legacy save without assumptions fits raw <= 262,144 B, but exceeds 256 KiB after defaults are applied.',
      ['256 KiB'],
    );
    cases.push({
      caseId: expected.caseId,
      kind: 'in_memory_invalid',
      sourcePath: '<in-memory:inmem_invalid_defaults_push_over_256kib>',
      rawBuffer: rawBuf,
      expected,
    });
  }

  return cases;
}
