// src/github.ts
// GitHub API client using @octokit/rest

import { Octokit } from '@octokit/rest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
import type { RepoMetadata } from './types.js';

/**
 * Create Octokit client with token from param, env var, or gh CLI fallback
 */
export function createClient(token?: string): Octokit {
  let authToken = token;

  if (!authToken) {
    // Try GITHUB_TOKEN env var
    authToken = process.env.GITHUB_TOKEN;
  }

  if (!authToken) {
    // Fallback to gh CLI
    try {
      // Try reading from gh config directly
      const fs = require('fs');
      const os = require('os');
      const path = require('path');
      const hostsFile = path.join(os.homedir(), '.config', 'gh', 'hosts.yml');
      if (fs.existsSync(hostsFile)) {
        const content = fs.readFileSync(hostsFile, 'utf-8');
        const tokenMatch = content.match(/oauth_token:\s*(.+)/);
        if (tokenMatch) authToken = tokenMatch[1].trim();
      }
    } catch (error) {
      console.warn('Warning: No GitHub token found (gh CLI failed). API will be rate-limited.');
    }
  }

  return new Octokit({
    auth: authToken,
  });
}

/**
 * Get repository metadata
 */
export async function getRepoMetadata(
  owner: string,
  repo: string,
  token?: string
): Promise<RepoMetadata> {
  const octokit = createClient(token);

  try {
    // Get repo info
    const { data } = await octokit.repos.get({ owner, repo });

    // Get latest commit SHA from default branch
    const { data: branchData } = await octokit.repos.getBranch({
      owner,
      repo,
      branch: data.default_branch,
    });

    return {
      owner,
      repo,
      description: data.description || '',
      stars: data.stargazers_count,
      language: data.language || 'unknown',
      topics: data.topics || [],
      createdAt: data.created_at,
      updatedAt: data.updated_at,
      defaultBranch: data.default_branch,
      sha: branchData.commit.sha.substring(0, 12), // 12-char short SHA
    };
  } catch (error: any) {
    if (error.status === 404) {
      throw new Error(`Repository ${owner}/${repo} not found`);
    }
    if (error.status === 403 && error.message.includes('rate limit')) {
      console.warn('Warning: GitHub API rate limit exceeded');
      throw new Error('GitHub API rate limit exceeded. Try again later or set GITHUB_TOKEN.');
    }
    throw error;
  }
}

/**
 * Get all file paths in repository (recursive tree)
 */
export async function getFileTree(
  owner: string,
  repo: string,
  branch: string,
  token?: string
): Promise<string[]> {
  const octokit = createClient(token);

  try {
    const { data } = await octokit.git.getTree({
      owner,
      repo,
      tree_sha: branch,
      recursive: 'true', // Get all files recursively
    });

    // Filter for blobs (files), exclude trees (directories)
    return data.tree
      .filter((item) => item.type === 'blob' && item.path)
      .map((item) => item.path!);
  } catch (error: any) {
    if (error.status === 404) {
      return [];
    }
    if (error.status === 403 && error.message.includes('rate limit')) {
      console.warn('Warning: GitHub API rate limit exceeded while fetching file tree');
      return [];
    }
    console.warn(`Warning: Failed to fetch file tree: ${error.message}`);
    return [];
  }
}

/**
 * Get file content from repository
 */
export async function getFileContent(
  owner: string,
  repo: string,
  path: string,
  branch?: string,
  token?: string
): Promise<string | null> {
  const octokit = createClient(token);

  try {
    const { data } = await octokit.repos.getContent({
      owner,
      repo,
      path,
      ref: branch,
    });

    // Check if it's a file (not a directory)
    if ('content' in data && data.type === 'file') {
      // Decode base64 content
      return Buffer.from(data.content, 'base64').toString('utf-8');
    }

    return null;
  } catch (error: any) {
    if (error.status === 404) {
      return null;
    }
    if (error.status === 403 && error.message.includes('rate limit')) {
      console.warn('Warning: GitHub API rate limit exceeded while fetching file content');
      return null;
    }
    console.warn(`Warning: Failed to fetch file ${path}: ${error.message}`);
    return null;
  }
}

/**
 * Get README content (first 150 lines)
 */
export async function getReadme(
  owner: string,
  repo: string,
  token?: string
): Promise<string> {
  const octokit = createClient(token);

  try {
    const { data } = await octokit.repos.getReadme({
      owner,
      repo,
    });

    // Decode base64 content
    const content = Buffer.from(data.content, 'base64').toString('utf-8');

    // Return first 150 lines
    const lines = content.split('\n');
    return lines.slice(0, 150).join('\n');
  } catch (error: any) {
    if (error.status === 404) {
      return '';
    }
    if (error.status === 403 && error.message.includes('rate limit')) {
      console.warn('Warning: GitHub API rate limit exceeded while fetching README');
      return '';
    }
    return '';
  }
}

/**
 * Get package.json content (parsed)
 */
export async function getPackageJson(
  owner: string,
  repo: string,
  token?: string
): Promise<any | null> {
  const content = await getFileContent(owner, repo, 'package.json', undefined, token);

  if (!content) {
    return null;
  }

  try {
    return JSON.parse(content);
  } catch (error) {
    console.warn('Warning: Failed to parse package.json');
    return null;
  }
}

/**
 * Search GitHub repos matching query
 */
export async function searchRepos(
  query: string,
  options?: { minStars?: number; limit?: number; language?: string }
): Promise<Array<{ owner: string; repo: string; stars: number; description: string; language: string }>> {
  const octokit = createClient();
  const minStars = options?.minStars ?? 100;
  const limit = options?.limit ?? 10;

  try {
    // Build search query with filters
    let searchQuery = query;
    if (minStars > 0) {
      searchQuery += ` stars:>=${minStars}`;
    }
    if (options?.language) {
      searchQuery += ` language:${options.language}`;
    }

    const { data } = await octokit.search.repos({
      q: searchQuery,
      sort: 'stars',
      order: 'desc',
      per_page: Math.min(limit, 100), // GitHub API max is 100
    });

    return data.items.slice(0, limit)
      .filter(item => item.owner) // Filter out items with null owner
      .map(item => ({
        owner: item.owner!.login,
        repo: item.name,
        stars: item.stargazers_count,
        description: item.description || '',
        language: item.language || 'unknown',
      }));
  } catch (error: any) {
    if (error.status === 403 && error.message.includes('rate limit')) {
      throw new Error('GitHub API rate limit exceeded. Try again later or set GITHUB_TOKEN.');
    }
    throw new Error(`GitHub search failed: ${error.message}`);
  }
}
