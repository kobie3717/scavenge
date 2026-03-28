// src/hunt.ts
// Hunt mode orchestrator - scavenge multiple repos from a treasure map

import ora from 'ora';
import chalk from 'chalk';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { scanRepo } from './scanner.js';
import { searchRepos } from './github.js';
import type { ScanMode, Finding, ScanResult } from './types.js';

export interface HuntOptions {
  listFile: string;      // path to hunt-list.txt
  tiers?: number[];      // which tiers to run (default: [1,2,3,4])
  categories?: string[]; // filter by category (competitor, claude, baileys, etc)
  limit?: number;        // max repos to scan (default: all matching)
  mode: ScanMode;        // quick/standard/deep per repo
  force?: boolean;       // bypass cache
  manifestPath?: string;
  delayMs?: number;      // delay between scans (GitHub rate limit, default 5000)
}

export interface HuntListEntry {
  owner: string;
  repo: string;
  stars: number;
  category: string;
  why: string;
  tier: number;
}

export interface HuntResult {
  reposScanned: number;
  reposCached: number;
  reposErrored: number;
  totalFindings: number;
  grabNow: Finding[];      // all GRAB_NOW across all repos
  interesting: Finding[];  // all INTERESTING across all repos
  topRepos: Array<{ owner: string; repo: string; score: number; findings: number }>;
  duration: number;        // total ms
  errors: Array<{ owner: string; repo: string; error: string }>;
}

export interface SearchHuntOptions {
  query: string;
  minStars?: number;
  limit?: number;
  language?: string;
  mode: ScanMode;
  force?: boolean;
  manifestPath?: string;
  delayMs?: number;
}

/**
 * Parse hunt-list.txt file format
 * Format: owner/repo | stars | category | why
 * Tier is extracted from comment headers (# TIER N: ...)
 */
export function parseHuntList(content: string): HuntListEntry[] {
  const lines = content.split('\n');
  const entries: HuntListEntry[] = [];
  let currentTier = 1;

  for (const line of lines) {
    const trimmed = line.trim();

    // Skip empty lines
    if (!trimmed) continue;

    // Detect tier from comment headers (# TIER N: ...)
    if (trimmed.startsWith('#')) {
      const tierMatch = trimmed.match(/TIER\s+(\d+)/i);
      if (tierMatch) {
        currentTier = parseInt(tierMatch[1], 10);
      }
      continue;
    }

    // Parse data line: owner/repo | stars | category | why
    const parts = trimmed.split('|').map(p => p.trim());
    if (parts.length < 4) continue;

    const [repoFull, starsStr, category, why] = parts;
    const [owner, repo] = repoFull.split('/');
    const stars = parseInt(starsStr, 10);

    if (owner && repo && !isNaN(stars)) {
      entries.push({
        owner,
        repo,
        stars,
        category,
        why,
        tier: currentTier,
      });
    }
  }

  return entries;
}

/**
 * Main hunt orchestrator
 */
