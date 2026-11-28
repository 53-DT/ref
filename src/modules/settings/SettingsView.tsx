import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { getCompanionServerUrl, setCompanionServerUrl } from '../contracts/apiBase';
import type {
  AppSettings,
  ForcedSubtitlesMode,
  HdrOverlayBrightness,
  SkipIntervalSec,
  SourceProfile,
  StorageOverview,
  SubtitleColor,
  SubtitlePosition,
  SubtitleSize,
  SubtitlesMode,
} from '../contracts/types';

type SettingsPageId =
  | 'root'
  | 'video-playback'
  | 'player-hud'
  | 'audio-subtitles'
  | 'storage-sources'
  | 'tv-recovery'
  | 'picker';

interface PickerOption {
  label: string;
  value: string | number;
}

interface PickerConfig {
  title: string;
  description: string;
  parentPage: SettingsPageId;
  currentValue: string | number;
  options: PickerOption[];
  onSelect: (value: string | number) => void;
}

interface SettingsRow {
  id: string;
  section: string;
  label: string;
  description?: string;
  valueLabel?: string;
  isToggle?: boolean;
  toggledOn?: boolean;
  hasDrill?: boolean;
  onActivate: () => void;
}

interface SettingsViewProps {
  settings: AppSettings;
  sources: SourceProfile[];
  overview: StorageOverview | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onClearCredential: (sourceId: string) => Promise<void>;
  onRemoveSource: (sourceId: string) => Promise<void>;
  onClose: () => void;
}

const LANGUAGE_OPTIONS: PickerOption[] = [
  { label: 'Original', value: 'original' },
  { label: 'English', value: 'eng' },
  { label: 'Japanese', value: 'jpn' },
  { label: 'Spanish', value: 'spa' },
  { label: 'French', value: 'fre' },
  { label: 'German', value: 'ger' },
  { label: 'Korean', value: 'kor' },
  { label: 'Hindi', value: 'hin' },
];

