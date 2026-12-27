import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, execSync } from 'child_process';

const CLI_BIN = path.resolve(__dirname, '../dist/index.js');
const PKG_JSON = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8')
);

let tempHome: string;
let tempRepo: string;

function runCli(args: string[], cwd: string) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_BIN, ...args], {
      cwd,
      env: { ...process.env, HOME: tempHome },
      encoding: 'utf-8',
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

describe('CLI Binary & Config Commands (dist/index.js)', () => {
  beforeEach(() => {
    tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-cli-home-'));
    tempRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-cli-repo-'));
    execSync('git init', { cwd: tempRepo, stdio: 'ignore' });
  });

  afterEach(() => {
    fs.rmSync(tempHome, { recursive: true, force: true });
    fs.rmSync(tempRepo, { recursive: true, force: true });
  });

  it('reports package.json version on --version', () => {
    const res = runCli(['--version'], tempRepo);
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe(PKG_JSON.version);
  });

  it('prints current resolved preferences on `config`', () => {
    const res = runCli(['config'], tempRepo);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('"maxSubjectLength": 72');
    expect(res.stdout).toContain('"language": "english"');
  });

  it('saves API key with `config --key`', () => {
    const res = runCli(['config', '--key', 'gsk_cli_test'], tempRepo);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('API key saved');
    const saved = JSON.parse(
      fs.readFileSync(path.join(tempHome, '.commit-craft', 'config.json'), 'utf-8')
    );
    expect(saved.GROQ_API_KEY).toBe('gsk_cli_test');
  });

  it('sets and resets preferences via `config set` and `config reset`', () => {
    expect(runCli(['config', 'set', 'scope', 'backend'], tempRepo).status).toBe(0);
    expect(runCli(['config', 'set', 'language', 'hindi'], tempRepo).status).toBe(0);
    expect(runCli(['config', 'set', 'max-length', '60'], tempRepo).status).toBe(0);
    expect(runCli(['config', 'set', 'model', 'llama-3.3-70b-versatile'], tempRepo).status).toBe(0);

    const cfg = runCli(['config'], tempRepo);
    expect(cfg.stdout).toContain('"defaultScope": "backend"');
    expect(cfg.stdout).toContain('"language": "hindi"');
    expect(cfg.stdout).toContain('"maxSubjectLength": 60');
    expect(cfg.stdout).toContain('"model": "llama-3.3-70b-versatile"');

    const reset = runCli(['config', 'reset'], tempRepo);
    expect(reset.status).toBe(0);
    const afterReset = runCli(['config'], tempRepo);
    expect(afterReset.stdout).toContain('"maxSubjectLength": 72');
  });

  it('rejects invalid keys, non-integer max-length, and conflicting --global/--local flags', () => {
    const badKey = runCli(['config', 'set', 'unknown', 'foo'], tempRepo);
    expect(badKey.status).toBe(1);
    expect(badKey.stderr).toContain('Unknown preference');

    const badLen = runCli(['config', 'set', 'max-length', 'abc'], tempRepo);
    expect(badLen.status).toBe(1);
    expect(badLen.stderr).toContain('integer');

    const bothFlags = runCli(['config', 'set', 'scope', 'api', '--global', '--local'], tempRepo);
    expect(bothFlags.status).toBe(1);
    expect(bothFlags.stderr).toContain('not both');

    const missingArgs = runCli(['config', 'set', 'scope'], tempRepo);
    expect(missingArgs.status).toBe(1);
  });

  it('rejects unknown CLI subcommands', () => {
    const res = runCli(['nonexistent-cmd'], tempRepo);
    expect(res.status).toBe(1);
  });
});
