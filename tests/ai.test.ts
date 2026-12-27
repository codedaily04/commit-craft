import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

let tempHome: string;
let mockCreate: ReturnType<typeof vi.fn>;
let mockModelsList: ReturnType<typeof vi.fn>;
let capturedGroqApiKey: string | undefined;

async function setupAiTest(options: { envKey?: string; configKey?: string } = {}) {
  vi.resetModules();
  delete process.env.GROQ_API_KEY;
  if (options.envKey) {
    process.env.GROQ_API_KEY = options.envKey;
  }

  mockCreate = vi.fn();
  mockModelsList = vi.fn();
  capturedGroqApiKey = undefined;

  vi.doMock('os', async () => {
    const actual = await vi.importActual<typeof import('os')>('os');
    return {
      ...actual,
      default: { ...actual, homedir: () => tempHome },
      homedir: () => tempHome,
    };
  });

  vi.doMock('dotenv/config', () => ({}));

  vi.doMock('groq-sdk', () => {
    return {
      default: class MockGroq {
        chat = { completions: { create: mockCreate } };
        models = { list: mockModelsList };
        constructor(opts: { apiKey: string }) {
          capturedGroqApiKey = opts.apiKey;
        }
      },
    };
  });

  if (options.configKey) {
    const configDir = path.join(tempHome, '.commit-craft');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'config.json'),
      JSON.stringify({ GROQ_API_KEY: options.configKey }),
      'utf-8'
    );
  }

  const ai = await import('../src/ai');
  const storage = await import('../src/preferences/storage');
  return { ai, storage };
}

