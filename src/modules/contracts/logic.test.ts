import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyExtension,
  findNextSiblingVideo,
  formatBytes,
  formatRemainingTimecode,
  formatSubtitleOffsetLabel,
  formatTimecode,
  formatTimingCapsuleText,
  nextRecoveryRung,
  normalizePosixPath,
  parentPosixPath,
  pickInitialSubtitleTrack,
  sortMediaEntries,
  stepSubtitleOffset,
  validateConnectInput,
} from './logic';
import type { MediaEntry, SubtitleTrack } from './types';

test('classifyExtension distinguishes folders, videos, subtitles, and other files', () => {
  assert.deepEqual(classifyExtension('Movies', true), { extension: '', mediaKind: 'folder' });
  assert.deepEqual(classifyExtension('film.1080p.mkv', false), { extension: 'mkv', mediaKind: 'video' });
  assert.deepEqual(classifyExtension('subs.en.SRT', false), { extension: 'srt', mediaKind: 'subtitle' });
  assert.deepEqual(classifyExtension('poster.jpg', false), { extension: 'jpg', mediaKind: 'other' });
});

test('sortMediaEntries places directories first and sorts naturally', () => {
  const mk = (name: string, isDirectory: boolean): MediaEntry => ({
    id: name,
    name,
    path: `/${name}`,
    isDirectory,
    size: 0,
    modifiedAt: '',
    mediaKind: isDirectory ? 'folder' : 'video',
    extension: isDirectory ? '' : 'mp4',
  });
  const sorted = sortMediaEntries([
    mk('Episode 10.mp4', false),
    mk('Episode 2.mp4', false),
    mk('Season 2', true),
    mk('Season 1', true),
  ]);
  assert.deepEqual(
    sorted.map((e) => e.name),
    ['Season 1', 'Season 2', 'Episode 2.mp4', 'Episode 10.mp4']
  );
});

test('path normalization and parent traversal stay bounded at root', () => {
  assert.equal(normalizePosixPath('\\Movies\\SciFi\\..'), '/Movies');
  assert.equal(parentPosixPath('/Movies/SciFi'), '/Movies');
  assert.equal(parentPosixPath('/Movies'), '/');
  assert.equal(parentPosixPath('/'), '/');
});

test('validateConnectInput enforces strict SMB profile rules', () => {
  assert.equal(
    validateConnectInput({ kind: 'smb', host: 'smb://192.168.1.5', share: 'Media', guest: true }),
    'Enter a valid hostname or IP address without a port or scheme.'
  );
  assert.equal(
    validateConnectInput({ kind: 'smb', host: '192.168.29.131', port: 445, share: '', guest: true }),
    'Enter a valid SMB share name (for example, Media or Movies).'
  );
  assert.equal(
    validateConnectInput({ kind: 'smb', host: '192.168.29.131', port: 445, share: 'Media', guest: false, username: '' }),
    'Enter an SMB username or enable Guest access.'
  );
  assert.equal(
    validateConnectInput({ kind: 'smb', host: '192.168.29.131', port: 445, share: 'Media', guest: false, username: 'tv', password: 'secret' }),
    null
  );
});

test('stepSubtitleOffset respects 100ms taps, 500ms fast repeat, zero detent, and ±30s bounds', () => {
  const tap = stepSubtitleOffset(0, 1, 0, false);
  assert.equal(tap.nextMs, 100);

  const fast = stepSubtitleOffset(1000, 1, 8, true);
  assert.equal(fast.nextMs, 1500);

  const detent = stepSubtitleOffset(-200, 1, 9, true);
  assert.equal(detent.nextMs, 0);
  assert.equal(detent.hitZeroDetent, true);

  const limit = stepSubtitleOffset(30000, 1, 0, false);
  assert.equal(limit.nextMs, 30000);
  assert.equal(limit.hitLimit, true);

  assert.equal(formatTimingCapsuleText(300), 'Subtitles 0.3 s later');
  assert.equal(formatTimingCapsuleText(-1200), 'Subtitles 1.2 s earlier');
  assert.equal(formatTimingCapsuleText(0), 'Original timing');
  assert.equal(formatSubtitleOffsetLabel(300, true), '+0.3 s');
});

test('nextRecoveryRung follows FinNative rooted-TV/sandbox recovery ladder', () => {
  assert.equal(nextRecoveryRung('direct', true), 'remux');
  assert.equal(nextRecoveryRung('remux', true), 'transcode');
  assert.equal(nextRecoveryRung('transcode', true), 'plane-rebind');
  assert.equal(nextRecoveryRung('plane-rebind', true), null);
  assert.equal(nextRecoveryRung('direct', false), null);
});

test('timecode, bytes, subtitle selection, and next-video helpers behave deterministically', () => {
  assert.equal(formatTimecode(65), '1:05');
  assert.equal(formatTimecode(3665), '1:01:05');
  assert.equal(formatRemainingTimecode(10, 100), '-1:30');
  assert.equal(formatBytes(1536), '1.5 KB');

  const subs: SubtitleTrack[] = [
    { id: '1', label: 'English (Forced)', language: 'English', languageCode: 'eng', format: 'vtt', forced: true },
    { id: '2', label: 'English', language: 'English', languageCode: 'eng', format: 'vtt', forced: false },
  ];
  const picked = pickInitialSubtitleTrack(subs, {
    preferredAudioLanguage: 'original',
    subtitlesMode: 'always',
    subtitleLanguage: 'eng',
    forcedSubtitles: 'prefer-non-forced',
    subtitleSize: 'large',
    subtitlePosition: 'low',
    subtitleColor: 'white',
  });
  assert.equal(picked?.id, '2');

  const siblings: MediaEntry[] = [
    { id: '1', name: 'Ep1.mp4', path: '/Ep1.mp4', isDirectory: false, size: 10, modifiedAt: '', mediaKind: 'video', extension: 'mp4' },
    { id: '2', name: 'Ep1.srt', path: '/Ep1.srt', isDirectory: false, size: 10, modifiedAt: '', mediaKind: 'subtitle', extension: 'srt' },
    { id: '3', name: 'Ep2.mp4', path: '/Ep2.mp4', isDirectory: false, size: 10, modifiedAt: '', mediaKind: 'video', extension: 'mp4' },
  ];
  assert.equal(findNextSiblingVideo(siblings, '/Ep1.mp4')?.path, '/Ep2.mp4');
  assert.equal(findNextSiblingVideo(siblings, '/Ep2.mp4'), null);
});
