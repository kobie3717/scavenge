// src/memory/cache.ts
// Repo cache management (SHA-based deduplication)

import { getDb } from './db.js';
import type { ScanResult } from '../types.js';

export interface CacheEntry {
  id: number;
  owner: string;
  repo: string;
  sha: string;
  scannedAt: string;
  mode: string;
  findingsCount: number;
  score: number;
  createdAt: string;
}

/**
 * Check if repo@sha has been scanned before
 */
export function checkCache(owner: string, repo: string, sha: string): CacheEntry | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT * FROM scavenge_cache
    WHERE owner = ? AND repo = ? AND sha = ?
  `).get(owner, repo, sha) as any;

  if (!row) {
    return null;
  }

  return {
    id: row.id,
    owner: row.owner,
    repo: row.repo,
    sha: row.sha,
    scannedAt: row.scanned_at,
    mode: row.mode,
    findingsCount: row.findings_count,
    score: row.score,
    createdAt: row.created_at,
  };
}

/**
 * Save scan to cache
 * Returns scavenge_id for linking findings
 */
export function saveCache(
  owner: string,
  repo: string,
  sha: string,
  mode: string,
  findingsCount: number,
  score: number
): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO scavenge_cache (owner, repo, sha, scanned_at, mode, findings_count, score)
    VALUES (?, ?, ?, datetime('now'), ?, ?, ?)
  `).run(owner, repo, sha, mode, findingsCount, score);

  return result.lastInsertRowid as number;
}
