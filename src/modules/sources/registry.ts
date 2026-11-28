import { apiUrl } from '../contracts/apiBase';
import type {
  ConnectSourceInput,
  MediaEntry,
  PreparedPlayback,
  SourceKind,
  SourceModuleLink,
  SourceProfile,
} from '../contracts/types';

export const SOURCE_MODULES: Record<SourceKind, SourceModuleLink> = {
  smb: {
    kind: 'smb',
    displayName: 'SMB Share',
    description: 'Connect directly to a Windows, macOS, or NAS SMB2/3 network share.',
    available: true,
    capabilities: {
      supportsCredentials: true,
      supportsShareDiscovery: true,
      supportsByteRange: true,
      supportsSubtitles: true,
    },
    badgeLabel: (profile) => profile.host || profile.label,
  },
  local: {
    kind: 'local',
    displayName: 'Local Media',
    description: 'Browse built-in local media & sandbox recovery test clips.',
    available: true,
    capabilities: {
      supportsCredentials: false,
      supportsShareDiscovery: false,
      supportsByteRange: true,
      supportsSubtitles: true,
    },
    badgeLabel: (profile) => profile.label,
  },
  gdrive: {
    kind: 'gdrive',
    displayName: 'Google Drive',
    description: 'Modular cloud drive adapter slot ready for OAuth credential linking.',
    available: false,
    capabilities: {
      supportsCredentials: true,
      supportsShareDiscovery: false,
      supportsByteRange: true,
      supportsSubtitles: true,
    },
    badgeLabel: (profile) => profile.label,
  },
  webdav: {
    kind: 'webdav',
    displayName: 'WebDAV',
    description: 'Modular HTTPS/WebDAV remote directory adapter slot.',
    available: false,
    capabilities: {
      supportsCredentials: true,
      supportsShareDiscovery: false,
      supportsByteRange: true,
      supportsSubtitles: true,
    },
    badgeLabel: (profile) => profile.label,
  },
};

export async function connectSourceModule(input: ConnectSourceInput): Promise<SourceProfile> {
  const res = await fetch(apiUrl('/api/sources/connect'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { source?: SourceProfile; error?: string };
  if (!res.ok || !data.source) {
    throw new Error(data.error || 'Could not connect to source');
  }
  return data.source;
}

export async function browseSourceDirectory(
  sourceId: string,
  dirPath: string
): Promise<MediaEntry[]> {
  const res = await fetch(
    apiUrl(`/api/sources/${encodeURIComponent(sourceId)}/browse?path=${encodeURIComponent(dirPath)}`)
  );
  const data = (await res.json()) as { entries?: MediaEntry[]; error?: string };
  if (!res.ok || !data.entries) {
    throw new Error(data.error || 'Could not list directory');
  }
  return data.entries;
}

export async function prepareSourcePlayback(
  sourceId: string,
  filePath: string
): Promise<PreparedPlayback> {
  const res = await fetch(apiUrl(`/api/sources/${encodeURIComponent(sourceId)}/prepare-play`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: filePath }),
  });
  const data = (await res.json()) as { playback?: PreparedPlayback; error?: string };
  if (!res.ok || !data.playback) {
    throw new Error(data.error || 'Could not prepare media playback');
  }
  return data.playback;
}
