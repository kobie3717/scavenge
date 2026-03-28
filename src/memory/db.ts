// src/memory/db.ts
// SQLite connection + schema initialization

import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';

const SCAVENGE_DIR = path.join(os.homedir(), '.scavenge');
const DB_PATH = path.join(SCAVENGE_DIR, 'scavenge.db');

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!db) {
    // Ensure directory exists
    if (!fs.existsSync(SCAVENGE_DIR)) {
      fs.mkdirSync(SCAVENGE_DIR, { recursive: true });
    }

    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }

  return db;
}

export function initMemory(): void {
  const db = getDb();

  // Create all tables in one transaction
  db.exec(`
    -- Scavenge cache (prevent re-scanning same repo@commit)
    CREATE TABLE IF NOT EXISTS scavenge_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      sha TEXT NOT NULL,
      scanned_at TEXT NOT NULL,
      mode TEXT NOT NULL,
      findings_count INTEGER DEFAULT 0,
      score REAL DEFAULT 0.0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(owner, repo, sha)
    );
    CREATE INDEX IF NOT EXISTS idx_cache_repo ON scavenge_cache(owner, repo);

    -- Findings (extracted patterns/ideas)
    CREATE TABLE IF NOT EXISTS findings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scavenge_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      tag TEXT NOT NULL,
      type TEXT NOT NULL,
      file_path TEXT NOT NULL,
      description TEXT NOT NULL,
      code_snippet TEXT,
      classification TEXT NOT NULL,
      reason TEXT,
      maps_to TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (scavenge_id) REFERENCES scavenge_cache(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_findings_scavenge ON findings(scavenge_id);
    CREATE INDEX IF NOT EXISTS idx_findings_tag ON findings(tag);
    CREATE INDEX IF NOT EXISTS idx_findings_classification ON findings(classification);

    -- User feedback (keep/skip decisions)
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      finding_id INTEGER NOT NULL,
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      decision TEXT NOT NULL CHECK(decision IN ('keep', 'skip')),
      reason TEXT,
      normalized_tag TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (finding_id) REFERENCES findings(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_decision ON feedback(decision);
    CREATE INDEX IF NOT EXISTS idx_feedback_tag ON feedback(normalized_tag);
    CREATE INDEX IF NOT EXISTS idx_feedback_repo ON feedback(owner, repo);

    -- Cumulative metrics (global stats)
    CREATE TABLE IF NOT EXISTS metrics (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      total_scavenges INTEGER DEFAULT 0,
      cache_hits INTEGER DEFAULT 0,
      findings_extracted INTEGER DEFAULT 0,
      findings_accepted INTEGER DEFAULT 0,
      findings_rejected INTEGER DEFAULT 0,
      early_stops INTEGER DEFAULT 0,
      low_novelty_skips INTEGER DEFAULT 0,
      last_updated TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT OR IGNORE INTO metrics (id) VALUES (1);

    -- Staleness tracking (soft delete, decay)
    CREATE TABLE IF NOT EXISTS stale_findings (
      finding_id INTEGER PRIMARY KEY,
      marked_stale_at TEXT NOT NULL DEFAULT (datetime('now')),
      reason TEXT DEFAULT 'old',
      FOREIGN KEY (finding_id) REFERENCES findings(id) ON DELETE CASCADE
    );

    -- FTS5 for keyword search on findings
    CREATE VIRTUAL TABLE IF NOT EXISTS findings_fts USING fts5(
      name, tag, description, code_snippet,
      content='findings',
      content_rowid='id',
      tokenize='porter unicode61'
    );

    -- Triggers to keep FTS in sync
    DROP TRIGGER IF EXISTS findings_fts_insert;
    CREATE TRIGGER findings_fts_insert AFTER INSERT ON findings BEGIN
      INSERT INTO findings_fts(rowid, name, tag, description, code_snippet)
      VALUES (new.id, new.name, new.tag, new.description, new.code_snippet);
    END;

    DROP TRIGGER IF EXISTS findings_fts_delete;
    CREATE TRIGGER findings_fts_delete AFTER DELETE ON findings BEGIN
      DELETE FROM findings_fts WHERE rowid = old.id;
    END;

    DROP TRIGGER IF EXISTS findings_fts_update;
    CREATE TRIGGER findings_fts_update AFTER UPDATE ON findings BEGIN
      UPDATE findings_fts SET
        name = new.name,
        tag = new.tag,
        description = new.description,
        code_snippet = new.code_snippet
      WHERE rowid = new.id;
    END;
  `);
}
