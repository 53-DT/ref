import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, SourceProfile, StorageOverview } from '../../../src/modules/contracts/types.ts';
import { DEFAULT_APP_SETTINGS } from '../../../src/modules/contracts/logic.ts';

export interface SealedEnvelope {
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface StoredSourceRecord extends SourceProfile {
  credential?: SealedEnvelope;
}

interface PersistedStorage {
  schema: number;
  sources: StoredSourceRecord[];
  settings: AppSettings;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const KEY_PATH = path.join(DATA_DIR, 'master.key');
const STORE_PATH = path.join(DATA_DIR, 'storage.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function getMasterKey(): Buffer {
  ensureDataDir();
  if (fs.existsSync(KEY_PATH)) {
    const hex = fs.readFileSync(KEY_PATH, 'utf8').trim();
    if (hex.length === 64) {
      return Buffer.from(hex, 'hex');
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_PATH, key.toString('hex'), { mode: 0o600 });
  return key;
}

export function sealSecret(plaintext: string): SealedEnvelope {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function openSecret(envelope: SealedEnvelope): string | null {
  try {
    const key = getMasterKey();
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function deepMergeSettings(partial?: Partial<AppSettings>): AppSettings {
  return {
    playback: {
      ...DEFAULT_APP_SETTINGS.playback,
      ...(partial?.playback ?? {}),
      hud: {
        ...DEFAULT_APP_SETTINGS.playback.hud,
        ...(partial?.playback?.hud ?? {}),
      },
    },
    audioSubtitles: {
      ...DEFAULT_APP_SETTINGS.audioSubtitles,
      ...(partial?.audioSubtitles ?? {}),
    },
    recovery: {
      ...DEFAULT_APP_SETTINGS.recovery,
      ...(partial?.recovery ?? {}),
    },
  };
}

function defaultStorageState(): PersistedStorage {
  return {
    schema: 1,
    sources: [
      {
        id: 'local-sandbox',
        kind: 'local',
        label: 'Local Media',
        hasSavedCredential: false,
        createdAt: Date.now(),
        lastConnectedAt: Date.now(),
      },
    ],
    settings: deepMergeSettings(),
  };
}

function readStorage(): PersistedStorage {
  ensureDataDir();
  if (!fs.existsSync(STORE_PATH)) {
    const initial = defaultStorageState();
    writeStorage(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStorage>;
    const sources = Array.isArray(parsed.sources) ? parsed.sources : defaultStorageState().sources;
    return {
      schema: 1,
      sources,
      settings: deepMergeSettings(parsed.settings),
    };
  } catch {
    const fallback = defaultStorageState();
    writeStorage(fallback);
    return fallback;
  }
}

function writeStorage(data: PersistedStorage): void {
  ensureDataDir();
  const tmpPath = `${STORE_PATH}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, STORE_PATH);
}

export function sanitizeSourceProfile(record: StoredSourceRecord): SourceProfile {
  const { credential: _redacted, ...safe } = record;
  return {
    ...safe,
    hasSavedCredential: Boolean(record.credential),
  };
}

export function listSavedSources(): SourceProfile[] {
  return readStorage().sources.map(sanitizeSourceProfile);
}

export function getStoredSourceRecord(id: string): StoredSourceRecord | undefined {
  return readStorage().sources.find((item) => item.id === id);
}

export function upsertStoredSource(record: StoredSourceRecord): SourceProfile {
  const state = readStorage();
  const idx = state.sources.findIndex((s) => s.id === record.id);
  if (idx >= 0) {
    state.sources[idx] = record;
  } else {
    state.sources.push(record);
  }
  writeStorage(state);
  return sanitizeSourceProfile(record);
}

export function removeStoredSource(id: string): boolean {
  const state = readStorage();
  const next = state.sources.filter((s) => s.id !== id);
  if (next.length === state.sources.length) {
    return false;
  }
  state.sources = next;
  writeStorage(state);
  return true;
}

export function clearSourceCredential(id: string): SourceProfile | null {
  const state = readStorage();
  const target = state.sources.find((s) => s.id === id);
  if (!target) return null;
  delete target.credential;
  target.hasSavedCredential = false;
  writeStorage(state);
  return sanitizeSourceProfile(target);
}

export function getAppSettings(): AppSettings {
  return readStorage().settings;
}

export function updateAppSettings(patch: Partial<AppSettings>): AppSettings {
  const state = readStorage();
  state.settings = deepMergeSettings({
    playback: { ...state.settings.playback, ...(patch.playback ?? {}) },
    audioSubtitles: { ...state.settings.audioSubtitles, ...(patch.audioSubtitles ?? {}) },
    recovery: { ...state.settings.recovery, ...(patch.recovery ?? {}) },
  });
  writeStorage(state);
  return state.settings;
}

export function getStorageOverview(ffmpegAvailable: boolean): StorageOverview {
  const state = readStorage();
  return {
    vaultEncrypted: true,
    vaultAlgorithm: 'AES-256-GCM',
    savedSourceCount: state.sources.length,
    sealedCredentialCount: state.sources.filter((s) => Boolean(s.credential)).length,
    ffmpegAvailable,
    sandboxMode: 'web-sandbox-v1',
  };
}
