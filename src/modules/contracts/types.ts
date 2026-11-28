export type SourceKind = 'local' | 'smb' | 'webdav' | 'gdrive';

export interface SourceProfile {
  id: string;
  kind: SourceKind;
  label: string;
  host?: string;
  port?: number;
  share?: string;
  username?: string;
  guest?: boolean;
  hasSavedCredential: boolean;
  createdAt: number;
  lastConnectedAt?: number;
}

export interface ConnectSourceInput {
  kind: SourceKind;
  label?: string;
  host?: string;
  port?: number;
  share?: string;
  username?: string;
  password?: string;
  guest?: boolean;
  saveCredentials?: boolean;
}

export type MediaFileKind = 'folder' | 'video' | 'subtitle' | 'audio' | 'other';

export interface MediaEntry {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
  mediaKind: MediaFileKind;
  extension: string;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  language: string;
  languageCode: string;
  format: 'vtt' | 'srt' | 'ass' | 'embedded';
  forced: boolean;
  url?: string;
  streamIndex?: number;
}

export interface AudioTrack {
  id: string;
  label: string;
  language: string;
  languageCode: string;
  codec: string;
  channels: number;
  streamIndex: number;
}

export type VideoRecoveryRung =
  | 'direct'
  | 'remux'
  | 'transcode'
  | 'plane-rebind';

export interface PreparedPlayback {
  token: string;
  sourceId: string;
  sourceKind: SourceKind;
  sourceLabel: string;
  entry: MediaEntry;
  title: string;
  streamUrl: string;
  remuxUrl: string;
  transcodeUrl: string;
  container: string;
  videoCodec: string;
  audioCodec: string;
  width: number;
  height: number;
  bitrateKbps?: number;
  durationSec: number;
  subtitles: SubtitleTrack[];
  audioTracks: AudioTrack[];
  siblings: MediaEntry[];
  recommendedRung: VideoRecoveryRung;
}

export type SkipIntervalSec = 5 | 10 | 15 | 30;
export type HdrOverlayBrightness = 50 | 75 | 100;
export type SubtitlesMode = 'always' | 'foreign' | 'forced' | 'off';
export type ForcedSubtitlesMode = 'prefer-non-forced' | 'prefer-forced' | 'only-forced';
export type SubtitleSize = 'small' | 'normal' | 'large' | 'xlarge';
export type SubtitlePosition = 'low' | 'medium' | 'high';
export type SubtitleColor = 'white' | 'yellow' | 'amber' | 'gray';

export interface PlayerHudSettings {
  showRemainingTime: boolean;
  autoHideSec: 3 | 5 | 8;
  compactMode: boolean;
}

export interface PlaybackSettings {
  skipIntervalSec: SkipIntervalSec;
  instantDpadSeeking: boolean;
  hdrOverlayBrightness: HdrOverlayBrightness;
  continuouslyPlayNext: boolean;
  hud: PlayerHudSettings;
}

export interface AudioSubtitlesSettings {
  preferredAudioLanguage: string;
  subtitlesMode: SubtitlesMode;
  subtitleLanguage: string;
  forcedSubtitles: ForcedSubtitlesMode;
  subtitleSize: SubtitleSize;
  subtitlePosition: SubtitlePosition;
  subtitleColor: SubtitleColor;
}

export interface StorageRecoverySettings {
  autoRecoverVideoErrors: boolean;
  preferRemuxForContainers: boolean;
  sandboxPlaneRebind: boolean;
}

export interface AppSettings {
  playback: PlaybackSettings;
  audioSubtitles: AudioSubtitlesSettings;
  recovery: StorageRecoverySettings;
}

export interface StorageOverview {
  vaultEncrypted: boolean;
  vaultAlgorithm: string;
  savedSourceCount: number;
  sealedCredentialCount: number;
  ffmpegAvailable: boolean;
  sandboxMode: string;
}

export interface SourceCapabilities {
  supportsCredentials: boolean;
  supportsShareDiscovery: boolean;
  supportsByteRange: boolean;
  supportsSubtitles: boolean;
}

export interface SourceModuleLink {
  kind: SourceKind;
  displayName: string;
  description: string;
  available: boolean;
  capabilities: SourceCapabilities;
  /** Default UI badge text when added to Sources */
  badgeLabel: (profile: SourceProfile) => string;
}
