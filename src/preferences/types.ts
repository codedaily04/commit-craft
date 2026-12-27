
export interface UserPreferences {
  defaultScope: string;
  maxSubjectLength: number;
  language: string;
  model: string;
}

// Project configuration can override only selected settings.
export type PartialUserPreferences = Partial<UserPreferences>;

export const DEFAULT_PREFERENCES: UserPreferences = {
  defaultScope: '',
  maxSubjectLength: 72,
  language: 'english',
  model: 'qwen/qwen3.6-27b',
};

export const PREFERENCE_KEYS = [
  'defaultScope',
  'maxSubjectLength',
  'language',
  'model',
] as const;
