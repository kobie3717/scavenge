// src/reporter.ts
// Terminal output with chalk colors

import chalk from 'chalk';
import type { ScanResult } from './types.js';

/**
 * Print formatted scan report to terminal
 */
export function printReport(result: ScanResult): void {
  const { metadata, findings, deps, score, stats, cacheHit } = result;

  // Header separator
  console.log('\n' + chalk.cyan('═'.repeat(80)) + '\n');

  // Title with repo info
  const mode = stats.earlyStopped
    ? 'EARLY STOP'
    : stats.lowNovelty
    ? 'LOW NOVELTY'
    : cacheHit
    ? 'CACHE HIT'
    : 'FULL SCAN';

  console.log(
    chalk.bold.white(`🦀 SCAVENGE: ${metadata.owner}/${metadata.repo}`) +
      chalk.gray(` (${metadata.stars}⭐, ${metadata.language})`) +
      chalk.yellow(` [${mode}]`)
  );

  if (metadata.description) {
    console.log(chalk.gray(`"${metadata.description}"`));
  }

  if (metadata.topics && metadata.topics.length > 0) {
    const topicsStr = metadata.topics.slice(0, 5).join(', ');
    console.log(chalk.gray(`Stack: ${topicsStr}`));
  }

  console.log();

  // Findings by classification
  const grabNow = findings.filter((f) => f.classification === 'GRAB_NOW');
  const interesting = findings.filter((f) => f.classification === 'INTERESTING');
  const skipped = findings.filter((f) => f.classification === 'SKIP');

  // GRAB NOW section
  if (grabNow.length > 0) {
    console.log(chalk.green.bold(`🟢 GRAB NOW (${grabNow.length})`));
    for (const f of grabNow) {
      console.log(
        chalk.green(`• ${chalk.bold(f.name)} [${f.tag}]`) +
          chalk.gray(` — ${f.reason}`)
      );
      console.log(
        chalk.gray(`  File: ${f.filePath}`) +
          (f.mapsTo && f.mapsTo !== 'General' ? chalk.gray(` | Maps to: ${f.mapsTo}`) : '')
      );
      if (f.codeSnippet) {
        const snippet = f.codeSnippet.substring(0, 200);
        const lines = snippet.split('\n').slice(0, 5);
        console.log(chalk.dim('  ' + lines.join('\n  ')));
      }
      console.log();
    }
  }

  // INTERESTING section
  if (interesting.length > 0) {
    console.log(chalk.yellow.bold(`🟡 INTERESTING (${interesting.length})`));
    // Only show first 10 to keep output manageable
    const displayCount = Math.min(10, interesting.length);
    for (const f of interesting.slice(0, displayCount)) {
      console.log(
        chalk.yellow(`• ${chalk.bold(f.name)} [${f.tag}]`) +
          chalk.gray(` — ${f.description}`)
      );
      console.log(chalk.gray(`  File: ${f.filePath}`));
    }
    if (interesting.length > displayCount) {
      console.log(chalk.gray(`  ... and ${interesting.length - displayCount} more`));
    }
    console.log();
  }

  // DEPS section
  if (deps.new.length > 0 || deps.alternative.length > 0) {
    console.log(chalk.blue.bold('📦 DEPS WORTH CHECKING'));

    // New dependencies
    for (const d of deps.new.slice(0, 10)) {
      console.log(
        chalk.blue(`• ${chalk.bold(d.name)} (${d.version})`) +
          (d.purpose ? chalk.gray(` — ${d.purpose}`) : '')
      );
    }

    // Alternative dependencies
    for (const d of deps.alternative.slice(0, 5)) {
      console.log(
        chalk.blue(`• ${chalk.bold(d.name)} (${d.version})`) +
          chalk.gray(` — alternative to ${d.replacesOurs}`)
      );
    }

    console.log();
  }

  // SKIP summary (collapsed)
  if (skipped.length > 0) {
    const skippedTags = [...new Set(skipped.map((f) => f.tag))];
    console.log(
      chalk.red(`🔴 SKIPPED: ${skippedTags.join(', ')}`) +
        chalk.gray(` (${skipped.length} findings)`)
    );
    console.log();
  }

  // No findings message
  if (findings.length === 0) {
    console.log(chalk.yellow('⚠️  No findings extracted (low-value repo or early stop)'));
    console.log();
  }

  // Scavenge Score
  const scoreColor =
    score.overall >= 7
      ? chalk.green
      : score.overall >= 5
      ? chalk.yellow
      : chalk.red;

  console.log(
    scoreColor.bold(`⭐ SCAVENGE SCORE: ${score.overall.toFixed(1)}/10`) +
      chalk.gray(
        ` (Relevance ${score.relevance.toFixed(1)} | Quality ${score.quality.toFixed(1)} | Adoptability ${score.adoptability.toFixed(1)})`
      )
  );
  console.log();

  // Stats footer
  const cacheStatus = cacheHit ? chalk.green('HIT') : chalk.yellow('MISS');
  console.log(
    chalk.gray(
      `📊 Pass 1: ${stats.pass1Files} | Pass 2: ${stats.pass2Files} | ` +
        `Total scored: ${stats.totalFilesScored} | Cache: ${cacheStatus}`
    )
  );

  if (stats.feedbackLoaded.keeps > 0 || stats.feedbackLoaded.skips > 0) {
    console.log(
      chalk.gray(
        `📋 Feedback loaded: ${stats.feedbackLoaded.keeps} keeps, ${stats.feedbackLoaded.skips} skips`
      )
    );
  }

  // Footer separator
  console.log('\n' + chalk.cyan('═'.repeat(80)) + '\n');
}
