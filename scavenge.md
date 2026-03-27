---
name: scavenge
description: >
  Extract valuable patterns, ideas, and code from any GitHub repo, filtered for
  relevance to our projects (WhatsAuction, WaSP, WhatsHub, Memzy, FlashVault).
  Use when user says "scavenge", "analyze repo", "extract patterns", or provides
  a GitHub URL to evaluate. Never clones repos — uses GitHub API only.
---

# /scavenge v2 — Repo Intelligence Extractor

Extract valuable patterns, ideas, and code from any GitHub repo, filtered for relevance to our projects.

## Input Parsing

Parse the arguments from $ARGUMENTS:
- **repo**: GitHub URL or owner/repo (required). Extract OWNER and REPO from URL.
- **--quick**: Recon only (30s). Skip to report after Step 1.
- **--deep**: Deep scan — read up to 100 files instead of 50.
- **--focus <area>**: Boost files matching this keyword (hooks, auth, queue, cache, middleware, testing, memory, etc.)

Extract OWNER/REPO: strip `https://github.com/` prefix, strip trailing `/` or `.git`.

## Step 0.5: MONOREPO DETECTION

After fetching the file tree (Step 1), check for monorepo signals:
- Root has `packages/`, `apps/`, `modules/`, or `workspaces/` directory
- Root `package.json` has `workspaces` field
- Root has `lerna.json`, `pnpm-workspace.yaml`, or `turbo.json`

If monorepo detected:
- Identify each workspace/package
- Score files WITHIN each workspace separately
- In the report, group findings by workspace: `📦 packages/core`, `📦 packages/cli`, etc.
- Prioritize shared/core packages over app-specific ones

## Step 1: RECON (always, parallel)

Run ALL of these in parallel:

```bash
gh repo view OWNER/REPO --json description,name,stargazerCount,primaryLanguage,repositoryTopics,createdAt,updatedAt,defaultBranchRef
```

```bash
gh api repos/OWNER/REPO/git/trees/BRANCH?recursive=1 --jq '[.tree[] | select(.type=="blob") | .path]'
```

```bash
gh api repos/OWNER/REPO/readme --jq '.content' | base64 -d | head -150
```

```bash
gh api repos/OWNER/REPO/contents/package.json --jq '.content' | base64 -d 2>/dev/null
```

From recon, determine:
- What is this project? One sentence.
- What stack/language?
- How mature? (stars, age, last updated, commit frequency)
- Does it have: .claude/, hooks/, middleware/, plugins/, tests/?

**If --quick**: Skip to Step 5 (Report) with recon-only findings. Still load manifest for comparison.

## Step 2: LOAD MANIFEST + SCORE FILE TREE

Load our stack manifest:
```bash
cat /root/.openclaw/scavenge-manifest.json
```

### File Scoring Algorithm

From the full file tree (Step 1), score EVERY file path. Assign points:

**HIGH priority (+100 points) — read these first:**
- Path contains: `hooks/`, `middleware/`, `plugins/`, `utils/`, `helpers/`, `lib/`, `core/`
- Filename contains: `queue`, `cache`, `auth`, `session`, `store`, `provider`, `middleware`, `hook`, `plugin`, `worker`, `scheduler`, `rate-limit`, `anti-ban`
- Config files: `package.json`, `tsconfig.json`, `.claude/settings.json`, `CLAUDE.md`
- Entry points: files named `index.ts`, `index.js`, `main.ts`, `main.js`, `app.ts`, `server.ts` in src/ root

**MEDIUM priority (+50 points):**
- Path contains: `services/`, `routes/`, `controllers/`, `models/`, `api/`, `providers/`, `stores/`
- Filename contains: `config`, `setup`, `init`, `bootstrap`, `factory`, `registry`

**SKIP (0 points — never read):**
- Path contains: `test`, `__test`, `.test.`, `.spec.`, `docs/`, `doc/`, `assets/`, `images/`, `dist/`, `build/`, `node_modules/`, `coverage/`, `.github/workflows/`, `examples/`
- Extensions: `.md` (except README, CLAUDE), `.lock`, `.map`, `.svg`, `.png`, `.jpg`, `.gif`, `.ico`, `.woff`, `.ttf`, `.css` (unless in focus)
- Files: `.gitignore`, `.npmignore`, `.eslintrc`, `.prettierrc`, `LICENSE`, `CHANGELOG`

**FOCUS BONUS (+50 points):**
- If `--focus KEYWORD` provided, any file path containing KEYWORD gets +50

Sort files by score descending. Read top N files (50 for standard, 100 for --deep).

## Step 3: EXTRACT PATTERNS

For each file read, use:
```bash
gh api repos/OWNER/REPO/contents/FILE_PATH --jq '.content' | base64 -d
```

