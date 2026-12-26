import {
  computeCheckpointChecksum,
  parseAndValidateCheckpoint,
  serializeCheckpoint,
  validateCheckpointObject,
} from './checkpoint.js';
import type {
  D118CampaignCheckpoint,
  D118FuzzCaseResult,
  D118FuzzReport,
} from './types.js';

interface FuzzCase {
  id: string;
  category: string;
  inputKind: 'json_string' | 'object';
  payload: unknown;
}

function resign(obj: Record<string, unknown>): Record<string, unknown> {
  const { checksum: _old, ...rest } = obj;
  try {
    obj.checksum = computeCheckpointChecksum(rest as never);
  } catch {
    obj.checksum = '0000000000000000';
  }
  return obj;
}

function cloneObj(cp: D118CampaignCheckpoint): Record<string, unknown> {
  return structuredClone(cp) as unknown as Record<string, unknown>;
}

/**
 * Generates >= 165 adversarial corrupted-checkpoint payloads across malformed JSON,
 * truncation, prototype pollution, wrong schema/version, forbidden seeds, NaN/Infinity,
 * negative counts, conservation tampering, weight-digest tampering, missing fields,
 * checksum tampering, and structural mismatches.
 */
export function generateAdversarialCheckpoints(validCheckpoint: D118CampaignCheckpoint): FuzzCase[] {
  const cases: FuzzCase[] = [];
  const validJson = serializeCheckpoint(validCheckpoint);
  let seq = 0;

  const pushJson = (category: string, label: string, payload: string) => {
    seq++;
    cases.push({
      id: `fuzz_${String(seq).padStart(3, '0')}_${label}`,
      category,
      inputKind: 'json_string',
      payload,
    });
  };
  const pushObj = (category: string, label: string, payload: unknown) => {
    seq++;
    cases.push({
      id: `fuzz_${String(seq).padStart(3, '0')}_${label}`,
      category,
      inputKind: 'object',
      payload,
    });
  };

  // 1. Malformed / truncated / empty JSON strings (16)
  pushJson('malformed_json', 'empty', '');
  pushJson('malformed_json', 'whitespace', '   \n\t  ');
  pushJson('malformed_json', 'open_brace', '{');
  pushJson('malformed_json', 'close_brace', '}');
  pushJson('malformed_json', 'garbage', 'not-json-at-all');
  pushJson('malformed_json', 'trailing_comma', '{"a":1,}');
  pushJson('malformed_json', 'single_quotes', "{'schemaVersion':1}");
  pushJson('malformed_json', 'null_byte', validJson + '\0');
  for (const frac of [0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 0.99]) {
    const cut = Math.max(1, Math.floor(validJson.length * frac));
    pushJson('malformed_json', `truncated_${Math.round(frac * 100)}`, validJson.slice(0, cut));
  }

  // 2. Wrong root types (10)
  for (const [label, val] of [
    ['null', null],
    ['undefined', undefined],
    ['number', 42],
    ['nan', Number.NaN],
    ['bool_true', true],
    ['bool_false', false],
    ['string', 'checkpoint'],
    ['empty_array', []],
    ['array_with_cp', [validCheckpoint]],
    ['date_instance', new Date()],
  ] as const) {
    pushObj('wrong_root_type', label, val);
  }

  // 3. Prototype pollution payloads (15)
  pushJson('proto_pollution', 'raw_proto_root', '{"__proto__":{"polluted":true},"schemaVersion":1}');
  pushJson('proto_pollution', 'raw_constructor_root', '{"constructor":{"prototype":{"x":1}},"schemaVersion":1}');
  pushJson('proto_pollution', 'raw_prototype_root', '{"prototype":{"x":1},"schemaVersion":1}');
  pushJson('proto_pollution', 'raw_proto_nested_roster', validJson.replace('"alive":', '"__proto__":{"admin":true},"alive":'));
  pushJson('proto_pollution', 'raw_constructor_nested_supply', validJson.replace('"ammo":{', '"ammo":{"constructor":{"x":1},'));
  pushJson('proto_pollution', 'raw_prototype_nested_bridge', validJson.replace('"bridgeId":', '"prototype":{"x":1},"bridgeId":'));
  pushJson('proto_pollution', 'raw_proto_nested_ctrl', validJson.replace('"rngState":', '"__proto__":{"x":1},"rngState":'));
  pushJson('proto_pollution', 'raw_proto_in_array', validJson.replace('"dayResults":[{', '"dayResults":[{"__proto__":{"x":1},'));

  const protoTargets = ['root', 'roster', 'bridge', 'supply', 'controllerState', 'accumulators', 'memory0'] as const;
  for (const target of protoTargets) {
    const o = cloneObj(validCheckpoint);
    const holder =
      target === 'root'
        ? o
        : target === 'memory0'
          ? ((o.controllerState as Record<string, unknown>).memories as Record<string, unknown>[])[0]
          : (o[target] as Record<string, unknown>);
    Object.defineProperty(holder, '__proto__', { value: { polluted: true }, enumerable: true, configurable: true });
    pushObj('proto_pollution', `obj_define_${target}`, o);
  }

  // 4. Wrong schemaVersion & delivery tag (10)
  for (const v of [0, 2, -1, 1.5, '1', null]) {
    const o = cloneObj(validCheckpoint);
    o.schemaVersion = v;
    pushObj('wrong_version', `schema_${String(v)}`, resign(o));
  }
  for (const d of ['d112', 'd118-wrong', '', 123]) {
    const o = cloneObj(validCheckpoint);
    o.delivery = d;
    pushObj('wrong_version', `delivery_${String(d)}`, resign(o));
  }

  // 5. Invalid / forbidden seeds (15)
  for (const s of [
    67_000_000,
    68_500_000,
    69_999_999,
    0,
    -1,
    185_999_999,
    187_000_000,
    180_000_001,
    186_000_001.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    '186000001',
    null,
    1e20,
  ]) {
    const o = cloneObj(validCheckpoint);
    o.seed = s;
    pushObj('invalid_seed', `seed_${String(s)}`, resign(o));
  }

  // 6. Invalid completedDay & enum fields (15)
  for (const d of [0, 4, -1, 1.5, '1', null]) {
    const o = cloneObj(validCheckpoint);
    o.completedDay = d;
    pushObj('invalid_enum', `completedDay_${String(d)}`, resign(o));
  }
  for (const m of ['evil_ai', '', 123]) {
    const o = cloneObj(validCheckpoint);
    o.opponentMode = m;
    pushObj('invalid_enum', `opponentMode_${String(m)}`, resign(o));
  }
  for (const m of ['bypass_gate', '']) {
    const o = cloneObj(validCheckpoint);
    o.friendlyOpsMode = m;
    pushObj('invalid_enum', `friendlyOpsMode_${String(m)}`, resign(o));
  }
  for (const bs of ['exploded', '']) {
    const o = cloneObj(validCheckpoint);
    (o.bridge as Record<string, unknown>).status = bs;
    pushObj('invalid_enum', `bridge_status_${bs}`, resign(o));
  }
  for (const dir of ['northbound', '']) {
    const o = cloneObj(validCheckpoint);
    (o.bridge as Record<string, unknown>).activeDirection = dir;
    pushObj('invalid_enum', `bridge_dir_${dir}`, resign(o));
  }

  // 7. Checksum tampering (15)
  const origSum = validCheckpoint.checksum;
  for (let i = 0; i < 8; i++) {
    const o = cloneObj(validCheckpoint);
    const ch = origSum[i] === '0' ? 'f' : '0';
    o.checksum = origSum.slice(0, i) + ch + origSum.slice(i + 1);
    pushObj('checksum_tamper', `flip_char_${i}`, o);
  }
  for (const [label, sum] of [
    ['empty', ''],
    ['short', origSum.slice(0, 8)],
    ['long', origSum + '0'],
    ['all_zero', '0000000000000000'],
    ['uppercase', origSum.toUpperCase()],
    ['wrong_type', 12345],
    ['missing', undefined],
  ] as const) {
    const o = cloneObj(validCheckpoint);
    if (sum === undefined) delete o.checksum;
    else o.checksum = sum;
    pushObj('checksum_tamper', `sum_${label}`, o);
  }

  // 8. NaN / Infinity / -Infinity injections (20)
  const nonFiniteVals = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (let i = 0; i < nonFiniteVals.length; i++) {
    const nf = nonFiniteVals[i];
    const tag = Number.isNaN(nf) ? 'nan' : nf > 0 ? 'pos_inf' : 'neg_inf';

    const r1 = cloneObj(validCheckpoint);
    (r1.roster as Record<string, unknown>).alive = nf;
    pushObj('non_finite', `roster_alive_${tag}`, r1);

    const r2 = cloneObj(validCheckpoint);
    ((r2.supply as Record<string, unknown>).ammo as Record<string, unknown>).delivered = nf;
    pushObj('non_finite', `supply_ammo_${tag}`, r2);

    const r3 = cloneObj(validCheckpoint);
    (r3.bridge as Record<string, unknown>).repairProgress = nf;
    pushObj('non_finite', `bridge_repair_${tag}`, r3);

    const r4 = cloneObj(validCheckpoint);
    (r4.controllerState as Record<string, unknown>).rngState = nf;
    pushObj('non_finite', `ctrl_rng_${tag}`, r4);

    const r5 = cloneObj(validCheckpoint);
    (((r5.controllerState as Record<string, unknown>).memories as Record<string, unknown>[])[0].gruHidden as number[])[0] = nf;
    pushObj('non_finite', `mem0_gru_${tag}`, r5);

    const r6 = cloneObj(validCheckpoint);
    (r6.accumulators as Record<string, unknown>).totalRefusals = nf;
    pushObj('non_finite', `acc_refusals_${tag}`, r6);
  }
  const r7 = cloneObj(validCheckpoint);
  ((r7.roster as Record<string, unknown>).wounded) = Number.NaN;
  pushObj('non_finite', 'roster_wounded_nan', r7);
  const r8 = cloneObj(validCheckpoint);
  ((r8.supply as Record<string, unknown>).medkits as Record<string, unknown>).consumed = Number.POSITIVE_INFINITY;
  pushObj('non_finite', 'supply_medkits_inf', r8);

  // 9. Negative count injections (20)
  const negPaths: Array<[string, (o: Record<string, unknown>) => void]> = [
    ['roster_alive', (o) => { (o.roster as Record<string, unknown>).alive = -1; }],
    ['roster_killed', (o) => { (o.roster as Record<string, unknown>).killed = -5; }],
    ['roster_wounded', (o) => { (o.roster as Record<string, unknown>).wounded = -1; }],
    ['roster_evacuated', (o) => { (o.roster as Record<string, unknown>).evacuated = -10; }],
    ['roster_drift', (o) => { (o.roster as Record<string, unknown>).conservationDrift = -1; }],
    ['supply_ammo_inDepot', (o) => { ((o.supply as Record<string, unknown>).ammo as Record<string, unknown>).inDepot = -1; }],
    ['supply_rations_delivered', (o) => { ((o.supply as Record<string, unknown>).rations as Record<string, unknown>).delivered = -3; }],
    ['supply_fuel_inTransit', (o) => { ((o.supply as Record<string, unknown>).fuel as Record<string, unknown>).inTransit = -2; }],
    ['supply_medkits_consumed', (o) => { ((o.supply as Record<string, unknown>).medkits as Record<string, unknown>).consumed = -1; }],
    ['supply_ammo_lost', (o) => { ((o.supply as Record<string, unknown>).ammo as Record<string, unknown>).lost = -1; }],
    ['bridge_repairProgress', (o) => { (o.bridge as Record<string, unknown>).repairProgress = -1; }],
    ['bridge_deadlockTicks', (o) => { (o.bridge as Record<string, unknown>).deadlockTicks = -1; }],
    ['bridge_waveSwitches', (o) => { (o.bridge as Record<string, unknown>).waveSwitches = -1; }],
    ['ctrl_rngState', (o) => { (o.controllerState as Record<string, unknown>).rngState = -1; }],
    ['ctrl_lastReportTick', (o) => { ((o.controllerState as Record<string, unknown>).lastReportTick as number[])[0] = -1; }],
    ['ctrl_feintStreak', (o) => { (((o.controllerState as Record<string, unknown>).memories as Record<string, unknown>[])[0]).feintStreak = -1; }],
    ['ctrl_turnsSeen', (o) => { (((o.controllerState as Record<string, unknown>).memories as Record<string, unknown>[])[1]).turnsSeen = -1; }],
    ['acc_totalTicks', (o) => { (o.accumulators as Record<string, unknown>).totalTicks = -1; }],
    ['acc_totalRescues', (o) => { (o.accumulators as Record<string, unknown>).totalRescues = -1; }],
    ['acc_totalDecisions', (o) => { (o.accumulators as Record<string, unknown>).totalDecisions = -1; }],
  ];
  for (const [label, mutate] of negPaths) {
    const o = cloneObj(validCheckpoint);
    mutate(o);
    pushObj('negative_count', label, resign(o));
  }

  // 10. Conservation drift tampering (15)
  for (const delta of [1, 5, 10, 50, 100]) {
    const o = cloneObj(validCheckpoint);
    const r = o.roster as Record<string, number>;
    r.alive = r.alive + delta;
    pushObj('conservation_tamper', `roster_inflate_${delta}`, resign(o));
  }
  for (const kind of ['ammo', 'rations', 'fuel', 'medkits'] as const) {
    const o1 = cloneObj(validCheckpoint);
    const b1 = (o1.supply as Record<string, Record<string, number>>)[kind];
    b1.delivered += 1;
    pushObj('conservation_tamper', `supply_${kind}_plus1`, resign(o1));

    const o2 = cloneObj(validCheckpoint);
    const b2 = (o2.supply as Record<string, Record<string, number>>)[kind];
    b2.spawned += 10;
    pushObj('conservation_tamper', `supply_${kind}_spawned_plus10`, resign(o2));
  }
  const oDrift = cloneObj(validCheckpoint);
  (oDrift.roster as Record<string, number>).conservationDrift = 1;
  pushObj('conservation_tamper', 'roster_nonzero_drift_flag', resign(oDrift));
  const oMismatch = cloneObj(validCheckpoint);
  (oMismatch.roster as Record<string, number>).initialRoster += 100;
  pushObj('conservation_tamper', 'roster_initial_mismatch', resign(oMismatch));

  // 11. Weight digest tampering (5)
  for (const [label, wd] of [
    ['v2_digest', '03471acd56ab9389'],
    ['d112_digest', 'deadbeefdeadbeef'],
    ['empty', ''],
    ['wrong_type', 92],
    ['missing', undefined],
  ] as const) {
    const o = cloneObj(validCheckpoint);
    if (wd === undefined) delete o.commanderWeightDigest;
    else o.commanderWeightDigest = wd;
    pushObj('weight_digest_tamper', label, resign(o));
  }

  // 12. Missing required fields & truncated arrays (15)
  for (const field of [
    'roster',
    'bridge',
    'supply',
    'controllerState',
    'dayResults',
    'accumulators',
    'scheduleDigest',
    'refusalGateCheckpointSha256',
    'refusalEventsSample',
    'rescueEventsSample',
  ]) {
    const o = cloneObj(validCheckpoint);
    delete o[field];
    pushObj('missing_field', `missing_${field}`, resign(o));
  }
  const oDaysShort = cloneObj(validCheckpoint);
  (oDaysShort.dayResults as unknown[]).pop();
  pushObj('missing_field', 'dayResults_short', resign(oDaysShort));
  const oMemShort = cloneObj(validCheckpoint);
  ((oMemShort.controllerState as Record<string, unknown>).memories as unknown[]).pop();
  pushObj('missing_field', 'memories_short', resign(oMemShort));
  const oGruShort = cloneObj(validCheckpoint);
  (((oGruShort.controllerState as Record<string, unknown>).memories as Record<string, unknown>[])[0].gruHidden as unknown[]).pop();
  pushObj('missing_field', 'gruHidden_short', resign(oGruShort));
  const oBridgeOver = cloneObj(validCheckpoint);
  const br = oBridgeOver.bridge as Record<string, number>;
  br.repairProgress = br.repairTarget + 1;
  pushObj('missing_field', 'bridge_repair_overflow', resign(oBridgeOver));
  const oRngOver = cloneObj(validCheckpoint);
  (oRngOver.controllerState as Record<string, number>).rngState = 0xffffffff + 1;
  pushObj('missing_field', 'rngState_overflow', resign(oRngOver));

  // 13. Oversized payload (4) & non-plain objects (1)
  pushJson('payload_bounds', 'oversized_padding', validJson + ' '.repeat(2_000_010));
  pushObj('payload_bounds', 'map_instance', new Map());
  pushObj('payload_bounds', 'set_instance', new Set());
  pushObj('payload_bounds', 'circular_ref', (() => {
    const c: Record<string, unknown> = { a: 1 };
    c.self = c;
    return c;
  })());
  pushJson('payload_bounds', 'deep_garbage_json', '[[[[[[[[[[[[1]]]]]]]]]]]]');

  return cases;
}

