export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

function parseTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const hrs = Number.parseFloat(parts[0]) || 0;
    const mins = Number.parseFloat(parts[1]) || 0;
    const secs = Number.parseFloat(parts[2]) || 0;
    return hrs * 3600 + mins * 60 + secs;
  }
  if (parts.length === 2) {
    const mins = Number.parseFloat(parts[0]) || 0;
    const secs = Number.parseFloat(parts[1]) || 0;
    return mins * 60 + secs;
  }
  return 0;
}

export function parseVttCues(vttText: string): SubtitleCue[] {
  const lines = vttText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const cues: SubtitleCue[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line || line === 'WEBVTT' || line.startsWith('NOTE')) {
      i += 1;
      continue;
    }

    if (line.includes('-->')) {
      const [rawStart, rawEndPart] = line.split('-->');
      const rawEnd = rawEndPart.trim().split(/\s+/)[0] ?? '';
      const startSec = parseTimestamp(rawStart);
      const endSec = parseTimestamp(rawEnd);
      i += 1;
      const textLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== '') {
        textLines.push(lines[i].replace(/<[^>]+>/g, ''));
        i += 1;
      }
      if (textLines.length > 0 && endSec > startSec) {
        cues.push({
          startSec,
          endSec,
          text: textLines.join('\n'),
        });
      }
    } else {
      i += 1;
    }
  }

  return cues;
}

export function findActiveCueText(
  cues: SubtitleCue[],
  currentTimeSec: number,
  offsetMs: number
): string | null {
  if (cues.length === 0) return null;
  // Positive offsetMs means "subtitles appear later" (cue.start + offset)
  const offsetSec = offsetMs / 1000;
  const active = cues.filter(
    (c) => currentTimeSec >= c.startSec + offsetSec && currentTimeSec <= c.endSec + offsetSec
  );
  if (active.length === 0) return null;
  return active.map((c) => c.text).join('\n');
}
