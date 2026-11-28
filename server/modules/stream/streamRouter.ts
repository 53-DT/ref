import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import type {
  AudioTrack,
  MediaEntry,
  PreparedPlayback,
  SourceKind,
  SubtitleTrack,
  VideoRecoveryRung,
} from '../../../src/modules/contracts/types.ts';
import {
  normalizePosixPath,
  parentPosixPath,
} from '../../../src/modules/contracts/logic.ts';
import { listLocalDirectory, resolveSafeLocalPath, detectFfmpeg } from '../local/localService.ts';
import { listSmbDirectory, openSmbReadStream, statSmbFile } from '../smb/smbService.ts';
import { getAppSettings, getStoredSourceRecord } from '../storage/vault.ts';

const execFileAsync = promisify(execFile);

interface StreamSession {
  token: string;
  sourceId: string;
  sourceKind: SourceKind;
  filePath: string;
  fileName: string;
  size: number;
  createdAt: number;
}

const sessions = new Map<string, StreamSession>();
const subtitleSessions = new Map<string, { sourceId: string; sourceKind: SourceKind; filePath: string }>();

function mimeTypeForExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'mp4':
    case 'm4v':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mkv':
      return 'video/x-matroska';
    case 'mov':
      return 'video/quicktime';
    case 'ts':
    case 'm2ts':
      return 'video/mp2t';
    default:
      return 'application/octet-stream';
  }
}

function srtToVtt(srt: string): string {
  const cleaned = srt.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const converted = cleaned.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted}\n`;
}

function parseLanguageFromFilename(fileName: string): { code: string; label: string; forced: boolean } {
  const lower = fileName.toLowerCase();
  const forced = lower.includes('.forced.');
  const map: Record<string, { code: string; label: string }> = {
    '.en.': { code: 'eng', label: 'English' },
    '.eng.': { code: 'eng', label: 'English' },
    '.es.': { code: 'spa', label: 'Spanish' },
    '.spa.': { code: 'spa', label: 'Spanish' },
    '.fr.': { code: 'fre', label: 'French' },
    '.fre.': { code: 'fre', label: 'French' },
    '.de.': { code: 'ger', label: 'German' },
    '.ger.': { code: 'ger', label: 'German' },
    '.ja.': { code: 'jpn', label: 'Japanese' },
    '.jpn.': { code: 'jpn', label: 'Japanese' },
    '.ko.': { code: 'kor', label: 'Korean' },
    '.kor.': { code: 'kor', label: 'Korean' },
    '.hi.': { code: 'hin', label: 'Hindi' },
    '.hin.': { code: 'hin', label: 'Hindi' },
  };
  for (const [token, info] of Object.entries(map)) {
    if (lower.includes(token)) {
      return { ...info, forced };
    }
  }
  return { code: 'eng', label: 'English', forced };
}

interface ProbeSummary {
  container: string;
  videoCodec: string;
  audioCodec: string;
  width: number;
  height: number;
  durationSec: number;
  bitrateKbps?: number;
  audioTracks: AudioTrack[];
  embeddedSubtitles: SubtitleTrack[];
}

async function probeMedia(inputTarget: string, fallbackExt: string): Promise<ProbeSummary> {
  const fallback: ProbeSummary = {
    container: fallbackExt || 'mp4',
    videoCodec: fallbackExt === 'mkv' ? 'hevc' : 'h264',
    audioCodec: 'aac',
    width: 1280,
    height: 720,
    durationSec: 15,
    audioTracks: [
      {
        id: 'audio-0',
        label: 'Original (AAC Stereo)',
        language: 'Original',
        languageCode: 'original',
        codec: 'aac',
        channels: 2,
        streamIndex: 0,
      },
    ],
    embeddedSubtitles: [],
  };

  const hasFfmpeg = await detectFfmpeg();
  if (!hasFfmpeg) return fallback;

  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', inputTarget],
      { timeout: 8000 }
    );
    const data = JSON.parse(stdout) as {
      format?: { format_name?: string; duration?: string; bit_rate?: string };
      streams?: Array<{
        index: number;
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
        channels?: number;
        tags?: { language?: string; title?: string };
      }>;
    };

    const streams = data.streams ?? [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStreams = streams.filter((s) => s.codec_type === 'audio');
    const subStreams = streams.filter((s) => s.codec_type === 'subtitle');

    const durationSec = Number.parseFloat(data.format?.duration ?? '0') || 15;
    const bitRate = Number.parseInt(data.format?.bit_rate ?? '0', 10);

    return {
      container: data.format?.format_name?.split(',')[0] ?? fallback.container,
      videoCodec: videoStream?.codec_name ?? fallback.videoCodec,
      audioCodec: audioStreams[0]?.codec_name ?? fallback.audioCodec,
      width: videoStream?.width ?? fallback.width,
      height: videoStream?.height ?? fallback.height,
      durationSec,
      bitrateKbps: bitRate > 0 ? Math.round(bitRate / 1000) : undefined,
      audioTracks:
        audioStreams.length > 0
          ? audioStreams.map((a, idx) => ({
              id: `audio-${a.index}`,
              label:
                a.tags?.title ||
                `${(a.tags?.language ?? 'Original').toUpperCase()} (${(a.codec_name ?? 'aac').toUpperCase()} ${a.channels ?? 2}ch)`,
              language: a.tags?.language ?? 'Original',
              languageCode: a.tags?.language ?? 'original',
              codec: a.codec_name ?? 'aac',
              channels: a.channels ?? 2,
              streamIndex: idx,
            }))
          : fallback.audioTracks,
      embeddedSubtitles: subStreams.map((s) => ({
        id: `emb-${s.index}`,
        label: s.tags?.title || s.tags?.language || `Embedded #${s.index}`,
        language: s.tags?.language || 'Unknown',
        languageCode: s.tags?.language || 'und',
        format: 'embedded',
        forced: false,
        streamIndex: s.index,
      })),
    };
  } catch {
    return fallback;
  }
}

