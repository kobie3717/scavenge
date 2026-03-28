// src/cli.ts
// Entry point with commander

import { Command } from 'commander';
import * as readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import { writeFileSync } from 'fs';
import { initMemory } from './memory/db.js';
import { scanRepo } from './scanner.js';
import { printReport } from './reporter.js';
import { showMetrics } from './memory/metrics.js';
import { saveFeedback, getRecentFeedback } from './memory/feedback.js';
import { incrementMetric } from './memory/metrics.js';
import { hunt, huntSearch, printHuntSummary } from './hunt.js';
import type { ScanMode, ScanResult } from './types.js';

const program = new Command();

// Initialize memory on first run
initMemory();

program
  .name('scavenge')
  .version('1.0.0')
  .description('Extract patterns from GitHub repos, filtered for your stack');

/**
 * Main scan command
 */
program
  .argument('<repo>', 'GitHub repo (owner/repo or https://github.com/owner/repo)')
  .option('-q, --quick', 'Quick mode: metadata + deps only (~30s)')
  .option('-d, --deep', 'Deep mode: read up to 100 files (vs 50 standard)')
  .option('-f, --focus <keyword>', 'Boost files matching keyword (e.g., hooks, auth)')
  .option('--force', 'Bypass cache, re-scan even if already scanned')
  .option('--json', 'Output JSON instead of formatted text')
  .option(
    '-m, --manifest <path>',
    'Path to manifest.json',
    process.env.SCAVENGE_MANIFEST || './manifest.json'
  )
  .action(async (repoArg: string, options) => {
    try {
      // Parse repo arg (handle URLs or owner/repo format)
      const { owner, repo } = parseRepoArg(repoArg);

      // Determine mode
      const mode: ScanMode = options.quick
        ? 'quick'
        : options.deep
        ? 'deep'
        : 'standard';

      // Scan repo
      const result = await scanRepo(owner, repo, {
        mode,
        focus: options.focus,
        force: options.force,
        manifestPath: options.manifest,
      });

      // Output
      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        printReport(result);

        // Interactive feedback (skip in JSON mode, cache hits, or zero findings)
        if (
          !result.cacheHit &&
          result.findings.length > 0 &&
          !options.json
        ) {
          await collectFeedback(result);
        }
      }
    } catch (error: any) {
      console.error('Error:', error.message);
      process.exit(1);
    }
  });

/**
 * Metrics command
 */
program
  .command('metrics')
  .description('Show cumulative scavenge statistics')
  .action(() => {
    showMetrics();
  });

/**
 * Feedback command
 */
program
  .command('feedback')
  .description('Review past keep/skip decisions')
  .option('-n, --limit <number>', 'Number of recent decisions to show', '20')
  .action((options) => {
    const limit = parseInt(options.limit, 10);
    const recent = getRecentFeedback(limit);

    if (recent.length === 0) {
      console.log('\nNo feedback decisions yet.\n');
      return;
    }

    console.log(`\n📋 Recent Feedback (last ${recent.length}):\n`);
    for (const fb of recent) {
      const emoji = fb.decision === 'keep' ? '✅' : '❌';
      console.log(
        `${emoji} [${fb.normalizedTag}] ${fb.owner}/${fb.repo} — ${fb.decision.toUpperCase()}`
      );
      if (fb.reason) {
        console.log(`   Reason: ${fb.reason}`);
      }
      console.log(`   Date: ${fb.createdAt}`);
      console.log();
    }
  });

/**
 * Hunt command - scan multiple repos from a treasure map
 */
program
  .command('hunt')
  .description('Scan multiple repos from hunt-list.txt or GitHub search')
  .option('-l, --list <path>', 'Path to hunt list file', './hunt-list.txt')
  .option('-t, --tiers <tiers>', 'Tiers to scan (e.g., "1,2" for tier 1+2 only)')
  .option('-c, --category <category>', 'Filter by category (competitor, claude, baileys, etc)')
  .option('--limit <n>', 'Max repos to scan', (val) => parseInt(val, 10))
  .option('-d, --deep', 'Deep mode per repo')
  .option('-q, --quick', 'Quick mode per repo')
  .option('--force', 'Bypass cache for all repos')
  .option('--delay <ms>', 'Delay between scans in milliseconds', (val) => parseInt(val, 10), 5000)
  .option('-m, --manifest <path>', 'Path to manifest.json', process.env.SCAVENGE_MANIFEST || './manifest.json')
  .option('-s, --search <query>', 'Search GitHub repos instead of using hunt list')
  .option('--min-stars <n>', 'Minimum stars for search results', (val) => parseInt(val, 10), 100)
  .option('--language <lang>', 'Filter search by language')
  .action(async (options) => {
    try {
      // Determine mode
      const mode: ScanMode = options.quick ? 'quick' : options.deep ? 'deep' : 'standard';

      // Search mode vs list mode
      if (options.search) {
        // GitHub search mode
        const result = await huntSearch({
          query: options.search,
          minStars: options.minStars,
          limit: options.limit,
          language: options.language,
          mode,
          force: options.force,
          manifestPath: options.manifest,
          delayMs: options.delay,
        });

        printHuntSummary(result);
      } else {
        // Hunt list mode
        const result = await hunt({
          listFile: options.list,
          tiers: options.tiers ? options.tiers.split(',').map((t: string) => parseInt(t.trim(), 10)) : undefined,
          categories: options.category ? options.category.split(',').map((c: string) => c.trim()) : undefined,
          limit: options.limit,
          mode,
          force: options.force,
          manifestPath: options.manifest,
          delayMs: options.delay,
        });

        printHuntSummary(result);
      }
    } catch (error: any) {
      console.error('Error:', error.message);
      process.exit(1);
    }
  });

