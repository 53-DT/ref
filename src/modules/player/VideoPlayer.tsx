import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  MessageSquareText,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  RefreshCw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { apiUrl } from '../contracts/apiBase';
import {
  findNextSiblingVideo,
  findPrevSiblingVideo,
  formatRemainingTimecode,
  formatSubtitleOffsetLabel,
  formatTimecode,
  formatTimingCapsuleText,
  nextRecoveryRung,
  pickInitialSubtitleTrack,
  selectPlaybackUrlForRung,
  stepSubtitleOffset,
} from '../contracts/logic';
import type {
  AppSettings,
  MediaEntry,
  PreparedPlayback,
  SubtitleColor,
  SubtitlePosition,
  SubtitleSize,
  SubtitleTrack,
  VideoRecoveryRung,
} from '../contracts/types';
import { findActiveCueText, parseVttCues, type SubtitleCue } from './subtitleParser';

interface VideoPlayerProps {
  prepared: PreparedPlayback;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onSwitchMedia: (entry: MediaEntry) => void;
  onExit: () => void;
}

type ActivePopover = 'none' | 'subtitles' | 'audio' | 'more' | 'timing' | 'info';
type SubtitleSubPage = 'root' | 'other-languages' | 'style' | 'style-size' | 'style-pos' | 'style-color' | 'search';
type MoreSubPage = 'root' | 'speed' | 'recovery';