const SUBTITLE_LANGUAGE_OPTIONS = LANGUAGE_OPTIONS.filter((o) => o.value !== 'original');

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  sources,
  overview,
  onUpdateSettings,
  onClearCredential,
  onRemoveSource,
  onClose,
}) => {
  const [page, setPage] = useState<SettingsPageId>('root');
  const [picker, setPicker] = useState<PickerConfig | null>(null);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [serverUrlInput, setServerUrlInput] = useState(() => getCompanionServerUrl());
  const [serverUrlSaved, setServerUrlSaved] = useState(false);

  const openPicker = useCallback((cfg: PickerConfig) => {
    setPicker(cfg);
    setPage('picker');
    const matchIdx = cfg.options.findIndex((o) => o.value === cfg.currentValue);
    setFocusedIdx(matchIdx >= 0 ? matchIdx : 0);
  }, []);

  const goBack = useCallback(() => {
    if (page === 'picker' && picker) {
      setPage(picker.parentPage);
      setPicker(null);
      setFocusedIdx(0);
      return;
    }
    if (page === 'player-hud') {
      setPage('video-playback');
      setFocusedIdx(0);
      return;
    }
    if (page !== 'root') {
      setPage('root');
      setFocusedIdx(0);
      return;
    }
    onClose();
  }, [page, picker, onClose]);

  const rows: SettingsRow[] = useMemo(() => {
    if (page === 'root') {
      return [
        {
          id: 'video-playback',
          section: 'PLAYBACK',
          label: 'Video & playback',
          description: 'Skip interval, instant D-pad seeking, HUD preferences, and continuous playback.',
          hasDrill: true,
          onActivate: () => {
            setPage('video-playback');
            setFocusedIdx(0);
          },
        },
        {
          id: 'audio-subtitles',
          section: 'PLAYBACK',
          label: 'Audio & subtitles',
          description: 'App-wide audio language, subtitle rules, and caption appearance.',
          hasDrill: true,
          onActivate: () => {
            setPage('audio-subtitles');
            setFocusedIdx(0);
          },
        },
        {
          id: 'storage-sources',
          section: 'STORAGE & SOURCES',
          label: 'Saved sources & credentials',
          description: 'Inspect encrypted credentials and connected media source profiles.',
          valueLabel: `${sources.length} source${sources.length === 1 ? '' : 's'}`,
          hasDrill: true,
          onActivate: () => {
            setPage('storage-sources');
            setFocusedIdx(0);
          },
        },
        {
          id: 'tv-recovery',
          section: 'STORAGE & SOURCES',
          label: 'TV & sandbox recovery',
          description: 'Automatic video error recovery, container remuxing, and video plane rebind.',
          valueLabel: settings.recovery.autoRecoverVideoErrors ? 'Auto' : 'Manual',
          hasDrill: true,
          onActivate: () => {
            setPage('tv-recovery');
            setFocusedIdx(0);
          },
        },
      ];
    }

    if (page === 'video-playback') {
      return [
        {
          id: 'skip-interval',
          section: 'PLAYER',
          label: 'Skip interval',
          description: 'How far each D-pad Left/Right tap seeks forward or backward.',
          valueLabel: `${settings.playback.skipIntervalSec} seconds`,
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Skip interval',
              description: 'Choose how many seconds D-pad seeking jumps per press.',
              parentPage: 'video-playback',
              currentValue: settings.playback.skipIntervalSec,
              options: [
                { label: '5 seconds', value: 5 },
                { label: '10 seconds', value: 10 },
                { label: '15 seconds', value: 15 },
                { label: '30 seconds', value: 30 },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  playback: {
                    ...settings.playback,
                    skipIntervalSec: Number(val) as SkipIntervalSec,
                  },
                });
              },
            }),
        },
        {
          id: 'instant-dpad',
          section: 'PLAYER',
          label: 'Instant D-pad seeking',
          description: 'Seek immediately on Left/Right press without revealing the HUD first.',
          valueLabel: settings.playback.instantDpadSeeking ? 'On' : 'Off',
          isToggle: true,
          toggledOn: settings.playback.instantDpadSeeking,
          onActivate: () => {
            void onUpdateSettings({
              playback: {
                ...settings.playback,
                instantDpadSeeking: !settings.playback.instantDpadSeeking,
              },
            });
          },
        },
        {
          id: 'hdr-brightness',
          section: 'PLAYER',
          label: 'HDR overlay brightness',
          description: 'Dim player controls and subtitles to reduce glare in dark rooms.',
          valueLabel: `${settings.playback.hdrOverlayBrightness}%`,
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'HDR overlay brightness',
              description: 'Adjust brightness of the player HUD and subtitle overlay.',
              parentPage: 'video-playback',
              currentValue: settings.playback.hdrOverlayBrightness,
              options: [
                { label: '50%', value: 50 },
                { label: '75%', value: 75 },
                { label: '100%', value: 100 },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  playback: {
                    ...settings.playback,
                    hdrOverlayBrightness: Number(val) as HdrOverlayBrightness,
                  },
                });
              },
            }),
        },
        {
          id: 'player-hud',
          section: 'PLAYER',
          label: 'Player HUD',
          description: 'Configure remaining time readout, auto-hide timeout, and bar density.',
          hasDrill: true,
          onActivate: () => {
            setPage('player-hud');
            setFocusedIdx(0);
          },
        },
        {
          id: 'continuously-play-next',
          section: 'UP NEXT',
          label: 'Continuously play next video',
          description: 'Automatically start the next video in the folder when playback finishes.',
          valueLabel: settings.playback.continuouslyPlayNext ? 'On' : 'Off',
          isToggle: true,
          toggledOn: settings.playback.continuouslyPlayNext,
          onActivate: () => {
            void onUpdateSettings({
              playback: {
                ...settings.playback,
                continuouslyPlayNext: !settings.playback.continuouslyPlayNext,
              },
            });
          },
        },
      ];
    }

    if (page === 'player-hud') {
      return [
        {
          id: 'hud-remaining',
          section: 'HUD DISPLAY',
          label: 'Show remaining time',
          description: 'Display negative remaining duration on the right side of the timeline.',
          valueLabel: settings.playback.hud.showRemainingTime ? 'On' : 'Off',
          isToggle: true,
          toggledOn: settings.playback.hud.showRemainingTime,
          onActivate: () => {
            void onUpdateSettings({
              playback: {
                ...settings.playback,
                hud: {
                  ...settings.playback.hud,
                  showRemainingTime: !settings.playback.hud.showRemainingTime,
                },
              },
            });
          },
        },
        {
          id: 'hud-autohide',
          section: 'HUD DISPLAY',
          label: 'HUD auto-hide delay',
          description: 'Seconds of inactivity before the player controls fade out.',
          valueLabel: `${settings.playback.hud.autoHideSec} seconds`,
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'HUD auto-hide delay',
              description: 'Choose how long controls stay visible after your last key press.',
              parentPage: 'player-hud',
              currentValue: settings.playback.hud.autoHideSec,
              options: [
                { label: '3 seconds', value: 3 },
                { label: '5 seconds', value: 5 },
                { label: '8 seconds', value: 8 },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  playback: {
                    ...settings.playback,
                    hud: {
                      ...settings.playback.hud,
                      autoHideSec: Number(val) as 3 | 5 | 8,
                    },
                  },
                });
              },
            }),
        },
        {
          id: 'hud-compact',
          section: 'HUD DISPLAY',
          label: 'Compact player bar',
          description: 'Use tighter vertical spacing for the transport scrubber and controls.',
          valueLabel: settings.playback.hud.compactMode ? 'On' : 'Off',
          isToggle: true,
          toggledOn: settings.playback.hud.compactMode,
          onActivate: () => {
            void onUpdateSettings({
              playback: {
                ...settings.playback,
                hud: {
                  ...settings.playback.hud,
                  compactMode: !settings.playback.hud.compactMode,
                },
              },
            });
          },
        },
      ];
    }

    if (page === 'audio-subtitles') {
      const langLabel = (code: string, list: PickerOption[]) =>
        list.find((o) => o.value === code)?.label ?? code;
      const modeLabel: Record<SubtitlesMode, string> = {
        always: 'Always',
        foreign: 'Only with foreign audio',
        forced: 'Forced only',
        off: 'Off',
      };
      const forcedLabel: Record<ForcedSubtitlesMode, string> = {
        'prefer-non-forced': 'Prefer non-forced',
        'prefer-forced': 'Prefer forced',
        'only-forced': 'Only forced',
      };
      const sizeLabel: Record<SubtitleSize, string> = {
        small: 'Small',
        normal: 'Normal',
        large: 'Large',
        xlarge: 'Extra Large',
      };
      const posLabel: Record<SubtitlePosition, string> = {
        low: 'Low',
        medium: 'Medium',
        high: 'High',
      };
      const colorLabel: Record<SubtitleColor, string> = {
        white: 'White',
        yellow: 'Yellow',
        amber: 'Amber',
        gray: 'Light Gray',
      };

      return [
        {
          id: 'pref-audio-lang',
          section: 'AUDIO',
          label: 'Preferred audio language',
          description: 'App-wide default audio language selected automatically when available.',
          valueLabel: langLabel(settings.audioSubtitles.preferredAudioLanguage, LANGUAGE_OPTIONS),
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Preferred audio language',
              description: 'Applies across every connected source in the app.',
              parentPage: 'audio-subtitles',
              currentValue: settings.audioSubtitles.preferredAudioLanguage,
              options: LANGUAGE_OPTIONS,
              onSelect: (val) => {
                void onUpdateSettings({
                  audioSubtitles: {
                    ...settings.audioSubtitles,
                    preferredAudioLanguage: String(val),
                  },
                });
              },
            }),
        },
        {
          id: 'subtitles-mode',
          section: 'SUBTITLES',
          label: 'Subtitles',
          description: 'Control when subtitles turn on automatically at playback start.',
          valueLabel: modeLabel[settings.audioSubtitles.subtitlesMode],
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Subtitles',
              description: 'Choose app-wide subtitle selection behavior.',
              parentPage: 'audio-subtitles',
              currentValue: settings.audioSubtitles.subtitlesMode,
              options: [
                { label: 'Always', value: 'always' },
                { label: 'Only with foreign audio', value: 'foreign' },
                { label: 'Forced only', value: 'forced' },
                { label: 'Off', value: 'off' },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  audioSubtitles: {
                    ...settings.audioSubtitles,
                    subtitlesMode: val as SubtitlesMode,
                  },
                });
              },
            }),
        },
        {
          id: 'subtitle-language',
          section: 'SUBTITLES',
          label: 'Subtitle language',
          description: 'Preferred language for embedded and sidecar subtitle tracks.',
          valueLabel: langLabel(settings.audioSubtitles.subtitleLanguage, SUBTITLE_LANGUAGE_OPTIONS),
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Subtitle language',
              description: 'App-wide preferred subtitle language.',
              parentPage: 'audio-subtitles',
              currentValue: settings.audioSubtitles.subtitleLanguage,
              options: SUBTITLE_LANGUAGE_OPTIONS,
              onSelect: (val) => {
                void onUpdateSettings({
                  audioSubtitles: {
                    ...settings.audioSubtitles,
                    subtitleLanguage: String(val),
                  },
                });
              },
            }),
        },
        {
          id: 'forced-subtitles',
          section: 'SUBTITLES',
          label: 'Forced subtitles',
          description: 'Preference between full dialogue tracks and forced-only sign/alien tracks.',
          valueLabel: forcedLabel[settings.audioSubtitles.forcedSubtitles],
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Forced subtitles',
              description: 'Choose how forced tracks are prioritized.',
              parentPage: 'audio-subtitles',
              currentValue: settings.audioSubtitles.forcedSubtitles,
              options: [
                { label: 'Prefer non-forced', value: 'prefer-non-forced' },
                { label: 'Prefer forced', value: 'prefer-forced' },
                { label: 'Only forced', value: 'only-forced' },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  audioSubtitles: {
                    ...settings.audioSubtitles,
                    forcedSubtitles: val as ForcedSubtitlesMode,
                  },
                });
              },
            }),
        },
        {
          id: 'subtitle-size',
          section: 'LOOK',
          label: 'Subtitle size',
          valueLabel: sizeLabel[settings.audioSubtitles.subtitleSize],
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Subtitle size',
              description: 'App-wide caption text scale.',
              parentPage: 'audio-subtitles',
              currentValue: settings.audioSubtitles.subtitleSize,
              options: [
                { label: 'Small', value: 'small' },
                { label: 'Normal', value: 'normal' },
                { label: 'Large', value: 'large' },
                { label: 'Extra Large', value: 'xlarge' },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  audioSubtitles: {
                    ...settings.audioSubtitles,
                    subtitleSize: val as SubtitleSize,
                  },
                });
              },
            }),
        },
        {
          id: 'subtitle-position',
          section: 'LOOK',
          label: 'Subtitle position',
          valueLabel: posLabel[settings.audioSubtitles.subtitlePosition],
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Subtitle position',
              description: 'Vertical placement inside the video frame.',
              parentPage: 'audio-subtitles',
              currentValue: settings.audioSubtitles.subtitlePosition,
              options: [
                { label: 'Low', value: 'low' },
                { label: 'Medium', value: 'medium' },
                { label: 'High', value: 'high' },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  audioSubtitles: {
                    ...settings.audioSubtitles,
                    subtitlePosition: val as SubtitlePosition,
                  },
                });
              },
            }),
        },
        {
          id: 'subtitle-color',
          section: 'LOOK',
          label: 'Subtitle color',
          valueLabel: colorLabel[settings.audioSubtitles.subtitleColor],
          hasDrill: true,
          onActivate: () =>
            openPicker({
              title: 'Subtitle color',
              description: 'Text foreground tint for rendered subtitles.',
              parentPage: 'audio-subtitles',
              currentValue: settings.audioSubtitles.subtitleColor,
              options: [
                { label: 'White', value: 'white' },
                { label: 'Yellow', value: 'yellow' },
                { label: 'Amber', value: 'amber' },
                { label: 'Light Gray', value: 'gray' },
              ],
              onSelect: (val) => {
                void onUpdateSettings({
                  audioSubtitles: {
                    ...settings.audioSubtitles,
                    subtitleColor: val as SubtitleColor,
                  },
                });
              },
            }),
        },
      ];
    }

    if (page === 'tv-recovery') {
      return [
        {
          id: 'auto-recover',
          section: 'SANDBOX & ROOTED TV RECOVERY',
          label: 'Auto-recover video errors',
          description:
            'Automatically step through the FinNative recovery ladder (Direct -> Remux -> Transcode -> Plane Rebind) when playback fails.',
          valueLabel: settings.recovery.autoRecoverVideoErrors ? 'On' : 'Off',
          isToggle: true,
          toggledOn: settings.recovery.autoRecoverVideoErrors,
          onActivate: () => {
            void onUpdateSettings({
              recovery: {
                ...settings.recovery,
                autoRecoverVideoErrors: !settings.recovery.autoRecoverVideoErrors,
              },
            });
          },
        },
        {
          id: 'prefer-remux',
          section: 'SANDBOX & ROOTED TV RECOVERY',
          label: 'Pre-remux MKV / HEVC containers',
          description:
            'Wrap Matroska/TS streams into fragmented MP4 automatically inside the sandbox when FFmpeg is available.',
          valueLabel: settings.recovery.preferRemuxForContainers ? 'On' : 'Off',
          isToggle: true,
          toggledOn: settings.recovery.preferRemuxForContainers,
          onActivate: () => {
            void onUpdateSettings({
              recovery: {
                ...settings.recovery,
                preferRemuxForContainers: !settings.recovery.preferRemuxForContainers,
              },
            });
          },
        },
        {
          id: 'plane-rebind',
          section: 'SANDBOX & ROOTED TV RECOVERY',
          label: 'Video plane rebind on stall',
          description:
            'Reinitialize the video surface cleanly if audio plays over a black frame or decode stalls.',
          valueLabel: settings.recovery.sandboxPlaneRebind ? 'On' : 'Off',
          isToggle: true,
          toggledOn: settings.recovery.sandboxPlaneRebind,
          onActivate: () => {
            void onUpdateSettings({
              recovery: {
                ...settings.recovery,
                sandboxPlaneRebind: !settings.recovery.sandboxPlaneRebind,
              },
            });
          },
        },
      ];
    }

    return [];
  }, [page, settings, sources.length, openPicker, onUpdateSettings]);

  const activeItemCount = page === 'picker' && picker ? picker.options.length : rows.length;

  // D-pad navigation for Settings rows & Picker options
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') target.blur();
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Escape' || e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
        return;
      }
      if (activeItemCount === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIdx((i) => Math.min(activeItemCount - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (page === 'picker' && picker) {
          const opt = picker.options[focusedIdx];
          if (opt) {
            picker.onSelect(opt.value);
            goBack();
          }
        } else {
          const row = rows[focusedIdx];
          if (row) row.onActivate();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeItemCount, focusedIdx, goBack, page, picker, rows]);

  const pageMeta = useMemo(() => {
    switch (page) {
      case 'root':
        return {
          backLabel: 'Files',
          title: 'Settings',
          description:
            'Playback preferences apply app-wide across every source. Saved credentials stay sealed in the Storage module.',
        };
      case 'video-playback':
        return {
          backLabel: 'Settings',
          title: 'Video & playback',
          description:
            'Seek behavior, overlay brightness, player HUD layout, and continuous playback.',
        };
      case 'player-hud':
        return {
          backLabel: 'Video & playback',
          title: 'Player HUD',
          description: 'Customize transport bar timers, auto-hide timeout, and density.',
        };
      case 'audio-subtitles':
        return {
          backLabel: 'Settings',
          title: 'Audio & subtitles',
          description:
            'App-wide audio and subtitle preferences applied automatically across all sources.',
        };
      case 'storage-sources':
        return {
          backLabel: 'Settings',
          title: 'Saved sources & vault',
          description:
            'Manage stored source profiles and AES-256-GCM sealed credentials.',
        };
      case 'tv-recovery':
        return {
          backLabel: 'Settings',
          title: 'TV & sandbox recovery',
          description:
            'Controls the player recovery ladder for rooted TVs and browser sandboxes.',
        };
      case 'picker':
        return {
          backLabel:
            picker?.parentPage === 'audio-subtitles'
              ? 'Audio & subtitles'
              : picker?.parentPage === 'player-hud'
              ? 'Player HUD'
              : 'Video & playback',
          title: picker?.title ?? 'Select',
          description: picker?.description ?? '',
        };
    }
  }, [page, picker]);

  const focusedRow = rows[focusedIdx];
  const leftDescription =
    (page !== 'picker' && page !== 'storage-sources' && focusedRow?.description) ||
    pageMeta.description;

  const groupedRows = useMemo(() => {
    const groups: Array<{ section: string; items: Array<{ row: SettingsRow; index: number }> }> = [];
    rows.forEach((row, index) => {
      const existing = groups.find((g) => g.section === row.section);
      if (existing) existing.items.push({ row, index });
      else groups.push({ section: row.section, items: [{ row, index }] });
    });
    return groups;
  }, [rows]);

  return (
    <div className="min-h-screen w-screen bg-[#1c1c1e] text-zinc-100 flex flex-col">
      <div className="max-w-6xl w-full mx-auto flex-1 px-8 md:px-14 py-12 grid grid-cols-1 md:grid-cols-12 gap-10 md:gap-16 items-start">
        {/* LEFT COLUMN: Back button, Title, Follow-copy description */}
        <div className="md:col-span-5 md:sticky md:top-12 space-y-5">
          <button
            type="button"
            onClick={goBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-400 hover:text-white transition-colors focus-visible:ring-2 focus-visible:ring-white rounded-lg px-1 py-0.5 -ml-1"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{pageMeta.backLabel}</span>
          </button>

          <div>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-white font-display">
              {pageMeta.title}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-zinc-400 max-w-sm">
              {leftDescription}
            </p>
          </div>
        </div>

        {/* RIGHT COLUMN: Clean grouped list with D-pad white focus bar */}
        <div className="md:col-span-7 space-y-8">
          {page === 'picker' && picker ? (
            <div className="space-y-1">
              <div className="px-4 pb-2 text-[11px] font-semibold tracking-wider uppercase text-zinc-400">
                Options
              </div>
              <div className="divide-y divide-white/10">
                {picker.options.map((opt, idx) => {
                  const isFocused = focusedIdx === idx;
                  const isChecked = opt.value === picker.currentValue;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onMouseEnter={() => setFocusedIdx(idx)}
                      onClick={() => {
                        picker.onSelect(opt.value);
                        goBack();
                      }}
                      className={`dpad-focusable w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-left transition-all ${
                        isFocused
                          ? 'bg-white text-zinc-950 font-semibold shadow-md'
                          : 'text-zinc-100 hover:bg-white/5'
                      }`}
                    >
                      <span className="text-sm">{opt.label}</span>
                      {isChecked && (
                        <Check
                          className={`w-4 h-4 ${isFocused ? 'text-zinc-950' : 'text-sky-400'}`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : page === 'storage-sources' ? (
            <div className="space-y-6">
              <div className="rounded-2xl border border-white/10 bg-black/20 p-5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5 text-sky-400" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {overview?.vaultAlgorithm ?? 'AES-256-GCM'} Credential Vault
                    </div>
                    <div className="text-xs text-zinc-400 tabular-nums">
                      {overview?.savedSourceCount ?? sources.length} sources ·{' '}
                      {overview?.sealedCredentialCount ?? 0} sealed credentials · FFmpeg{' '}
                      {overview?.ffmpegAvailable ? 'ready' : 'unavailable'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Companion Server URL for packaged webOS TV IPK */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setCompanionServerUrl(serverUrlInput);
                  setServerUrlSaved(true);
                  window.setTimeout(() => window.location.reload(), 250);
                }}
                className="rounded-2xl border border-white/10 bg-black/20 p-5 space-y-3"
              >
                <div>
                  <label htmlFor="companion-url" className="text-sm font-semibold text-white">
                    TV Companion Server URL
                  </label>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    When running as a standalone TV .ipk, enter the address of your PC or NAS running DeckFiles.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <input
                    id="companion-url"
                    type="text"
                    value={serverUrlInput}
                    onChange={(e) => {
                      setServerUrlInput(e.target.value);
                      setServerUrlSaved(false);
                    }}
                    placeholder="http://192.168.1.50:3000"
                    className="flex-1 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-sky-400 focus:outline-none font-mono"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors shrink-0"
                  >
                    {serverUrlSaved ? 'Saved' : 'Save'}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="px-1 text-[11px] font-semibold tracking-wider uppercase text-zinc-400">
                  Connected Sources
                </div>
                {sources.length === 0 ? (
                  <div className="rounded-xl border border-white/10 p-5 text-xs text-zinc-400">
                    No saved sources in Storage.
                  </div>
                ) : (
                  <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-black/20 overflow-hidden">
                    {sources.map((src) => (
                      <div
                        key={src.id}
                        className="flex items-center justify-between gap-4 px-5 py-4"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">{src.label}</div>
                          <div className="text-xs text-zinc-400 mt-0.5 truncate">
                            {src.kind.toUpperCase()}
                            {src.host ? ` · ${src.host}:${src.port ?? 445}/${src.share ?? ''}` : ''}
                            {src.hasSavedCredential ? ' · Sealed password' : src.guest ? ' · Guest' : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {src.hasSavedCredential && (
                            <button
                              type="button"
                              onClick={() => void onClearCredential(src.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 bg-white/5 hover:bg-white/10 hover:text-white transition-colors"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>Clear Key</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onRemoveSource(src.id)}
                            aria-label={`Remove ${src.label}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-300 bg-red-500/10 hover:bg-red-500/20 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            groupedRows.map((group) => (
              <div key={group.section} className="space-y-1.5">
                <div className="px-4 text-[11px] font-semibold tracking-wider uppercase text-zinc-400">
                  {group.section}
                </div>
                <div className="divide-y divide-white/10">
                  {group.items.map(({ row, index }) => {
                    const isFocused = focusedIdx === index;
                    return (
                      <button
                        key={row.id}
                        type="button"
                        onMouseEnter={() => setFocusedIdx(index)}
                        onClick={row.onActivate}
                        className={`dpad-focusable w-full flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl text-left transition-all ${
                          isFocused
                            ? 'bg-white text-zinc-950 font-semibold shadow-md'
                            : 'text-zinc-100 hover:bg-white/5'
                        }`}
                      >
                        <span className="text-sm">{row.label}</span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {row.isToggle ? (
                            <span
                              className={`text-xs font-medium ${
                                isFocused
                                  ? 'text-zinc-700'
                                  : row.toggledOn
                                  ? 'text-sky-400'
                                  : 'text-zinc-400'
                              }`}
                            >
                              {row.valueLabel}
                            </span>
                          ) : (
                            row.valueLabel && (
                              <span
                                className={`text-xs ${
                                  isFocused ? 'text-zinc-700' : 'text-zinc-400'
                                }`}
                              >
                                {row.valueLabel}
                              </span>
                            )
                          )}
                          {row.hasDrill && (
                            <ChevronRight
                              className={`w-4 h-4 ${
                                isFocused ? 'text-zinc-700' : 'text-zinc-500'
                              }`}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
