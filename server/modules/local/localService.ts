import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MediaEntry } from '../../../src/modules/contracts/types.ts';
import {
  classifyExtension,
  normalizePosixPath,
  sortMediaEntries,
} from '../../../src/modules/contracts/logic.ts';

const execFileAsync = promisify(execFile);

export const DEMO_MEDIA_ROOT = path.resolve(process.cwd(), '.data', 'demo-media');

let ffmpegChecked = false;
let ffmpegAvailable = false;

export async function detectFfmpeg(): Promise<boolean> {
  if (ffmpegChecked) return ffmpegAvailable;
  ffmpegChecked = true;
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }
  return ffmpegAvailable;
}

async function generateClip(
  outFile: string,
  durationSec: number,
  freqHz: number,
  formatArgs: string[]
): Promise<void> {
  if (fs.existsSync(outFile)) return;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=1280x720:rate=24:duration=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${freqHz}:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      ...formatArgs,
      outFile,
    ],
    { timeout: 25000 }
  );
}

export async function ensureDemoMediaTree(): Promise<void> {
  const dirs = [
    path.join(DEMO_MEDIA_ROOT, 'Movies'),
    path.join(DEMO_MEDIA_ROOT, 'Series', 'Signal Lock'),
    path.join(DEMO_MEDIA_ROOT, 'Documentaries'),
    path.join(DEMO_MEDIA_ROOT, 'TV Recovery Tests'),
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const hasFfmpeg = await detectFfmpeg();
  if (!hasFfmpeg) return;

  try {
    await Promise.all([
      generateClip(
        path.join(DEMO_MEDIA_ROOT, 'Movies', 'Horizon.Protocol.1080p.WEBRip.mp4'),
        18,
        330,
        ['-movflags', '+faststart']
      ),
      generateClip(
        path.join(DEMO_MEDIA_ROOT, 'Movies', 'Midnight.Transit.x265.HEVC.mkv'),
        15,
        440,
        ['-f', 'matroska']
      ),
      generateClip(
        path.join(DEMO_MEDIA_ROOT, 'Series', 'Signal Lock', 'Signal.Lock.S01E01.Cold.Boot.mp4'),
        14,
        392,
        ['-movflags', '+faststart']
      ),
      generateClip(
        path.join(DEMO_MEDIA_ROOT, 'Series', 'Signal Lock', 'Signal.Lock.S01E02.Carrier.Wave.mp4'),
        14,
        523,
        ['-movflags', '+faststart']
      ),
      generateClip(
        path.join(DEMO_MEDIA_ROOT, 'TV Recovery Tests', 'RootedTV.Matroska.Fallback.mkv'),
        12,
        294,
        ['-f', 'matroska']
      ),
      generateClip(
        path.join(DEMO_MEDIA_ROOT, 'Documentaries', 'Deep.Ocean.Acoustics.mp4'),
        16,
        262,
        ['-movflags', '+faststart']
      ),
    ]);

    const horizonSrt = path.join(DEMO_MEDIA_ROOT, 'Movies', 'Horizon.Protocol.1080p.WEBRip.en.srt');
    if (!fs.existsSync(horizonSrt)) {
      fs.writeFileSync(
        horizonSrt,
        `1
00:00:00,500 --> 00:00:04,500
Orbital telemetry link synchronized on channel 4.

2
00:00:05,000 --> 00:00:09,500
Adjusting subtitle timing with the on-video capsule.

3
00:00:10,000 --> 00:00:16,500
Direct range streaming active inside DeckFiles player.
`,
        'utf8'
      );
    }

    const horizonForcedSrt = path.join(
      DEMO_MEDIA_ROOT,
      'Movies',
      'Horizon.Protocol.1080p.WEBRip.en.forced.srt'
    );
    if (!fs.existsSync(horizonForcedSrt)) {
      fs.writeFileSync(
        horizonForcedSrt,
        `1
00:00:01,500 --> 00:00:05,000
[SECTOR 7 — STATION PERIMETER]
`,
        'utf8'
      );
    }

    const ep1Srt = path.join(
      DEMO_MEDIA_ROOT,
      'Series',
      'Signal Lock',
      'Signal.Lock.S01E01.Cold.Boot.en.srt'
    );
    if (!fs.existsSync(ep1Srt)) {
      fs.writeFileSync(
        ep1Srt,
        `1
00:00:00,800 --> 00:00:05,500
Episode 1: Cold Boot sequence initiated.

2
00:00:06,200 --> 00:00:12,500
Up Next continuous playback will advance to Episode 2.
`,
        'utf8'
      );
    }

    const mkvSrt = path.join(
      DEMO_MEDIA_ROOT,
      'TV Recovery Tests',
      'RootedTV.Matroska.Fallback.en.srt'
    );
    if (!fs.existsSync(mkvSrt)) {
      fs.writeFileSync(
        mkvSrt,
        `1
00:00:00,600 --> 00:00:06,000
Matroska container detected — Sandbox Recovery Ladder active.

2
00:00:06,500 --> 00:00:11,500
Video plane rebound cleanly with AAC stereo fallback.
`,
        'utf8'
      );
    }
  } catch (err) {
    console.warn('[localService] Demo media generation skipped:', (err as Error).message);
  }
}

export function resolveSafeLocalPath(virtualPath: string): string {
  const normalized = normalizePosixPath(virtualPath);
  const rel = normalized === '/' ? '' : normalized.slice(1);
  const resolved = path.resolve(DEMO_MEDIA_ROOT, rel);
  if (!resolved.startsWith(DEMO_MEDIA_ROOT)) {
    throw new Error('Access outside local media root is forbidden');
  }
  return resolved;
}

export function listLocalDirectory(virtualPath: string): MediaEntry[] {
  const normalized = normalizePosixPath(virtualPath);
  const targetDir = resolveSafeLocalPath(normalized);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`Directory not found: ${normalized}`);
  }
  const dirents = fs.readdirSync(targetDir, { withFileTypes: true });
  const entries: MediaEntry[] = [];

  for (const dirent of dirents) {
    if (dirent.name.startsWith('.')) continue;
    const isDirectory = dirent.isDirectory();
    const fullPath = path.join(targetDir, dirent.name);
    const stats = fs.statSync(fullPath);
    const entryPath = normalized === '/' ? `/${dirent.name}` : `${normalized}/${dirent.name}`;
    const { extension, mediaKind } = classifyExtension(dirent.name, isDirectory);

    entries.push({
      id: `local:${entryPath}`,
      name: dirent.name,
      path: entryPath,
      isDirectory,
      size: isDirectory ? 0 : stats.size,
      modifiedAt: stats.mtime.toISOString(),
      mediaKind,
      extension,
    });
  }

  return sortMediaEntries(entries);
}
