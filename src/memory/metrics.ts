// src/memory/metrics.ts
// Cumulative scavenge statistics

import { getDb } from './db.js';
import type { CumulativeMetrics } from '../types.js';

/**
 * Get current metrics from singleton row
 */
export function getMetrics(): CumulativeMetrics {
  const db = getDb();
  const row = db.prepare('SELECT * FROM metrics WHERE id = 1').get() as any;

  return {
    totalScavenges: row.total_scavenges,
    cacheHits: row.cache_hits,
    findingsExtracted: row.findings_extracted,
    findingsAccepted: row.findings_accepted,
    findingsRejected: row.findings_rejected,
    earlyStops: row.early_stops,
    lowNoveltySkips: row.low_novelty_skips,
    lastUpdated: row.last_updated,
  };
}

/**
 * Increment a metric counter
 */
export function incrementMetric(field: keyof Omit<CumulativeMetrics, 'lastUpdated'>, amount: number = 1): void {
  const db = getDb();

  // Map TypeScript field names to SQL column names
  const columnMap: Record<string, string> = {
    totalScavenges: 'total_scavenges',
    cacheHits: 'cache_hits',
    findingsExtracted: 'findings_extracted',
    findingsAccepted: 'findings_accepted',
    findingsRejected: 'findings_rejected',
    earlyStops: 'early_stops',
    lowNoveltySkips: 'low_novelty_skips',
  };

  const column = columnMap[field];
  if (!column) {
    throw new Error(`Invalid metric field: ${field}`);
  }

  db.prepare(`
    UPDATE metrics
    SET ${column} = ${column} + ?,
        last_updated = datetime('now')
    WHERE id = 1
  `).run(amount);
}

/**
 * Display formatted metrics to console
 */
export function showMetrics(): void {
  const m = getMetrics();

  console.log('\n📊 CUMULATIVE SCAVENGE METRICS\n');
  console.log(`Total scavenges:       ${m.totalScavenges}`);

  if (m.totalScavenges > 0) {
    const cacheHitRate = ((m.cacheHits / m.totalScavenges) * 100).toFixed(1);
    console.log(`Cache hits:            ${m.cacheHits} (${cacheHitRate}%)`);
  } else {
    console.log(`Cache hits:            ${m.cacheHits}`);
  }

  console.log(`Findings extracted:    ${m.findingsExtracted}`);
  console.log(`Findings accepted:     ${m.findingsAccepted}`);
  console.log(`Findings rejected:     ${m.findingsRejected}`);
  console.log(`Early stops:           ${m.earlyStops}`);
  console.log(`Low novelty skips:     ${m.lowNoveltySkips}`);
  console.log(`Last updated:          ${m.lastUpdated}\n`);
}
