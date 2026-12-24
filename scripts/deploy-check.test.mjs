import { describe, expect, it } from 'vitest';
import { findProblems, repoFromRemote } from './deploy-check.mjs';

const ready = { branch: 'main', changes: '', head: 'abc', remoteHead: 'abc', ci: 'success' };

describe('findProblems', () => {
  it('allows a clean, current main that passed CI', () => {
    expect(findProblems(ready)).toEqual([]);
  });

  it.each([
    ['another branch', { branch: 'feat/x' }, /feat\/x, not main/],
    ['a detached checkout', { branch: '' }, /no branch, not main/],
    ['uncommitted changes', { changes: ' M src/app/page.tsx' }, /src\/app\/page\.tsx/],
    ['a commit GitHub does not have as main', { remoteHead: 'def' }, /not the latest main/],
    ['GitHub being unreachable', { remoteHead: '' }, /Could not read main/],
    ['failed CI', { ci: 'failure' }, /failure/],
    ['CI still running', { ci: 'in_progress' }, /in_progress/],
    ['no CI run', { ci: 'no run found' }, /no run found/],
  ])('stops for %s', (_, change, message) => {
    const problems = findProblems({ ...ready, ...change });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(message);
  });

  it('stops for a .env file, which git ignores and the build reads', () => {
    const problems = findProblems({ ...ready, envFiles: ['.env.local'] });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/\.env\.local would change the build/);
  });

  it('reports every problem at once', () => {
    expect(findProblems({ branch: 'x', changes: '?? y', head: 'a', remoteHead: 'b', ci: 'failure' })).toHaveLength(4);
  });
});

describe('repoFromRemote', () => {
  it.each([
    ['git@github.com:owner/repo.git', 'owner/repo'],
    ['https://github.com/owner/repo.git', 'owner/repo'],
    ['https://github.com/owner/my.repo', 'owner/my.repo'],
    ['https://example.com/owner/repo.git', null],
  ])('%s', (url, repo) => expect(repoFromRemote(url)).toBe(repo));
});
