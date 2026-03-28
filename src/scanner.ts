// src/scanner.ts
// Multi-pass orchestrator - the main scan workflow

import ora from 'ora';
import {
  getRepoMetadata,
  getFileTree,
  getFileContent,
  getPackageJson,
  getReadme,
} from './github.js';
import { loadManifest } from './manifest.js';
import { scoreFiles, detectMonorepo } from './scorer.js';
import { analyzeFile } from './analyzer.js';
import { diffDependencies } from './deps.js';
import { checkCache, saveCache } from './memory/cache.js';
import { saveFindings, checkNovelty, getFindingsForScavenge } from './memory/findings.js';
import { getFeedbackBias } from './memory/feedback.js';
import { incrementMetric } from './memory/metrics.js';
import type {
  ScanOptions,
  ScanResult,
  Finding,
  ScavengeScore,
  DependencyDiff,
} from './types.js';

/**
 * Main scan workflow
 * Multi-pass: Recon → Pass 1 (signal files) → Novelty check → Pass 2 (deep scan)
 */
export async function scanRepo(
  owner: string,
  repo: string,
  options: ScanOptions & { manifestPath?: string }
): Promise<ScanResult> {
  // Step 1: Recon phase (parallel)
  const reconSpinner = ora('Fetching repository metadata...').start();

  const [metadata, readme, packageJson] = await Promise.all([
    getRepoMetadata(owner, repo),
    getReadme(owner, repo),
    getPackageJson(owner, repo),
  ]);

  reconSpinner.succeed(
    `Repository: ${metadata.owner}/${metadata.repo} (${metadata.stars}⭐, ${metadata.language})`
  );

  // Step 2: Cache check (unless --force)
  if (!options.force) {
    const cached = checkCache(owner, repo, metadata.sha);
    if (cached) {
      console.log(
        `⚡ Cache hit: Already scanned at commit ${metadata.sha.substring(0, 8)} (${cached.mode} mode, score ${cached.score.toFixed(1)}/10)`
      );
      incrementMetric('totalScavenges');
      incrementMetric('cacheHits');

      // Return cached findings
      const findings = getFindingsForScavenge(cached.id);
      return {
        metadata,
        findings,
        deps: { shared: [], new: [], alternative: [] },
        score: {
          overall: cached.score,
          relevance: 0,
          quality: 0,
          adoptability: 0,
        },
        stats: {
          pass1Files: 0,
          pass2Files: 0,
          totalFilesScored: 0,
          earlyStopped: false,
          lowNovelty: false,
          feedbackLoaded: { keeps: 0, skips: 0 },
        },
        cacheHit: true,
      };
    }
  }

  // Step 3: Fetch file tree
  const treeSpinner = ora('Fetching file tree...').start();
  const fileTree = await getFileTree(owner, repo, metadata.defaultBranch);
  treeSpinner.succeed(`File tree: ${fileTree.length} files`);

  // Step 4: Detect monorepo
  const { isMonorepo, workspaces } = detectMonorepo(fileTree, packageJson);
  if (isMonorepo) {
    console.log(`📦 Monorepo detected: ${workspaces.join(', ')}`);
  }

  // Step 5: Load manifest + feedback bias
  const manifest = loadManifest(options.manifestPath);
  const feedbackBias = getFeedbackBias();
  const feedbackStats = { keeps: 0, skips: 0 };
  for (const [_, bias] of feedbackBias.entries()) {
    if (bias > 0) feedbackStats.keeps++;
    if (bias < 0) feedbackStats.skips++;
  }

  // Step 6: Score files
  const scoringSpinner = ora('Scoring files...').start();
  const scoredFiles = scoreFiles(fileTree, {
    focusKeyword: options.focus,
    feedbackBias,
  });
  scoringSpinner.succeed(`Scored ${scoredFiles.length} files (skipped ${fileTree.length - scoredFiles.length})`);

  // Quick mode: deps only, no file reading
  if (options.mode === 'quick') {
    const deps = diffDependencies(packageJson, manifest);
    incrementMetric('totalScavenges');

    return {
      metadata,
      findings: [],
      deps,
      score: { overall: 5, relevance: 5, quality: 5, adoptability: 5 },
      stats: {
        pass1Files: 0,
        pass2Files: 0,
        totalFilesScored: scoredFiles.length,
        earlyStopped: false,
        lowNovelty: false,
        feedbackLoaded: feedbackStats,
      },
      cacheHit: false,
    };
  }

  // Step 7: Pass 1 - Read top 15 signal files
  const pass1Limit = 15;
  const pass1Files = scoredFiles.slice(0, pass1Limit);

  const pass1Spinner = ora(`Pass 1: Reading ${pass1Files.length} signal files...`).start();
  const pass1Findings: Finding[] = [];

  for (const file of pass1Files) {
    const content = await getFileContent(owner, repo, file.path, metadata.defaultBranch);
    if (content) {
      const findings = analyzeFile(file.path, content, manifest);
      pass1Findings.push(...findings);
    }
  }

  pass1Spinner.succeed(`Pass 1: Found ${pass1Findings.length} findings`);

  // Step 8: Early stop check (zero GRAB_NOW or INTERESTING findings)
  const interestingCount = pass1Findings.filter(
    (f) => f.classification === 'GRAB_NOW' || f.classification === 'INTERESTING'
  ).length;

  if (interestingCount === 0) {
    console.log('⚠️  Early stop: Low-value repo (zero interesting findings in Pass 1)');
    incrementMetric('totalScavenges');
    incrementMetric('earlyStops');

    const deps = diffDependencies(packageJson, manifest);

    return {
      metadata,
      findings: [],
      deps,
      score: { overall: 2, relevance: 2, quality: 2, adoptability: 2 },
      stats: {
        pass1Files: pass1Files.length,
        pass2Files: 0,
        totalFilesScored: scoredFiles.length,
        earlyStopped: true,
        lowNovelty: false,
        feedbackLoaded: feedbackStats,
      },
      cacheHit: false,
    };
  }

  // Step 9: Novelty check (filter out duplicates)
  const novelFindings = pass1Findings.filter((f) => {
    // Extract key phrase from name (first 3 words)
    const keyPhrase = f.name.split(' ').slice(0, 3).join(' ');
    return checkNovelty(f.tag, keyPhrase);
  });

  const noveltyRatio = pass1Findings.length > 0 ? novelFindings.length / pass1Findings.length : 0;

  if (noveltyRatio < 0.5 && pass1Findings.length >= 5) {
    console.log(
      `⚠️  Low novelty: ${Math.round((1 - noveltyRatio) * 100)}% of findings are duplicates (skipping Pass 2)`
    );
    incrementMetric('totalScavenges');
    incrementMetric('lowNoveltySkips');

    const deps = diffDependencies(packageJson, manifest);
    const score = computeScavengeScore(novelFindings, deps, manifest);

    return {
      metadata,
      findings: novelFindings,
      deps,
      score,
      stats: {
        pass1Files: pass1Files.length,
        pass2Files: 0,
        totalFilesScored: scoredFiles.length,
        earlyStopped: false,
        lowNovelty: true,
        feedbackLoaded: feedbackStats,
      },
      cacheHit: false,
    };
  }

  // Step 10: Pass 2 - Deep scan (standard = 50, deep = 100)
  const pass2Limit = options.mode === 'deep' ? 100 : 50;
  const pass2Files = scoredFiles.slice(pass1Limit, pass1Limit + pass2Limit);

  // Only read files from directories that yielded Pass 1 findings
  const pass1Dirs = new Set(
    pass1Findings.map((f) => {
      const parts = f.filePath.split('/');
      return parts.length > 1 ? parts[0] : '';
    })
  );

  const pass2FilesFiltered = pass2Files.filter((f) => {
    const dir = f.path.split('/')[0];
    return pass1Dirs.has(dir) || pass1Dirs.size === 0; // If no dirs found, read all
  });

  const pass2Spinner = ora(`Pass 2: Reading ${pass2FilesFiltered.length} additional files...`).start();
  const pass2Findings: Finding[] = [];

  for (const file of pass2FilesFiltered) {
    const content = await getFileContent(owner, repo, file.path, metadata.defaultBranch);
    if (content) {
      const findings = analyzeFile(file.path, content, manifest);
      pass2Findings.push(...findings);
    }
  }

  pass2Spinner.succeed(`Pass 2: Found ${pass2Findings.length} findings`);

  // Step 11: Combine + filter for novelty
  const allFindings = [...novelFindings, ...pass2Findings].filter((f) => {
    const keyPhrase = f.name.split(' ').slice(0, 3).join(' ');
    return checkNovelty(f.tag, keyPhrase);
  });

  // Step 12: Dependency diff
  const deps = diffDependencies(packageJson, manifest);

  // Step 13: Compute scavenge score
  const score = computeScavengeScore(allFindings, deps, manifest);

  // Step 14: Save to memory
  const scavengeId = saveCache(
    owner,
    repo,
    metadata.sha,
    options.mode,
    allFindings.length,
    score.overall
  );

  saveFindings(scavengeId, allFindings);

  // Update metrics
  incrementMetric('totalScavenges');
  incrementMetric('findingsExtracted', allFindings.length);

  return {
    metadata,
    findings: allFindings,
    deps,
    score,
    stats: {
      pass1Files: pass1Files.length,
      pass2Files: pass2FilesFiltered.length,
      totalFilesScored: scoredFiles.length,
      earlyStopped: false,
      lowNovelty: false,
      feedbackLoaded: feedbackStats,
    },
    cacheHit: false,
  };
}