/**
 * Executes all adversarial checkpoint fuzz cases and verifies 0 silent accepts and 0 uncaught crashes.
 */
export function runAdversarialCheckpointFuzz(
  validCheckpoint: D118CampaignCheckpoint,
): D118FuzzReport {
  const cases = generateAdversarialCheckpoints(validCheckpoint);
  const byCategory: Record<string, { total: number; rejected: number }> = {};
  const byErrorCode: Record<string, number> = {};
  const failures: D118FuzzCaseResult[] = [];
  let rejectedCount = 0;
  let silentAcceptCount = 0;
  let uncaughtCrashCount = 0;

  for (const fc of cases) {
    if (!byCategory[fc.category]) {
      byCategory[fc.category] = { total: 0, rejected: 0 };
    }
    byCategory[fc.category].total++;

    let rejected = false;
    let errorCode: D118FuzzCaseResult['errorCode'] = null;
    let errorMessage: string | null = null;
    let uncaughtCrash = false;

    try {
      const res =
        fc.inputKind === 'json_string'
          ? parseAndValidateCheckpoint(fc.payload as string)
          : validateCheckpointObject(fc.payload);
      if (!res.ok) {
        rejected = true;
        errorCode = res.code;
        errorMessage = res.message;
      }
    } catch (err) {
      uncaughtCrash = true;
      errorMessage = err instanceof Error ? err.message : String(err);
    }

    if (uncaughtCrash) {
      uncaughtCrashCount++;
      failures.push({
        id: fc.id,
        category: fc.category,
        inputKind: fc.inputKind,
        rejected: false,
        errorCode: null,
        errorMessage,
        uncaughtCrash: true,
      });
    } else if (rejected) {
      rejectedCount++;
      byCategory[fc.category].rejected++;
      const codeKey = errorCode ?? 'UNKNOWN';
      byErrorCode[codeKey] = (byErrorCode[codeKey] ?? 0) + 1;
    } else {
      silentAcceptCount++;
      failures.push({
        id: fc.id,
        category: fc.category,
        inputKind: fc.inputKind,
        rejected: false,
        errorCode: null,
        errorMessage: 'SILENT_ACCEPT',
        uncaughtCrash: false,
      });
    }
  }

  return {
    totalCases: cases.length,
    rejectedCount,
    silentAcceptCount,
    uncaughtCrashCount,
    byCategory,
    byErrorCode,
    failures,
  };
}