describe('AI Integration (src/ai.ts)', () => {
  beforeEach(() => {
    tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ai-home-'));
  });

  afterEach(() => {
    delete process.env.GROQ_API_KEY;
    vi.restoreAllMocks();
    vi.resetModules();
    fs.rmSync(tempHome, { recursive: true, force: true });
  });

  describe('API configuration & error handling', () => {
    it('throws helpful error when API key is missing from both config and env', async () => {
      const { ai } = await setupAiTest();
      await expect(ai.generateCommitMessage('diff --git a/a b/a')).rejects.toThrow(
        /No API key found/
      );
    });

    it('uses GROQ_API_KEY from global config over env var', async () => {
      const { ai } = await setupAiTest({
        configKey: 'gsk_from_config',
        envKey: 'gsk_from_env',
      });
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: 'feat: test' } }],
      });

      await ai.generateCommitMessage('diff');
      expect(capturedGroqApiKey).toBe('gsk_from_config');
    });

    it('falls back to process.env.GROQ_API_KEY when global config has no key', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_from_env' });
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: 'feat: test' } }],
      });

      await ai.generateCommitMessage('diff');
      expect(capturedGroqApiKey).toBe('gsk_from_env');
    });

    it('propagates API errors (invalid key 401, rate limit 429, network, timeout)', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });

      mockCreate.mockRejectedValueOnce(new Error('401 Invalid API Key'));
      await expect(ai.generateCommitMessage('diff')).rejects.toThrow(/401/);

      mockCreate.mockRejectedValueOnce(new Error('429 Rate limit exceeded'));
      await expect(ai.generateCommitMessage('diff')).rejects.toThrow(/429/);

      mockCreate.mockRejectedValueOnce(new Error('ECONNRESET network error'));
      await expect(ai.generateCommitMessage('diff')).rejects.toThrow(/ECONNRESET/);

      mockCreate.mockRejectedValueOnce(new Error('Request timed out'));
      await expect(ai.generateCommitMessage('diff')).rejects.toThrow(/timed out/);
    });

    it('lists models via listGroqModels', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });
      mockModelsList.mockResolvedValue({ data: [{ id: 'qwen/qwen3.6-27b' }] });

      const models = await ai.listGroqModels();
      expect(models).toEqual([{ id: 'qwen/qwen3.6-27b' }]);
    });
  });

  describe('generateCommitMessage', () => {
    it('includes configured scope, language, and maxSubjectLength in prompt and enforces subject limit', async () => {
      const { ai, storage } = await setupAiTest({ envKey: 'gsk_test' });
      storage.saveGlobalPreferences({
        defaultScope: 'auth',
        language: 'spanish',
        maxSubjectLength: 40,
        model: 'custom-model',
      });

      const longMsg = 'feat(auth): ' + 'x'.repeat(60) + '\n\nDetailed body line';
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: longMsg } }],
      });

      const result = await ai.generateCommitMessage('diff --git a/a b/a');
      const callArgs = mockCreate.mock.calls[0][0];

      expect(callArgs.model).toBe('custom-model');
      expect(callArgs.messages[0].content).toContain('Write in spanish');
      expect(callArgs.messages[0].content).toContain('Use "auth" as the default scope');
      expect(callArgs.messages[0].content).toContain('within 40 characters');

      const [firstLine, , body] = result.split('\n');
      expect(firstLine.length).toBeLessThanOrEqual(40);
      expect(body).toBe('Detailed body line');
    });

    it('omits default scope instruction when no scope is configured', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: 'fix: resolve bug' } }],
      });

      await ai.generateCommitMessage('diff');
      const prompt = mockCreate.mock.calls[0][0].messages[0].content;
      expect(prompt).toContain('Add a scope only when it is clearly relevant');
    });

    it('adds regeneration instruction when regenerate is true', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: 'refactor: simplify logic' } }],
      });

      await ai.generateCommitMessage('diff', true);
      const prompt = mockCreate.mock.calls[0][0].messages[0].content;
      expect(prompt).toContain('regeneration attempt');
    });

    it('throws when AI returns empty content', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });
      mockCreate.mockResolvedValue({ choices: [{ message: { content: '' } }] });

      await expect(ai.generateCommitMessage('diff')).rejects.toThrow(/No content returned/);
    });
  });

  describe('generateSplitCommits', () => {
    it('parses valid JSON array and enforces maxSubjectLength on each commit', async () => {
      const { ai, storage } = await setupAiTest({ envKey: 'gsk_test' });
      storage.saveGlobalPreferences({ maxSubjectLength: 30, language: 'english' });

      mockCreate.mockResolvedValue({
        choices: [
          {
            message: {
              content: JSON.stringify([
                { message: 'feat: ' + 'a'.repeat(50), files: ['src/a.ts'] },
                { message: 'fix: short', files: ['src/b.ts'] },
              ]),
            },
          },
        ],
      });

      const commits = await ai.generateSplitCommits('diff');
      expect(commits).toHaveLength(2);
      expect(commits[0].message.length).toBeLessThanOrEqual(30);
      expect(commits[0].files).toEqual(['src/a.ts']);
      expect(commits[1].message).toBe('fix: short');
    });

    it('handles markdown code-fenced JSON responses (```json ... ```)', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });
      mockCreate.mockResolvedValue({
        choices: [
          {
            message: {
              content: '```json\n[{"message": "feat: add x", "files": ["x.ts"]}]\n```',
            },
          },
        ],
      });

      const commits = await ai.generateSplitCommits('diff');
      expect(commits).toEqual([{ message: 'feat: add x', files: ['x.ts'] }]);
    });

    it('throws on malformed JSON or non-array JSON', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });

      mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: '{not json' } }] });
      await expect(ai.generateSplitCommits('diff')).rejects.toThrow(/invalid JSON/);

      mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: '{"a":1}' } }] });
      await expect(ai.generateSplitCommits('diff')).rejects.toThrow(/invalid JSON/);
    });

    it('throws on empty response', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });
      mockCreate.mockResolvedValue({ choices: [{ message: { content: null } }] });

      await expect(ai.generateSplitCommits('diff')).rejects.toThrow(/No content returned/);
    });
  });

  describe('generatePRDescription', () => {
    it('returns markdown PR description and enforces title length limit', async () => {
      const { ai, storage } = await setupAiTest({ envKey: 'gsk_test' });
      storage.saveGlobalPreferences({ maxSubjectLength: 35, language: 'french' });

      const md = [
        'feat: ' + 'y'.repeat(60),
        '',
        '## What changed',
        '- Added feature',
        '## Why',
        '- Needed',
        '## How to test',
        '- Run tests',
      ].join('\n');

      mockCreate.mockResolvedValue({ choices: [{ message: { content: md } }] });

      const result = await ai.generatePRDescription('abc1234 feat: x');
      const prompt = mockCreate.mock.calls[0][0].messages[0].content;
      expect(prompt).toContain('Write in french');

      const firstLine = result.split('\n')[0];
      expect(firstLine.length).toBeLessThanOrEqual(35);
      expect(result).toContain('## What changed');
    });

    it('throws on empty PR response', async () => {
      const { ai } = await setupAiTest({ envKey: 'gsk_test' });
      mockCreate.mockResolvedValue({ choices: [{ message: { content: '' } }] });

      await expect(ai.generatePRDescription('abc1234 init')).rejects.toThrow(/No content returned/);
    });
  });
});