/**
 * Compute scavenge score (1-10) based on findings and dependencies
 */
function computeScavengeScore(
  findings: Finding[],
  deps: DependencyDiff,
  manifest: any
): ScavengeScore {
  // Relevance: how many GRAB_NOW + INTERESTING findings
  const grabNow = findings.filter((f) => f.classification === 'GRAB_NOW').length;
  const interesting = findings.filter((f) => f.classification === 'INTERESTING').length;
  const relevance = Math.min(10, grabNow * 2 + interesting);

  // Quality: diversity of tags + code snippet coverage
  const uniqueTags = new Set(findings.map((f) => f.tag)).size;
  const withSnippets = findings.filter((f) => f.codeSnippet).length;
  const snippetRatio = findings.length > 0 ? withSnippets / findings.length : 0;
  const quality = Math.min(10, uniqueTags * 1.5 + snippetRatio * 3);

  // Adoptability: deps in our stack + low complexity
  const depsInStack = deps.shared.length;
  const newDeps = deps.new.length;
  const adoptability = Math.min(10, depsInStack * 0.5 + Math.max(0, 10 - newDeps * 0.3));

  // Overall: weighted average
  const overall = (relevance * 0.5 + quality * 0.3 + adoptability * 0.2);

  return {
    overall: Math.round(overall * 10) / 10, // Round to 1 decimal
    relevance: Math.round(relevance * 10) / 10,
    quality: Math.round(quality * 10) / 10,
    adoptability: Math.round(adoptability * 10) / 10,
  };
}
