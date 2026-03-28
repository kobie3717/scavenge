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

  // Detect pattern type from filename/content
  const patternType = detectPatternType(path, content);

  // Queue patterns
  if (patternType === 'queue' || /new Queue|Bull|BullMQ|QueueManager|JobQueue/i.test(content)) {
    const snippet = extractCodeSnippet(content, /new Queue|Bull|BullMQ/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Job Queue Implementation',
        tag: 'queue',
        type: 'pattern',
        filePath: path,
        description: 'Background job queue with Bull/BullMQ for async task processing',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Queue patterns enable reliable async task processing and worker pools',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Cache patterns
  if (patternType === 'caching' || /cache\.get|cache\.set|new Cache|CacheManager|Redis.*\.get/i.test(content)) {
    const snippet = extractCodeSnippet(content, /cache\.|new Cache|CacheManager/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Cache Layer Implementation',
        tag: 'caching',
        type: 'pattern',
        filePath: path,
        description: 'Caching layer for performance optimization (Redis/in-memory)',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Cache patterns reduce latency and database load',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Middleware patterns
  if (patternType === 'middleware' || /app\.use\(|router\.use\(|middleware.*chain|\.middleware\(/i.test(content)) {
    const snippet = extractCodeSnippet(content, /app\.use\(|router\.use\(/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Middleware Chain Pattern',
        tag: 'middleware',
        type: 'pattern',
        filePath: path,
        description: 'Request processing middleware chain with plugin architecture',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Middleware patterns provide composable request/response processing',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Hook patterns
  if (patternType === 'plugin' || /\.on\(|\.hook\(|hooks\s*[:=]|registerHook|HookRegistry/i.test(content)) {
    const snippet = extractCodeSnippet(content, /\.on\(|\.hook\(|hooks\s*[:=]/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Event Hook System',
        tag: 'plugin',
        type: 'pattern',
        filePath: path,
        description: 'Event-driven hook system for extensibility and plugin architecture',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Hook systems enable decoupled, extensible architectures',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Retry patterns
  if (patternType === 'retry' || /retry\(|exponentialBackoff|RetryPolicy|p-retry|async-retry/i.test(content)) {
    const snippet = extractCodeSnippet(content, /retry\(|exponentialBackoff|RetryPolicy/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Retry Pattern with Backoff',
        tag: 'retry',
        type: 'pattern',
        filePath: path,
        description: 'Retry mechanism with exponential backoff for resilient operations',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Retry patterns improve reliability in distributed systems',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Rate limiting patterns
  if (patternType === 'rate-limit' || /rateLimiter|express-rate-limit|rate.*limit|TokenBucket|SlidingWindow/i.test(content)) {
    const snippet = extractCodeSnippet(content, /rateLimiter|rate.*limit|TokenBucket/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Rate Limiting Strategy',
        tag: 'rate-limit',
        type: 'pattern',
        filePath: path,
        description: 'Rate limiting implementation to prevent abuse and ensure fair usage',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Rate limiting protects APIs from overload and abuse',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Auth patterns
  if (patternType === 'auth' || /passport\.|jwt\.|authenticate|verifyToken|authMiddleware/i.test(content)) {
    const snippet = extractCodeSnippet(content, /passport\.|jwt\.|authenticate|verifyToken/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Authentication Strategy',
        tag: 'auth',
        type: 'pattern',
        filePath: path,
        description: 'Authentication implementation with JWT/Passport',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Auth patterns secure API endpoints and manage user sessions',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Session patterns
  if (patternType === 'session' || /express-session|SessionStore|session\.|new Session/i.test(content)) {
    const snippet = extractCodeSnippet(content, /express-session|SessionStore|session\./i);
    if (snippet) {
      const finding: Finding = {
        name: 'Session Management',
        tag: 'session',
        type: 'pattern',
        filePath: path,
        description: 'Session store and management for stateful user interactions',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Session patterns enable stateful user experiences',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Worker patterns
  if (patternType === 'worker' || /new Worker|WorkerPool|worker.*process|worker_threads/i.test(content)) {
    const snippet = extractCodeSnippet(content, /new Worker|WorkerPool|worker.*process/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Worker Pool Pattern',
        tag: 'worker',
        type: 'pattern',
        filePath: path,
        description: 'Worker pool for parallel processing and CPU-intensive tasks',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Worker patterns enable parallel processing and better resource utilization',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Scheduler patterns
  if (patternType === 'scheduler' || /cron\.|schedule\.|node-cron|Scheduler|setInterval/i.test(content)) {
    const snippet = extractCodeSnippet(content, /cron\.|schedule\.|Scheduler/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Job Scheduler',
        tag: 'scheduler',
        type: 'pattern',
        filePath: path,
        description: 'Cron-based scheduler for recurring tasks and maintenance jobs',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Scheduler patterns automate recurring tasks',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Webhook patterns
  if (patternType === 'webhook' || /webhook|POST.*\/webhook|verifySignature.*webhook/i.test(content)) {
    const snippet = extractCodeSnippet(content, /webhook|verifySignature/i);
    if (snippet) {
      const finding: Finding = {
        name: 'Webhook Handler',
        tag: 'webhook',
        type: 'pattern',
        filePath: path,
        description: 'Webhook receiver with signature verification and event processing',
        codeSnippet: snippet,
        classification: 'INTERESTING',
        reason: 'Webhook patterns enable real-time integrations',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Config patterns (plugin system, registry)
  if (/config.*plugins|plugin.*registry|loadPlugin|registerPlugin|PluginManager/i.test(content)) {
    const exports = extractExports(content);
    if (exports.length > 3) {
      const finding: Finding = {
        name: 'Plugin Registry System',
        tag: 'plugin',
        type: 'architecture',
        filePath: path,
        description: `Plugin registry with ${exports.length} exported plugins/hooks`,
        codeSnippet: extractCodeSnippet(content, /export|module\.exports/i),
        classification: 'INTERESTING',
        reason: 'Plugin systems provide extensibility and modularity',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  // Utility functions from helpers/utils files
  if ((path.includes('/utils/') || path.includes('/helpers/')) && !path.includes('.test.')) {
    const exports = extractExports(content);
    if (exports.length > 0) {
      const sampleExports = exports.slice(0, 5).join(', ');
      const finding: Finding = {
        name: `Utility Functions: ${sampleExports}`,
        tag: 'config',
        type: 'utility',
        filePath: path,
        description: `Helper utilities (${exports.length} exports): ${sampleExports}`,
        codeSnippet: extractCodeSnippet(content, /export function|export const/i),
        classification: 'INTERESTING',
        reason: 'Utility functions provide reusable logic patterns',
        mapsTo: 'General',
      };
      findings.push(compareAgainstManifest(finding, manifest));
    }
  }

  return findings;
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