export async function hunt(options: HuntOptions): Promise<HuntResult> {
  const startTime = Date.now();

  // Step 1: Load and parse hunt list
  const listSpinner = ora(`Loading hunt list from ${options.listFile}...`).start();
  let content: string;
  try {
    content = readFileSync(options.listFile, 'utf-8');
  } catch (error: any) {
    listSpinner.fail(`Failed to read hunt list: ${error.message}`);
    throw error;
  }

  let entries = parseHuntList(content);
  listSpinner.succeed(`Loaded ${entries.length} repos from hunt list`);

  // Step 2: Filter by tiers
  if (options.tiers && options.tiers.length > 0) {
    entries = entries.filter(e => options.tiers!.includes(e.tier));
    console.log(chalk.gray(`Filtered to tier(s) ${options.tiers.join(', ')}: ${entries.length} repos`));
  }

  // Step 3: Filter by categories
  if (options.categories && options.categories.length > 0) {
    entries = entries.filter(e => options.categories!.includes(e.category));
    console.log(chalk.gray(`Filtered to category(ies) ${options.categories.join(', ')}: ${entries.length} repos`));
  }

  // Step 4: Apply limit
  if (options.limit && options.limit > 0) {
    entries = entries.slice(0, options.limit);
    console.log(chalk.gray(`Limited to ${options.limit} repos`));
  }

  // Step 5: Scan each repo
  const results: Array<{ entry: HuntListEntry; result?: ScanResult; error?: string }> = [];
  const delayMs = options.delayMs ?? 5000;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const progress = chalk.cyan(`[${i + 1}/${entries.length}]`);
    const repoInfo = chalk.white(`${entry.owner}/${entry.repo}`) +
                     chalk.gray(` (${(entry.stars / 1000).toFixed(1)}k⭐, ${entry.category})`);

    console.log(`\n${progress} Scanning ${repoInfo}...`);

    try {
      const result = await scanRepo(entry.owner, entry.repo, {
        mode: options.mode,
        force: options.force || false,
        manifestPath: options.manifestPath,
      });

      results.push({ entry, result });

      // Show quick summary
      const grabNowCount = result.findings.filter(f => f.classification === 'GRAB_NOW').length;
      const interestingCount = result.findings.filter(f => f.classification === 'INTERESTING').length;
      const status = result.cacheHit ? chalk.green('CACHED') : chalk.yellow('SCANNED');
      console.log(
        chalk.gray(`  ${status} | Score: ${result.score.overall.toFixed(1)}/10 | `) +
        chalk.green(`${grabNowCount} GRAB NOW`) + chalk.gray(', ') +
        chalk.yellow(`${interestingCount} INTERESTING`)
      );
    } catch (error: any) {
      // Handle GitHub rate limit with pause
      if (error.message.includes('rate limit')) {
        console.log(chalk.red(`  ⏸️  Rate limit hit. Pausing 60s...`));
        await sleep(60000);
        // Retry this repo
        i--;
        continue;
      }

      console.log(chalk.red(`  ❌ Error: ${error.message}`));
      results.push({ entry, error: error.message });
    }

    // Delay between scans (except for last one)
    if (i < entries.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  // Step 6: Aggregate findings
  const huntResult = aggregateResults(results);
  huntResult.duration = Date.now() - startTime;

  // Step 7: Save hunt session
  saveHuntSession(huntResult, results, options);

  return huntResult;
}

/**
 * Search GitHub and hunt matching repos
 */
export async function huntSearch(options: SearchHuntOptions): Promise<HuntResult> {
  const startTime = Date.now();

  // Step 1: Search GitHub
  const searchSpinner = ora(`Searching GitHub for "${options.query}"...`).start();
  let repos: Array<{ owner: string; repo: string; stars: number; description: string; language: string }>;

  try {
    repos = await searchRepos(options.query, {
      minStars: options.minStars ?? 100,
      limit: options.limit ?? 10,
      language: options.language,
    });
    searchSpinner.succeed(`Found ${repos.length} repos matching "${options.query}"`);
  } catch (error: any) {
    searchSpinner.fail(`Search failed: ${error.message}`);
    throw error;
  }

  // Step 2: Convert to hunt list entries
  const entries: HuntListEntry[] = repos.map(r => ({
    owner: r.owner,
    repo: r.repo,
    stars: r.stars,
    category: 'search',
    why: r.description || 'No description',
    tier: 1,
  }));

  // Step 3: Scan each repo
  const results: Array<{ entry: HuntListEntry; result?: ScanResult; error?: string }> = [];
  const delayMs = options.delayMs ?? 5000;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const progress = chalk.cyan(`[${i + 1}/${entries.length}]`);
    const repoInfo = chalk.white(`${entry.owner}/${entry.repo}`) +
                     chalk.gray(` (${(entry.stars / 1000).toFixed(1)}k⭐)`);

    console.log(`\n${progress} Scanning ${repoInfo}...`);

    try {
      const result = await scanRepo(entry.owner, entry.repo, {
        mode: options.mode,
        force: options.force || false,
        manifestPath: options.manifestPath,
      });

      results.push({ entry, result });

      // Show quick summary
      const grabNowCount = result.findings.filter(f => f.classification === 'GRAB_NOW').length;
      const interestingCount = result.findings.filter(f => f.classification === 'INTERESTING').length;
      const status = result.cacheHit ? chalk.green('CACHED') : chalk.yellow('SCANNED');
      console.log(
        chalk.gray(`  ${status} | Score: ${result.score.overall.toFixed(1)}/10 | `) +
        chalk.green(`${grabNowCount} GRAB NOW`) + chalk.gray(', ') +
        chalk.yellow(`${interestingCount} INTERESTING`)
      );
    } catch (error: any) {
      // Handle GitHub rate limit with pause
      if (error.message.includes('rate limit')) {
        console.log(chalk.red(`  ⏸️  Rate limit hit. Pausing 60s...`));
        await sleep(60000);
        // Retry this repo
        i--;
        continue;
      }

      console.log(chalk.red(`  ❌ Error: ${error.message}`));
      results.push({ entry, error: error.message });
    }

    // Delay between scans (except for last one)
    if (i < entries.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  // Step 4: Aggregate findings
  const huntResult = aggregateResults(results);
  huntResult.duration = Date.now() - startTime;

  // Step 5: Save hunt session
  saveHuntSession(huntResult, results, { ...options, listFile: 'search' });

  return huntResult;
}

/**
 * Aggregate results from all scanned repos
 */
function aggregateResults(
  results: Array<{ entry: HuntListEntry; result?: ScanResult; error?: string }>
): HuntResult {
  const allFindings: Finding[] = [];
  const repoScores: Array<{ owner: string; repo: string; score: number; findings: number }> = [];
  const errors: Array<{ owner: string; repo: string; error: string }> = [];

  let reposScanned = 0;
  let reposCached = 0;
  let reposErrored = 0;

  for (const { entry, result, error } of results) {
    if (error) {
      reposErrored++;
      errors.push({ owner: entry.owner, repo: entry.repo, error });
      continue;
    }

    if (result) {
      reposScanned++;
      if (result.cacheHit) reposCached++;

      // Collect findings (add owner/repo to each finding for context)
      const findingsWithContext = result.findings.map(f => ({
        ...f,
        // Add metadata for deduplication
        _repo: `${entry.owner}/${entry.repo}`,
      }));
      allFindings.push(...(findingsWithContext as any));

      // Track repo scores
      repoScores.push({
        owner: entry.owner,
        repo: entry.repo,
        score: result.score.overall,
        findings: result.findings.length,
      });
    }
  }

  // Deduplicate similar findings (same tag + similar name)
  const dedupedFindings = deduplicateFindings(allFindings);

  // Split by classification
  const grabNow = dedupedFindings.filter(f => f.classification === 'GRAB_NOW');
  const interesting = dedupedFindings.filter(f => f.classification === 'INTERESTING');

  // Sort repos by score (desc)
  const topRepos = repoScores.sort((a, b) => b.score - a.score);

  return {
    reposScanned,
    reposCached,
    reposErrored,
    totalFindings: dedupedFindings.length,
    grabNow,
    interesting,
    topRepos,
    duration: 0, // Set by caller
    errors,
  };
}

/**
 * Deduplicate findings by tag + name similarity
 */
function deduplicateFindings(findings: Finding[]): Finding[] {
  const seen = new Map<string, Finding>();

  for (const finding of findings) {
    // Create a key from tag + first 3 words of name
    const nameKey = finding.name.split(' ').slice(0, 3).join(' ').toLowerCase();
    const key = `${finding.tag}:${nameKey}`;

    if (!seen.has(key)) {
      seen.set(key, finding);
    } else {
      // Keep the one with higher classification priority
      const existing = seen.get(key)!;
      const priority = (f: Finding) =>
        f.classification === 'GRAB_NOW' ? 3 :
        f.classification === 'INTERESTING' ? 2 : 1;

      if (priority(finding) > priority(existing)) {
        seen.set(key, finding);
      }
    }
  }

  return Array.from(seen.values());
}

/**
 * Print hunt summary to console
 */
export function printHuntSummary(result: HuntResult): void {
  const durationMin = Math.floor(result.duration / 60000);
  const durationSec = Math.floor((result.duration % 60000) / 1000);

  console.log('\n' + chalk.cyan('═'.repeat(80)));
  console.log(chalk.bold.white('🗺️  TREASURE HUNT COMPLETE'));
  console.log(chalk.cyan('═'.repeat(80)) + '\n');

  // Stats
  console.log(chalk.bold('📊 Stats:'));
  console.log(
    `   ${result.reposScanned} repos scanned | ` +
    `${result.reposCached} cached | ` +
    `${result.reposErrored} error${result.reposErrored !== 1 ? 's' : ''} | ` +
    `${durationMin}m${durationSec}s duration`
  );
  console.log();

  // Findings summary
  console.log(chalk.bold('🎯 Findings:'));
  console.log(
    `   ${result.totalFindings} total | ` +
    chalk.green(`${result.grabNow.length} GRAB NOW`) + ' | ' +
    chalk.yellow(`${result.interesting.length} INTERESTING`)
  );
  console.log();

  // Top repos
  if (result.topRepos.length > 0) {
    console.log(chalk.bold('🏆 TOP REPOS (by scavenge score):'));
    const topN = Math.min(10, result.topRepos.length);
    for (let i = 0; i < topN; i++) {
      const repo = result.topRepos[i];
      const scoreColor =
        repo.score >= 7 ? chalk.green :
        repo.score >= 5 ? chalk.yellow : chalk.red;
      console.log(
        `   ${i + 1}. ${chalk.white(repo.owner + '/' + repo.repo)} — ` +
        scoreColor(`${repo.score.toFixed(1)}/10`) + chalk.gray(` — ${repo.findings} findings`)
      );
    }
    console.log();
  }

  // Best GRAB NOW findings
  if (result.grabNow.length > 0) {
    console.log(chalk.bold.green('🟢 BEST GRAB NOW FINDINGS (top 10):'));
    const topFindings = result.grabNow.slice(0, 10);
    for (let i = 0; i < topFindings.length; i++) {
      const f = topFindings[i];
      const repo = (f as any)._repo || 'unknown';
      console.log(
        `   ${i + 1}. ${chalk.green(`[${f.tag}]`)} ${chalk.bold(f.name)} from ${chalk.cyan(repo)} — ${chalk.gray(f.reason)}`
      );
    }
    console.log();
  }

  // Errors
  if (result.errors.length > 0) {
    console.log(chalk.bold.red('❌ ERRORS:'));
    for (const err of result.errors) {
      console.log(`   ${err.owner}/${err.repo}: ${err.error}`);
    }
    console.log();
  }

  // Hunt session file
  const huntDir = join(homedir(), '.scavenge', 'hunts');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 16);
  const huntFile = join(huntDir, `${timestamp}.json`);
  console.log(chalk.gray(`💾 Full results: ${huntFile}`));
  console.log('\n' + chalk.cyan('═'.repeat(80)) + '\n');
}

/**
 * Save hunt session to ~/.scavenge/hunts/
 */
function saveHuntSession(
  result: HuntResult,
  results: Array<{ entry: HuntListEntry; result?: ScanResult; error?: string }>,
  options: Partial<HuntOptions & SearchHuntOptions>
): void {
  const huntDir = join(homedir(), '.scavenge', 'hunts');

  // Create directory if needed
  if (!existsSync(huntDir)) {
    mkdirSync(huntDir, { recursive: true });
  }

  // Generate filename with timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 16);
  const huntFile = join(huntDir, `${timestamp}.json`);

  // Prepare session data
  const session = {
    timestamp: new Date().toISOString(),
    options: {
      listFile: options.listFile,
      tiers: options.tiers,
      categories: options.categories,
      limit: options.limit,
      mode: options.mode,
      force: options.force,
    },
    summary: {
      reposScanned: result.reposScanned,
      reposCached: result.reposCached,
      reposErrored: result.reposErrored,
      totalFindings: result.totalFindings,
      grabNowCount: result.grabNow.length,
      interestingCount: result.interesting.length,
      durationMs: result.duration,
    },
    topRepos: result.topRepos,
    grabNowFindings: result.grabNow.map(f => ({
      name: f.name,
      tag: f.tag,
      repo: (f as any)._repo,
      reason: f.reason,
      filePath: f.filePath,
    })),
    interestingFindings: result.interesting.slice(0, 50).map(f => ({
      name: f.name,
      tag: f.tag,
      repo: (f as any)._repo,
      description: f.description,
      filePath: f.filePath,
    })),
    errors: result.errors,
    detailedResults: results.map(r => ({
      repo: `${r.entry.owner}/${r.entry.repo}`,
      tier: r.entry.tier,
      category: r.entry.category,
      stars: r.entry.stars,
      score: r.result?.score.overall,
      findings: r.result?.findings.length,
      cacheHit: r.result?.cacheHit,
      error: r.error,
    })),
  };

  writeFileSync(huntFile, JSON.stringify(session, null, 2));
}

/**
 * Sleep helper
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
