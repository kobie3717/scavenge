// src/manifest.ts
// Manifest loading and comparison logic

import { readFileSync, existsSync } from 'fs';
import type { Manifest, Finding, Classification } from './types.js';

/**
 * Load manifest from file or return default empty manifest
 */
export function loadManifest(path?: string): Manifest {
  const manifestPath =
    path || process.env.SCAVENGE_MANIFEST || './manifest.json';

  // If file doesn't exist, return default empty manifest
  if (!existsSync(manifestPath)) {
    return getDefaultManifest();
  }

  try {
    const content = readFileSync(manifestPath, 'utf-8');
    const parsed = JSON.parse(content);

    // Validate required fields
    if (!parsed.version || !parsed.stack || !parsed.projects) {
      console.warn(
        `Warning: Invalid manifest at ${manifestPath}, using defaults`
      );
      return getDefaultManifest();
    }

    return {
      version: parsed.version,
      lastUpdated: parsed.lastUpdated || new Date().toISOString(),
      stack: parsed.stack || [],
      projects: parsed.projects || {},
      interests: parsed.interests || [],
      have: parsed.have || [],
      gaps: parsed.gaps || [],
    };
  } catch (error: any) {
    console.warn(
      `Warning: Failed to parse manifest at ${manifestPath}: ${error.message}`
    );
    return getDefaultManifest();
  }
}

/**
 * Get default empty manifest
 */
function getDefaultManifest(): Manifest {
  return {
    version: '1.0',
    lastUpdated: new Date().toISOString(),
    stack: [],
    projects: {},
    interests: [],
    have: [],
    gaps: [],
  };
}

/**
 * Compare finding against manifest and adjust classification
 * - Finding overlaps with manifest.have → lower to SKIP
 * - Finding addresses manifest.gaps → boost to GRAB_NOW
 * - Finding matches manifest.interests → boost relevance
 * - Finding uses tech from manifest.stack → boost adoptability
 */
export function compareAgainstManifest(
  finding: Finding,
  manifest: Manifest
): Finding {
  let classification = finding.classification;
  const adjustments: string[] = [];

  // Check if finding overlaps with existing capabilities (have)
  if (manifest.have.length > 0) {
    const overlap = manifest.have.some((capability) =>
      findingMatchesCapability(finding, capability)
    );

    if (overlap) {
      classification = 'SKIP';
      adjustments.push('overlaps with existing capability');
    }
  }

  // Check if finding addresses a gap (higher priority)
  if (manifest.gaps.length > 0) {
    const addressesGap = manifest.gaps.some((gap) =>
      findingMatchesCapability(finding, gap)
    );

    if (addressesGap) {
      classification = 'GRAB_NOW';
      adjustments.push('addresses known gap');
    }
  }

  // Check if finding matches interests (boost to GRAB_NOW if currently INTERESTING)
  if (manifest.interests.length > 0) {
    const matchesInterest = manifest.interests.some((interest) =>
      findingMatchesInterest(finding, interest)
    );

    if (matchesInterest && classification === 'INTERESTING') {
      classification = 'GRAB_NOW';
      adjustments.push('matches interest area');
    }
  }

  // Update reason with adjustments
  let reason = finding.reason;
  if (adjustments.length > 0) {
    reason = `${reason} (manifest: ${adjustments.join(', ')})`;
  }

  return {
    ...finding,
    classification,
    reason,
  };
}

/**
 * Check if finding matches a capability description
 */
function findingMatchesCapability(
  finding: Finding,
  capability: string
): boolean {
  const lowerCapability = capability.toLowerCase();
  const lowerName = finding.name.toLowerCase();
  const lowerDesc = finding.description.toLowerCase();
  const tag = finding.tag.toLowerCase();

  // Check for keyword overlap
  const keywords = lowerCapability.split(/\s+/);
  const matchCount = keywords.filter(
    (kw) =>
      kw.length > 3 &&
      (lowerName.includes(kw) || lowerDesc.includes(kw) || tag.includes(kw))
  ).length;

  // Match if 2+ keywords overlap
  return matchCount >= 2;
}

/**
 * Check if finding matches an interest area
 */
function findingMatchesInterest(finding: Finding, interest: string): boolean {
  const lowerInterest = interest.toLowerCase();
  const lowerName = finding.name.toLowerCase();
  const lowerDesc = finding.description.toLowerCase();
  const tag = finding.tag.toLowerCase();

  // Direct match in name, description, or tag
  return (
    lowerName.includes(lowerInterest) ||
    lowerDesc.includes(lowerInterest) ||
    tag.includes(lowerInterest)
  );
}

/**
 * Check if technology/dependency is in manifest stack
 */
export function isInStack(techName: string, manifest: Manifest): boolean {
  const lowerTech = techName.toLowerCase();
  return manifest.stack.some((item) => item.toLowerCase() === lowerTech);
}

/**
 * Get matching project name from manifest for a finding
 */
export function getMatchingProject(
  finding: Finding,
  manifest: Manifest
): string | null {
  const lowerName = finding.name.toLowerCase();
  const lowerDesc = finding.description.toLowerCase();

  for (const [projectName, projectDesc] of Object.entries(manifest.projects)) {
    const lowerProjectName = projectName.toLowerCase();
    const lowerProjectDesc = projectDesc.toLowerCase();

    // Check if finding relates to this project
    if (
      lowerName.includes(lowerProjectName) ||
      lowerDesc.includes(lowerProjectName) ||
      lowerDesc.includes(lowerProjectDesc)
    ) {
      return projectName;
    }
  }

  return null;
}
