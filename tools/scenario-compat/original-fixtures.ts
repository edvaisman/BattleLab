/**
 * Small, original valid and invalid compatibility fixtures generated
 * deterministically by tools/scenario-compat/collect.ts.
 *
 * Zero owner uploads, external saves, executable content, or private data.
 * License: MIT.
 */

export interface OriginalFixtureSpec {
  caseId: string;
  category: string;
  description: string;
  expectedOutcome: 'accept' | 'reject';
  rawText: string;
  expectedErrorPatterns?: string[];
}

function minimalValidBase(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: 'orig_base',
    name: 'Base Fixture',
    description: 'Minimal valid scenario.',
    era: 'Classical Antiquity',
    seed: 1001,
    terrain: {
      preset: 'open_plains',
      size: 'medium',
      seed: 2002,
      hillHeight: 0.25,
      forestDensity: 0.15,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'Army Zero',
        factionId: 'roman_republic',
        primaryColor: '#a62626',
        secondaryColor: '#d4af37',
      },
      {
        id: 1,
        name: 'Army One',
        factionId: 'carthage',
        primaryColor: '#2f4f8f',
        secondaryColor: '#e3c46b',
      },
    ],
    formations: [
      {
        id: 'a0_line',
        name: 'Zero Line',
        armyId: 0,
        unitType: 'sword_cohort',
        count: 60,
        x: 0,
        z: 40,
        facing: 3.141592653589793,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'a1_line',
        name: 'One Line',
        armyId: 1,
        unitType: 'spear_phalanx',
        count: 60,
        x: 0,
        z: -40,
        facing: 0,
        shape: 'phalanx',
        stance: 'hold',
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

export function buildOriginalFixtureSpecs(): OriginalFixtureSpec[] {
  const validSpecs: OriginalFixtureSpec[] = [];
  const invalidSpecs: OriginalFixtureSpec[] = [];

  // 1. Full V2.1 optional fields, edited custom generals (with explicit 0 and 100),
  //    pinned true & explicit false, explicit terrain settings, hilltop fortress,
  //    non-ASCII names & historical notes, explicit 0 / false settings.
  validSpecs.push({
    caseId: 'v21_full_options_edited_commanders',
    category: 'v21_optional_fields_and_edited_commanders',
    description:
      'V2.1 fortress fixture with edited custom commanders (including 0 and 100), pinned true and explicit false, model/tempo/spacing overrides, explicit zero seeds/rates, friendlyFire true, and non-ASCII labels.',
    expectedOutcome: 'accept',
    rawText:
      JSON.stringify(
        {
          schemaVersion: 1,
          id: 'v21_epidaure_fortress',
          name: 'Siège d’Épidaure — 漢軍 & Σπάρτη',
          description: 'Original V2.1 fixture exercising edited generals, pins, explicit zeros and non-ASCII text.',
          era: 'Cross-Era · 漢 / Hellas',
          seed: 0,
          terrain: {
            preset: 'hilltop_fortress',
            size: 'medium',
            seed: 0,
            hillHeight: 0.72,
            forestDensity: 0.15,
            riverWidth: 0,
            fortificationStrength: 0.9,
          },
          armies: [
            {
              id: 0,
              name: 'Expedition 漢軍',
              factionId: 'han_dynasty',
              primaryColor: '#a62626',
              secondaryColor: '#d4af37',
            },
            {
              id: 1,
              name: 'Garrison Σπάρτη',
              factionId: 'classical_greece',
              primaryColor: '#1f5e7a',
              secondaryColor: '#e8d9a8',
            },
          ],
          formations: [
            {
              id: 'siege_battery',
              name: 'Batterie d’Onagres',
              armyId: 0,
              unitType: 'siege_onager',
              count: 12,
              x: 0,
              z: 140,
              facing: 3.141592653589793,
              shape: 'line',
              stance: 'bombard',
              pinned: true,
              model: 'auto',
              tempo: 0.85,
              spacing: 1.2,
            },
            {
              id: 'han_vanguard',
              name: '前鋒 · Vanguard',
              armyId: 0,
              unitType: 'han_infantry',
              count: 240,
              x: -36,
              z: 96,
              facing: 3.141592653589793,
              shape: 'shieldwall',
              stance: 'advance',
              pinned: false,
              model: 'han',
              tempo: 1.15,
              spacing: 0.95,
            },
            {
              id: 'han_archers_unit',
              name: '弓手 · Archers',
              armyId: 0,
              unitType: 'han_archers',
              count: 120,
              x: 36,
              z: 108,
              facing: 3.141592653589793,
              shape: 'loose',
              stance: 'skirmish',
              model: 'han_archer',
            },
            {
              id: 'sparta_gate_guard',
              name: 'Πύλη Φρουρά',
              armyId: 1,
              unitType: 'spear_phalanx',
              count: 200,
              x: 0,
              z: -62,
              facing: 0,
              shape: 'phalanx',
              stance: 'hold',
              pinned: true,
              model: 'athens',
              tempo: 1,
              spacing: 1,
            },
          ],
          assumptions: {
            moraleImpact: 1.2,
            fatigueRate: 0,
            chargeMultiplier: 2.2,
            flankingBonus: 1.6,
            arrowLethality: 0.9,
            cohesionStrength: 1.1,
            terrainSlopeEffect: 0,
            friendlyFire: true,
          },
          historicalNote: {
            facts: ['Non-ASCII UTF-8 note preserved verbatim: Καρχηδών / 長安 / Épidaure.'],
            disputed: [],
            reconstruction: ['Original compatibility fixture constructed specifically for save-preservation testing.'],
            abstractions: ['Fictional cross-era pairing with synthetic commander trait sliders.'],
          },
          commanders: {
            version: 1,
            sides: [
              { aggression: 82, creativity: 64, discipline: 73 },
              { aggression: 0, creativity: 100, discipline: 50 },
            ],
          },
        },
        null,
        2,
      ) + '\n',
  });

  // 2. Original generals explicitly serialized as [null, null] (exercises documented
  //    omitted_noop_commanders normalization) + explicit empty description "" + pinned group.
  validSpecs.push({
    caseId: 'v21_original_generals_null_normalization',
    category: 'original_generals_normalization',
    description:
      'Scenario explicitly specifying Original generals ({ version: 1, sides: [null, null] }) and explicit empty description "" with pinned formation.',
    expectedOutcome: 'accept',
    rawText:
      JSON.stringify(
        {
          schemaVersion: 1,
          id: 'v21_original_generals',
          name: 'Original Generals · Explicit Null Pair',
          description: '',
          era: 'Classical Antiquity',
          seed: 4242,
          terrain: {
            preset: 'rolling_hills',
            size: 'small',
            seed: 4243,
            hillHeight: 0.5,
            forestDensity: 0.1,
            riverWidth: 0,
            fortificationStrength: 0,
          },
          armies: [
            {
              id: 0,
              name: 'Rome',
              factionId: 'roman_republic',
              primaryColor: '#a62626',
              secondaryColor: '#d4af37',
            },
            {
              id: 1,
              name: 'Carthage',
              factionId: 'carthage',
              primaryColor: '#5c2d91',
              secondaryColor: '#e0c068',
            },
          ],
          formations: [
            {
              id: 'r1',
              name: 'Pinned Cohort',
              armyId: 0,
              unitType: 'sword_cohort',
              count: 80,
              x: -10,
              z: 35,
              facing: 3.141592653589793,
              shape: 'line',
              stance: 'hold',
              pinned: true,
              model: 'auto',
            },
            {
              id: 'c1',
              name: 'Punic Spearmen',
              armyId: 1,
              unitType: 'heavy_infantry',
              count: 80,
              x: 10,
              z: -35,
              facing: 0,
              shape: 'shieldwall',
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
          commanders: {
            version: 1,
            sides: [null, null],
          },
        },
        null,
        2,
      ) + '\n',
  });

  // 3. Mixed commanders (side 0 null = Original, side 1 active Cautious) + small hilltop fortress + exact siege cap (40) + procedural model on cavalry.
  validSpecs.push({
    caseId: 'v21_mixed_commander_fortress_siege_cap',
    category: 'mixed_commanders_and_fortress',
    description:
      'Small hilltop fortress with mixed commanders ([null, Cautious]), exact 40-onager siege cap, procedural model override on cavalry, and Bronze Age non-ASCII era label.',
    expectedOutcome: 'accept',
    rawText:
      JSON.stringify(
        {
          schemaVersion: 1,
          id: 'v21_mixed_fortress',
          name: 'Kadesh Ridge · Mixed Command',
          description: 'Side 0 keeps Original orders (null) while Side 1 uses Cautious traits inside a small hilltop fortress.',
          era: 'Late Bronze Age — Ḫatti & Kmt',
          seed: 7701,
          terrain: {
            preset: 'hilltop_fortress',
            size: 'small',
            seed: 7702,
            hillHeight: 0.65,
            forestDensity: 0.2,
            riverWidth: 0,
            fortificationStrength: 0.85,
          },
          armies: [
            {
              id: 0,
              name: 'New Kingdom Expedition',
              factionId: 'new_kingdom',
              primaryColor: '#c98a18',
              secondaryColor: '#2d6a9f',
            },
            {
              id: 1,
              name: 'Hittite Citadel Guard',
              factionId: 'hatti',
              primaryColor: '#7a2e2e',
              secondaryColor: '#d9c27a',
            },
          ],
          formations: [
            {
              id: 'egypt_onagers',
              name: 'Heavy Siege Train',
              armyId: 0,
              unitType: 'siege_onager',
              count: 40,
              x: 0,
              z: 105,
              facing: 3.141592653589793,
              shape: 'line',
              stance: 'bombard',
              model: 'procedural',
            },
            {
              id: 'egypt_scouts',
              name: 'Flank Horse',
              armyId: 0,
              unitType: 'cavalry',
              count: 60,
              x: 70,
              z: 80,
              facing: 3.141592653589793,
              shape: 'wedge',
              stance: 'flank_right',
              model: 'procedural',
            },
            {
              id: 'hittite_wall',
              name: 'Citadel Spearmen',
              armyId: 1,
              unitType: 'hittite_infantry',
              count: 180,
              x: 0,
              z: -60,
              facing: 0,
              shape: 'shieldwall',
              stance: 'hold',
              pinned: true,
              model: 'hittite',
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
          commanders: {
            version: 1,
            sides: [null, { aggression: 15, creativity: 35, discipline: 85 }],
          },
        },
        null,
        2,
      ) + '\n',
  });

  // 4. Legacy minimal scenario WITHOUT schemaVersion, description, era, assumptions,
  //    historicalNote, commanders, or any V2/V2.1 formation fields.
  validSpecs.push({
    caseId: 'legacy_minimal_no_v21_fields',
    category: 'legacy_defaults_separation',
    description:
      'Earlier-format save omitting schemaVersion, description, era, assumptions, historicalNote, commanders, and V2/V2.1 formation fields; verifies exact documented defaults without inventing formation fields.',
    expectedOutcome: 'accept',
    rawText:
      JSON.stringify(
        {
          id: 'legacy_minimal_v1',
          name: 'Legacy Plains Clash',
          seed: 55,
          terrain: {
            preset: 'river_crossing',
            size: 'medium',
            seed: 56,
            hillHeight: 0.2,
            forestDensity: 0.1,
            riverWidth: 0.4,
            fortificationStrength: 0,
          },
          armies: [
            {
              id: 0,
              name: 'Roman Advance',
              factionId: 'roman_republic',
              primaryColor: '#a62626',
              secondaryColor: '#d4af37',
            },
            {
              id: 1,
              name: 'Persian Host',
              factionId: 'persia_achaemenid',
              primaryColor: '#2d6a4f',
              secondaryColor: '#d9c589',
            },
          ],
          formations: [
            {
              id: 'leg_0',
              name: 'First Maniple',
              armyId: 0,
              unitType: 'sword_cohort',
              count: 120,
              x: -20,
              z: 70,
              facing: 3.141592653589793,
              shape: 'line',
              stance: 'advance',
            },
            {
              id: 'leg_1',
              name: 'Warband',
              armyId: 1,
              unitType: 'light_infantry',
              count: 140,
              x: 20,
              z: -70,
              facing: 0,
              shape: 'wedge',
              stance: 'charge',
            },
          ],
        },
        null,
        2,
      ) + '\n',
  });

  // 5. Valid exact numeric & list limits on disk (INT32_MAX seed, exact coordinate bounds,
  //    4000 infantry max, 40 siege max, min/max tempo & spacing, 12-item historicalNote arrays).
  validSpecs.push({
    caseId: 'valid_near_numeric_limits',
    category: 'valid_near_limits',
    description:
      'Small-on-disk valid boundary fixture hitting published numeric limits (seed=2147483647, count=4000 & 40, x/z at ±0.48*size, tempo 0.75/1.25, spacing 0.9/1.5, assumptions min/max, 12-entry historicalNote).',
    expectedOutcome: 'accept',
    rawText:
      JSON.stringify(
        {
          schemaVersion: 1,
          id: 'valid_numeric_edges',
          name: 'Numeric & Collection Bounds · Valid Edges',
          description: 'Exercises exact published inclusive boundaries.',
          era: 'Boundary Verification',
          seed: 2147483647,
          terrain: {
            preset: 'forested_valley',
            size: 'small',
            seed: 0,
            hillHeight: 1,
            forestDensity: 1,
            riverWidth: 1,
            fortificationStrength: 1,
          },
          armies: [
            {
              id: 0,
              name: 'Edge Army A',
              factionId: 'roman_republic',
              primaryColor: '#000000',
              secondaryColor: '#ffffff',
            },
            {
              id: 1,
              name: 'Edge Army B',
              factionId: 'lumen_club',
              primaryColor: '#AaBbCc',
              secondaryColor: '#123456',
            },
          ],
          formations: [
            {
              id: 'max_infantry',
              name: 'Max 4000 Infantry',
              armyId: 0,
              unitType: 'heavy_infantry',
              count: 4000,
              x: -163.2,
              z: 163.2,
              facing: -12.566,
              shape: 'square',
              stance: 'hold',
              tempo: 0.75,
              spacing: 0.9,
              model: 'rome',
            },
            {
              id: 'max_siege',
              name: 'Max 40 Siege',
              armyId: 0,
              unitType: 'siege_onager',
              count: 40,
              x: 163.2,
              z: 163.2,
              facing: 12.566,
              shape: 'column',
              stance: 'bombard',
            },
            {
              id: 'min_pulse',
              name: 'Min 1 Pulse Unit',
              armyId: 1,
              unitType: 'modern_light_infantry',
              count: 1,
              x: 0,
              z: -163.2,
              facing: 0,
              shape: 'loose',
              stance: 'skirmish',
              tempo: 1.25,
              spacing: 1.5,
              model: 'modern_light',
            },
          ],
          assumptions: {
            moraleImpact: 0.2,
            fatigueRate: 0,
            chargeMultiplier: 0.5,
            flankingBonus: 2.5,
            arrowLethality: 2.5,
            cohesionStrength: 0.2,
            terrainSlopeEffect: 2.5,
            friendlyFire: true,
          },
          historicalNote: {
            facts: Array.from({ length: 12 }, (_, i) => `Fact ${i + 1}`),
            disputed: Array.from({ length: 12 }, (_, i) => `Disputed ${i + 1}`),
            reconstruction: Array.from({ length: 12 }, (_, i) => `Reconstruction ${i + 1}`),
            abstractions: Array.from({ length: 12 }, (_, i) => `Abstraction ${i + 1}`),
          },
        },
        null,
        2,
      ) + '\n',
  });

  // === Focused Invalid Fixtures ===

  // 1. Duplicate formation ID
  {
    const s = minimalValidBase();
    const f = s.formations as Array<Record<string, unknown>>;
    f[1].id = f[0].id;
    invalidSpecs.push({
      caseId: 'invalid_duplicate_formation_id',
      category: 'duplicate_ids',
      description: 'Two formations share the same id ("a0_line").',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['Duplicate formation id'],
    });
  }

  // 2. Invalid team reference (armyId = 2) and army 1 missing
  {
    const s = minimalValidBase();
    const f = s.formations as Array<Record<string, unknown>>;
    f[1].armyId = 2;
    invalidSpecs.push({
      caseId: 'invalid_team_reference',
      category: 'invalid_team_ref',
      description: 'Formation uses out-of-range armyId 2, leaving army 1 with no formations.',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['armyId must be 0 or 1', 'Each army needs at least one formation'],
    });
  }

  // 3. Invalid unitType and factionId references
  {
    const s = minimalValidBase();
    const a = s.armies as Array<Record<string, unknown>>;
    const f = s.formations as Array<Record<string, unknown>>;
    a[0].factionId = 'atlantis_empire';
    f[0].unitType = 'war_elephants';
    invalidSpecs.push({
      caseId: 'invalid_unit_and_faction_ref',
      category: 'invalid_catalog_ref',
      description: 'References unknown factionId and unknown unitType.',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['Invalid factionId', 'Invalid unitType'],
    });
  }

  // 4. Unsupported schema version
  {
    const s = minimalValidBase();
    s.schemaVersion = 2;
    invalidSpecs.push({
      caseId: 'invalid_unsupported_schema_version',
      category: 'unsupported_schema_version',
      description: 'Uses unsupported schemaVersion 2.',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['Unsupported schemaVersion'],
    });
  }

  // 5. Malformed JSON syntax
  invalidSpecs.push({
    caseId: 'invalid_malformed_json_syntax',
    category: 'malformed_json',
    description: 'Truncated / syntactically broken JSON payload.',
    expectedOutcome: 'reject',
    rawText: '{ "schemaVersion": 1, "id": "broken", "formations": [ }\n',
    expectedErrorPatterns: ['Invalid JSON'],
  });

  // 6. Non-integer count, out-of-bounds coordinates, non-boolean friendlyFire, non-finite string number
  {
    const s = minimalValidBase();
    const f = s.formations as Array<Record<string, unknown>>;
    f[0].count = 12.5;
    f[0].x = 9999;
    f[1].facing = 'NaN';
    (s.assumptions as Record<string, unknown>).friendlyFire = 'false';
    invalidSpecs.push({
      caseId: 'invalid_nonfinite_and_out_of_range',
      category: 'malformed_or_nonfinite_values',
      description: 'Fractional count, out-of-bounds x, non-numeric facing, and string friendlyFire.',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['must be an integer', 'out of allowed range', 'finite number', 'boolean'],
    });
  }

  // 7. Bad commander data (out-of-range & non-integer traits on version 1)
  {
    const s = minimalValidBase();
    s.commanders = {
      version: 1,
      sides: [
        { aggression: 101, creativity: -1, discipline: 50.5 },
        { aggression: 50, creativity: 50, discipline: 50 },
      ],
    };
    invalidSpecs.push({
      caseId: 'invalid_bad_commander_traits',
      category: 'bad_commander_data',
      description: 'Commander version 1 with out-of-range aggression (101), negative creativity (-1), and fractional discipline (50.5).',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['out of allowed range', 'must be an integer'],
    });
  }

  // 8. Bad commander envelope version
  {
    const s = minimalValidBase();
    s.commanders = {
      version: 2,
      sides: [null, null],
    };
    invalidSpecs.push({
      caseId: 'invalid_bad_commander_version',
      category: 'bad_commander_data',
      description: 'Commanders object uses unsupported version 2.',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['Expected version 1 commanders'],
    });
  }

  // 9. Siege count cap exceeded (41 > 40) + incompatible visual model + unknown extra key
  {
    const s = minimalValidBase();
    const f = s.formations as Array<Record<string, unknown>>;
    f[0].unitType = 'siege_onager';
    f[0].count = 41;
    f[1].unitType = 'cavalry';
    f[1].model = 'rome';
    s.unexpectedExtra = true;
    invalidSpecs.push({
      caseId: 'invalid_siege_cap_model_and_unknown_key',
      category: 'collection_and_allowlist_limits',
      description: 'Siege formation exceeds 40 cap (41), cavalry requests incompatible infantry model, and root contains unknown key.',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['Unknown or forbidden key', 'out of allowed range', 'Incompatible visual model'],
    });
  }

  // 10. Forbidden prototype-pollution keys and historicalNote list cap (> 12 entries)
  {
    const s = minimalValidBase();
    const f = s.formations as Array<Record<string, unknown>>;
    f[0].id = 'toString';
    s.historicalNote = {
      facts: Array.from({ length: 13 }, (_, i) => `Too many facts ${i}`),
      disputed: [],
      reconstruction: [],
      abstractions: [],
    };
    invalidSpecs.push({
      caseId: 'invalid_reserved_id_and_note_limit',
      category: 'forbidden_keys_and_note_limits',
      description: 'Reserved formation id ("toString") and historicalNote.facts with 13 entries (> 12 max).',
      expectedOutcome: 'reject',
      rawText: JSON.stringify(s, null, 2) + '\n',
      expectedErrorPatterns: ['Reserved formation id', 'Invalid historical note'],
    });
  }

  return [...validSpecs, ...invalidSpecs];
}
