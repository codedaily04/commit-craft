import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import simpleGit from 'simple-git';

let tempRepo: string;
let bareRemote: string;
let originalCwd: string;

function gitExec(cmd: string, cwd: string): string {
  return execSync(cmd, { cwd, encoding: 'utf-8' }).trim();
}

describe('Git Integration (src/git.ts & simple-git)', () => {
  beforeEach(() => {
    vi.resetModules();
    originalCwd = process.cwd();
    tempRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-git-repo-'));
    bareRemote = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-git-remote-'));

    gitExec('git init -b main', tempRepo);
    gitExec('git config user.email "test@example.com"', tempRepo);
    gitExec('git config user.name "Test User"', tempRepo);
    fs.writeFileSync(path.join(tempRepo, 'README.md'), '# Init\n');
    gitExec('git add README.md', tempRepo);
    gitExec('git commit -m "chore: initial commit"', tempRepo);

    gitExec('git init --bare -b main', bareRemote);
    gitExec(`git remote add origin "${bareRemote}"`, tempRepo);
    gitExec('git push -u origin main', tempRepo);

    process.chdir(tempRepo);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempRepo, { recursive: true, force: true });
    fs.rmSync(bareRemote, { recursive: true, force: true });
  });

  it('retrieves staged diff without including unstaged changes', async () => {
    const { getStagedDiff } = await import('../src/git');
    fs.writeFileSync(path.join(tempRepo, 'staged.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(tempRepo, 'unstaged.ts'), 'export const b = 2;\n');
    gitExec('git add staged.ts', tempRepo);

    const diff = await getStagedDiff();
    expect(diff).toContain('staged.ts');
    expect(diff).not.toContain('unstaged.ts');
  });

  it('returns empty string when nothing is staged', async () => {
    const { getStagedDiff } = await import('../src/git');
    fs.writeFileSync(path.join(tempRepo, 'unstaged.ts'), 'export const b = 2;\n');
    const diff = await getStagedDiff();
    expect(diff).toBe('');
  });

  it('retrieves commit log ahead of base branch', async () => {
    const { getCommitLog } = await import('../src/git');
    gitExec('git checkout -b feature/test', tempRepo);
    fs.writeFileSync(path.join(tempRepo, 'feat.ts'), 'export const x = 1;\n');
    gitExec('git add feat.ts', tempRepo);
    gitExec('git commit -m "feat: add x"', tempRepo);

    const log = await getCommitLog('main');
    expect(log).toContain('feat: add x');
  });

  it('returns empty commit log when no commits are ahead of base branch', async () => {
    const { getCommitLog } = await import('../src/git');
    const log = await getCommitLog('main');
    expect(log).toBe('');
  });

  it('throws on invalid base branch', async () => {
    const { getCommitLog } = await import('../src/git');
    await expect(getCommitLog('nonexistent-branch')).rejects.toThrow();
  });

  it('commits only staged files and pushes to local bare remote', async () => {
    const git = simpleGit(tempRepo);
    fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(tempRepo, 'b.ts'), 'export const b = 2;\n');
    await git.add(['a.ts']);
    await git.commit('feat: add a');
    await git.push();

    const status = await git.status();
    expect(status.not_added).toContain('b.ts');

    const remoteLog = gitExec('git log -1 --pretty=%s', bareRemote);
    expect(remoteLog).toBe('feat: add a');
  });
});
