// src/memory/findings.ts
// Finding storage, FTS search, novelty checking

import { getDb } from './db.js';
import type { Finding, NormalizedTag } from '../types.js';

/**
 * Bulk insert findings for a scavenge
 */
export function saveFindings(scavengeId: number, findings: Finding[]): void {
  const db = getDb();

  const insert = db.prepare(`
    INSERT INTO findings (
      scavenge_id, name, tag, type, file_path, description,
      code_snippet, classification, reason, maps_to
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const transaction = db.transaction((findings: Finding[]) => {
    for (const finding of findings) {
      insert.run(
        scavengeId,
        finding.name,
        finding.tag,
        finding.type,
        finding.filePath,
        finding.description,
        finding.codeSnippet || null,
        finding.classification,
        finding.reason,
        finding.mapsTo
      );
    }
  });

  transaction(findings);
}

/**
 * Search findings using FTS5 keyword search
 */
export function searchFindings(query: string): Finding[] {
  const db = getDb();

  const rows = db.prepare(`
    SELECT f.*
    FROM findings f
    JOIN findings_fts fts ON f.id = fts.rowid
    WHERE findings_fts MATCH ?
    ORDER BY rank
    LIMIT 50
  `).all(query) as any[];

  return rows.map(rowToFinding);
}

/**
 * Check if similar finding already exists (novelty check)
 * Returns true if NOT novel (i.e., similar finding exists)
 */
export function checkNovelty(tag: NormalizedTag, description: string): boolean {
  const db = getDb();

  // Extract key terms from description (simple word splitting)
  const terms = description
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 3)
    .slice(0, 5)
    .join(' OR ');

  if (!terms) {
    return true; // Novel by default if no terms
  }

  // Search for findings with same tag and similar description
  const row = db.prepare(`
    SELECT COUNT(*) as count
    FROM findings f
    JOIN findings_fts fts ON f.id = fts.rowid
    WHERE f.tag = ? AND findings_fts MATCH ?
  `).get(tag, terms) as any;

  // If we find 1+ matches, it's NOT novel
  return row.count === 0;
}

/**
 * Get all findings for a specific scavenge
 */
export function getFindingsForScavenge(scavengeId: number): Finding[] {
  const db = getDb();

  const rows = db.prepare(`
    SELECT * FROM findings
    WHERE scavenge_id = ?
    ORDER BY created_at DESC
  `).all(scavengeId) as any[];

  return rows.map(rowToFinding);
}

/**
 * Convert DB row to Finding object
 */
function rowToFinding(row: any): Finding {
  return {
    id: row.id,
    scavengeId: row.scavenge_id,
    name: row.name,
    tag: row.tag as NormalizedTag,
    type: row.type,
    filePath: row.file_path,
    description: row.description,
    codeSnippet: row.code_snippet || undefined,
    classification: row.classification,
    reason: row.reason,
    mapsTo: row.maps_to,
    createdAt: row.created_at,
  };
}