export async function preparePlaybackSession(
  sourceId: string,
  posixPath: string,
  port: number
): Promise<PreparedPlayback> {
  const source = getStoredSourceRecord(sourceId);
  if (!source) {
    throw new Error('Source not found in Storage');
  }

  const normalized = normalizePosixPath(posixPath);
  const parentDir = parentPosixPath(normalized);
  const siblings: MediaEntry[] =
    source.kind === 'local'
      ? listLocalDirectory(parentDir)
      : await listSmbDirectory(sourceId, parentDir);

  const entry = siblings.find((item) => item.path === normalized);
  if (!entry || entry.isDirectory) {
    throw new Error('Selected media file was not found');
  }

  let size = entry.size;
  if (source.kind === 'smb' && size === 0) {
    const stats = await statSmbFile(sourceId, normalized);
    size = stats.size;
  }

  const token = crypto.randomBytes(16).toString('hex');
  sessions.set(token, {
    token,
    sourceId,
    sourceKind: source.kind,
    filePath: normalized,
    fileName: entry.name,
    size,
    createdAt: Date.now(),
  });

  // Discover matching sidecar subtitles in same directory
  const baseName = entry.name.replace(/\.[^.]+$/, '').toLowerCase();
  const sidecarSubtitles: SubtitleTrack[] = [];
  for (const item of siblings) {
    if (item.mediaKind !== 'subtitle') continue;
    if (!item.name.toLowerCase().startsWith(baseName)) continue;
    const subToken = crypto.randomBytes(12).toString('hex');
    subtitleSessions.set(subToken, {
      sourceId,
      sourceKind: source.kind,
      filePath: item.path,
    });
    const langInfo = parseLanguageFromFilename(item.name);
    sidecarSubtitles.push({
      id: `sub-${subToken}`,
      label: langInfo.forced ? `${langInfo.label} (Forced)` : langInfo.label,
      language: langInfo.label,
      languageCode: langInfo.code,
      format: item.extension === 'vtt' ? 'vtt' : 'srt',
      forced: langInfo.forced,
      url: `/api/stream/subtitles/${subToken}.vtt`,
    });
  }

  const probeTarget =
    source.kind === 'local'
      ? resolveSafeLocalPath(normalized)
      : `http://127.0.0.1:${port}/api/stream/${token}`;
  const probe = await probeMedia(probeTarget, entry.extension);

  const settings = getAppSettings();
  const containerIncompatible =
    entry.extension === 'mkv' ||
    entry.extension === 'avi' ||
    entry.extension === 'ts' ||
    probe.videoCodec.includes('hevc');

  const recommendedRung: VideoRecoveryRung =
    settings.recovery.preferRemuxForContainers && containerIncompatible ? 'remux' : 'direct';

  return {
    token,
    sourceId,
    sourceKind: source.kind,
    sourceLabel: source.label,
    entry,
    title: entry.name,
    streamUrl: `/api/stream/${token}`,
    remuxUrl: `/api/stream/${token}/recover?mode=remux`,
    transcodeUrl: `/api/stream/${token}/recover?mode=transcode`,
    container: probe.container,
    videoCodec: probe.videoCodec,
    audioCodec: probe.audioCodec,
    width: probe.width,
    height: probe.height,
    bitrateKbps: probe.bitrateKbps,
    durationSec: probe.durationSec,
    subtitles: [...sidecarSubtitles, ...probe.embeddedSubtitles],
    audioTracks: probe.audioTracks,
    siblings,
    recommendedRung,
  };
}