const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  prepared,
  settings,
  onUpdateSettings,
  onSwitchMedia,
  onExit,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const resumeTimeRef = useRef<number>(0);

  // Playback & surface mount state (plane-rebind increments mountKey to reset video surface cleanly)
  const [mountKey, setMountKey] = useState(0);
  const [recoveryRung, setRecoveryRung] = useState<VideoRecoveryRung>(prepared.recommendedRung);
  const [recoveryBanner, setRecoveryBanner] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(prepared.durationSec || 0);
  const [playbackRate, setPlaybackRate] = useState(1);

  // HUD & Popovers
  const [hudVisible, setHudVisible] = useState(true);
  const [popover, setPopover] = useState<ActivePopover>('none');
  const [subPage, setSubPage] = useState<SubtitleSubPage>('root');
  const [morePage, setMorePage] = useState<MoreSubPage>('root');

  // Tracks & Subtitle Timing Capsule
  const [selectedSubtitle, setSelectedSubtitle] = useState<SubtitleTrack | null>(() =>
    pickInitialSubtitleTrack(prepared.subtitles, settings.audioSubtitles)
  );
  const [forcedOnlyMode, setForcedOnlyMode] = useState(
    settings.audioSubtitles.subtitlesMode === 'forced'
  );
  const [selectedAudioId, setSelectedAudioId] = useState<string>(
    prepared.audioTracks[0]?.id ?? 'audio-0'
  );
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState(0);
  const [capsuleShaking, setCapsuleShaking] = useState(false);
  const capsuleRepeatRef = useRef(0);
  const capsuleDetentUntilRef = useRef(0);

  // Continuous play next video countdown
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);

  const prevVideo = useMemo(
    () => findPrevSiblingVideo(prepared.siblings, prepared.entry.path),
    [prepared.siblings, prepared.entry.path]
  );
  const nextVideo = useMemo(
    () => findNextSiblingVideo(prepared.siblings, prepared.entry.path),
    [prepared.siblings, prepared.entry.path]
  );

  // Reset player state when switching media items
  useEffect(() => {
    resumeTimeRef.current = 0;
    setCurrentTime(0);
    setDuration(prepared.durationSec || 0);
    setRecoveryRung(prepared.recommendedRung);
    setRecoveryBanner(
      prepared.recommendedRung === 'remux'
        ? 'Sandbox recovery: pre-remuxing container to fragmented MP4'
        : null
    );
    setRecoveryError(null);
    setSelectedSubtitle(pickInitialSubtitleTrack(prepared.subtitles, settings.audioSubtitles));
    setSubtitleOffsetMs(0);
    setUpNextCountdown(null);
    setMountKey((k) => k + 1);
  }, [prepared, settings.audioSubtitles]);

  // Clear transient recovery notice after playback starts
  useEffect(() => {
    if (!recoveryBanner) return;
    const t = window.setTimeout(() => setRecoveryBanner(null), 4000);
    return () => window.clearTimeout(t);
  }, [recoveryBanner]);

  // Fetch & parse active VTT subtitle file when selectedSubtitle changes
  useEffect(() => {
    if (!selectedSubtitle?.url) {
      setSubtitleCues([]);
      return;
    }
    let cancelled = false;
    fetch(apiUrl(selectedSubtitle.url))
      .then((res) => (res.ok ? res.text() : ''))
      .then((text) => {
        if (!cancelled && text) {
          setSubtitleCues(parseVttCues(text));
        }
      })
      .catch(() => {
        if (!cancelled) setSubtitleCues([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSubtitle]);

  // Auto-hide HUD timer
  const wakeHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current !== null) {
      window.clearTimeout(hudTimerRef.current);
    }
    if (popover === 'none' && playing) {
      hudTimerRef.current = window.setTimeout(() => {
        setHudVisible(false);
      }, settings.playback.hud.autoHideSec * 1000);
    }
  }, [popover, playing, settings.playback.hud.autoHideSec]);

  useEffect(() => {
    wakeHud();
    return () => {
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    };
  }, [wakeHud]);

  // Sync playback speed
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, mountKey]);

  const togglePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => undefined);
    } else {
      v.pause();
    }
    wakeHud();
  }, [wakeHud]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      const v = videoRef.current;
      if (!v) return;
      const target = Math.max(0, Math.min(duration || v.duration || 0, v.currentTime + deltaSec));
      v.currentTime = target;
      setCurrentTime(target);
      wakeHud();
    },
    [duration, wakeHud]
  );

  // Trigger FinNative-derived Video Recovery Ladder on decode / format / plane errors
  const triggerRecovery = useCallback(
    (reason: string, forceManual = false) => {
      const next = nextRecoveryRung(
        recoveryRung,
        forceManual ? true : settings.recovery.autoRecoverVideoErrors
      );
      if (!next) {
        setRecoveryError(
          `Playback could not recover (${reason}). Try another recovery mode in Info or More.`
        );
        return;
      }
      if (videoRef.current) {
        resumeTimeRef.current = videoRef.current.currentTime || currentTime;
      }
      setRecoveryRung(next);
      setRecoveryError(null);
      setRecoveryBanner(
        next === 'remux'
          ? `Recovered (${reason}): switching to FFmpeg container remux`
          : next === 'transcode'
          ? `Recovered (${reason}): switching to safe H.264/AAC sandbox stream`
          : `Recovered (${reason}): rebinding video surface plane`
      );
      setMountKey((k) => k + 1);
    },
    [recoveryRung, settings.recovery.autoRecoverVideoErrors, currentTime]
  );

  // Rooted TV / sandbox black-plane watchdog: if playing with audio advancing but videoWidth === 0
  useEffect(() => {
    if (!settings.recovery.sandboxPlaneRebind) return;
    const timer = window.setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused && v.currentTime > 0.5 && v.videoWidth === 0) {
        triggerRecovery('video plane unbound');
      }
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [mountKey, settings.recovery.sandboxPlaneRebind, triggerRecovery]);

  // Subtitle Timing Capsule step handler
  const handleTimingStep = useCallback((dir: -1 | 1, isRepeat: boolean) => {
    const now = Date.now();
    if (isRepeat && now < capsuleDetentUntilRef.current) {
      return;
    }
    const repeatCount = isRepeat ? ++capsuleRepeatRef.current : (capsuleRepeatRef.current = 0);
    setSubtitleOffsetMs((prev) => {
      const res = stepSubtitleOffset(prev, dir, repeatCount, isRepeat);
      if (res.hitZeroDetent) {
        capsuleDetentUntilRef.current = Date.now() + 600;
      }
      if (res.hitLimit) {
        setCapsuleShaking(true);
        window.setTimeout(() => setCapsuleShaking(false), 300);
      }
      return res.nextMs;
    });
  }, []);

  // Up Next countdown ticker when video ends
  useEffect(() => {
    if (upNextCountdown === null) return;
    if (upNextCountdown <= 0 && nextVideo) {
      onSwitchMedia(nextVideo);
      return;
    }
    const t = window.setTimeout(() => {
      setUpNextCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [upNextCountdown, nextVideo, onSwitchMedia]);

  // Remote D-pad & Keyboard shortcuts inside Player
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        if (popover !== 'none') {
          if (popover === 'subtitles' && subPage !== 'root') {
            if (subPage.startsWith('style-')) setSubPage('style');
            else setSubPage('root');
            return;
          }
          if (popover === 'more' && morePage !== 'root') {
            setMorePage('root');
            return;
          }
          setPopover('none');
          setSubPage('root');
          setMorePage('root');
          return;
        }
        onExit();
        return;
      }

      if (popover === 'timing') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleTimingStep(-1, e.repeat);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleTimingStep(1, e.repeat);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          setPopover('none');
          return;
        }
      }

      if (e.key === ' ' || e.key === 'k' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        togglePlayPause();
        return;
      }

      if (popover === 'none') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          if (settings.playback.instantDpadSeeking || hudVisible) {
            seekBy(-settings.playback.skipIntervalSec);
          } else {
            wakeHud();
          }
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (settings.playback.instantDpadSeeking || hudVisible) {
            seekBy(settings.playback.skipIntervalSec);
          } else {
            wakeHud();
          }
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          wakeHud();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    popover,
    subPage,
    morePage,
    hudVisible,
    settings.playback.instantDpadSeeking,
    settings.playback.skipIntervalSec,
    togglePlayPause,
    seekBy,
    wakeHud,
    handleTimingStep,
    onExit,
  ]);

  const activeStreamUrl = apiUrl(selectPlaybackUrlForRung(prepared, recoveryRung));
  const activeCaption = useMemo(
    () => (selectedSubtitle ? findActiveCueText(subtitleCues, currentTime, subtitleOffsetMs) : null),
    [selectedSubtitle, subtitleCues, currentTime, subtitleOffsetMs]
  );

  const hudOpacity = settings.playback.hdrOverlayBrightness / 100;
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const captionSizeClass: Record<SubtitleSize, string> = {
    small: 'text-base',
    normal: 'text-xl',
    large: 'text-2xl',
    xlarge: 'text-3xl',
  };

  const showBottomHud = popover !== 'timing' && (hudVisible || popover !== 'none');

  const captionPosClass: Record<SubtitlePosition, string> = {
    low: showBottomHud ? 'bottom-40' : popover === 'timing' ? 'bottom-32' : 'bottom-10',
    medium: showBottomHud ? 'bottom-52' : 'bottom-36',
    high: 'top-16',
  };

  const captionColorClass: Record<SubtitleColor, string> = {
    white: 'text-white',
    yellow: 'text-yellow-300',
    amber: 'text-amber-300',
    gray: 'text-zinc-300',
  };

  const primarySubtitles = prepared.subtitles.filter(
    (s) => s.languageCode.toLowerCase() === settings.audioSubtitles.subtitleLanguage.toLowerCase()
  );
  const otherSubtitles = prepared.subtitles.filter(
    (s) => s.languageCode.toLowerCase() !== settings.audioSubtitles.subtitleLanguage.toLowerCase()
  );

  return (
    <div
      className="fixed inset-0 z-40 bg-black text-white select-none overflow-hidden"
      onMouseMove={wakeHud}
      onClick={() => {
        if (popover !== 'none') {
          setPopover('none');
          setSubPage('root');
          setMorePage('root');
        } else {
          wakeHud();
        }
      }}
    >
      {/* VIDEO SURFACE */}
      <video
        key={`${prepared.token}-${mountKey}`}
        ref={videoRef}
        src={activeStreamUrl}
        autoPlay
        playsInline
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.duration && Number.isFinite(v.duration)) {
            setDuration(v.duration);
          }
          if (resumeTimeRef.current > 0 && resumeTimeRef.current < (v.duration || 999999)) {
            v.currentTime = resumeTimeRef.current;
          }
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          if (settings.playback.continuouslyPlayNext && nextVideo) {
            setUpNextCountdown(4);
          } else {
            setHudVisible(true);
          }
        }}
        onError={(e) => {
          const code = e.currentTarget.error?.code;
          const reason =
            code === 3
              ? 'MEDIA_ERR_DECODE'
              : code === 4
              ? 'MEDIA_ERR_SRC_NOT_SUPPORTED'
              : 'stream error';
          triggerRecovery(reason);
        }}
        className="w-full h-full object-contain bg-black"
      />

      {/* TOP-LEFT BACK EXIT BUTTON (appears with HUD) */}
      <div
        className={`absolute top-6 left-8 z-20 transition-opacity duration-200 ${
          hudVisible || popover !== 'none' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        style={{ opacity: hudVisible || popover !== 'none' ? hudOpacity : 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onExit}
          aria-label="Back to Files"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-zinc-900/75 border border-white/15 backdrop-blur-md text-xs font-medium text-zinc-100 hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-white transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Files</span>
        </button>
      </div>

      {/* TRANSIENT RECOVERY BANNER */}
      {recoveryBanner && (
        <div className="absolute top-6 right-8 z-30 rounded-full bg-zinc-900/85 border border-sky-400/30 px-4 py-2 text-xs text-sky-200 backdrop-blur-md">
          {recoveryBanner}
        </div>
      )}

      {/* UNRECOVERED ERROR OVERLAY */}
      {recoveryError && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-6 text-center space-y-4">
            <h2 className="text-base font-semibold text-white">Video Playback Interrupted</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">{recoveryError}</p>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setRecoveryRung('transcode');
                  setRecoveryError(null);
                  setMountKey((k) => k + 1);
                }}
                className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
              >
                Force Safe Transcode
              </button>
              <button
                type="button"
                onClick={onExit}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-200 text-xs font-medium hover:bg-zinc-700"
              >
                Back to Files
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIVE STYLED SUBTITLE RENDERER */}
      {activeCaption && (
        <div
          className={`pointer-events-none absolute inset-x-0 flex justify-center px-8 transition-all duration-150 ${
            captionPosClass[settings.audioSubtitles.subtitlePosition]
          }`}
          style={{ opacity: hudOpacity }}
        >
          <div
            className={`max-w-3xl text-center font-semibold leading-snug whitespace-pre-line px-4 py-1.5 rounded-lg bg-black/55 backdrop-blur-[2px] drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] ${
              captionSizeClass[settings.audioSubtitles.subtitleSize]
            } ${captionColorClass[settings.audioSubtitles.subtitleColor]}`}
          >
            {activeCaption}
          </div>
        </div>
      )}

      {/* ON-VIDEO SUBTITLE TIMING CAPSULE (ported from timing_capsule.rs) */}
      {popover === 'timing' && (
        <div
          className="absolute bottom-14 inset-x-0 z-30 flex justify-center px-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className={`inline-flex items-center gap-5 h-16 px-6 rounded-full bg-zinc-900/90 border border-white/15 backdrop-blur-xl shadow-2xl transition-transform ${
              capsuleShaking ? 'translate-x-2' : 'translate-x-0'
            }`}
          >
            <button
              type="button"
              onClick={() => handleTimingStep(-1, false)}
              aria-label="Subtitle timing earlier"
              className="p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <span className="min-w-[210px] text-center text-base font-semibold text-white tabular-nums">
              {formatTimingCapsuleText(subtitleOffsetMs)}
            </span>
            <button
              type="button"
              onClick={() => handleTimingStep(1, false)}
              aria-label="Subtitle timing later"
              className="p-2 rounded-full text-zinc-300 hover:text-white hover:bg-white/10"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={() => setPopover('none')}
              aria-label="Done adjusting timing"
              className="ml-1 px-3 py-1 rounded-full bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* CONTINUOUSLY PLAY NEXT VIDEO OVERLAY */}
      {upNextCountdown !== null && nextVideo && (
        <div
          className="absolute bottom-28 right-10 z-30 w-80 rounded-2xl border border-white/15 bg-zinc-950/95 backdrop-blur-xl p-5 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-[11px] font-semibold tracking-wider uppercase text-zinc-400">
            Up Next in {upNextCountdown}s
          </div>
          <div className="mt-1 text-sm font-semibold text-white truncate">{nextVideo.name}</div>
          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSwitchMedia(nextVideo)}
              className="flex-1 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
            >
              Play Next
            </button>
            <button
              type="button"
              onClick={() => setUpNextCountdown(null)}
              className="px-3.5 py-2 rounded-xl bg-zinc-800 text-zinc-200 text-xs font-medium hover:bg-zinc-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* FLOATING SUBTITLES POPOVER (Image 1 match) */}
      {popover === 'subtitles' && (
        <div
          className="absolute bottom-36 right-10 z-30 w-80 rounded-2xl border border-white/15 bg-zinc-900/90 backdrop-blur-2xl shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {subPage === 'root' && (
            <div className="p-2.5 space-y-1">
              <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wider uppercase text-zinc-400">
                SUBTITLES
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSubtitle(null);
                  setForcedOnlyMode(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  !selectedSubtitle && !forcedOnlyMode
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'text-zinc-100 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Check
                    className={`w-4 h-4 ${
                      !selectedSubtitle && !forcedOnlyMode ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  <span>Off</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setForcedOnlyMode(true);
                  const forced = prepared.subtitles.find((s) => s.forced) ?? null;
                  setSelectedSubtitle(forced);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  forcedOnlyMode
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'text-zinc-100 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Check className={`w-4 h-4 ${forcedOnlyMode ? 'opacity-100' : 'opacity-0'}`} />
                  <span>Forced only</span>
                </span>
              </button>

              {primarySubtitles.map((track) => {
                const active = selectedSubtitle?.id === track.id && !forcedOnlyMode;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      setForcedOnlyMode(false);
                      setSelectedSubtitle(track);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-white text-zinc-950 font-semibold'
                        : 'text-zinc-100 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Check className={`w-4 h-4 shrink-0 ${active ? 'opacity-100' : 'opacity-0'}`} />
                      <span className="truncate">{track.label}</span>
                    </span>
                    <span className={`text-[11px] uppercase ${active ? 'text-zinc-700' : 'text-zinc-400'}`}>
                      {track.format}
                    </span>
                  </button>
                );
              })}

              <div className="my-1 border-t border-white/10" />

              <button
                type="button"
                onClick={() => setSubPage('other-languages')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-100 hover:bg-white/10"
              >
                <span>Other languages</span>
                <span className="flex items-center gap-1.5 text-xs text-zinc-400 tabular-nums">
                  <span>{otherSubtitles.length}</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>

              <div className="my-1 border-t border-white/10" />

              <button
                type="button"
                disabled={!selectedSubtitle}
                onClick={() => setPopover('timing')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-100 hover:bg-white/10 disabled:opacity-40"
              >
                <span>Timing</span>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {formatSubtitleOffsetLabel(subtitleOffsetMs, true)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubPage('style')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-100 hover:bg-white/10"
              >
                <span>Style</span>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>

              <div className="my-1 border-t border-white/10" />

              <button
                type="button"
                onClick={() => setSubPage('search')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-100 hover:bg-white/10"
              >
                <span>Search for subtitles</span>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>
            </div>
          )}

          {subPage === 'other-languages' && (
            <div className="p-2.5 space-y-1">
              <button
                type="button"
                onClick={() => setSubPage('root')}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Other languages</span>
              </button>
              {otherSubtitles.length === 0 ? (
                <div className="px-3 py-4 text-xs text-zinc-400">
                  No additional subtitle languages found in this folder.
                </div>
              ) : (
                otherSubtitles.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      setForcedOnlyMode(false);
                      setSelectedSubtitle(track);
                      setSubPage('root');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-zinc-100 hover:bg-white/10"
                  >
                    <span>{track.label}</span>
                    {selectedSubtitle?.id === track.id && <Check className="w-4 h-4 text-sky-400" />}
                  </button>
                ))
              )}
            </div>
          )}

          {subPage === 'style' && (
            <div className="p-2.5 space-y-1">
              <button
                type="button"
                onClick={() => setSubPage('root')}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Style</span>
              </button>
              <button
                type="button"
                onClick={() => setSubPage('style-size')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-zinc-100 hover:bg-white/10"
              >
                <span>Subtitle size</span>
                <span className="text-xs text-zinc-400 capitalize">
                  {settings.audioSubtitles.subtitleSize}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSubPage('style-pos')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-zinc-100 hover:bg-white/10"
              >
                <span>Subtitle position</span>
                <span className="text-xs text-zinc-400 capitalize">
                  {settings.audioSubtitles.subtitlePosition}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSubPage('style-color')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-zinc-100 hover:bg-white/10"
              >
                <span>Subtitle color</span>
                <span className="text-xs text-zinc-400 capitalize">
                  {settings.audioSubtitles.subtitleColor}
                </span>
              </button>
            </div>
          )}

          {(subPage === 'style-size' || subPage === 'style-pos' || subPage === 'style-color') && (
            <div className="p-2.5 space-y-1">
              <button
                type="button"
                onClick={() => setSubPage('style')}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>
                  {subPage === 'style-size'
                    ? 'Subtitle size'
                    : subPage === 'style-pos'
                    ? 'Subtitle position'
                    : 'Subtitle color'}
                </span>
              </button>
              {(subPage === 'style-size'
                ? (['small', 'normal', 'large', 'xlarge'] as const)
                : subPage === 'style-pos'
                ? (['low', 'medium', 'high'] as const)
                : (['white', 'yellow', 'amber', 'gray'] as const)
              ).map((val) => {
                const current =
                  subPage === 'style-size'
                    ? settings.audioSubtitles.subtitleSize
                    : subPage === 'style-pos'
                    ? settings.audioSubtitles.subtitlePosition
                    : settings.audioSubtitles.subtitleColor;
                const active = current === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      if (subPage === 'style-size') {
                        void onUpdateSettings({
                          audioSubtitles: { ...settings.audioSubtitles, subtitleSize: val as SubtitleSize },
                        });
                      } else if (subPage === 'style-pos') {
                        void onUpdateSettings({
                          audioSubtitles: {
                            ...settings.audioSubtitles,
                            subtitlePosition: val as SubtitlePosition,
                          },
                        });
                      } else {
                        void onUpdateSettings({
                          audioSubtitles: { ...settings.audioSubtitles, subtitleColor: val as SubtitleColor },
                        });
                      }
                      setSubPage('style');
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm capitalize ${
                      active ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-100 hover:bg-white/10'
                    }`}
                  >
                    <span>{val}</span>
                    {active && <Check className="w-4 h-4" />}
                  </button>
                );
              })}
            </div>
          )}

          {subPage === 'search' && (
            <div className="p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setSubPage('root')}
                className="w-full flex items-center gap-2 px-1 py-1 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Sidecar Subtitle Scan</span>
              </button>
              <p className="text-xs text-zinc-400 px-1 leading-relaxed">
                Found {prepared.subtitles.length} subtitle track(s) matching{' '}
                <span className="text-zinc-200">{prepared.title}</span> in {prepared.sourceLabel}.
              </p>
            </div>
          )}
        </div>
      )}

      {/* FLOATING AUDIO TRACKS POPOVER */}
      {popover === 'audio' && (
        <div
          className="absolute bottom-36 right-10 z-30 w-80 rounded-2xl border border-white/15 bg-zinc-900/90 backdrop-blur-2xl shadow-2xl p-2.5 space-y-1"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wider uppercase text-zinc-400">
            AUDIO TRACKS
          </div>
          {prepared.audioTracks.map((track) => {
            const active = selectedAudioId === track.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => {
                  setSelectedAudioId(track.id);
                  setPopover('none');
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm ${
                  active ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-100 hover:bg-white/10'
                }`}
              >
                <span className="truncate">{track.label}</span>
                {active && <Check className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      {/* FLOATING MORE (...) POPOVER */}
      {popover === 'more' && (
        <div
          className="absolute bottom-36 right-10 z-30 w-80 rounded-2xl border border-white/15 bg-zinc-900/90 backdrop-blur-2xl shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {morePage === 'root' && (
            <div className="p-2.5 space-y-1">
              <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wider uppercase text-zinc-400">
                OPTIONS
              </div>
              <button
                type="button"
                onClick={() => setMorePage('speed')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-zinc-100 hover:bg-white/10"
              >
                <span>Playback speed</span>
                <span className="flex items-center gap-1.5 text-xs text-zinc-400 tabular-nums">
                  <span>{playbackRate}×</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMorePage('recovery')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-zinc-100 hover:bg-white/10"
              >
                <span>Video recovery mode</span>
                <span className="flex items-center gap-1.5 text-xs text-zinc-400 capitalize">
                  <span>{recoveryRung}</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPopover('info')}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-zinc-100 hover:bg-white/10"
              >
                <span>Media &amp; plane info</span>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>
            </div>
          )}

          {morePage === 'speed' && (
            <div className="p-2.5 space-y-1">
              <button
                type="button"
                onClick={() => setMorePage('root')}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Playback speed</span>
              </button>
              {PLAYBACK_SPEEDS.map((rate) => {
                const active = playbackRate === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => {
                      setPlaybackRate(rate);
                      setMorePage('root');
                      setPopover('none');
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm tabular-nums ${
                      active ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-100 hover:bg-white/10'
                    }`}
                  >
                    <span>{rate === 1 ? 'Normal (1×)' : `${rate}×`}</span>
                    {active && <Check className="w-4 h-4" />}
                  </button>
                );
              })}
            </div>
          )}

          {morePage === 'recovery' && (
            <div className="p-2.5 space-y-1">
              <button
                type="button"
                onClick={() => setMorePage('root')}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Video recovery mode</span>
              </button>
              {(
                [
                  { id: 'direct', label: 'Direct Byte-Range Stream' },
                  { id: 'remux', label: 'FFmpeg Container Remux (MP4)' },
                  { id: 'transcode', label: 'Safe H.264 / AAC Sandbox Stream' },
                  { id: 'plane-rebind', label: 'Rebind Video Plane Surface' },
                ] as const
              ).map((mode) => {
                const active = recoveryRung === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      if (videoRef.current) {
                        resumeTimeRef.current = videoRef.current.currentTime || currentTime;
                      }
                      setRecoveryRung(mode.id);
                      setRecoveryError(null);
                      setRecoveryBanner(`Switched recovery mode to ${mode.label}`);
                      setMountKey((k) => k + 1);
                      setPopover('none');
                      setMorePage('root');
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm ${
                      active ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-100 hover:bg-white/10'
                    }`}
                  >
                    <span>{mode.label}</span>
                    {active && <Check className="w-4 h-4" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MEDIA & ROOTED-TV RECOVERY INFO SHEET */}
      {popover === 'info' && (
        <div
          className="absolute bottom-36 left-10 z-30 w-96 rounded-2xl border border-white/15 bg-zinc-900/95 backdrop-blur-2xl p-5 shadow-2xl space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Media &amp; Plane Info</h3>
            <button
              type="button"
              onClick={() => setPopover('none')}
              aria-label="Close info"
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-y-2 text-xs">
            <dt className="text-zinc-400">Source</dt>
            <dd className="text-zinc-100 text-right truncate">{prepared.sourceLabel}</dd>
            <dt className="text-zinc-400">Container</dt>
            <dd className="text-zinc-100 text-right font-mono uppercase">{prepared.container}</dd>
            <dt className="text-zinc-400">Video / Audio</dt>
            <dd className="text-zinc-100 text-right font-mono uppercase">
              {prepared.videoCodec} / {prepared.audioCodec}
            </dd>
            <dt className="text-zinc-400">Resolution</dt>
            <dd className="text-zinc-100 text-right font-mono tabular-nums">
              {prepared.width}×{prepared.height}
            </dd>
            <dt className="text-zinc-400">Recovery Rung</dt>
            <dd className="text-sky-300 text-right font-mono">{recoveryRung}</dd>
          </dl>
          <button
            type="button"
            onClick={() => triggerRecovery('manual rebind', true)}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Step Recovery Ladder / Rebind Plane</span>
          </button>
        </div>
      )}

      {/* BOTTOM TRANSPORT HUD (Image 1 match; hidden when Timing Capsule owns bottom safe zone) */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/65 to-transparent px-10 transition-opacity duration-200 ${
          settings.playback.hud.compactMode ? 'pb-5 pt-12' : 'pb-8 pt-16'
        } ${showBottomHud ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        style={{
          opacity: showBottomHud ? hudOpacity : 0,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Title + Right Action Discs */}
        <div className="flex items-center justify-between gap-6 mb-3">
          <h2 className="text-xl md:text-2xl font-semibold tracking-tight text-zinc-100 truncate font-display">
            {prepared.title}
          </h2>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!prevVideo}
              onClick={() => prevVideo && onSwitchMedia(prevVideo)}
              aria-label="Previous video"
              className="w-10 h-10 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-zinc-200 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-white transition-colors"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={!nextVideo}
              onClick={() => nextVideo && onSwitchMedia(nextVideo)}
              aria-label="Next video"
              className="w-10 h-10 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-zinc-200 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-white transition-colors"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSubPage('root');
                setPopover((p) => (p === 'subtitles' ? 'none' : 'subtitles'));
              }}
              aria-label="Subtitles"
              aria-expanded={popover === 'subtitles'}
              className={`w-10 h-10 rounded-full border flex items-center justify-center focus-visible:ring-2 focus-visible:ring-white transition-colors ${
                popover === 'subtitles'
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-white/15 border-white/15 text-white hover:bg-white/25'
              }`}
            >
              <MessageSquareText className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setPopover((p) => (p === 'audio' ? 'none' : 'audio'))}
              aria-label="Audio tracks"
              aria-expanded={popover === 'audio'}
              className={`w-10 h-10 rounded-full border flex items-center justify-center focus-visible:ring-2 focus-visible:ring-white transition-colors ${
                popover === 'audio'
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-white/10 border-white/10 text-zinc-200 hover:bg-white/20'
              }`}
            >
              <Radio className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMorePage('root');
                setPopover((p) => (p === 'more' ? 'none' : 'more'));
              }}
              aria-label="More options"
              aria-expanded={popover === 'more'}
              className={`w-10 h-10 rounded-full border flex items-center justify-center focus-visible:ring-2 focus-visible:ring-white transition-colors ${
                popover === 'more'
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-white/10 border-white/10 text-zinc-200 hover:bg-white/20'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrubber Bar */}
        <div className="relative py-2">
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={currentTime}
            aria-label="Seek timeline"
            onChange={(e) => {
              const t = Number.parseFloat(e.target.value);
              if (videoRef.current) videoRef.current.currentTime = t;
              setCurrentTime(t);
              wakeHud();
            }}
            className="w-full h-1.5 appearance-none rounded-full bg-white/20 accent-white cursor-pointer"
            style={{
              background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255,255,255,0.2) ${progressPct}%)`,
            }}
          />
        </div>

        {/* Time Elapsed + Play/Pause + Remaining Time + Info pill */}
        <div className="flex items-center justify-between mt-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={playing ? 'Pause' : 'Play'}
              className="inline-flex items-center gap-2 text-xs font-medium text-zinc-200 hover:text-white font-mono tabular-nums"
            >
              <span>{formatTimecode(currentTime)}</span>
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setPopover((p) => (p === 'info' ? 'none' : 'info'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                popover === 'info'
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-white/10 border-white/10 text-zinc-300 hover:bg-white/20 hover:text-white'
              }`}
            >
              <Info className="w-3 h-3" />
              <span>Info</span>
            </button>
          </div>

          {settings.playback.hud.showRemainingTime && (
            <span className="text-xs font-mono tabular-nums text-zinc-400">
              {formatRemainingTimecode(currentTime, duration)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
