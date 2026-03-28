// src/scorer.ts
// File scoring algorithm - prioritizes high-value files for reading

import type { ScoredFile, NormalizedTag } from './types.js';

export interface ScoringContext {
  focusKeyword?: string;
  feedbackBias: Map<NormalizedTag, number>; // tag → +25 (keep) or -25 (skip)
}

// High priority paths (+100 points)
const HIGH_PRIORITY_PATHS = [
  'hooks/',
  'middleware/',
  'plugins/',
  'utils/',
  'helpers/',
  'lib/',
  'core/',
  '.claude/hooks/',
  '.git/hooks/',
  'scripts/',
];

// High priority filename keywords (+100 points)
const HIGH_PRIORITY_KEYWORDS = [
  'queue',
  'cache',
  'auth',
  'session',
  'store',
  'provider',
  'middleware',
  'hook',
  'plugin',
  'worker',
  'scheduler',
  'rate-limit',
  'anti-ban',
  'agent',
  'subagent',
  'skill',
];

// Medium priority paths (+50 points)
const MEDIUM_PRIORITY_PATHS = [
  'services/',
  'routes/',
  'controllers/',
  'models/',
  'api/',
  'providers/',
  'stores/',
];

// Medium priority filename keywords (+50 points)
const MEDIUM_PRIORITY_KEYWORDS = [
  'config',
  'setup',
  'init',
  'bootstrap',
  'factory',
  'registry',
];

// Special files (+100 points)
const SPECIAL_FILES = [
  'package.json',
  'tsconfig.json',
  'CLAUDE.md',
  '.claude/settings.json',
  'agents.json',
  'agents.yaml',
  'skills.json',
  'skills.yaml',
];

// Entry points in src/ root (+100 points)
const ENTRY_POINTS = [
  'index.ts',
  'index.js',
  'main.ts',
  'main.js',
  'app.ts',
  'server.ts',
];

// Skip patterns (exclude entirely)
const SKIP_PATTERNS = [
  'test',
  '__test',
  '.test.',
  '.spec.',
  'docs/',
  'doc/',
  'assets/',
  'images/',
  'dist/',
  'build/',
  'node_modules/',
  'coverage/',
  '.github/workflows/',
  'examples/',
];

// Skip extensions (exclude entirely)
const SKIP_EXTENSIONS = [
  '.md',
  '.lock',
  '.map',
  '.svg',
  '.png',
  '.jpg',
  '.gif',
  '.ico',
  '.woff',
  '.ttf',
  '.css',
];

/**
 * Score files based on path, keywords, and context
 * Returns sorted array (highest score first)
 */
export function scoreFiles(
  filePaths: string[],
  context: ScoringContext
): ScoredFile[] {
  const scored: ScoredFile[] = [];

  for (const path of filePaths) {
    const reasons: string[] = [];
    let score = 0;

    // SKIP patterns (0 points, never read)
    if (shouldSkip(path)) {
      continue; // Don't even add to list
    }

    // HIGH priority (+100)
    if (HIGH_PRIORITY_PATHS.some((p) => path.includes(p))) {
      score += 100;
      reasons.push('high-priority path');
    }

    const lowerPath = path.toLowerCase();
    if (HIGH_PRIORITY_KEYWORDS.some((kw) => lowerPath.includes(kw))) {
      score += 100;
      reasons.push('high-priority keyword');
    }

    if (SPECIAL_FILES.some((sf) => path.includes(sf))) {
      score += 100;
      reasons.push('config/special file');
    }

    // Entry points (must be in src/ root)
    const filename = path.split('/').pop() || '';
    if (ENTRY_POINTS.includes(filename) && path.includes('src/')) {
      score += 100;
      reasons.push('entry point');
    }

    // MEDIUM priority (+50)
    if (MEDIUM_PRIORITY_PATHS.some((p) => path.includes(p))) {
      score += 50;
      reasons.push('medium-priority path');
    }

    if (MEDIUM_PRIORITY_KEYWORDS.some((kw) => lowerPath.includes(kw))) {
      score += 50;
      reasons.push('medium-priority keyword');
    }

    // FOCUS bonus (+50)
    if (
      context.focusKeyword &&
      lowerPath.includes(context.focusKeyword.toLowerCase())
    ) {
      score += 50;
      reasons.push(`focus: ${context.focusKeyword}`);
    }

    // FEEDBACK bias (+/-25)
    const guessedTag = guessTagFromPath(path);
    if (guessedTag && context.feedbackBias.has(guessedTag)) {
      const bias = context.feedbackBias.get(guessedTag)!;
      score += bias;
      reasons.push(`feedback bias: ${bias > 0 ? '+' : ''}${bias}`);
    }

    // Only include files with score > 0
    if (score > 0) {
      scored.push({ path, score, reasons });
    }
  }

  // Sort descending by score
  return scored.sort((a, b) => b.score - a.score);
}