export function createStreamRouter(getPort: () => number): express.Router {
  const router = express.Router();

  // Serve sidecar subtitles normalized as WebVTT
  router.get('/subtitles/:subToken.vtt', async (req, res) => {
    const sub = subtitleSessions.get(req.params.subToken);
    if (!sub) {
      res.status(404).send('Subtitle not found');
      return;
    }
    try {
      let raw = '';
      if (sub.sourceKind === 'local') {
        raw = fs.readFileSync(resolveSafeLocalPath(sub.filePath), 'utf8');
      } else {
        const { stream, close } = await openSmbReadStream(sub.sourceId, sub.filePath);
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve, reject) => {
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', resolve);
          stream.on('error', reject);
        });
        close();
        raw = Buffer.concat(chunks).toString('utf8');
      }
      const vtt = sub.filePath.toLowerCase().endsWith('.vtt') ? raw : srtToVtt(raw);
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(vtt);
    } catch (err) {
      res.status(500).send((err as Error).message);
    }
  });

  // Rooted TV / Sandbox FFmpeg Remux or Safe Transcode Recovery endpoint
  router.get('/:token/recover', async (req, res) => {
    const session = sessions.get(req.params.token);
    if (!session) {
      res.status(404).json({ error: 'Stream session expired or invalid' });
      return;
    }
    const hasFfmpeg = await detectFfmpeg();
    if (!hasFfmpeg) {
      res.status(503).json({ error: 'FFmpeg sandbox recovery is unavailable on this host' });
      return;
    }

    const mode = req.query.mode === 'transcode' ? 'transcode' : 'remux';
    const inputUrl =
      session.sourceKind === 'local'
        ? resolveSafeLocalPath(session.filePath)
        : `http://127.0.0.1:${getPort()}/api/stream/${session.token}`;

    const args =
      mode === 'remux'
        ? [
            '-i',
            inputUrl,
            '-c:v',
            'copy',
            '-c:a',
            'aac',
            '-ac',
            '2',
            '-movflags',
            'frag_keyframe+empty_moov+default_base_moof',
            '-f',
            'mp4',
            'pipe:1',
          ]
        : [
            '-i',
            inputUrl,
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-pix_fmt',
            'yuv420p',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:a',
            'aac',
            '-ac',
            '2',
            '-movflags',
            'frag_keyframe+empty_moov+default_base_moof',
            '-f',
            'mp4',
            'pipe:1',
          ];

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-store');

    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args]);
    ff.stdout.pipe(res);

    ff.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    res.on('close', () => {
      ff.kill('SIGKILL');
    });
  });

  // Opaque HTTP Byte-Range proxy (supports Local + SMB without leaking credentials)
  router.get('/:token', async (req, res) => {
    const session = sessions.get(req.params.token);
    if (!session) {
      res.status(404).json({ error: 'Stream session expired or invalid' });
      return;
    }

    const ext = path.extname(session.fileName).replace('.', '');
    const contentType = mimeTypeForExtension(ext);
    const totalSize = session.size;
    const rangeHeader = req.headers.range;

    let start = 0;
    let end = Math.max(0, totalSize - 1);
    let isPartial = false;

    if (rangeHeader && totalSize > 0) {
      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (match) {
        start = match[1] ? Number.parseInt(match[1], 10) : 0;
        end = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
        end = Math.min(end, totalSize - 1);
        if (start >= totalSize || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
          return;
        }
        isPartial = true;
      }
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');

    if (totalSize > 0) {
      const chunkLength = end - start + 1;
      res.setHeader('Content-Length', String(chunkLength));
      if (isPartial) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      } else {
        res.status(200);
      }
    }

    try {
      if (session.sourceKind === 'local') {
        const localFile = resolveSafeLocalPath(session.filePath);
        const stream = fs.createReadStream(localFile, { start, end });
        stream.pipe(res);
        res.on('close', () => stream.destroy());
      } else {
        const { stream, close } = await openSmbReadStream(
          session.sourceId,
          session.filePath,
          totalSize > 0 ? start : undefined,
          totalSize > 0 ? end : undefined
        );
        stream.pipe(res);
        const cleanup = () => {
          stream.destroy();
          close();
        };
        res.on('close', cleanup);
        stream.on('end', close);
        stream.on('error', () => {
          cleanup();
          if (!res.headersSent) res.status(502).end();
        });
      }
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: (err as Error).message });
      }
    }
  });

  return router;
}
