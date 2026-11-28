import type {
  AppSettings,
  ConnectSourceInput,
  MediaEntry,
  MediaFileKind,
  PreparedPlayback,
  SubtitleTrack,
  VideoRecoveryRung,
} from './types';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  playback: {
    skipIntervalSec: 10,
    instantDpadSeeking: true,
    hdrOverlayBrightness: 75,
    continuouslyPlayNext: true,
    hud: {
      showRemainingTime: true,
      autoHideSec: 5,
      compactMode: false,
    },
  },
  audioSubtitles: {
    preferredAudioLanguage: 'original',
    subtitlesMode: 'always',
    subtitleLanguage: 'eng',
    forcedSubtitles: 'prefer-non-forced',
    subtitleSize: 'large',
    subtitlePosition: 'low',
    subtitleColor: 'white',
  },
  recovery: {
    autoRecoverVideoErrors: true,
    preferRemuxForContainers: true,
    sandboxPlaneRebind: true,
  },
};

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'mkv',
  'webm',
  'mov',
  'ts',
  'm2ts',
  'avi',
  'flv',
  'mpg',
  'mpeg',
]);

const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass', 'ssa', 'sub']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'aac', 'flac', 'wav', 'ogg', 'm4a', 'opus']);

export function classifyExtension(name: string, isDirectory: boolean): {
  extension: string;
  mediaKind: MediaFileKind;
} {
  if (isDirectory) {
    return { extension: '', mediaKind: 'folder' };
  }
  const idx = name.lastIndexOf('.');
  const extension = idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
  if (VIDEO_EXTENSIONS.has(extension)) {
    return { extension, mediaKind: 'video' };
  }
  if (SUBTITLE_EXTENSIONS.has(extension)) {
    return { extension, mediaKind: 'subtitle' };
  }
  if (AUDIO_EXTENSIONS.has(extension)) {
    return { extension, mediaKind: 'audio' };
  }
  return { extension, mediaKind: 'other' };
}

export function sortMediaEntries(entries: MediaEntry[]): MediaEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

export function filterMediaEntries(entries: MediaEntry[], query: string): MediaEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter((entry) => entry.name.toLowerCase().includes(q));
}

export function normalizePosixPath(input: string): string {
  const raw = input.replace(/\\/g, '/').trim();
  if (!raw || raw === '/') return '/';
  const parts = raw.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return '/' + resolved.join('/');
}

export function parentPosixPath(currentPath: string): string {
  const normalized = normalizePosixPath(currentPath);
  if (normalized === '/') return '/';
  const idx = normalized.lastIndexOf('/');
  return idx <= 0 ? '/' : normalized.slice(0, idx);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let unit = 0;
  while (val >= 1024 && unit < units.length - 1) {
    val /= 1024;
    unit += 1;
  }
  const fixed = unit === 0 ? val.toFixed(0) : val >= 100 ? val.toFixed(0) : val.toFixed(1);
  return `${fixed} ${units[unit]}`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

export function formatRemainingTimecode(currentSec: number, durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return '-0:00';
  const remaining = Math.max(0, Math.ceil(durationSec - Math.max(0, currentSec)));
  return `-${formatTimecode(remaining)}`;
}

/**
 * Validates SMB / Source connection payloads using the same strict rules as
 * ntsmb-c/rust-modules/smb/src/profile.rs (no protocol scheme, no slashes, valid port).
 */
export function validateConnectInput(input: ConnectSourceInput): string | null {
  if (input.kind === 'local') {
    return null;
  }
  if (input.kind !== 'smb') {
    return `Source provider "${input.kind}" is not connected in this runtime yet.`;
  }
  const host = (input.host ?? '').trim();
  if (
    !host ||
    host.includes('://') ||
    host.includes('/') ||
    host.includes('\\') ||
    /\s/.test(host) ||
    (host.includes(':') && !host.startsWith('['))
  ) {
    return 'Enter a valid hostname or IP address without a port or scheme.';
  }
  const port = input.port ?? 445;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return 'SMB port must be between 1 and 65535.';
  }
  const share = (input.share ?? '').trim();
  if (!share || share.includes('/') || share.includes('\\')) {
    return 'Enter a valid SMB share name (for example, Media or Movies).';
  }
  if (!input.guest && !(input.username ?? '').trim()) {
    return 'Enter an SMB username or enable Guest access.';
  }
  return null;
}

/**
 * Pure Subtitle Timing Capsule logic ported from ntsmb-c/rust-modules/appkit/src/timing_capsule.rs:
 * - ±100ms per tap, ±500ms after 8 held repeats
 * - Bounded to [-30000ms, +30000ms]
 * - Zero detent pauses held repeats for 600ms when crossing/landing on 0
 */
export const SUBTITLE_OFFSET_MIN_MS = -30_000;
export const SUBTITLE_OFFSET_MAX_MS = 30_000;
export const SUBTITLE_STEP_MS = 100;
export const SUBTITLE_FAST_STEP_MS = 500;
export const SUBTITLE_FAST_AFTER_REPEATS = 8;

