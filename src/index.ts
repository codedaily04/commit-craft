#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { Command } from 'commander';

import { commitCommand } from './commands/commit';
import { splitCommand } from './commands/split';
import { prCommand } from './commands/pr';

import { saveConfig } from './config';

import {
  resolvePreferences,
} from './preferences/resolver';

import {
  saveGlobalPreferences,
  saveProjectPreferences,
  resetGlobalPreferences,
  resetProjectPreferences,
  findProjectRoot,
} from './preferences/storage';

import { UserPreferences } from './preferences/types';

const pkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8')
) as { version: string };

const program = new Command();

program
  .name('commit-craft')
  .description('AI-powered git commit messages')
  .version(pkg.version);

// --------------------------------------------------
// COMMIT COMMAND
// --------------------------------------------------

program
  .command('commit')
  .description('Generate a commit message from staged changes')
  .action(async () => {
    await commitCommand();
  });

// --------------------------------------------------
// SPLIT COMMAND
// --------------------------------------------------

program
  .command('split')
  .description('Split staged changes into multiple commits')
  .action(async () => {
    await splitCommand();
  });

// --------------------------------------------------
// PR COMMAND
// --------------------------------------------------

program
  .command('pr')
  .description('Generate a PR description from commit history')
  .option('-b, --base <branch>', 'base branch to compare against', 'main')
  .action(async (options) => {
    await prCommand(options.base);
  });

// --------------------------------------------------
// CONFIG COMMAND
// --------------------------------------------------

const configCommand = program
  .command('config')
  .description('Manage Commit Craft configuration')
  .option('-k, --key <apiKey>', 'your Groq API key');

configCommand.action((options) => {
  // Preserve existing API key functionality.
  if (options.key) {
    saveConfig('GROQ_API_KEY', options.key);
    console.log('✅ API key saved!');
    return;
  }

  try {
    console.log('\nCommit Craft Configuration\n');
    console.log(JSON.stringify(resolvePreferences(), null, 2));
    console.log('\nUse "commit-craft config set <key> <value>" to update preferences.');
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : error
    );
    process.exitCode = 1;
  }
});

// --------------------------------------------------
// CONFIG SET COMMAND
// --------------------------------------------------

function getPreferenceUpdate(
  key: string,
  value: string
): Partial<UserPreferences> {
  switch (key) {
    case 'scope':
      return { defaultScope: value };

    case 'max-length': {
      const parsed = Number(value);

      if (!Number.isInteger(parsed)) {
        throw new Error('max-length must be an integer.');
      }

      return { maxSubjectLength: parsed };
    }

    case 'language':
      return { language: value };

    case 'model':
      return { model: value };

    default:
      throw new Error(
        `Unknown preference "${key}". Available: scope, max-length, language, model`
      );
  }
}

configCommand
  .command('set <key> <value>')
  .description('Set a configuration preference')
  .option('--global', 'save to global configuration')
  .option('--local', 'save to project configuration')
  .action((key, value, options) => {
    try {
      if (options.global && options.local) {
        throw new Error(
          'Choose either --global or --local, not both.'
        );
      }

      const update = getPreferenceUpdate(key, value);

      let useLocal = options.local;

      // Default: project config inside a Git repository.
      if (!options.global && !options.local) {
        try {
          findProjectRoot();
          useLocal = true;
        } catch {
          useLocal = false;
        }
      }

      if (useLocal) {
        saveProjectPreferences(update);
        console.log(`✅ Saved ${key} to project configuration.`);
      } else {
        saveGlobalPreferences(update);
        console.log(`✅ Saved ${key} to global configuration.`);
      }
    } catch (error) {
      console.error(
        error instanceof Error ? error.message : error
      );
      process.exitCode = 1;
    }
  });

// --------------------------------------------------
// CONFIG RESET COMMAND
// --------------------------------------------------

configCommand
  .command('reset')
  .description('Reset configuration preferences')
  .option('--global', 'reset global preferences')
  .option('--local', 'reset project preferences')
  .action((options) => {
    try {
      if (options.global && options.local) {
        throw new Error(
          'Choose either --global or --local, not both.'
        );
      }

      let useLocal = options.local;

      if (!options.global && !options.local) {
        try {
          findProjectRoot();
          useLocal = true;
        } catch {
          useLocal = false;
        }
      }

      if (useLocal) {
        resetProjectPreferences();
        console.log('✅ Project preferences reset.');
      } else {
        resetGlobalPreferences();
        console.log('✅ Global preferences reset.');
      }
    } catch (error) {
      console.error(
        error instanceof Error ? error.message : error
      );
      process.exitCode = 1;
    }
  });

// --------------------------------------------------
// PARSE COMMANDS
// --------------------------------------------------

program.parse();