import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';

class ProcessExitError extends Error {
  constructor(public code: number) {
    super(`process.exit(${code})`);
  }
}

let tempRepo: string;
let bareRemote: string;
let originalCwd: string;

function gitExec(cmd: string, cwd: string): string {
  return execSync(cmd, { cwd, encoding: 'utf-8' }).trim();
}

function setupRepo(withRemote = true) {
  gitExec('git init -b main', tempRepo);
  gitExec('git config user.email "test@example.com"', tempRepo);
  gitExec('git config user.name "Test User"', tempRepo);
  fs.writeFileSync(path.join(tempRepo, 'README.md'), '# Init\n');
  gitExec('git add README.md', tempRepo);
  gitExec('git commit -m "chore: initial commit"', tempRepo);

  if (withRemote) {
    gitExec('git init --bare -b main', bareRemote);
    gitExec(`git remote add origin "${bareRemote}"`, tempRepo);
    gitExec('git push -u origin main', tempRepo);
  }
}

describe('CLI Commands (commit, split, pr)', () => {
  beforeEach(() => {
    originalCwd = process.cwd();
    tempRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-cmd-repo-'));
    bareRemote = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-cmd-remote-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new ProcessExitError(code ?? 0);
    }) as never);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    vi.resetModules();
    fs.rmSync(tempRepo, { recursive: true, force: true });
    fs.rmSync(bareRemote, { recursive: true, force: true });
  });

  describe('commitCommand', () => {
    it('exits 1 when not in a git repository', async () => {
      vi.resetModules();
      vi.doMock('inquirer', () => ({ default: { prompt: vi.fn() } }));
      process.chdir(tempRepo);
      const { commitCommand } = await import('../src/commands/commit');
      await expect(commitCommand()).rejects.toThrow('process.exit(1)');
    });

    it('returns early when no staged changes exist', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      vi.resetModules();
      vi.doMock('inquirer', () => ({ default: { prompt: vi.fn() } }));
      const { commitCommand } = await import('../src/commands/commit');
      await commitCommand();
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('No staged changes'));
    });

    it('exits 1 on AI API failure', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({ default: { prompt: vi.fn() } }));
      vi.doMock('../src/ai', () => ({
        generateCommitMessage: vi.fn().mockRejectedValue(new Error('API down')),
      }));
      const { commitCommand } = await import('../src/commands/commit');
      await expect(commitCommand()).rejects.toThrow('process.exit(1)');
    });

    it('accepts generated commit message and commits without pushing', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      const promptMock = vi
        .fn()
        .mockResolvedValueOnce({ action: 'Accept' })
        .mockResolvedValueOnce({ shouldPush: false });
      vi.doMock('inquirer', () => ({ default: { prompt: promptMock } }));
      vi.doMock('../src/ai', () => ({
        generateCommitMessage: vi.fn().mockResolvedValue('feat: add a'),
      }));

      const { commitCommand } = await import('../src/commands/commit');
      await commitCommand();

      expect(gitExec('git log -1 --pretty=%s', tempRepo)).toBe('feat: add a');
    });

    it('supports Edit, Regenerate, and Accept + Push to bare remote', async () => {
      setupRepo(true);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      const genMock = vi
        .fn()
        .mockResolvedValueOnce('feat: initial')
        .mockResolvedValueOnce('feat: regenerated');
      const promptMock = vi
        .fn()
        .mockResolvedValueOnce({ action: 'Regenerate' })
        .mockResolvedValueOnce({ action: 'Edit' })
        .mockResolvedValueOnce({ edited: 'feat: edited message' })
        .mockResolvedValueOnce({ action: 'Accept' })
        .mockResolvedValueOnce({ shouldPush: true });

      vi.doMock('inquirer', () => ({ default: { prompt: promptMock } }));
      vi.doMock('../src/ai', () => ({ generateCommitMessage: genMock }));

      const { commitCommand } = await import('../src/commands/commit');
      await commitCommand();

      expect(genMock).toHaveBeenCalledTimes(2);
      expect(genMock).toHaveBeenLastCalledWith(expect.any(String), true);
      expect(gitExec('git log -1 --pretty=%s', bareRemote)).toBe('feat: edited message');
    });

    it('exits 1 when push fails', async () => {
      setupRepo(false); // no remote -> push will fail
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      const promptMock = vi
        .fn()
        .mockResolvedValueOnce({ action: 'Accept' })
        .mockResolvedValueOnce({ shouldPush: true });
      vi.doMock('inquirer', () => ({ default: { prompt: promptMock } }));
      vi.doMock('../src/ai', () => ({
        generateCommitMessage: vi.fn().mockResolvedValue('feat: add a'),
      }));

      const { commitCommand } = await import('../src/commands/commit');
      await expect(commitCommand()).rejects.toThrow('process.exit(1)');
    });

    it('exits 0 when user selects Bail without committing', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({
        default: { prompt: vi.fn().mockResolvedValueOnce({ action: 'Bail' }) },
      }));
      vi.doMock('../src/ai', () => ({
        generateCommitMessage: vi.fn().mockResolvedValue('feat: add a'),
      }));

      const { commitCommand } = await import('../src/commands/commit');
      await expect(commitCommand()).rejects.toThrow('process.exit(0)');
      expect(gitExec('git log -1 --pretty=%s', tempRepo)).toBe('chore: initial commit');
    });
  });

  describe('splitCommand', () => {
    it('exits 0 when no staged files exist', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      vi.resetModules();
      const { splitCommand } = await import('../src/commands/split');
      await expect(splitCommand()).rejects.toThrow('process.exit(0)');
    });

    it('splits multiple unrelated staged changes into separate commits and leaves unstaged files untouched', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'auth.ts'), 'export const login = () => {};\n');
      fs.writeFileSync(path.join(tempRepo, 'readme.txt'), 'docs\n');
      fs.writeFileSync(path.join(tempRepo, 'unstaged.ts'), 'export const u = 1;\n');
      gitExec('git add auth.ts readme.txt', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({
        default: { prompt: vi.fn().mockResolvedValueOnce({ confirm: true }) },
      }));
      vi.doMock('../src/ai', () => ({
        generateSplitCommits: vi.fn().mockResolvedValue([
          { message: 'feat: add auth', files: ['auth.ts'] },
          { message: 'docs: add readme', files: ['readme.txt'] },
        ]),
      }));

      const { splitCommand } = await import('../src/commands/split');
      await splitCommand();

      const log = gitExec('git log -n 2 --pretty=%s', tempRepo);
      expect(log.split('\n')).toEqual(['docs: add readme', 'feat: add auth']);
      const status = gitExec('git status --porcelain', tempRepo);
      expect(status).toContain('?? unstaged.ts');
    });

    it('preserves staged changes to a file that also has unstaged changes? (checks git reset HEAD behavior)', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'v1\n');
      gitExec('git add a.ts', tempRepo);
      gitExec('git commit -m "chore: add a"', tempRepo);

      // Stage v2, then make unstaged v3 in the same file
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'v2\n');
      gitExec('git add a.ts', tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'v3\n');

      vi.resetModules();
      vi.doMock('inquirer', () => ({
        default: { prompt: vi.fn().mockResolvedValueOnce({ confirm: true }) },
      }));
      vi.doMock('../src/ai', () => ({
        generateSplitCommits: vi.fn().mockResolvedValue([
          { message: 'fix: update a', files: ['a.ts'] },
        ]),
      }));

      const { splitCommand } = await import('../src/commands/split');
      await splitCommand();

      const committedContent = gitExec('git show HEAD:a.ts', tempRepo);
      expect(committedContent).toBe('v2');
      expect(fs.readFileSync(path.join(tempRepo, 'a.ts'), 'utf-8')).toBe('v3\n');
    });

    it('exits 1 when AI returns files that are not staged', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({ default: { prompt: vi.fn() } }));
      vi.doMock('../src/ai', () => ({
        generateSplitCommits: vi.fn().mockResolvedValue([
          { message: 'feat: fake', files: ['not-staged.ts'] },
        ]),
      }));

      const { splitCommand } = await import('../src/commands/split');
      await expect(splitCommand()).rejects.toThrow('process.exit(1)');
    });

    it('rejects duplicate file assignments across commits before modifying index', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'export const a = 1;\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({
        default: { prompt: vi.fn() },
      }));
      vi.doMock('../src/ai', () => ({
        generateSplitCommits: vi.fn().mockResolvedValue([
          { message: 'feat: first', files: ['a.ts'] },
          { message: 'feat: second', files: ['a.ts'] },
        ]),
      }));

      const { splitCommand } = await import('../src/commands/split');
      await expect(splitCommand()).rejects.toThrow('process.exit(1)');
      expect(gitExec('git diff --staged --name-only', tempRepo)).toBe('a.ts');
    });

    it('rejects missing staged file assignments before modifying index', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'a\n');
      fs.writeFileSync(path.join(tempRepo, 'b.ts'), 'b\n');
      gitExec('git add a.ts b.ts', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({
        default: { prompt: vi.fn() },
      }));
      vi.doMock('../src/ai', () => ({
        generateSplitCommits: vi.fn().mockResolvedValue([
          { message: 'feat: only a', files: ['a.ts'] },
        ]),
      }));

      const { splitCommand } = await import('../src/commands/split');
      await expect(splitCommand()).rejects.toThrow('process.exit(1)');
      expect(gitExec('git diff --staged --name-only', tempRepo).split('\n')).toEqual(['a.ts', 'b.ts']);
    });

    it('aborts cleanly without unstaging when user declines confirmation', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'a.ts'), 'a\n');
      gitExec('git add a.ts', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({
        default: { prompt: vi.fn().mockResolvedValueOnce({ confirm: false }) },
      }));
      vi.doMock('../src/ai', () => ({
        generateSplitCommits: vi.fn().mockResolvedValue([
          { message: 'feat: a', files: ['a.ts'] },
        ]),
      }));

      const { splitCommand } = await import('../src/commands/split');
      await splitCommand();
      expect(gitExec('git diff --staged --name-only', tempRepo)).toBe('a.ts');
    });
  });

  describe('prCommand', () => {
    it('generates PR description when commits exist ahead of base branch', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      gitExec('git checkout -b develop', tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'x.ts'), 'export const x = 1;\n');
      gitExec('git add x.ts', tempRepo);
      gitExec('git commit -m "feat: x"', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({ default: { prompt: vi.fn() } }));
      vi.doMock('../src/ai', () => ({
        generatePRDescription: vi.fn().mockResolvedValue('feat: x\n\n## What changed\n- x'),
      }));

      const { prCommand } = await import('../src/commands/pr');
      await prCommand('main');
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('## What changed'));
    });

    it('returns early when no commits exist ahead of base branch', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      vi.resetModules();
      const { prCommand } = await import('../src/commands/pr');
      await prCommand('main');
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('No commits found ahead of main'));
    });

    it('exits 1 when base branch does not exist', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      vi.resetModules();
      const { prCommand } = await import('../src/commands/pr');
      await expect(prCommand('nonexistent')).rejects.toThrow('process.exit(1)');
    });

    it('exits 1 on AI API failure', async () => {
      setupRepo(false);
      process.chdir(tempRepo);
      gitExec('git checkout -b feat', tempRepo);
      fs.writeFileSync(path.join(tempRepo, 'x.ts'), 'export const x = 1;\n');
      gitExec('git add x.ts', tempRepo);
      gitExec('git commit -m "feat: x"', tempRepo);

      vi.resetModules();
      vi.doMock('inquirer', () => ({ default: { prompt: vi.fn() } }));
      vi.doMock('../src/ai', () => ({
        generatePRDescription: vi.fn().mockRejectedValue(new Error('API error')),
      }));

      const { prCommand } = await import('../src/commands/pr');
      await expect(prCommand('main')).rejects.toThrow('process.exit(1)');
      expect(console.error).toHaveBeenCalledWith(
        'Failed to generate PR description:',
        'API error'
      );
    });
  });
});
