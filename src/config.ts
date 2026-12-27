
import fs from 'fs';
import os from 'os';
import path from 'path';

const CONFIG_DIR = path.join(os.homedir(), '.commit-craft');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export function saveConfig(key: string, value: unknown): void {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  } else {
    fs.chmodSync(CONFIG_DIR, 0o700);
  }

  const existing = loadAllConfig();

  const updated = {
    ...existing,
    [key]: value,
  };

  fs.writeFileSync(
    CONFIG_FILE,
    JSON.stringify(updated, null, 2),
    { encoding: 'utf-8', mode: 0o600 }
  );
  fs.chmodSync(CONFIG_FILE, 0o600);
}

export function loadAllConfig(): Record<string, unknown> {
  if (!fs.existsSync(CONFIG_FILE)) {
    return {};
  }

  try {
    const content = fs.readFileSync(CONFIG_FILE, 'utf-8');
    const parsed: unknown = JSON.parse(content);

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      throw new Error('Configuration must be a JSON object.');
    }

    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new Error(
      `Failed to read global configuration: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

export function getConfig(key: string): string | undefined {
  const value = loadAllConfig()[key];

  return typeof value === 'string' ? value : undefined;
}


export function deleteConfig(key: string): void {
  const existing = loadAllConfig();

  if (!(key in existing)) {
    return;
  }

  delete existing[key];

  fs.writeFileSync(
    CONFIG_FILE,
    JSON.stringify(existing, null, 2),
    { encoding: 'utf-8', mode: 0o600 }
  );
  fs.chmodSync(CONFIG_FILE, 0o600);
}

