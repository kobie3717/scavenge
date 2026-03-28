// src/deps.ts
// Dependency diffing and comparison

import type { DependencyDiff, Manifest } from './types.js';

/**
 * Known alternative packages (maps popular packages to their alternatives)
 */
const KNOWN_ALTERNATIVES: Record<string, string[]> = {
  // Web frameworks
  express: ['fastify', 'koa', 'hono', 'hapi'],
  fastify: ['express', 'koa', 'hono'],
  koa: ['express', 'fastify', 'hono'],

  // Testing
  jest: ['vitest', 'mocha', 'ava'],
  vitest: ['jest', 'mocha'],
  mocha: ['jest', 'vitest', 'ava'],
  chai: ['expect', 'should'],

  // Bundlers
  webpack: ['vite', 'rollup', 'esbuild', 'parcel'],
  vite: ['webpack', 'rollup', 'esbuild'],
  rollup: ['webpack', 'vite', 'esbuild'],
  esbuild: ['webpack', 'vite', 'rollup'],

  // ORMs
  sequelize: ['prisma', 'typeorm', 'drizzle-orm', 'mongoose'],
  prisma: ['sequelize', 'typeorm', 'drizzle-orm'],
  typeorm: ['sequelize', 'prisma', 'drizzle-orm'],
  mongoose: ['sequelize', 'prisma', 'typeorm'],

  // HTTP clients
  axios: ['got', 'node-fetch', 'undici', 'ky'],
  got: ['axios', 'node-fetch', 'undici'],
  'node-fetch': ['axios', 'got', 'undici'],

  // Validation
  joi: ['zod', 'yup', 'ajv'],
  zod: ['joi', 'yup', 'ajv'],
  yup: ['joi', 'zod', 'ajv'],

  // State management
  redux: ['zustand', 'jotai', 'recoil', 'mobx'],
  zustand: ['redux', 'jotai', 'recoil'],
  jotai: ['redux', 'zustand', 'recoil'],
  mobx: ['redux', 'zustand', 'jotai'],

  // Date/time
  moment: ['dayjs', 'date-fns', 'luxon'],
  dayjs: ['moment', 'date-fns', 'luxon'],
  'date-fns': ['moment', 'dayjs', 'luxon'],

  // CSS-in-JS
  'styled-components': ['emotion', 'linaria', 'vanilla-extract'],
  emotion: ['styled-components', 'linaria'],

  // Database clients
  pg: ['postgres', 'pg-promise'],
  mysql: ['mysql2'],
  mysql2: ['mysql'],

  // Logging
  winston: ['pino', 'bunyan', 'log4js'],
  pino: ['winston', 'bunyan'],
  bunyan: ['winston', 'pino'],

  // Process managers
  pm2: ['forever', 'nodemon', 'systemd'],

  // CLI
  commander: ['yargs', 'meow', 'cac'],
  yargs: ['commander', 'meow'],
};

/**
 * Compare their package.json against manifest stack
 * Returns diff with new, alternative, and shared dependencies
 */
export function diffDependencies(
  theirPkgJson: any,
  manifest: Manifest
): DependencyDiff {
  const shared: DependencyDiff['shared'] = [];
  const newDeps: DependencyDiff['new'] = [];
  const alternative: DependencyDiff['alternative'] = [];

  if (!theirPkgJson) {
    return { shared, new: newDeps, alternative };
  }

  // Combine dependencies and devDependencies
  const allTheirDeps = {
    ...theirPkgJson.dependencies,
    ...theirPkgJson.devDependencies,
  };

  // Build map of our stack (lowercase for case-insensitive comparison)
  const ourStackMap = new Map<string, boolean>();
  for (const item of manifest.stack) {
    ourStackMap.set(item.toLowerCase(), true);
  }

  // Process each dependency
  for (const [name, version] of Object.entries(allTheirDeps)) {
    const lowerName = name.toLowerCase();

    // Check if we already have this in our stack
    if (ourStackMap.has(lowerName)) {
      shared.push({
        name,
        ourVersion: 'unknown',
        theirVersion: version as string,
      });
      continue;
    }

    // Check if this is an alternative to something in our stack
    const replacesOurs = findAlternative(name, manifest.stack);
    if (replacesOurs) {
      alternative.push({
        name,
        replacesOurs,
        version: version as string,
      });
      continue;
    }

    // New dependency - try to guess purpose
    const purpose = guessPurpose(name);
    newDeps.push({
      name,
      version: version as string,
      purpose,
    });
  }

  // Return only new + alternative (skip shared + irrelevant)
  return {
    shared: [], // Skip shared in output
    new: newDeps,
    alternative,
  };
}

