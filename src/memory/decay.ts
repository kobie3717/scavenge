// src/memory/decay.ts
// Staleness tracking and cleanup

import { getDb } from './db.js';

/**
 * Mark a finding as stale
 */
export function markStale(findingId: number, reason: string = 'old'): void {
  const db = getDb();

  db.prepare(`
    INSERT OR REPLACE INTO stale_findings (finding_id, reason)
    VALUES (?, ?)
  `).run(findingId, reason);
}

/**
 * Run decay: mark findings older than maxAgeDays as stale
 * Default: 90 days
 */
export function runDecay(maxAgeDays: number = 90): number {
  const db = getDb();

  const result = db.prepare(`
    INSERT OR IGNORE INTO stale_findings (finding_id, reason)
    SELECT id, 'old'
    FROM findings
    WHERE julianday('now') - julianday(created_at) > ?
  `).run(maxAgeDays);

  return result.changes;
}

/**
 * Purge stale findings older than olderThanDays
 * Default: 180 days (remove findings stale for 6+ months)
 */
export function purgeStale(olderThanDays: number = 180): number {
  const db = getDb();

  const result = db.prepare(`
    DELETE FROM findings
    WHERE id IN (
      SELECT finding_id
      FROM stale_findings
      WHERE julianday('now') - julianday(marked_stale_at) > ?
    )
  `).run(olderThanDays);

  return result.changes;
}

/**
 * Get count of stale findings
 */
export function getStaleCount(): number {
  const db = getDb();

  const row = db.prepare(`
    SELECT COUNT(*) as count
    FROM stale_findings
  `).get() as any;

  return row.count;
}
