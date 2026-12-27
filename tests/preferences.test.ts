import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';

let tempHome: string;
let tempRepo: string;

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function initGitRepo(dir: string): void {
  execSync('git init', { cwd: dir, stdio: 'ignore' });
}

async function loadModulesWithMockedHome() {
  vi.resetModules();
  vi.doMock('os', async () => {
    const actual = await vi.importActual<typeof import('os')>('os');
    return {
      ...actual,
      default: {
        ...actual,
        homedir: () => tempHome,
      },
      homedir: () => tempHome,
    };
  });

  const configMod = await import('../src/config');
  const storageMod = await import('../src/preferences/storage');
  const resolverMod = await import('../src/preferences/resolver');
  const typesMod = await import('../src/preferences/types');

  return { configMod, storageMod, resolverMod, typesMod };
}

describe('Preferences System & Config Storage', () => {
  beforeEach(() => {
    tempHome = makeTempDir('cc-home-');
    tempRepo = makeTempDir('cc-repo-');
    initGitRepo(tempRepo);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    fs.rmSync(tempHome, { recursive: true, force: true });
    fs.rmSync(tempRepo, { recursive: true, force: true });
  });

  describe('Global preferences & config storage', () => {
    it('returns empty object when global config file does not exist', async () => {
      const { configMod, storageMod } = await loadModulesWithMockedHome();
      expect(configMod.loadAllConfig()).toEqual({});
      expect(storageMod.getGlobalPreferences()).toEqual({});
    });

    it('saves, loads, and updates individual global preferences while preserving unrelated fields', async () => {
      const { configMod, storageMod } = await loadModulesWithMockedHome();

      configMod.saveConfig('GROQ_API_KEY', 'gsk_test_123');
      configMod.saveConfig('customField', { keep: true });

      storageMod.saveGlobalPreferences({ defaultScope: 'api' });
      storageMod.saveGlobalPreferences({ language: 'hindi' });

      expect(storageMod.getGlobalPreferences()).toEqual({
        defaultScope: 'api',
        language: 'hindi',
      });

      const raw = configMod.loadAllConfig();
      expect(raw.GROQ_API_KEY).toBe('gsk_test_123');
      expect(raw.customField).toEqual({ keep: true });

      const dirMode = fs.statSync(path.join(tempHome, '.commit-craft')).mode & 0o777;
      const fileMode = fs.statSync(path.join(tempHome, '.commit-craft', 'config.json')).mode & 0o777;
      expect(dirMode).toBe(0o700);
      expect(fileMode).toBe(0o600);
    });

    it('supports backward compatibility with legacy MODEL config key and keeps it synced', async () => {
      const { configMod, storageMod } = await loadModulesWithMockedHome();

      configMod.saveConfig('MODEL', 'llama-3.3-70b-versatile');
      expect(storageMod.getGlobalPreferences()).toEqual({
        model: 'llama-3.3-70b-versatile',
      });

      storageMod.saveGlobalPreferences({ model: 'qwen/qwen3.6-27b' });
      expect(configMod.getConfig('MODEL')).toBe('qwen/qwen3.6-27b');
    });

    it('throws a clear error on malformed global JSON', async () => {
      const { configMod } = await loadModulesWithMockedHome();
      const configDir = path.join(tempHome, '.commit-craft');
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(path.join(configDir, 'config.json'), '{ bad json', 'utf-8');

      expect(() => configMod.loadAllConfig()).toThrow(/Failed to read global configuration/);
    });

    it('throws when global config JSON is not an object (e.g. array)', async () => {
      const { configMod } = await loadModulesWithMockedHome();
      const configDir = path.join(tempHome, '.commit-craft');
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(path.join(configDir, 'config.json'), '["not", "an", "object"]', 'utf-8');

      expect(() => configMod.loadAllConfig()).toThrow(/Configuration must be a JSON object/);
    });

    it('throws when global preferences contain invalid values', async () => {
      const { configMod, storageMod } = await loadModulesWithMockedHome();
      configMod.saveConfig('preferences', { maxSubjectLength: 5 });

      expect(() => storageMod.getGlobalPreferences()).toThrow(/maxSubjectLength/);
    });
  });

  describe('Local preferences & Git root detection', () => {
    it('detects Git root from repo root and nested subdirectories', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      const nested = path.join(tempRepo, 'src', 'nested', 'deep');
      fs.mkdirSync(nested, { recursive: true });

      expect(fs.realpathSync(storageMod.findProjectRoot(tempRepo))).toBe(fs.realpathSync(tempRepo));
      expect(fs.realpathSync(storageMod.findProjectRoot(nested))).toBe(fs.realpathSync(tempRepo));
    });

    it('throws when executing outside a Git repository', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      const nonRepo = makeTempDir('cc-norepo-');
      try {
        expect(() => storageMod.findProjectRoot(nonRepo)).toThrow('Not inside a Git repository.');
      } finally {
        fs.rmSync(nonRepo, { recursive: true, force: true });
      }
    });

    it('saves and loads local preferences from nested directory', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      const nested = path.join(tempRepo, 'packages', 'cli');
      fs.mkdirSync(nested, { recursive: true });

      storageMod.saveProjectPreferences({ defaultScope: 'cli', maxSubjectLength: 60 }, nested);
      expect(storageMod.getProjectPreferences(tempRepo)).toEqual({
        defaultScope: 'cli',
        maxSubjectLength: 60,
      });
      expect(fs.existsSync(path.join(tempRepo, '.commit-craft.json'))).toBe(true);
    });

    it('throws on malformed local .commit-craft.json', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      fs.writeFileSync(path.join(tempRepo, '.commit-craft.json'), '{invalid', 'utf-8');

      expect(() => storageMod.getProjectPreferences(tempRepo)).toThrow(/Failed to read project configuration/);
    });
  });

  describe('Preference precedence (Project > Global > Default)', () => {
    it('returns defaults when neither global nor local preferences exist', async () => {
      const { resolverMod, typesMod } = await loadModulesWithMockedHome();
      expect(resolverMod.resolvePreferences(tempRepo)).toEqual(typesMod.DEFAULT_PREFERENCES);
    });

    it('applies global preferences over defaults', async () => {
      const { storageMod, resolverMod, typesMod } = await loadModulesWithMockedHome();
      storageMod.saveGlobalPreferences({ language: 'spanish', maxSubjectLength: 65 });

      expect(resolverMod.resolvePreferences(tempRepo)).toEqual({
        ...typesMod.DEFAULT_PREFERENCES,
        language: 'spanish',
        maxSubjectLength: 65,
      });
    });

    it('applies local preferences over defaults when no global preferences exist', async () => {
      const { storageMod, resolverMod, typesMod } = await loadModulesWithMockedHome();
      storageMod.saveProjectPreferences({ defaultScope: 'core' }, tempRepo);

      expect(resolverMod.resolvePreferences(tempRepo)).toEqual({
        ...typesMod.DEFAULT_PREFERENCES,
        defaultScope: 'core',
      });
    });

    it('local overrides matching global keys while unspecified keys inherit global and defaults', async () => {
      const { storageMod, resolverMod } = await loadModulesWithMockedHome();
      storageMod.saveGlobalPreferences({
        defaultScope: 'global-scope',
        language: 'french',
        maxSubjectLength: 60,
      });
      storageMod.saveProjectPreferences({ defaultScope: 'local-scope' }, tempRepo);

      expect(resolverMod.resolvePreferences(tempRepo)).toEqual({
        defaultScope: 'local-scope',
        language: 'french',
        maxSubjectLength: 60,
        model: 'qwen/qwen3.6-27b',
      });
    });

    it('works outside a Git repository using global + defaults', async () => {
      const { storageMod, resolverMod, typesMod } = await loadModulesWithMockedHome();
      const nonRepo = makeTempDir('cc-norepo-');
      try {
        storageMod.saveGlobalPreferences({ language: 'german' });
        expect(resolverMod.resolvePreferences(nonRepo)).toEqual({
          ...typesMod.DEFAULT_PREFERENCES,
          language: 'german',
        });
      } finally {
        fs.rmSync(nonRepo, { recursive: true, force: true });
      }
    });
  });

  describe('Reset preferences', () => {
    it('resets global preferences without deleting GROQ_API_KEY or unrelated fields', async () => {
      const { configMod, storageMod, resolverMod, typesMod } = await loadModulesWithMockedHome();
      configMod.saveConfig('GROQ_API_KEY', 'gsk_secret');
      configMod.saveConfig('unrelated', 'keep-me');
      storageMod.saveGlobalPreferences({
        defaultScope: 'api',
        language: 'hindi',
        model: 'custom-model',
      });

      storageMod.resetGlobalPreferences();

      expect(configMod.getConfig('GROQ_API_KEY')).toBe('gsk_secret');
      expect(configMod.getConfig('unrelated')).toBe('keep-me');
      expect(configMod.getConfig('MODEL')).toBeUndefined();
      expect(storageMod.getGlobalPreferences()).toEqual({});
      expect(resolverMod.resolvePreferences(tempRepo)).toEqual(typesMod.DEFAULT_PREFERENCES);
    });

    it('resets local preferences by removing .commit-craft.json and restores global/default values', async () => {
      const { storageMod, resolverMod } = await loadModulesWithMockedHome();
      storageMod.saveGlobalPreferences({ language: 'japanese' });
      storageMod.saveProjectPreferences({ language: 'hindi', defaultScope: 'ui' }, tempRepo);

      storageMod.resetProjectPreferences(tempRepo);

      expect(fs.existsSync(path.join(tempRepo, '.commit-craft.json'))).toBe(false);
      expect(resolverMod.resolvePreferences(tempRepo).language).toBe('japanese');
      expect(resolverMod.resolvePreferences(tempRepo).defaultScope).toBe('');
    });
  });

  describe('Validation', () => {
    it('rejects non-object inputs', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      expect(() => storageMod.validatePreferences(null)).toThrow();
      expect(() => storageMod.validatePreferences([])).toThrow();
      expect(() => storageMod.validatePreferences('str')).toThrow();
    });

    it('rejects unknown preference keys', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      expect(() => storageMod.validatePreferences({ unknownKey: 'val' })).toThrow(/Unknown preference/);
    });

    it('validates defaultScope length (allows empty string, rejects > 50 chars)', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      expect(storageMod.validatePreferences({ defaultScope: '' })).toEqual({ defaultScope: '' });
      expect(() => storageMod.validatePreferences({ defaultScope: 'a'.repeat(51) })).toThrow(/defaultScope/);
    });

    it('validates maxSubjectLength (20..100 integer)', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      expect(storageMod.validatePreferences({ maxSubjectLength: 20 })).toEqual({ maxSubjectLength: 20 });
      expect(storageMod.validatePreferences({ maxSubjectLength: 100 })).toEqual({ maxSubjectLength: 100 });
      expect(() => storageMod.validatePreferences({ maxSubjectLength: 19 })).toThrow(/maxSubjectLength/);
      expect(() => storageMod.validatePreferences({ maxSubjectLength: 101 })).toThrow(/maxSubjectLength/);
      expect(() => storageMod.validatePreferences({ maxSubjectLength: 50.5 })).toThrow(/maxSubjectLength/);
    });

    it('validates language (non-empty string <= 30 chars)', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      expect(() => storageMod.validatePreferences({ language: '' })).toThrow(/language/);
      expect(() => storageMod.validatePreferences({ language: '   ' })).toThrow(/language/);
      expect(() => storageMod.validatePreferences({ language: 'a'.repeat(31) })).toThrow(/language/);
    });

    it('validates model (non-empty string <= 100 chars)', async () => {
      const { storageMod } = await loadModulesWithMockedHome();
      expect(() => storageMod.validatePreferences({ model: '' })).toThrow(/model/);
      expect(() => storageMod.validatePreferences({ model: '   ' })).toThrow(/model/);
      expect(() => storageMod.validatePreferences({ model: 'a'.repeat(101) })).toThrow(/model/);
    });
  });
});
