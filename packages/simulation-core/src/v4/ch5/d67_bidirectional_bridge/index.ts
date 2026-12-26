export {
  DEFAULT_D67_BRIDGE_CONFIG,
  TRAFFIC_PRIORITY_RANK,
  createD67BridgeState,
  createD67Metrics,
  type CrossingDirection,
  type D67BridgeConfig,
  type D67BridgeState,
  type D67BridgeWaveState,
  type D67Event,
  type D67EventKind,
  type D67Metrics,
  type D67TrafficEntry,
  type TrafficPriorityClass,
} from './types.js';

export {
  findAlternateFord,
  getFormationDirection,
  getOrCreateWave,
  inferTrafficPriority,
  isCrossingUsable,
  markCrossingDestroyed,
  registerManagedBridge,
  setFormationTrafficPriority,
  stepBidirectionalBridgeArbiter,
} from './arbiter.js';

export {
  attachD67BridgeHarness,
  createD67RiverCrossingScenario,
  moveFormationAgents,
  stepD67HarnessTick,
  stepUncoordinatedBaselineTick,
  type D67IntegrationOptions,
  type D67LiveHarness,
} from './integration.js';

export {
  D67_DEV_SEEDS,
  D67_SEALED_SEEDS,
  runD67Benchmark,
  runD67SeedMode,
  type D67BenchmarkReport,
  type D67SeedRunResult,
} from './benchmark.js';