/**
 * Init command - create manifest template
 */
program
  .command('init')
  .description('Create manifest template (manifest.json)')
  .action(() => {
    const template = {
      version: '1.0',
      lastUpdated: new Date().toISOString(),
      stack: [
        'Node.js',
        'TypeScript',
        'Express',
        'PostgreSQL',
        'Redis',
      ],
      projects: {
        'Project A': 'Main backend API',
        'Project B': 'Mobile app',
      },
      interests: [
        'authentication',
        'caching',
        'queue systems',
        'rate limiting',
        'monitoring',
      ],
      have: [
        'JWT authentication with Passport',
        'Redis caching layer',
        'Express middleware chain',
      ],
      gaps: [
        'Background job queue',
        'Circuit breaker pattern',
        'Distributed tracing',
      ],
    };

    writeFileSync('manifest.json', JSON.stringify(template, null, 2));
    console.log('\n✅ Created manifest.json template in current directory\n');
    console.log('Edit manifest.json to match your stack, projects, and interests.\n');
  });

program.parse();

/**
 * Parse repo argument (handle URLs or owner/repo format)
 */
function parseRepoArg(arg: string): { owner: string; repo: string } {
  // Handle GitHub URLs: https://github.com/owner/repo
  const urlMatch = arg.match(/github\.com\/([^\/]+)\/([^\/\?#]+)/);
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2].replace(/\.git$/, '') };
  }

  // Handle owner/repo format
  const parts = arg.split('/');
  if (parts.length === 2) {
    return { owner: parts[0], repo: parts[1] };
  }

  throw new Error(
    'Invalid repo format. Use "owner/repo" or "https://github.com/owner/repo"'
  );
}

/**
 * Interactive feedback collection
 */
async function collectFeedback(result: ScanResult): Promise<void> {
  // Only collect feedback for GRAB_NOW and INTERESTING findings
  const feedbackCandidates = result.findings.filter(
    (f) => f.classification === 'GRAB_NOW' || f.classification === 'INTERESTING'
  );

  if (feedbackCandidates.length === 0) {
    return;
  }

  const rl = readline.createInterface({ input, output });

  console.log('\n📋 Quick feedback: Did you find any of these findings useful?\n');
  console.log('   k = keep (helpful)');
  console.log('   s = skip (not useful)');
  console.log('   [Enter] = skip feedback\n');

  try {
    const answer = await rl.question('Your choice (k/s/Enter): ');

    if (answer.toLowerCase() === 'k' || answer.toLowerCase() === 's') {
      const decision = answer.toLowerCase() === 'k' ? 'keep' : 'skip';

      // Mark all GRAB_NOW findings with this decision
      const targetFindings =
        decision === 'keep'
          ? result.findings.filter((f) => f.classification === 'GRAB_NOW')
          : result.findings.filter((f) => f.classification === 'SKIP');

      if (targetFindings.length === 0) {
        console.log('\nNo matching findings for bulk feedback.\n');
        rl.close();
        return;
      }

      const reasonAnswer = await rl.question(`Reason (optional): `);

      // Save feedback for each finding
      for (const finding of targetFindings) {
        if (finding.id) {
          saveFeedback(
            finding.id,
            result.metadata.owner,
            result.metadata.repo,
            decision,
            reasonAnswer || undefined,
            finding.tag
          );
        }
      }

      // Update metrics
      if (decision === 'keep') {
        incrementMetric('findingsAccepted', targetFindings.length);
      } else {
        incrementMetric('findingsRejected', targetFindings.length);
      }

      console.log(`\n✅ Feedback saved for ${targetFindings.length} findings.\n`);
    } else {
      console.log('\nSkipped feedback.\n');
    }
  } catch (error: any) {
    // Handle Ctrl+C gracefully
    if (error.message === 'Aborted' || error.code === 'ERR_USE_AFTER_CLOSE') {
      console.log('\n\nFeedback cancelled.\n');
    } else {
      throw error;
    }
  } finally {
    rl.close();
  }
}

// Handle Ctrl+C gracefully
process.on('SIGINT', () => {
  console.log('\n\nExiting...\n');
  process.exit(0);
});