/**
 * Check if file should be skipped entirely
 */
function shouldSkip(path: string): boolean {
  const lower = path.toLowerCase();

  // Skip patterns
  if (SKIP_PATTERNS.some((p) => lower.includes(p))) {
    return true;
  }

  // Skip extensions (except README, CLAUDE)
  if (SKIP_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    if (lower.includes('readme') || lower.includes('claude')) {
      return false; // Exception for README and CLAUDE files
    }
    return true;
  }

  return false;
}

/**
 * Guess normalized tag from file path
 */
export function guessTagFromPath(path: string): NormalizedTag | null {
  const lower = path.toLowerCase();

  if (lower.includes('auth')) return 'auth';
  if (lower.includes('queue')) return 'queue';
  if (lower.includes('retry')) return 'retry';
  if (lower.includes('cache')) return 'caching';
  if (lower.includes('middleware')) return 'middleware';
  if (lower.includes('webhook')) return 'webhook';
  if (lower.includes('plugin')) return 'plugin';
  if (lower.includes('worker')) return 'worker';
  if (lower.includes('scheduler')) return 'scheduler';
  if (lower.includes('session')) return 'session';
  if (lower.includes('test')) return 'testing';
  if (lower.includes('monitor')) return 'monitoring';
  if (lower.includes('rate') || lower.includes('limit')) return 'rate-limit';
  if (lower.includes('error')) return 'error-handling';
  if (lower.includes('log')) return 'logging';
  if (lower.includes('config')) return 'config';
  if (lower.includes('database') || lower.includes('db')) return 'database';
  if (lower.includes('realtime') || lower.includes('real-time'))
    return 'real-time';
  if (lower.includes('payment')) return 'payments';
  if (lower.includes('api') && lower.includes('client')) return 'api-client';

  return null;
}

/**
 * Detect monorepo structure
 */
export function detectMonorepo(
  filePaths: string[],
  packageJson: any
): { isMonorepo: boolean; workspaces: string[] } {
  const workspaces: string[] = [];
  let isMonorepo = false;

  // Check package.json workspaces field
  if (packageJson?.workspaces) {
    isMonorepo = true;
    if (Array.isArray(packageJson.workspaces)) {
      workspaces.push(...packageJson.workspaces);
    } else if (packageJson.workspaces.packages) {
      workspaces.push(...packageJson.workspaces.packages);
    }
  }

  // Check for monorepo config files
  const monorepoFiles = [
    'lerna.json',
    'pnpm-workspace.yaml',
    'turbo.json',
  ];
  for (const file of monorepoFiles) {
    if (filePaths.includes(file)) {
      isMonorepo = true;
      break;
    }
  }

  // Check for common monorepo directory patterns
  const monorepoPatterns = ['packages/', 'apps/', 'modules/', 'workspaces/'];
  for (const pattern of monorepoPatterns) {
    if (filePaths.some((path) => path.startsWith(pattern))) {
      isMonorepo = true;
      if (!workspaces.includes(pattern + '*')) {
        workspaces.push(pattern + '*');
      }
    }
  }

  return { isMonorepo, workspaces };
}
