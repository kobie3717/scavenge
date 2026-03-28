// src/analyzer.ts
// Pattern extraction from file content - heuristic-based (no LLM)

import type { Finding, Manifest, NormalizedTag, FindingType, Classification } from './types.js';
import { compareAgainstManifest } from './manifest.js';

/**
 * Analyze file content and extract findings
 * Returns array of detected patterns/ideas
 */
export function analyzeFile(path: string, content: string, manifest: Manifest): Finding[] {
  const findings: Finding[] = [];

  if (!content || content.length === 0) {
    return findings;
  }

  const ext = getExtension(path);

  // Check if this is a special file (agent, skill, hook) that should skip legacy detectors
  const isAgentFile = path.includes('/agents/') && ext === '.md';
  const isSkillFile = path.split('/').pop()?.toLowerCase() === 'skill.md';
  const isHookFile = path.includes('/hooks/') && (ext === '.sh' || ext === '.bash' || ext === '.ts');
  const isSpecialFile = isAgentFile || isSkillFile || isHookFile;

  // Run structural detectors (always)
  if (!isSpecialFile) {
    findings.push(...detectStructuralPatterns(path, content));
  }

  // Language-specific detectors
  if (ext === '.sh' || ext === '.bash') {
    findings.push(...detectShellPatterns(path, content));
  }
  if (ext === '.py') {
    findings.push(...detectPythonPatterns(path, content));
  }
  if (ext === '.json' || ext === '.yaml' || ext === '.yml' || ext === '.toml') {
    findings.push(...detectConfigPatterns(path, content));
  }
  if (ext === '.md') {
    findings.push(...detectMarkdownPatterns(path, content));
  }

  // Import graph analysis (non-special files only)
  if (!isSpecialFile) {
    findings.push(...analyzeImports(path, content));
  }

  // Legacy detectors (skip for special files to avoid double-detection)
  if (!isSpecialFile) {
    findings.push(...detectLegacyPatterns(path, content));
  }

  // Deduplicate findings (same tag + first 3 words = duplicate)
  const deduplicated = deduplicateFindings(findings);

  // Filter by confidence threshold (>= 0.4)
  const filtered = deduplicated.filter((f) => (f.confidence ?? 1.0) >= 0.4);

  // Compare against manifest
  return filtered.map((f) => compareAgainstManifest(f, manifest));
}

/**
 * STRUCTURAL PATTERN DETECTION (NEW)
 * Detect patterns by code structure, not just names
 */
