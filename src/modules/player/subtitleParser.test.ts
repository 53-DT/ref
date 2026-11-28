import test from 'node:test';
import assert from 'node:assert/strict';
import { findActiveCueText, parseVttCues } from './subtitleParser';

test('parseVttCues parses WebVTT cues and applies timing offsets accurately', () => {
  const sample = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
Hello world

2
00:00:05.000 --> 00:00:08.500
Line one
Line two
`;
  const cues = parseVttCues(sample);
  assert.equal(cues.length, 2);
  assert.equal(findActiveCueText(cues, 2.5, 0), 'Hello world');
  // +1500ms later shifts cue 1 to [2.5, 5.5], so at t=2.0 it is not visible yet
  assert.equal(findActiveCueText(cues, 2.0, 1500), null);
  assert.equal(findActiveCueText(cues, 3.0, 1500), 'Hello world');
  assert.equal(findActiveCueText(cues, 6.0, 0), 'Line one\nLine two');
});
