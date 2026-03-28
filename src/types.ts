// src/types.ts
// Shared TypeScript types for Scavenge CLI

export interface Manifest {
  version: string;
  lastUpdated: string;
  stack: string[];
  projects: Record<string, string>;  // name → description
  interests: string[];
  have: string[];  // existing capabilities
  gaps: string[];  // missing capabilities
}

export interface RepoMetadata {
  owner: string;
  repo: string;
  description: string;
  stars: number;
  language: string;
  topics: string[];
  createdAt: string;
  updatedAt: string;
  defaultBranch: string;
  sha: string;  // 12-char short SHA
}

export interface ScoredFile {
  path: string;
  score: number;
  reasons: string[];  // why it scored high
}

export interface Finding {
  id?: number;
  scavengeId?: number;
  name: string;
  tag: NormalizedTag;
  type: FindingType;
  filePath: string;
  description: string;
  codeSnippet?: string;
  classification: Classification;
  reason: string;  // why it matters
  mapsTo: string;  // project or gap
  createdAt?: string;
}

export type NormalizedTag =
  | 'auth' | 'queue' | 'retry' | 'caching' | 'middleware' | 'api-client'
  | 'rate-limit' | 'testing' | 'monitoring' | 'plugin' | 'webhook' | 'session'
  | 'worker' | 'scheduler' | 'error-handling' | 'logging' | 'config'
  | 'database' | 'real-time' | 'payments';

export type FindingType =
  | 'pattern' | 'idea' | 'dependency' | 'architecture' | 'utility';

export type Classification = 'GRAB_NOW' | 'INTERESTING' | 'SKIP';

export type ScanMode = 'quick' | 'standard' | 'deep';

export interface ScanOptions {
  mode: ScanMode;
  focus?: string;
  force: boolean;
}

export interface ScanResult {
  metadata: RepoMetadata;
  findings: Finding[];
  deps: DependencyDiff;
  score: ScavengeScore;
  stats: ScanStats;
  cacheHit: boolean;
}

export interface ScavengeScore {
  overall: number;  // 1-10
  relevance: number;  // 1-10
  quality: number;  // 1-10
  adoptability: number;  // 1-10
}

export interface ScanStats {
  pass1Files: number;
  pass2Files: number;
  totalFilesScored: number;
  earlyStopped: boolean;
  lowNovelty: boolean;
  feedbackLoaded: { keeps: number; skips: number };
}

export interface DependencyDiff {
  shared: Array<{ name: string; ourVersion: string; theirVersion: string }>;
  new: Array<{ name: string; version: string; purpose?: string }>;
  alternative: Array<{ name: string; replacesOurs: string; version: string }>;
}

export interface FeedbackDecision {
  findingId: number;
  decision: 'keep' | 'skip';
  reason?: string;
}

export interface CumulativeMetrics {
  totalScavenges: number;
  cacheHits: number;
  findingsExtracted: number;
  findingsAccepted: number;
  findingsRejected: number;
  earlyStops: number;
  lowNoveltySkips: number;
  lastUpdated: string;
}
