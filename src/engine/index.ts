export {
  allocate,
  ALLOCATION_LABELS,
} from './allocation'
export {
  analyzeRun,
  buildWeeklySeries,
  computeChainAnalytics,
  computeStageAnalytics,
  runBenchmark,
} from './analytics'
export type {
  BenchmarkGrade,
  BenchmarkResult,
  ChainAnalytics,
  CostBuckets,
  PolicyBenchmark,
  RunAnalytics,
  StageAnalytics,
  StageWeekPoint,
  WeeklySeriesPoint,
} from './analytics'
export {
  comparePolicies,
  monteCarloCompare,
  monteCarloCompareAsync,
  runAutoSim,
} from './compare'
export type { MonteCarloAsyncOptions, MonteCarloProgress } from './compare'
export {
  createDemandSeries,
  createRandomWalkDemand,
  createRetailerDemands,
  createSeasonalDemand,
  createSpikeDemand,
  createStepDemand,
  createStochasticDemand,
  DEMAND_CONFIG_KEYS,
  demandFieldsChanged,
  sumDemandAtWeek,
} from './demand'
export { computeMetrics, variance } from './metrics'
export {
  autoOrder,
  baseStockOrder,
  computeAutoOrder,
  movingAverageOrder,
  passThroughOrder,
  POLICY_LABELS,
} from './policies'
export { SCENARIO_PRESETS } from './presets'
export type { ScenarioPreset, ScenarioPresetId } from './presets'
export { createRng, rngFromState, sampleLeadTime } from './rng'
export {
  createSim,
  defaultConfig,
  getView,
  runToEnd,
  step,
} from './sim'
export {
  activeStages,
  isRetailer,
  normalizeStageId,
  retailerId,
  retailerIds,
  stageLabel,
  upstreamOf,
} from './stages'
export { aggregate, meanSeries, percentile } from './stats'
export { getTeachingPrompts } from './teaching'
export { generateInsights } from './insights'
export type { Insight } from './insights'
export type {
  AggregateStats,
  AllocationRule,
  DemandPattern,
  MonteCarloCompareResult,
  PolicyKind,
  PolicyMonteCarlo,
  Role,
  RunSummary,
  SimConfig,
  SimMetrics,
  SimState,
  SimView,
  StageId,
  StageMetrics,
  StageState,
  StageView,
  StepInput,
  TeachingPrompt,
  TransitLot,
  WeekSnapshot,
} from './types'
export { ALLOCATION_RULES, DEMAND_PATTERNS, POLICIES, ROLES } from './types'
export { STOCKOUT_MODELS, VISIBILITY_MODES } from './types'
export type { StockoutModel, VisibilityMode } from './types'
