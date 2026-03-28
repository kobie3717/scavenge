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
 * Returns true if the finding IS novel (no close match exists)
 */
export function checkNovelty(tag: NormalizedTag, description: string, name?: string): boolean {
  const db = getDb();

  // Strategy 1: Exact name match within same tag = definitely not novel
  if (name) {
    const exactMatch = db.prepare(`
      SELECT COUNT(*) as count FROM findings
      WHERE tag = ? AND LOWER(name) = LOWER(?)
    `).get(tag, name) as any;
    if (exactMatch.count > 0) return false;
  }

  // Strategy 2: FTS with AND (not OR) — require ALL key terms to match
  const terms = description
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 4)  // longer words = more specific
    .slice(0, 4);

  if (terms.length < 2) {
    return true; // Too few terms to judge, assume novel
  }

  // Use AND instead of OR — ALL terms must be present
  const ftsQuery = terms.join(' AND ');

  try {
    const row = db.prepare(`
      SELECT COUNT(*) as count
      FROM findings f
      JOIN findings_fts fts ON f.id = fts.rowid
      WHERE f.tag = ? AND findings_fts MATCH ?
    `).get(tag, ftsQuery) as any;

    return row.count === 0; // Novel if zero matches
  } catch {
    // FTS query error — assume novel
    return true;
  }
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
