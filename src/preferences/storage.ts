
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  PartialUserPreferences,
  UserPreferences,
  DEFAULT_PREFERENCES,
  PREFERENCE_KEYS,
} from './types';

import { loadAllConfig, saveConfig } from '../config';

const PROJECT_CONFIG_FILE = '.commit-craft.json';

// Validate incoming configuration values.
export function validatePreferences(
  input: unknown
): PartialUserPreferences {
  if (
    typeof input !== 'object' ||
    input === null ||
    Array.isArray(input)
  ) {
    throw new Error('Preferences must be a JSON object.');
  }

  const data = input as Record<string, unknown>;
  const result: PartialUserPreferences = {};

  // Reject unknown configuration keys.
  for (const key of Object.keys(data)) {
    if (!PREFERENCE_KEYS.includes(key as typeof PREFERENCE_KEYS[number])) {
      throw new Error(`Unknown preference: ${key}`);
    }
  }

  if ('defaultScope' in data) {
    if (
      typeof data.defaultScope !== 'string' ||
      data.defaultScope.length > 50
    ) {
      throw new Error('defaultScope must be a string of at most 50 characters.');
    }

    result.defaultScope = data.defaultScope;
  }

  if ('maxSubjectLength' in data) {
    if (
      typeof data.maxSubjectLength !== 'number' ||
      !Number.isInteger(data.maxSubjectLength) ||
      data.maxSubjectLength < 20 ||
      data.maxSubjectLength > 100
    ) {
      throw new Error('maxSubjectLength must be an integer between 20 and 100.');
    }

    result.maxSubjectLength = data.maxSubjectLength;
  }

  if ('language' in data) {
    if (
      typeof data.language !== 'string' ||
      data.language.trim().length === 0 ||
      data.language.length > 30
    ) {
      throw new Error('language must be a non-empty string of at most 30 characters.');
    }

    result.language = data.language;
  }

  if ('model' in data) {
    if (
      typeof data.model !== 'string' ||
      data.model.trim().length === 0 ||
      data.model.length > 100
    ) {
      throw new Error('model must be a non-empty string of at most 100 characters.');
    }

    result.model = data.model;
  }

  return result;
}

// Find the root directory of the current Git repository.
export function findProjectRoot(
  startDir: string = process.cwd()
): string {
  let currentDir = path.resolve(startDir);

  while (true) {
    const gitPath = path.join(currentDir, '.git');

    if (fs.existsSync(gitPath)) {
      return currentDir;
    }

    const parentDir = path.dirname(currentDir);

    if (parentDir === currentDir) {
      throw new Error('Not inside a Git repository.');
    }

    currentDir = parentDir;
  }
}

// Read global preferences.
export function getGlobalPreferences(): PartialUserPreferences {
  const config = loadAllConfig();

  const storedPreferences = config.preferences;

  let preferences: PartialUserPreferences = {};

  if (storedPreferences !== undefined) {
    preferences = validatePreferences(storedPreferences);
  }

  // Backward compatibility with the existing MODEL setting.
  if (
    preferences.model === undefined &&
    typeof config.MODEL === 'string'
  ) {
    preferences.model = config.MODEL;
  }

  return preferences;
}

// Read project-level preferences.
export function getProjectPreferences(
  cwd: string = process.cwd()
): PartialUserPreferences {
  const projectRoot = findProjectRoot(cwd);

  const configPath = path.join(
    projectRoot,
    PROJECT_CONFIG_FILE
  );

  if (!fs.existsSync(configPath)) {
    return {};
  }

  try {
    const content = fs.readFileSync(configPath, 'utf-8');
    const parsed: unknown = JSON.parse(content);

    return validatePreferences(parsed);
  } catch (error) {
    throw new Error(
      `Failed to read project configuration: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

// Save global preferences without removing the API key.
export function saveGlobalPreferences(
  updates: PartialUserPreferences
): void {
  const validated = validatePreferences(updates);

  const existing = getGlobalPreferences();

  const updated = {
    ...existing,
    ...validated,
  };

  saveConfig('preferences', updated);

  // Keep the legacy MODEL setting synchronized.
  if (validated.model !== undefined) {
    saveConfig('MODEL', validated.model);
  }
}

// Save project-level preferences.
export function saveProjectPreferences(
  updates: PartialUserPreferences,
  cwd: string = process.cwd()
): void {
  const validated = validatePreferences(updates);

  const projectRoot = findProjectRoot(cwd);

  const configPath = path.join(
    projectRoot,
    PROJECT_CONFIG_FILE
  );

  const existing = getProjectPreferences(cwd);

  const updated = {
    ...existing,
    ...validated,
  };

  fs.writeFileSync(
    configPath,
    JSON.stringify(updated, null, 2),
    'utf-8'
  );
}


import { deleteConfig } from '../config';

// Reset global preferences without deleting the API key.
export function resetGlobalPreferences(): void {
  saveConfig('preferences', {});
  deleteConfig('MODEL');
}

// Reset project preferences.
export function resetProjectPreferences(
  cwd: string = process.cwd()
): void {
  const projectRoot = findProjectRoot(cwd);

  const configPath = path.join(
    projectRoot,
    PROJECT_CONFIG_FILE
  );

  if (fs.existsSync(configPath)) {
    fs.unlinkSync(configPath);
  }
}
