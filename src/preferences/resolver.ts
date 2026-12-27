
import {
  UserPreferences,
  DEFAULT_PREFERENCES,
} from './types';

import {
  getGlobalPreferences,
  getProjectPreferences,
  findProjectRoot,
} from './storage';

export function resolvePreferences(
  cwd: string = process.cwd()
): UserPreferences {
  const globalPreferences = getGlobalPreferences();

  let projectPreferences = {};

  // Project configuration is optional when outside a Git repository.
  try {
    findProjectRoot(cwd);
    projectPreferences = getProjectPreferences(cwd);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'Not inside a Git repository.'
    ) {
      projectPreferences = {};
    } else {
      throw error;
    }
  }

  return {
    ...DEFAULT_PREFERENCES,
    ...globalPreferences,
    ...projectPreferences,
  };
}