For each file, identify:
1. **Patterns**: Design patterns, architectural approaches, hook systems, middleware chains, queue implementations, caching strategies
2. **Clever code**: Utility functions, algorithms, elegant solutions we could reuse
3. **Architecture**: How they structure services, providers, stores — anything different from what we do
4. **Ideas**: Features or approaches we haven't thought of

Structure each finding:
- **Name**: Short descriptive name
- **Type**: pattern / idea / dependency / architecture / utility
- **File**: Where it was found
- **Why it matters**: 1-2 sentences connecting it to OUR projects or gaps
- **Maps to**: Which of our projects (WhatsAuction/WaSP/WhatsHub/Memzy/WhatsBookings/FlashVault) or which gap from the manifest
- **Code snippet**: Key 5-20 lines if applicable

## Step 4: FILTER + DEPENDENCY ANALYSIS

### Filter findings against manifest

For each finding, check:
1. Does it overlap with something in manifest `have`? → lower value (we already have it)
2. Does it address something in manifest `gaps`? → higher value (we need this)
3. Does it match our `interests`? → relevant
4. Does it use tech from our `stack`? → easy to adopt
5. Is it for a language/framework we don't use? → skip unless the idea transcends tech

Score:
- **GRAB NOW**: Directly applicable + addresses a gap or interest + uses our tech + low effort
- **INTERESTING**: Good idea + needs adaptation + medium effort OR addresses a gap but different tech
- **SKIP**: Not relevant, wrong tech, we already have it, or too much effort for the value

### Auto Dependency Diff (if package.json was found)

Extract ALL their dependencies + devDependencies into a list. Automatically diff against manifest `stack`:

```
THEIR DEPS → categorize each as:
  ✅ SHARED (we use it too) — note version differences
  🆕 NEW (we don't use it) — flag if it solves a manifest `gap`
  🔄 ALTERNATIVE (does same thing as one of ours) — worth evaluating?
  ⏭️ IRRELEVANT (wrong domain, styling-only, etc.) — skip
```

Output the diff in the report under 📦 DEPS WORTH CHECKING — only show 🆕 and 🔄 categories.

## Step 5: REPORT

Output this format (Telegram-friendly — NO markdown tables, use bullets, bold for emphasis):

```
🦀 SCAVENGE: OWNER/REPO (Nk⭐, Language) [MODE]
"one-line description"
Stack: key-dep1, key-dep2, key-dep3
Age: X months | Last active: date | Commits: ~N

🟢 GRAB NOW (N findings)
• **finding-name** — why it matters for us
  File: path/to/file | Maps to: ProjectName / gap-name
  ```code snippet if short (max 10 lines)```

• **finding-name** — description
  File: path | Maps to: project

🟡 INTERESTING (N findings)
• **idea** — why, what we'd need to adapt
• **idea** — why

📦 DEPS WORTH CHECKING
• **dep-name** (vX.Y) — what it does, why we might want it
• **dep-name** — description

🔴 SKIPPED: comma-separated list of areas evaluated but not useful

⭐ SCAVENGE SCORE: N/10
  (1-3: waste of time, 4-5: slim pickings, 6-7: useful stuff, 8-9: gold mine, 10: steal everything)
  Breakdown: Relevance N/10 | Quality N/10 | Adoptability N/10

📊 Mode: quick/standard/deep | Files: N scanned of M total | Manifest v2.0
💾 Saved: memory #XXXX
```

If --quick mode, simplify to just: metadata, quick assessment, any obvious patterns from README/tree, and deps comparison.

**Max output: 150 lines.** Be concise. Lead with the most valuable finding.

## Step 6: SAVE TO MEMORY

```bash
memory-tool add learning "Scavenged OWNER/REPO (N⭐): [top 3 findings summary]. Grab: [grab-now items]. Interesting: [interesting items]. Key deps: [new deps found]." --project General --tags scavenge,RELEVANT_TAGS --key scavenge-OWNER-REPO
```

## Rules

1. **Never clone repos** — GitHub API only (`gh` and `gh api` commands)
2. **File limits**: 50 standard, 100 deep, 0 for quick
3. **Max 150 lines** output for Telegram readability
4. **IDEAS over CODE** — we want patterns to adapt, not code to copy
5. **Be brutally honest** — if a repo is mostly hype, say so. Star count != quality
6. **Compare against what we HAVE** — don't recommend what we already built
7. **Always load the manifest** — even in quick mode, compare against our stack
8. **Focus on OUR gaps** — testing, monitoring, plugin systems, caching are high-priority areas
9. **One finding > ten mediocre ones** — quality over quantity
10. **If the repo is in a language we don't use**, focus on ideas that transcend implementation
11. **Always compute Scavenge Score**: Average of Relevance (how much maps to our projects/gaps), Quality (code quality, maturity, tests), Adoptability (same stack, low effort, clear patterns). Round to 1 decimal.