/**
 * Check if package is an alternative to something in our stack
 */
function findAlternative(pkgName: string, ourStack: string[]): string | null {
  const lowerName = pkgName.toLowerCase();

  // Check if any of our stack items have this as a known alternative
  for (const ourPkg of ourStack) {
    const lowerOurPkg = ourPkg.toLowerCase();
    const alternatives = KNOWN_ALTERNATIVES[lowerOurPkg];

    if (alternatives && alternatives.includes(lowerName)) {
      return ourPkg;
    }
  }

  return null;
}

/**
 * Guess purpose of dependency from its name
 */
function guessPurpose(pkgName: string): string | undefined {
  const lower = pkgName.toLowerCase();

  // Test/dev tools
  if (
    lower.includes('test') ||
    lower.includes('jest') ||
    lower.includes('vitest') ||
    lower.includes('mocha')
  ) {
    return 'testing';
  }

  // Build tools
  if (
    lower.includes('webpack') ||
    lower.includes('vite') ||
    lower.includes('rollup') ||
    lower.includes('esbuild') ||
    lower.includes('build')
  ) {
    return 'build tool';
  }

  // Type definitions
  if (lower.startsWith('@types/')) {
    return 'TypeScript types';
  }

  // Database
  if (
    lower.includes('db') ||
    lower.includes('database') ||
    lower.includes('sql') ||
    lower.includes('mongo') ||
    lower.includes('redis') ||
    lower.includes('orm')
  ) {
    return 'database';
  }

  // Auth
  if (
    lower.includes('auth') ||
    lower.includes('jwt') ||
    lower.includes('passport') ||
    lower.includes('oauth')
  ) {
    return 'authentication';
  }

  // HTTP/API
  if (
    lower.includes('axios') ||
    lower.includes('fetch') ||
    lower.includes('http') ||
    lower.includes('api') ||
    lower.includes('client')
  ) {
    return 'HTTP client';
  }

  // Logging
  if (
    lower.includes('log') ||
    lower.includes('winston') ||
    lower.includes('pino')
  ) {
    return 'logging';
  }

  // Validation
  if (
    lower.includes('valid') ||
    lower.includes('joi') ||
    lower.includes('zod') ||
    lower.includes('yup')
  ) {
    return 'validation';
  }

  // CLI
  if (
    lower.includes('cli') ||
    lower.includes('command') ||
    lower.includes('yargs')
  ) {
    return 'CLI tool';
  }

  // Utils
  if (
    lower.includes('util') ||
    lower.includes('helper') ||
    lower.includes('lodash')
  ) {
    return 'utility';
  }

  // Date/time
  if (
    lower.includes('date') ||
    lower.includes('time') ||
    lower.includes('moment') ||
    lower.includes('dayjs')
  ) {
    return 'date/time';
  }

  // Crypto
  if (lower.includes('crypto') || lower.includes('bcrypt')) {
    return 'cryptography';
  }

  // Queue/messaging
  if (
    lower.includes('queue') ||
    lower.includes('bull') ||
    lower.includes('rabbit') ||
    lower.includes('kafka')
  ) {
    return 'queue/messaging';
  }

  // Cache
  if (lower.includes('cache')) {
    return 'caching';
  }

  // WebSocket/real-time
  if (
    lower.includes('socket') ||
    lower.includes('ws') ||
    lower.includes('realtime')
  ) {
    return 'real-time';
  }

  // Config
  if (lower.includes('config') || lower.includes('dotenv')) {
    return 'configuration';
  }

  return undefined;
}
