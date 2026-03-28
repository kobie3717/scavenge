// src/memory/index.ts
// Re-export all memory functions

export { getDb, initMemory } from './db.js';
export { checkCache, saveCache } from './cache.js';
export type { CacheEntry } from './cache.js';
export { saveFindings, searchFindings, checkNovelty, getFindingsForScavenge } from './findings.js';
export { saveFeedback, getFeedbackBias, getRecentFeedback } from './feedback.js';
export type { FeedbackEntry } from './feedback.js';
export { getMetrics, incrementMetric, showMetrics } from './metrics.js';
export { markStale, runDecay, purgeStale, getStaleCount } from './decay.js';
