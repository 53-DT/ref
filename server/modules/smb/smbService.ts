import SMB2 from '@marsaud/smb2';
import type { Readable } from 'node:stream';
import type { ConnectSourceInput, MediaEntry } from '../../../src/modules/contracts/types.ts';
import {
  classifyExtension,
  normalizePosixPath,
  sortMediaEntries,
  validateConnectInput,
} from '../../../src/modules/contracts/logic.ts';
import {
  getStoredSourceRecord,
  openSecret,
  sealSecret,
  type StoredSourceRecord,
} from '../storage/vault.ts';

const livePasswords = new Map<string, string>();

function buildSmbShareUnc(host: string, share: string): string {
  return `\\\\${host}\\${share}`;
}

function toSmbPath(posixPath: string): string {
  const norm = normalizePosixPath(posixPath);
  if (norm === '/') return '';
  return norm.slice(1).replace(/\//g, '\\');
}

function createSmbClient(record: StoredSourceRecord, explicitPassword?: string): SMB2 {
  const host = record.host ?? '';
  const share = record.share ?? '';
  const port = record.port ?? 445;
  const username = record.guest ? 'guest' : record.username ?? '';

  let password = '';
  if (!record.guest) {
    if (explicitPassword !== undefined) {
      password = explicitPassword;
    } else if (livePasswords.has(record.id)) {
      password = livePasswords.get(record.id) ?? '';
    } else if (record.credential) {
      const opened = openSecret(record.credential);
      if (opened === null) {
        throw new Error('Saved SMB password could not be unlocked. Please re-enter credentials.');
      }
      password = opened;
    } else {
      throw new Error('SMB session password is not available. Reconnect with your password.');
    }
  }

  return new SMB2({
    share: buildSmbShareUnc(host, share),
    domain: 'WORKGROUP',
    username,
    password,
    port,
    autoCloseTimeout: 10_000,
    packetConcurrency: 20,
  });
}

export async function testAndBuildSmbRecord(
  input: ConnectSourceInput,
  existingId?: string
): Promise<StoredSourceRecord> {
  const err = validateConnectInput(input);
  if (err) {
    throw new Error(err);
  }
  const host = (input.host ?? '').trim();
  const port = input.port ?? 445;
  const share = (input.share ?? '').trim();
  const guest = Boolean(input.guest);
  const username = guest ? 'guest' : (input.username ?? '').trim();
  const password = guest ? '' : input.password ?? '';
  const id = existingId ?? `smb-${host}-${share}-${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, '_');

  const record: StoredSourceRecord = {
    id,
    kind: 'smb',
    label: (input.label ?? '').trim() || `${host}/${share}`,
    host,
    port,
    share,
    username,
    guest,
    hasSavedCredential: !guest && Boolean(input.saveCredentials),
    createdAt: Date.now(),
    lastConnectedAt: Date.now(),
  };

  const client = createSmbClient(record, password);
  try {
    await client.readdir('');
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Could not connect to \\\\${host}\\${share}: ${msg}`);
  } finally {
    try {
      client.close();
    } catch {
      // ignore close errors
    }
  }

  if (!guest) {
    livePasswords.set(id, password);
    if (input.saveCredentials !== false) {
      record.credential = sealSecret(password);
      record.hasSavedCredential = true;
    }
  }

  return record;
}

export async function listSmbDirectory(sourceId: string, posixPath: string): Promise<MediaEntry[]> {
  const record = getStoredSourceRecord(sourceId);
  if (!record || record.kind !== 'smb') {
    throw new Error('SMB source not found');
  }
  const normalized = normalizePosixPath(posixPath);
  const smbDir = toSmbPath(normalized);
  const client = createSmbClient(record);

  try {
    const names = await client.readdir(smbDir);
    const entries: MediaEntry[] = [];

    for (const name of names) {
      if (!name || name === '.' || name === '..') continue;
      const childSmb = smbDir ? `${smbDir}\\${name}` : name;
      let isDirectory = false;
      let size = 0;
      let modifiedAt = new Date().toISOString();
      try {
        const stats = await client.stat(childSmb);
        isDirectory = stats.isDirectory();
        size = isDirectory ? 0 : stats.size ?? 0;
        if (stats.mtime) {
          modifiedAt = new Date(stats.mtime).toISOString();
        }
      } catch {
        // Fallback heuristic if stat is denied on a specific entry
        isDirectory = !name.includes('.');
      }
      const entryPath = normalized === '/' ? `/${name}` : `${normalized}/${name}`;
      const { extension, mediaKind } = classifyExtension(name, isDirectory);
      entries.push({
        id: `${sourceId}:${entryPath}`,
        name,
        path: entryPath,
        isDirectory,
        size,
        modifiedAt,
        mediaKind,
        extension,
      });
    }

    return sortMediaEntries(entries);
  } finally {
    try {
      client.close();
    } catch {
      // ignore
    }
  }
}

export async function statSmbFile(sourceId: string, posixPath: string): Promise<{ size: number }> {
  const record = getStoredSourceRecord(sourceId);
  if (!record || record.kind !== 'smb') {
    throw new Error('SMB source not found');
  }
  const client = createSmbClient(record);
  try {
    const stats = await client.stat(toSmbPath(posixPath));
    return { size: stats.size ?? 0 };
  } finally {
    try {
      client.close();
    } catch {
      // ignore
    }
  }
}

export async function openSmbReadStream(
  sourceId: string,
  posixPath: string,
  start?: number,
  end?: number
): Promise<{ stream: Readable; close: () => void }> {
  const record = getStoredSourceRecord(sourceId);
  if (!record || record.kind !== 'smb') {
    throw new Error('SMB source not found');
  }
  const client = createSmbClient(record);
  const options = start !== undefined || end !== undefined ? { start, end } : undefined;
  const stream = await client.createReadStream(toSmbPath(posixPath), options);
  return {
    stream,
    close: () => {
      try {
        client.close();
      } catch {
        // ignore
      }
    },
  };
}
