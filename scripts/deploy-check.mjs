/**
 * Runs first in `npm run deploy`. Wrangler publishes whatever is in the folder,
 * so this stops the deploy unless the folder is exactly the `main` on GitHub
 * and CI has passed on that commit. Anything it cannot confirm also stops it.
 *
 * Git cannot see everything that shapes a build. Installed packages are
 * ignored, which is why `npm run deploy` runs `npm ci` after this: otherwise
 * the site is built by whatever versions were lying around, not the ones CI
 * tested. `.env` files are ignored too, and Next reads them at build time.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** "owner/repo" from a GitHub remote, over SSH or HTTPS. */
export function repoFromRemote(url) {
  return url.trim().match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] ?? null;
}

/** Every reason not to deploy; empty means go ahead. */
export function findProblems({ branch, changes, head, remoteHead, ci, envFiles = [] }) {
  const problems = [];
  if (branch !== 'main') problems.push(`You are on ${branch || 'no branch'}, not main.`);
  if (changes) problems.push(`There are uncommitted changes:\n${changes}`);
  if (envFiles.length > 0) {
    problems.push(`${envFiles.join(', ')} would change the build, and CI never saw ${envFiles.length === 1 ? 'it' : 'them'}. Move ${envFiles.length === 1 ? 'it' : 'them'} away first.`);
  }
  if (!remoteHead) problems.push('Could not read main from GitHub.');
  else if (head !== remoteHead) problems.push('This commit is not the latest main on GitHub. Pull or push first.');
  if (ci !== 'success') problems.push(`CI has not passed on this commit (${ci}).`);
  return problems;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', timeout: 30_000 }).trimEnd();

/** Result of the newest CI run for a push of this commit to main. */
async function ciResult(repo, head) {
  if (!repo) return 'origin is not a GitHub repository';
  try {
    const response = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${head}&branch=main&event=push&per_page=1`,
      { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) }
    );
    if (!response.ok) return `GitHub answered ${response.status}`;
    const [run] = (await response.json()).workflow_runs;
    return run ? (run.conclusion ?? run.status) : 'no run found';
  } catch {
    return 'could not reach GitHub';
  }
}

function remoteMain() {
  try {
    return git('ls-remote', 'origin', 'refs/heads/main').split('\t')[0];
  } catch {
    return '';
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const head = git('rev-parse', 'HEAD');
  const problems = findProblems({
    branch: git('branch', '--show-current'),
    // Named explicitly: a git config can hide untracked files from a plain status.
    changes: git('status', '--porcelain', '--untracked-files=normal'),
    envFiles: readdirSync('.').filter(name => name.startsWith('.env')),
    head,
    remoteHead: remoteMain(),
    ci: await ciResult(repoFromRemote(git('remote', 'get-url', 'origin')), head),
  });
  if (problems.length > 0) {
    console.error(`Not deploying:\n${problems.map(problem => `- ${problem}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`deploy-check: ${head.slice(0, 7)} is the latest main and passed CI`);
}
