// src/memory/feedback.ts
// User feedback (keep/skip decisions) and bias calculation

import { getDb } from './db.js';
import type { NormalizedTag } from '../types.js';

export interface FeedbackEntry {
  id: number;
  findingId: number;
  owner: string;
  repo: string;
  decision: 'keep' | 'skip';
  reason: string | null;
  normalizedTag: NormalizedTag;
  createdAt: string;
}

/**
 * Save user feedback for a finding
 */
export function saveFeedback(
  findingId: number,
  owner: string,
  repo: string,
  decision: 'keep' | 'skip',
  reason: string | undefined,
  tag: NormalizedTag
): void {
  const db = getDb();

  db.prepare(`
    INSERT INTO feedback (finding_id, owner, repo, decision, reason, normalized_tag)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(findingId, owner, repo, decision, reason || null, tag);
}

/**
 * Calculate feedback bias for each tag
 * Returns map of tag → score adjustment
 * +25 for tags with more keeps, -25 for tags with more skips
 */
export function getFeedbackBias(): Map<NormalizedTag, number> {
  const db = getDb();

  const rows = db.prepare(`
    SELECT
      normalized_tag,
      SUM(CASE WHEN decision = 'keep' THEN 1 ELSE 0 END) as keeps,
      SUM(CASE WHEN decision = 'skip' THEN 1 ELSE 0 END) as skips
    FROM feedback
    GROUP BY normalized_tag
  `).all() as any[];

  const bias = new Map<NormalizedTag, number>();

  for (const row of rows) {
    const tag = row.normalized_tag as NormalizedTag;
    const keeps = row.keeps;
    const skips = row.skips;

    if (keeps > skips) {
      bias.set(tag, 25);  // Boost this tag
    } else if (skips > keeps) {
      bias.set(tag, -25); // Penalize this tag
    }
    // If equal, no bias (don't add to map)
  }

  return bias;
}

/**
 * Get recent feedback decisions
 */
export function getRecentFeedback(limit: number = 20): FeedbackEntry[] {
  const db = getDb();

  const rows = db.prepare(`
    SELECT * FROM feedback
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit) as any[];

  return rows.map((row: any) => ({
    id: row.id,
    findingId: row.finding_id,
    owner: row.owner,
    repo: row.repo,
    decision: row.decision,
    reason: row.reason,
    normalizedTag: row.normalized_tag as NormalizedTag,
    createdAt: row.created_at,
  }));
}