export function stepSubtitleOffset(
  currentMs: number,
  direction: -1 | 1,
  repeatCount: number,
  isRepeat: boolean
): { nextMs: number; hitLimit: boolean; hitZeroDetent: boolean } {
  const delta =
    isRepeat && repeatCount >= SUBTITLE_FAST_AFTER_REPEATS
      ? SUBTITLE_FAST_STEP_MS * direction
      : SUBTITLE_STEP_MS * direction;
  let nextMs = currentMs + delta;

  // Snap & detent at 0ms when sweeping across zero
  if (
    isRepeat &&
    currentMs !== 0 &&
    ((currentMs < 0 && nextMs >= 0) || (currentMs > 0 && nextMs <= 0))
  ) {
    return { nextMs: 0, hitLimit: false, hitZeroDetent: true };
  }

  if (nextMs > SUBTITLE_OFFSET_MAX_MS) {
    return {
      nextMs: SUBTITLE_OFFSET_MAX_MS,
      hitLimit: currentMs === SUBTITLE_OFFSET_MAX_MS,
      hitZeroDetent: false,
    };
  }
  if (nextMs < SUBTITLE_OFFSET_MIN_MS) {
    return {
      nextMs: SUBTITLE_OFFSET_MIN_MS,
      hitLimit: currentMs === SUBTITLE_OFFSET_MIN_MS,
      hitZeroDetent: false,
    };
  }

  return { nextMs, hitLimit: false, hitZeroDetent: nextMs === 0 };
}

export function formatSubtitleOffsetLabel(offsetMs: number, signed = false): string {
  const absTenths = Math.round(Math.abs(offsetMs) / 100) / 10;
  const formatted = absTenths.toFixed(1);
  if (offsetMs === 0) return '0.0 s';
  if (signed) {
    return `${offsetMs > 0 ? '+' : '-'}${formatted} s`;
  }
  return `${formatted} s`;
}

export function formatTimingCapsuleText(offsetMs: number): string {
  if (offsetMs === 0) return 'Original timing';
  const mag = formatSubtitleOffsetLabel(offsetMs, false);
  return offsetMs > 0 ? `Subtitles ${mag} later` : `Subtitles ${mag} earlier`;
}

/**
 * Rooted TV / Sandbox Video Recovery Ladder (adapted from ntsmb-c video_plane.c & OpenRecovery):
 * Given the current active rung and a failure reason, determines the next safe recovery rung.
 */
export function nextRecoveryRung(
  currentRung: VideoRecoveryRung,
  autoRecoverEnabled: boolean
): VideoRecoveryRung | null {
  if (!autoRecoverEnabled) return null;
  switch (currentRung) {
    case 'direct':
      return 'remux';
    case 'remux':
      return 'transcode';
    case 'transcode':
      return 'plane-rebind';
    case 'plane-rebind':
      return null;
  }
}

export function selectPlaybackUrlForRung(
  prepared: PreparedPlayback,
  rung: VideoRecoveryRung
): string {
  switch (rung) {
    case 'direct':
      return prepared.streamUrl;
    case 'remux':
      return prepared.remuxUrl;
    case 'transcode':
    case 'plane-rebind':
      return prepared.transcodeUrl;
  }
}

export function pickInitialSubtitleTrack(
  subtitles: SubtitleTrack[],
  prefs: AppSettings['audioSubtitles']
): SubtitleTrack | null {
  if (prefs.subtitlesMode === 'off' || subtitles.length === 0) {
    return null;
  }
  if (prefs.subtitlesMode === 'forced' || prefs.forcedSubtitles === 'only-forced') {
    const forced = subtitles.find(
      (s) => s.forced && s.languageCode.toLowerCase() === prefs.subtitleLanguage.toLowerCase()
    );
    return forced ?? subtitles.find((s) => s.forced) ?? null;
  }
  const langMatches = subtitles.filter(
    (s) => s.languageCode.toLowerCase() === prefs.subtitleLanguage.toLowerCase()
  );
  if (langMatches.length > 0) {
    if (prefs.forcedSubtitles === 'prefer-forced') {
      return langMatches.find((s) => s.forced) ?? langMatches[0];
    }
    return langMatches.find((s) => !s.forced) ?? langMatches[0];
  }
  return prefs.subtitlesMode === 'always' ? subtitles[0] : null;
}

export function findNextSiblingVideo(
  siblings: MediaEntry[],
  currentPath: string
): MediaEntry | null {
  const videos = siblings.filter((item) => item.mediaKind === 'video');
  const idx = videos.findIndex((item) => item.path === currentPath);
  if (idx >= 0 && idx + 1 < videos.length) {
    return videos[idx + 1];
  }
  return null;
}

export function findPrevSiblingVideo(
  siblings: MediaEntry[],
  currentPath: string
): MediaEntry | null {
  const videos = siblings.filter((item) => item.mediaKind === 'video');
  const idx = videos.findIndex((item) => item.path === currentPath);
  if (idx > 0) {
    return videos[idx - 1];
  }
  return null;
}
