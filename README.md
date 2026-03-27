# 🦀 Scavenge — Repo Intelligence Extractor

Extract valuable patterns, ideas, and code from any GitHub repo, filtered for relevance to your projects.

## What It Does

- **Smart file scoring** — ranks files by relevance, reads only what matters
- **Monorepo detection** — automatically identifies and analyzes workspace-based repositories
- **Auto dependency diff** — compares their stack against yours, flags new tools worth checking
- **Manifest comparison** — filters findings against your existing capabilities and gaps
- **Scavenge score rating** — brutally honest 1-10 assessment of value (relevance × quality × adoptability)

## How It Works

Never clones repos. Uses GitHub API exclusively to:

1. Fetch repository metadata and file tree
2. Score every file using a relevance algorithm (hooks, middleware, utils get priority)
3. Read top N files (50 standard, 100 deep mode)
4. Extract patterns, ideas, architecture approaches, and clever code
5. Filter against your stack manifest to identify what's new vs. what you already have
6. Diff dependencies to find tools addressing your gaps
7. Output concise, actionable report with grab-now items and scavenge score

## Usage

Designed as a Claude Code slash command / skill:

```bash
# Standard scan (reads top 50 files)
scavenge owner/repo

# Quick recon (metadata + deps only, ~30s)
scavenge owner/repo --quick

# Deep scan (reads top 100 files)
scavenge owner/repo --deep

# Focus on specific area (boosts file scoring)
scavenge owner/repo --focus hooks
scavenge owner/repo --deep --focus middleware
```

## Scoring Algorithm

Files are scored based on:

**HIGH priority (+100 points)**:
- Paths: `hooks/`, `middleware/`, `plugins/`, `utils/`, `core/`, `lib/`
- Keywords: `queue`, `cache`, `auth`, `session`, `hook`, `plugin`, `worker`, `rate-limit`
- Config: `package.json`, `CLAUDE.md`, `.claude/settings.json`
- Entry points: `index.ts`, `main.ts`, `server.ts` in src/ root

**MEDIUM priority (+50 points)**:
- Paths: `services/`, `routes/`, `controllers/`, `api/`, `providers/`
- Keywords: `config`, `setup`, `init`, `factory`, `registry`

**SKIP (0 points)**:
- Tests, docs, assets, build artifacts, node_modules, workflows
- Non-code files (.md except README/CLAUDE, .lock, .map, images, fonts, .css unless focused)

**FOCUS BONUS (+50 points)**:
- Any file path matching `--focus KEYWORD`

Top-scored files are read first. Monorepos are detected and analyzed per-workspace.

## Features

- **Manifest-driven filtering** — define your stack, gaps, and interests in `/root/.openclaw/scavenge-manifest.json`
- **Parallel API calls** — recon phase fetches metadata, file tree, README, and package.json simultaneously
- **Dependency categorization** — automatically classifies their deps as shared, new, alternative, or irrelevant
- **Concise output** — max 150 lines, Telegram-friendly (no markdown tables, bullet lists, bold for emphasis)
- **Memory integration** — auto-saves findings to persistent memory with topic-key upserts
- **Scavenge score breakdown** — relevance/10 + quality/10 + adoptability/10 averaged to 1-10 final score

## Manifest Example

See `manifest-example.json` for structure. Define:

- **stack**: Your tech stack (node, typescript, react, etc.)
- **projects**: Your active projects with one-line descriptions
- **interests**: Domains you care about (whatsapp, payments, testing, etc.)
- **have**: Capabilities you've already built (auth, rate-limiting, webhooks, etc.)
- **gaps**: What you're missing (testing patterns, monitoring, plugin systems, etc.)

Scavenge filters findings against this manifest to surface what's new and relevant.

## Built For

**Claude Code** — designed as a reusable skill for analyzing repositories during development sessions. Drop `scavenge.md` in `/root/.claude/commands/` and call it like any slash command.

## Related Tools

Built by kobie3717:

- [wasp-protocol](https://github.com/kobie3717/wasp-protocol) — WhatsApp Session Protocol (npm: wasp-protocol)
- [baileys-antiban](https://github.com/kobie3717/baileys-antiban) — Anti-ban utilities for Baileys (25⭐)
- [ai-iq](https://github.com/kobie3717/ai-iq) — SQLite-backed persistent memory for AI agents
- [softycomp-node](https://github.com/kobie3717/softycomp-node) — First unofficial Node.js SDK for SoftyComp
- [paybridge](https://github.com/kobie3717/paybridge) — Unified payment gateway abstraction

## License

MIT License — Copyright 2026 Kobus Wolvaardt