function detectStructuralPatterns(path: string, content: string): Finding[] {
  const findings: Finding[] = [];

  // Middleware chain: app.use(...) or router.use(...) repeated 3+ times
  const middlewareChainCount = (content.match(/(?:app|router)\.use\(/g) || []).length;
  if (middlewareChainCount >= 3) {
    const snippet = extractCodeSnippet(content, /(?:app|router)\.use\(/);
    findings.push({
      name: 'Middleware Chain Pattern',
      tag: 'middleware',
      type: 'pattern',
      filePath: path,
      description: `${middlewareChainCount} middleware registrations forming processing chain`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Middleware chains provide composable request/response processing',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  // Plugin registration: register(...), addPlugin(...), use(...) with arrays
  if (/(?:register|addPlugin|use)\s*\(\s*\[/.test(content)) {
    const snippet = extractCodeSnippet(content, /(?:register|addPlugin|use)\s*\(/);
    findings.push({
      name: 'Plugin Registration System',
      tag: 'plugin',
      type: 'architecture',
      filePath: path,
      description: 'Plugin registration with array-based configuration',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Plugin registration systems enable extensible architectures',
      mapsTo: 'General',
      confidence: 0.7,
    });
  }

  // Event emitter: on('event', emit('event', addEventListener patterns
  const eventOnCount = (content.match(/\.on\s*\(/g) || []).length;
  const eventEmitCount = (content.match(/\.emit\s*\(/g) || []).length;
  const eventListenerCount = (content.match(/addEventListener\s*\(/g) || []).length;
  const totalEvents = eventOnCount + eventEmitCount + eventListenerCount;
  if (totalEvents >= 3) {
    const snippet = extractCodeSnippet(content, /\.(?:on|emit)\s*\(/);
    findings.push({
      name: 'Event-Driven Architecture',
      tag: 'plugin',
      type: 'architecture',
      filePath: path,
      description: `Event emitter with ${totalEvents} event registrations/emissions`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Event-driven patterns enable loose coupling and extensibility',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  // Factory function: function create...() or const create... =
  if (/(?:function\s+create|const\s+create)\w+\s*[=(]/.test(content)) {
    const snippet = extractCodeSnippet(content, /(?:function\s+create|const\s+create)/);
    findings.push({
      name: 'Factory Function Pattern',
      tag: 'config',
      type: 'pattern',
      filePath: path,
      description: 'Factory functions for object creation and initialization',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Factory patterns provide flexible object instantiation',
      mapsTo: 'General',
      confidence: 0.6,
    });
  }

  // Dependency injection: constructor with 3+ parameters
  const constructorMatch = content.match(/constructor\s*\(([^)]+)\)/);
  if (constructorMatch) {
    const params = constructorMatch[1].split(',').filter((p) => p.trim().length > 0);
    if (params.length >= 3) {
      const snippet = extractCodeSnippet(content, /constructor\s*\(/);
      findings.push({
        name: 'Dependency Injection Pattern',
        tag: 'config',
        type: 'architecture',
        filePath: path,
        description: `Constructor with ${params.length} dependencies`,
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Dependency injection enables testability and loose coupling',
        mapsTo: 'General',
        confidence: 0.7,
      });
    }
  }

  // Configuration object: large exported const with nested properties (5+ keys)
  const configMatch = content.match(/export\s+const\s+(\w+)\s*=\s*\{([^}]+(?:\{[^}]+\}[^}]*)*)\}/s);
  if (configMatch) {
    const configBody = configMatch[2];
    const topLevelKeys = configBody.split(',').filter((line) => /^\s*\w+\s*:/.test(line));
    if (topLevelKeys.length >= 5) {
      const snippet = extractCodeSnippet(content, /export\s+const\s+\w+\s*=/);
      findings.push({
        name: `Configuration Object: ${configMatch[1]}`,
        tag: 'config',
        type: 'pattern',
        filePath: path,
        description: `Config object with ${topLevelKeys.length}+ properties`,
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Configuration objects centralize app settings',
        mapsTo: 'General',
        confidence: 0.7,
      });
    }
  }

  // Error hierarchy: class extending Error with custom properties
  if (/class\s+\w+\s+extends\s+Error/.test(content)) {
    const snippet = extractCodeSnippet(content, /class\s+\w+\s+extends\s+Error/);
    findings.push({
      name: 'Custom Error Hierarchy',
      tag: 'error-handling',
      type: 'pattern',
      filePath: path,
      description: 'Custom error classes extending base Error',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Custom errors improve error handling and debugging',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  // State machine: switch with 5+ cases on .state or .status property
  const switchMatches = content.matchAll(/switch\s*\(([^)]+)\)\s*\{([^}]+(?:\{[^}]+\})*)\}/gs);
  for (const match of switchMatches) {
    const switchExpr = match[1];
    const switchBody = match[2];
    if (/\.(?:state|status)/.test(switchExpr)) {
      const caseCount = (switchBody.match(/case\s+/g) || []).length;
      if (caseCount >= 5) {
        const snippet = extractCodeSnippet(content, /switch\s*\(/);
        findings.push({
          name: 'State Machine Pattern',
          tag: 'config',
          type: 'architecture',
          filePath: path,
          description: `State machine with ${caseCount} states`,
          codeSnippet: snippet,
          classification: 'INTERESTING',
          reason: 'State machines manage complex state transitions',
          mapsTo: 'General',
          confidence: 0.8,
        });
        break; // Only report once per file
      }
    }
  }

  // Builder pattern: methods returning 'this' (chained API)
  const returnThisCount = (content.match(/return\s+this\s*;/g) || []).length;
  if (returnThisCount >= 3 && /class\s+\w+/.test(content)) {
    const snippet = extractCodeSnippet(content, /return\s+this/);
    findings.push({
      name: 'Builder/Fluent API Pattern',
      tag: 'config',
      type: 'pattern',
      filePath: path,
      description: `Fluent interface with ${returnThisCount} chainable methods`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Builder patterns provide expressive, chainable APIs',
      mapsTo: 'General',
      confidence: 0.7,
    });
  }

  // Hook system: beforeEach, afterEach, onBefore, onAfter patterns
  const hookPatterns = [
    /\b(?:before|after)Each\s*\(/,
    /\bon(?:Before|After)\s*\(/,
    /\b(?:pre|post)\w*Hook\s*\(/,
  ];
  for (const pattern of hookPatterns) {
    if (pattern.test(content)) {
      const snippet = extractCodeSnippet(content, pattern);
      findings.push({
        name: 'Lifecycle Hook System',
        tag: 'plugin',
        type: 'architecture',
        filePath: path,
        description: 'Lifecycle hooks for before/after event processing',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Hook systems enable extensibility at specific lifecycle points',
        mapsTo: 'General',
        confidence: 0.8,
      });
      break; // Only report once
    }
  }

  return findings;
}

/**
 * SHELL SCRIPT ANALYSIS (NEW)
 * Detect patterns in .sh/.bash files
 */
function detectShellPatterns(path: string, content: string): Finding[] {
  const findings: Finding[] = [];

  // Hook scripts: files in hooks/ directories
  if (path.includes('/hooks/') || path.includes('/.git/hooks/')) {
    const hookName = path.split('/').pop()?.replace(/\.(sh|bash)$/, '') || 'unknown';
    const snippet = content.split('\n').slice(0, 15).join('\n');
    findings.push({
      name: `Git/System Hook: ${hookName}`,
      tag: 'plugin',
      type: 'architecture',
      filePath: path,
      description: `Shell hook script for ${hookName} event`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Hook scripts enable automation at specific system events',
      mapsTo: 'General',
      confidence: 0.9,
    });
  }

  // Cron patterns: crontab syntax
  if (/^[0-9*,\-/]+\s+[0-9*,\-/]+\s+[0-9*,\-/]+\s+[0-9*,\-/]+\s+[0-9*,\-/]+/m.test(content)) {
    const snippet = extractCodeSnippet(content, /^[0-9*,\-/]+\s+[0-9*,\-/]+/m);
    findings.push({
      name: 'Cron Job Configuration',
      tag: 'scheduler',
      type: 'pattern',
      filePath: path,
      description: 'Cron-based scheduled task configuration',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Cron patterns automate recurring tasks',
      mapsTo: 'General',
      confidence: 0.9,
    });
  }

  // Docker composition: docker-compose patterns
  if (/docker-compose|docker\s+run|docker\s+build/.test(content)) {
    const snippet = extractCodeSnippet(content, /docker/);
    findings.push({
      name: 'Docker Orchestration Script',
      tag: 'config',
      type: 'architecture',
      filePath: path,
      description: 'Docker container orchestration and deployment',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Docker orchestration enables containerized deployments',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  // CI/CD patterns: GitHub Actions, deploy scripts
  if (/GITHUB_|CI=true|TRAVIS_|CIRCLE_|JENKINS_/.test(content)) {
    const snippet = extractCodeSnippet(content, /GITHUB_|CI=true/);
    findings.push({
      name: 'CI/CD Automation Script',
      tag: 'config',
      type: 'architecture',
      filePath: path,
      description: 'Continuous integration/deployment automation',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'CI/CD scripts automate testing and deployment',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  // Environment setup: export chains (5+ exports)
  const exportCount = (content.match(/^export\s+\w+=/gm) || []).length;
  if (exportCount >= 5) {
    const snippet = extractCodeSnippet(content, /^export\s+\w+=/m);
    findings.push({
      name: 'Environment Configuration Script',
      tag: 'config',
      type: 'pattern',
      filePath: path,
      description: `Environment setup with ${exportCount} exported variables`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Environment scripts centralize configuration management',
      mapsTo: 'General',
      confidence: 0.7,
    });
  }

  return findings;
}

/**
 * PYTHON ANALYSIS (NEW)
 * Detect patterns in .py files
 */
function detectPythonPatterns(path: string, content: string): Finding[] {
  const findings: Finding[] = [];

  // Decorators: @app.route, @router, @task, @hook, @middleware
  const decoratorPatterns = [
    /@(?:app|router)\.\w+/,
    /@task/,
    /@hook/,
    /@middleware/,
    /@celery/,
  ];
  for (const pattern of decoratorPatterns) {
    if (pattern.test(content)) {
      const decoratorCount = (content.match(/@\w+(?:\.\w+)?/g) || []).length;
      const snippet = extractCodeSnippet(content, pattern);
      findings.push({
        name: 'Python Decorator Pattern',
        tag: 'middleware',
        type: 'pattern',
        filePath: path,
        description: `${decoratorCount} decorators for route/task registration`,
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Decorators provide clean, declarative API registration',
        mapsTo: 'General',
        confidence: 0.8,
      });
      break; // Only report once
    }
  }

  // Class-based views/handlers: classes with get(), post(), handle() methods
  if (/class\s+\w+.*:\s*\n.*def\s+(?:get|post|put|delete|patch|handle)\s*\(/s.test(content)) {
    const snippet = extractCodeSnippet(content, /def\s+(?:get|post|put|delete)/);
    findings.push({
      name: 'Class-Based View/Handler',
      tag: 'middleware',
      type: 'architecture',
      filePath: path,
      description: 'Class-based HTTP handler with REST methods',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Class-based views organize HTTP handlers cleanly',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  // Plugin systems: registry, discover_plugins, entry_points
  if (/(?:plugin.*registry|discover.*plugins|entry_points)/i.test(content)) {
    const snippet = extractCodeSnippet(content, /(?:plugin.*registry|discover.*plugins)/i);
    findings.push({
      name: 'Python Plugin System',
      tag: 'plugin',
      type: 'architecture',
      filePath: path,
      description: 'Plugin discovery and registration system',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Plugin systems enable modular, extensible applications',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  // Async patterns: async def with await
  const asyncDefCount = (content.match(/async\s+def\s+/g) || []).length;
  const awaitCount = (content.match(/\bawait\s+/g) || []).length;
  if (asyncDefCount >= 3 && awaitCount >= 3) {
    const snippet = extractCodeSnippet(content, /async\s+def\s+/);
    findings.push({
      name: 'Async/Await Pattern',
      tag: 'worker',
      type: 'pattern',
      filePath: path,
      description: `${asyncDefCount} async functions with ${awaitCount} await calls`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Async patterns enable concurrent I/O operations',
      mapsTo: 'General',
      confidence: 0.8,
    });
  }

  return findings;
}

/**
 * CONFIG/YAML/JSON ANALYSIS (NEW)
 * Detect patterns in config files
 */
function detectConfigPatterns(path: string, content: string): Finding[] {
  const findings: Finding[] = [];

  try {
    let parsed: any;
    if (path.endsWith('.json')) {
      parsed = JSON.parse(content);
    } else if (path.endsWith('.yaml') || path.endsWith('.yml')) {
      // Simple YAML parsing (key: value)
      parsed = parseSimpleYaml(content);
    }

    if (!parsed || typeof parsed !== 'object') {
      return findings;
    }

    // Hook configurations: objects with event, command, pattern keys
    if (parsed.hooks || Array.isArray(parsed)) {
      const hooks = Array.isArray(parsed) ? parsed : parsed.hooks;
      if (Array.isArray(hooks) && hooks.length > 0) {
        const hasHookStructure = hooks.some((h: any) =>
          h && (h.event || h.command || h.pattern || h.trigger)
        );
        if (hasHookStructure) {
          findings.push({
            name: 'Hook Configuration',
            tag: 'plugin',
            type: 'architecture',
            filePath: path,
            description: `${hooks.length} configured hooks with event triggers`,
            codeSnippet: content.slice(0, 500),
            classification: 'INTERESTING',
            reason: 'Hook configs define extensibility points',
            mapsTo: 'General',
            confidence: 0.9,
          });
        }
      }
    }

    // Agent definitions: objects with name, prompt, tools keys
    if (parsed.agents || parsed.subagents) {
      const agents = parsed.agents || parsed.subagents;
      if (Array.isArray(agents) && agents.length > 0) {
        const hasAgentStructure = agents.some((a: any) =>
          a && (a.name || a.prompt || a.tools)
        );
        if (hasAgentStructure) {
          findings.push({
            name: 'Agent Configuration',
            tag: 'plugin',
            type: 'architecture',
            filePath: path,
            description: `${agents.length} configured AI agents/subagents`,
            codeSnippet: content.slice(0, 500),
            classification: 'INTERESTING',
            reason: 'Agent configs define AI tool orchestration',
            mapsTo: 'General',
            confidence: 0.9,
          });
        }
      }
    }

    // Skill manifests: objects with trigger, description, action keys
    if (parsed.skills || (parsed.trigger && parsed.action)) {
      findings.push({
        name: 'Skill Manifest',
        tag: 'plugin',
        type: 'architecture',
        filePath: path,
        description: 'AI skill definition with triggers and actions',
        codeSnippet: content.slice(0, 500),
        classification: 'INTERESTING',
        reason: 'Skill manifests enable reusable AI capabilities',
        mapsTo: 'General',
        confidence: 0.9,
      });
    }

    // Plugin configs: arrays of plugin objects
    if (parsed.plugins && Array.isArray(parsed.plugins) && parsed.plugins.length > 0) {
      findings.push({
        name: 'Plugin Configuration',
        tag: 'plugin',
        type: 'pattern',
        filePath: path,
        description: `${parsed.plugins.length} configured plugins`,
        codeSnippet: content.slice(0, 500),
        classification: 'INTERESTING',
        reason: 'Plugin configs define modular functionality',
        mapsTo: 'General',
        confidence: 0.8,
      });
    }
  } catch (err) {
    // Ignore parse errors
  }

  return findings;
}

/**
 * MARKDOWN/DOC ANALYSIS (NEW)
 * Detect patterns in .md files
 */
function detectMarkdownPatterns(path: string, content: string): Finding[] {
  const findings: Finding[] = [];

  const basename = path.split('/').pop()?.toLowerCase() || '';

  // Agent definitions: .md files in agents/ directory with frontmatter
  if (path.includes('/agents/') && basename.endsWith('.md')) {
    const frontmatterMatch = content.match(/^---\n([\s\S]+?)\n---/);
    if (frontmatterMatch) {
      const frontmatter = frontmatterMatch[1];
      const hasAgentFields = /(?:name|description|color):/i.test(frontmatter);
      if (hasAgentFields) {
        const agentName = basename.replace('.md', '');
        const snippet = content.slice(0, 500);
        findings.push({
          name: `AI Agent: ${agentName}`,
          tag: 'plugin',
          type: 'architecture',
          filePath: path,
          description: 'AI agent definition with role, triggers, and prompt',
          codeSnippet: snippet,
          classification: 'INTERESTING',
          reason: 'Agent definitions show AI tool orchestration patterns',
          mapsTo: 'General',
          confidence: 0.9,
        });
      }
    }
  }

  // Skill manifests: SKILL.md files
  if (basename === 'skill.md') {
    const hasFrontmatter = /^---\n[\s\S]+?\n---/.test(content);
    const skillName = path.split('/').slice(-2, -1)[0] || 'unknown';
    const snippet = content.slice(0, 500);
    findings.push({
      name: `AI Skill: ${skillName}`,
      tag: 'plugin',
      type: 'architecture',
      filePath: path,
      description: 'AI skill manifest with triggers, patterns, and actions',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Skill manifests define reusable AI capabilities',
      mapsTo: 'General',
      confidence: hasFrontmatter ? 0.9 : 0.7,
    });
  }

  // Only analyze other high-value markdown files (README, CLAUDE, etc.)
  if (!['readme.md', 'claude.md', 'architecture.md', 'design.md'].includes(basename) &&
      !path.includes('/agents/') && basename !== 'skill.md') {
    return findings;
  }

  // Architecture descriptions: sections titled "Architecture", "Design", "How it works"
  if (/^#+\s*(?:architecture|design|how it works)/im.test(content)) {
    const snippet = extractSectionSnippet(content, /^#+\s*(?:architecture|design|how it works)/im);
    findings.push({
      name: 'Architecture Documentation',
      tag: 'config',
      type: 'architecture',
      filePath: path,
      description: 'Documented system architecture and design patterns',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Architecture docs reveal key design patterns',
      mapsTo: 'General',
      confidence: 0.7,
    });
  }

  // API patterns: code blocks with curl/fetch examples
  if (/```(?:bash|sh|javascript|typescript)\n(?:curl|fetch)\s+/m.test(content)) {
    const snippet = extractCodeSnippet(content, /```(?:bash|sh|javascript|typescript)/m);
    findings.push({
      name: 'API Integration Examples',
      tag: 'api-client',
      type: 'pattern',
      filePath: path,
      description: 'Documented API usage with code examples',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'API examples show integration patterns',
      mapsTo: 'General',
      confidence: 0.6,
    });
  }

  // Workflow descriptions: numbered step lists
  const numberedSteps = content.match(/^\d+\.\s+.+$/gm);
  if (numberedSteps && numberedSteps.length >= 5) {
    const snippet = numberedSteps.slice(0, 8).join('\n');
    findings.push({
      name: 'Documented Workflow',
      tag: 'config',
      type: 'architecture',
      filePath: path,
      description: `Step-by-step workflow with ${numberedSteps.length} steps`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Workflow docs reveal process patterns',
      mapsTo: 'General',
      confidence: 0.6,
    });
  }

  // Hook/skill documentation: sections describing extensibility
  if (/^#+\s*(?:hooks|skills|extensibility|plugins)/im.test(content)) {
    const snippet = extractSectionSnippet(content, /^#+\s*(?:hooks|skills|extensibility|plugins)/im);
    findings.push({
      name: 'Extensibility Documentation',
      tag: 'plugin',
      type: 'architecture',
      filePath: path,
      description: 'Documented hook/plugin system for extensibility',
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'Extensibility docs show plugin architecture',
      mapsTo: 'General',
      confidence: 0.7,
    });
  }

  return findings;
}

/**
 * IMPORT GRAPH ANALYSIS (NEW)
 * Track what files import to infer role
 */
function analyzeImports(path: string, content: string): Finding[] {
  const findings: Finding[] = [];

  // Extract imports
  const imports = extractImports(content);
  if (imports.length === 0) {
    return findings;
  }

  // Files importing 5+ internal modules = likely orchestrator/core
  const internalImports = imports.filter((imp) => imp.startsWith('.') || imp.startsWith('@/'));
  if (internalImports.length >= 5) {
    const snippet = content.split('\n').slice(0, 20).join('\n');
    findings.push({
      name: 'Core Orchestrator Module',
      tag: 'config',
      type: 'architecture',
      filePath: path,
      description: `Orchestrates ${internalImports.length} internal modules`,
      codeSnippet: snippet,
      classification: 'INTERESTING',
      reason: 'High import count indicates central coordination role',
      mapsTo: 'General',
      confidence: 0.7,
    });
  }

  // Files importing specific infrastructure libs
  const infraImports = [
    { pattern: /^(?:redis|ioredis)$/, tag: 'caching' as NormalizedTag, desc: 'Redis caching' },
    { pattern: /^(?:bull|bullmq)$/, tag: 'queue' as NormalizedTag, desc: 'Job queue' },
    { pattern: /^(?:@prisma\/client|sequelize|typeorm|knex)$/, tag: 'database' as NormalizedTag, desc: 'ORM/database' },
    { pattern: /^(?:passport|jsonwebtoken|bcrypt)$/, tag: 'auth' as NormalizedTag, desc: 'Authentication' },
    { pattern: /^(?:express-rate-limit|rate-limiter-flexible)$/, tag: 'rate-limit' as NormalizedTag, desc: 'Rate limiting' },
  ];

  for (const { pattern, tag, desc } of infraImports) {
    if (imports.some((imp) => pattern.test(imp))) {
      const snippet = extractCodeSnippet(content, new RegExp(`from\\s+['"]${pattern.source}['"]`));
      findings.push({
        name: `${desc} Integration`,
        tag,
        type: 'pattern',
        filePath: path,
        description: `${desc} integration via ${pattern.source}`,
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: `${desc} shows infrastructure pattern`,
        mapsTo: 'General',
        confidence: 0.8,
      });
    }
  }

  return findings;
}

/**
 * LEGACY PATTERN DETECTORS (ORIGINAL)
 * Keep existing detectors for backwards compatibility
 */
function detectLegacyPatterns(path: string, content: string): Finding[] {
  const findings: Finding[] = [];
  const patternType = detectPatternType(path, content);

  // Queue patterns
  if (patternType === 'queue' || /new Queue|Bull|BullMQ|QueueManager|JobQueue/i.test(content)) {
    const snippet = extractCodeSnippet(content, /new Queue|Bull|BullMQ/i);
    if (snippet) {
      findings.push({
        name: 'Job Queue Implementation',
        tag: 'queue',
        type: 'pattern',
        filePath: path,
        description: 'Background job queue with Bull/BullMQ for async task processing',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Queue patterns enable reliable async task processing and worker pools',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Cache patterns
  if (patternType === 'caching' || /cache\.get|cache\.set|new Cache|CacheManager|Redis.*\.get/i.test(content)) {
    const snippet = extractCodeSnippet(content, /cache\.|new Cache|CacheManager/i);
    if (snippet) {
      findings.push({
        name: 'Cache Layer Implementation',
        tag: 'caching',
        type: 'pattern',
        filePath: path,
        description: 'Caching layer for performance optimization (Redis/in-memory)',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Cache patterns reduce latency and database load',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Retry patterns
  if (patternType === 'retry' || /retry\(|exponentialBackoff|RetryPolicy|p-retry|async-retry/i.test(content)) {
    const snippet = extractCodeSnippet(content, /retry\(|exponentialBackoff|RetryPolicy/i);
    if (snippet) {
      findings.push({
        name: 'Retry Pattern with Backoff',
        tag: 'retry',
        type: 'pattern',
        filePath: path,
        description: 'Retry mechanism with exponential backoff for resilient operations',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Retry patterns improve reliability in distributed systems',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Rate limiting patterns
  if (patternType === 'rate-limit' || /rateLimiter|express-rate-limit|rate.*limit|TokenBucket|SlidingWindow/i.test(content)) {
    const snippet = extractCodeSnippet(content, /rateLimiter|rate.*limit|TokenBucket/i);
    if (snippet) {
      findings.push({
        name: 'Rate Limiting Strategy',
        tag: 'rate-limit',
        type: 'pattern',
        filePath: path,
        description: 'Rate limiting implementation to prevent abuse and ensure fair usage',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Rate limiting protects APIs from overload and abuse',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Auth patterns
  if (patternType === 'auth' || /passport\.|jwt\.|authenticate|verifyToken|authMiddleware/i.test(content)) {
    const snippet = extractCodeSnippet(content, /passport\.|jwt\.|authenticate|verifyToken/i);
    if (snippet) {
      findings.push({
        name: 'Authentication Strategy',
        tag: 'auth',
        type: 'pattern',
        filePath: path,
        description: 'Authentication implementation with JWT/Passport',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Auth patterns secure API endpoints and manage user sessions',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Session patterns
  if (patternType === 'session' || /express-session|SessionStore|session\.|new Session/i.test(content)) {
    const snippet = extractCodeSnippet(content, /express-session|SessionStore|session\./i);
    if (snippet) {
      findings.push({
        name: 'Session Management',
        tag: 'session',
        type: 'pattern',
        filePath: path,
        description: 'Session store and management for stateful user interactions',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Session patterns enable stateful user experiences',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Worker patterns
  if (patternType === 'worker' || /new Worker|WorkerPool|worker.*process|worker_threads/i.test(content)) {
    const snippet = extractCodeSnippet(content, /new Worker|WorkerPool|worker.*process/i);
    if (snippet) {
      findings.push({
        name: 'Worker Pool Pattern',
        tag: 'worker',
        type: 'pattern',
        filePath: path,
        description: 'Worker pool for parallel processing and CPU-intensive tasks',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Worker patterns enable parallel processing and better resource utilization',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Scheduler patterns
  if (patternType === 'scheduler' || /cron\.|schedule\.|node-cron|Scheduler|setInterval/i.test(content)) {
    const snippet = extractCodeSnippet(content, /cron\.|schedule\.|Scheduler/i);
    if (snippet) {
      findings.push({
        name: 'Job Scheduler',
        tag: 'scheduler',
        type: 'pattern',
        filePath: path,
        description: 'Cron-based scheduler for recurring tasks and maintenance jobs',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Scheduler patterns automate recurring tasks',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Webhook patterns
  if (patternType === 'webhook' || /webhook|POST.*\/webhook|verifySignature.*webhook/i.test(content)) {
    const snippet = extractCodeSnippet(content, /webhook|verifySignature/i);
    if (snippet) {
      findings.push({
        name: 'Webhook Handler',
        tag: 'webhook',
        type: 'pattern',
        filePath: path,
        description: 'Webhook receiver with signature verification and event processing',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Webhook patterns enable real-time integrations',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Config patterns (plugin system, registry)
  if (/config.*plugins|plugin.*registry|loadPlugin|registerPlugin|PluginManager/i.test(content)) {
    const exports = extractExports(content);
    if (exports.length > 3) {
      findings.push({
        name: 'Plugin Registry System',
        tag: 'plugin',
        type: 'architecture',
        filePath: path,
        description: `Plugin registry with ${exports.length} exported plugins/hooks`,
        codeSnippet: extractCodeSnippet(content, /export|module\.exports/i),
        classification: 'INTERESTING',
        reason: 'Plugin systems provide extensibility and modularity',
        mapsTo: 'General',
        confidence: 0.6,
      });
    }
  }

  // Utility functions from helpers/utils files
  if ((path.includes('/utils/') || path.includes('/helpers/')) && !path.includes('.test.')) {
    const exports = extractExports(content);
    if (exports.length > 0) {
      const sampleExports = exports.slice(0, 5).join(', ');
      findings.push({
        name: `Utility Functions: ${sampleExports}`,
        tag: 'config',
        type: 'utility',
        filePath: path,
        description: `Helper utilities (${exports.length} exports): ${sampleExports}`,
        codeSnippet: extractCodeSnippet(content, /export function|export const/i),
        classification: 'INTERESTING',
        reason: 'Utility functions provide reusable logic patterns',
        mapsTo: 'General',
        confidence: 0.5,
      });
    }
  }

  return findings;
}

/**
 * DEDUPLICATION
 * Group findings by (tag + first 3 words of name), keep longest snippet
 * Exception: keep all findings for certain types (agents, skills, hooks)
 */
function deduplicateFindings(findings: Finding[]): Finding[] {
  const keepAll: Finding[] = [];
  const dedupCandidates: Finding[] = [];

  // Separate findings that should never be deduplicated
  for (const finding of findings) {
    if (finding.name.startsWith('AI Agent:') ||
        finding.name.startsWith('AI Skill:') ||
        finding.name.startsWith('Git/System Hook:') ||
        finding.name.startsWith('Utility Functions:')) {
      keepAll.push(finding);
    } else {
      dedupCandidates.push(finding);
    }
  }

  // Deduplicate the rest
  const groups = new Map<string, Finding[]>();
  for (const finding of dedupCandidates) {
    const nameWords = finding.name.split(/\s+/).slice(0, 3).join(' ');
    const key = `${finding.tag}:${nameWords}`;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)!.push(finding);
  }

  const deduplicated: Finding[] = [...keepAll];
  for (const group of groups.values()) {
    // Keep the finding with the longest code snippet
    const best = group.reduce((prev, curr) =>
      (curr.codeSnippet?.length || 0) > (prev.codeSnippet?.length || 0) ? curr : prev
    );
    deduplicated.push(best);
  }

  return deduplicated;
}

/**
 * HELPER FUNCTIONS
 */

function getExtension(path: string): string {
  const match = path.match(/\.[^.]+$/);
  return match ? match[0] : '';
}

function extractImports(content: string): string[] {
  const imports: string[] = [];

  // ES6 imports: import ... from 'module'
  const es6Pattern = /import\s+.*?from\s+['"]([^'"]+)['"]/g;
  let match;
  while ((match = es6Pattern.exec(content)) !== null) {
    imports.push(match[1]);
  }

  // CommonJS: require('module')
  const cjsPattern = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = cjsPattern.exec(content)) !== null) {
    imports.push(match[1]);
  }

  // Python imports: import module, from module import
  const pythonPattern = /^(?:import|from)\s+([\w.]+)/gm;
  while ((match = pythonPattern.exec(content)) !== null) {
    imports.push(match[1]);
  }

  return imports;
}

function parseSimpleYaml(content: string): any {
  // Very basic YAML parser for key: value pairs
  const result: any = {};
  const lines = content.split('\n');
  let currentKey = '';
  let currentArray: any[] = [];

  for (const line of lines) {
    const keyMatch = line.match(/^(\w+):\s*(.*)$/);
    if (keyMatch) {
      if (currentKey && currentArray.length > 0) {
        result[currentKey] = currentArray;
        currentArray = [];
      }
      currentKey = keyMatch[1];
      const value = keyMatch[2].trim();
      if (value && value !== '[]' && value !== '{}') {
        result[currentKey] = value;
        currentKey = '';
      } else if (value === '[]') {
        result[currentKey] = [];
        currentKey = '';
      }
    } else if (line.trim().startsWith('-') && currentKey) {
      const value = line.trim().slice(1).trim();
      currentArray.push(value);
    }
  }

  if (currentKey && currentArray.length > 0) {
    result[currentKey] = currentArray;
  }

  return result;
}

function extractSectionSnippet(content: string, pattern: RegExp): string {
  const lines = content.split('\n');
  const startIndex = lines.findIndex((line) => pattern.test(line));
  if (startIndex === -1) {
    return content.slice(0, 500);
  }

  // Extract section (until next heading or 20 lines)
  let endIndex = startIndex + 1;
  for (; endIndex < lines.length && endIndex < startIndex + 20; endIndex++) {
    if (lines[endIndex].match(/^#+\s+/)) {
      break;
    }
  }

  return lines.slice(startIndex, endIndex).join('\n');
}

/**
 * Extract code snippet around a pattern match (5-20 lines)
 */
function extractCodeSnippet(content: string, pattern: RegExp): string {
  const lines = content.split('\n');
  const matchIndex = lines.findIndex((line) => pattern.test(line));

  if (matchIndex === -1) {
    // No match, return first 10 lines if content is short
    return lines.slice(0, Math.min(10, lines.length)).join('\n');
  }

  // Extract 2 lines before + 10 lines after match (up to 15 lines total)
  const start = Math.max(0, matchIndex - 2);
  const end = Math.min(lines.length, matchIndex + 13);

  return lines.slice(start, end).join('\n');
}

/**
 * Extract exported function/class names from code
 */
export function extractExports(content: string): string[] {
  const exports: string[] = [];

  // Match ES6 exports: export function foo, export const bar, export class Baz
  const es6Pattern = /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g;
  let match;
  while ((match = es6Pattern.exec(content)) !== null) {
    exports.push(match[1]);
  }

  // Match CommonJS: module.exports = { foo, bar }
  const cjsPattern = /module\.exports\s*=\s*\{([^}]+)\}/;
  const cjsMatch = content.match(cjsPattern);
  if (cjsMatch) {
    const names = cjsMatch[1]
      .split(',')
      .map((s) => s.trim().split(':')[0].trim())
      .filter((s) => s && /^[a-zA-Z_$]/.test(s));
    exports.push(...names);
  }

  return [...new Set(exports)]; // Remove duplicates
}

/**
 * Detect pattern type from filename and content
 */
export function detectPatternType(name: string, content: string): NormalizedTag | null {
  const lower = name.toLowerCase();

  // Class/function name patterns
  if (/class\s+(Cache|CacheManager|MemoryCache)/i.test(content)) return 'caching';
  if (/class\s+(Queue|JobQueue|TaskQueue)/i.test(content)) return 'queue';
  if (/class\s+(Worker|WorkerPool)/i.test(content)) return 'worker';
  if (/class\s+(Middleware|MiddlewareChain)/i.test(content)) return 'middleware';
  if (/class\s+(Hook|HookRegistry|EventEmitter)/i.test(content)) return 'plugin';
  if (/class\s+(Plugin|PluginManager)/i.test(content)) return 'plugin';
  if (/class\s+(RateLimiter|TokenBucket)/i.test(content)) return 'rate-limit';
  if (/class\s+(CircuitBreaker|Retry)/i.test(content)) return 'retry';
  if (/class\s+(Scheduler|CronJob)/i.test(content)) return 'scheduler';
  if (/class\s+(Session|SessionStore)/i.test(content)) return 'session';
  if (/class\s+(Auth|Authenticator|PassportStrategy)/i.test(content)) return 'auth';
  if (/class\s+(WebhookHandler|WebhookValidator)/i.test(content)) return 'webhook';
  if (/class\s+(Logger|LogManager)/i.test(content)) return 'logging';
  if (/class\s+(ApiClient|HttpClient)/i.test(content)) return 'api-client';
  if (/class\s+(Database|Connection|Repository)/i.test(content)) return 'database';

  // Path-based detection
  if (lower.includes('auth')) return 'auth';
  if (lower.includes('queue')) return 'queue';
  if (lower.includes('retry')) return 'retry';
  if (lower.includes('cache')) return 'caching';
  if (lower.includes('middleware')) return 'middleware';
  if (lower.includes('webhook')) return 'webhook';
  if (lower.includes('plugin')) return 'plugin';
  if (lower.includes('worker')) return 'worker';
  if (lower.includes('scheduler')) return 'scheduler';
  if (lower.includes('session')) return 'session';
  if (lower.includes('rate') || lower.includes('limit')) return 'rate-limit';
  if (lower.includes('log')) return 'logging';
  if (lower.includes('monitor')) return 'monitoring';
  if (lower.includes('config')) return 'config';
  if (lower.includes('database') || lower.includes('db')) return 'database';
  if (lower.includes('realtime') || lower.includes('real-time')) return 'real-time';
  if (lower.includes('payment')) return 'payments';
  if (lower.includes('api') && lower.includes('client')) return 'api-client';

  return null;
}
