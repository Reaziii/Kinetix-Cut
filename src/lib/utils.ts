import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type {
  AspectRatio,
  Clip,
  EasingType,
  Keyframe,
  KeyframeProperty,
  SpeedCurvePoint,
  SpeedPreset,
  TextWordTiming,
} from '../types/editor';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Formats seconds into SMPTE timecode HH:MM:SS:FF
 */
export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.floor(safe * fps);
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60) % 60;
  const hrs = Math.floor(totalSeconds / 3600);
  return [
    String(hrs).padStart(2, '0'),
    String(mins).padStart(2, '0'),
    String(secs).padStart(2, '0'),
    String(frames).padStart(2, '0'),
  ].join(':');
}

export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function getDimensionsForAspectRatio(
  ratio: AspectRatio,
  resolution: '720p' | '1080p' | '2k' | '4k' = '1080p'
): { width: number; height: number } {
  const baseShort =
    resolution === '720p' ? 720 : resolution === '1080p' ? 1080 : resolution === '2k' ? 1440 : 2160;
  switch (ratio) {
    case '16:9':
      return { width: Math.round((baseShort * 16) / 9 / 2) * 2, height: baseShort };
    case '9:16':
      return { width: baseShort, height: Math.round((baseShort * 16) / 9 / 2) * 2 };
    case '1:1':
      return { width: baseShort, height: baseShort };
    case '4:5':
      return { width: baseShort, height: Math.round((baseShort * 5) / 4 / 2) * 2 };
  }
}

/**
 * Cubic bezier evaluation for keyframe easing
 */
function cubicBezierY(t: number, x1: number, y1: number, x2: number, y2: number): number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  let u = t;
  for (let i = 0; i < 6; i++) {
    const x = ((ax * u + bx) * u + cx) * u - t;
    const dx = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(dx) < 1e-6) break;
    u = clamp(u - x / dx, 0, 1);
  }
  return ((ay * u + by) * u + cy) * u;
}

export function applyEasing(
  t: number,
  easing: EasingType,
  bezier: [number, number, number, number] = [0.25, 0.1, 0.25, 1]
): number {
  const x = clamp(t, 0, 1);
  switch (easing) {
    case 'linear':
      return x;
    case 'ease-in':
      return x * x * x;
    case 'ease-out':
      return 1 - Math.pow(1 - x, 3);
    case 'ease-in-out':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'cubic-bezier':
      return cubicBezierY(x, bezier[0], bezier[1], bezier[2], bezier[3]);
    default:
      return x;
  }
}

export function evaluateKeyframeProperty(
  keyframes: Keyframe[],
  property: KeyframeProperty,
  localTime: number,
  fallbackValue: number
): number {
  const relevant = keyframes
    .filter((k) => k.property === property)
    .sort((a, b) => a.time - b.time);

  if (relevant.length === 0) return fallbackValue;
  if (localTime <= relevant[0].time) return relevant[0].value;
  if (localTime >= relevant[relevant.length - 1].time) {
    return relevant[relevant.length - 1].value;
  }

  for (let i = 0; i < relevant.length - 1; i++) {
    const k1 = relevant[i];
    const k2 = relevant[i + 1];
    if (localTime >= k1.time && localTime <= k2.time) {
      const span = Math.max(0.0001, k2.time - k1.time);
      const rawT = (localTime - k1.time) / span;
      const eased = applyEasing(rawT, k2.easing || k1.easing, k2.bezier || k1.bezier);
      return k1.value + (k2.value - k1.value) * eased;
    }
  }
  return fallbackValue;
}

export function getSpeedPresetPoints(preset: SpeedPreset): SpeedCurvePoint[] {
  switch (preset) {
    case 'montage':
      return [
        { t: 0, speed: 0.6 },
        { t: 0.2, speed: 3.5 },
        { t: 0.5, speed: 0.5 },
        { t: 0.8, speed: 3.0 },
        { t: 1, speed: 1.0 },
      ];
    case 'hero':
      return [
        { t: 0, speed: 2.5 },
        { t: 0.35, speed: 0.35 },
        { t: 0.65, speed: 0.35 },
        { t: 1, speed: 2.5 },
      ];
    case 'bullet':
      return [
        { t: 0, speed: 4.0 },
        { t: 0.25, speed: 0.3 },
        { t: 0.75, speed: 0.3 },
        { t: 1, speed: 4.0 },
      ];
    case 'jump-cut':
      return [
        { t: 0, speed: 1.0 },
        { t: 0.3, speed: 5.0 },
        { t: 0.5, speed: 0.8 },
        { t: 0.75, speed: 5.0 },
        { t: 1, speed: 1.0 },
      ];
    default:
      return [
        { t: 0, speed: 1.0 },
        { t: 0.5, speed: 1.0 },
        { t: 1, speed: 1.0 },
      ];
  }
}

/**
 * Computes source media time for a clip at timeline localTime taking speed multiplier,
 * speed curve integration, reverse, and freeze frame into account.
 */
export function computeSourceTime(clip: Clip, localTime: number): number {
  if (clip.speed.freezeFrameAt !== null) {
    return clip.speed.freezeFrameAt;
  }

  let mappedOffset = 0;
  if (clip.speed.curvePreset !== 'none' && clip.speed.curvePoints.length >= 2) {
    // Numerical integration along curve points (24 steps)
    const steps = 24;
    const normEnd = clamp(localTime / Math.max(0.01, clip.duration), 0, 1);
    const dt = (normEnd * clip.duration) / steps;
    const pts = [...clip.speed.curvePoints].sort((a, b) => a.t - b.t);
    for (let i = 0; i < steps; i++) {
      const sampleT = ((i + 0.5) / steps) * normEnd;
      let spd = 1;
      for (let j = 0; j < pts.length - 1; j++) {
        if (sampleT >= pts[j].t && sampleT <= pts[j + 1].t) {
          const frac = (sampleT - pts[j].t) / Math.max(0.0001, pts[j + 1].t - pts[j].t);
          spd = pts[j].speed + (pts[j + 1].speed - pts[j].speed) * frac;
          break;
        }
      }
      mappedOffset += spd * dt;
    }
  } else {
    mappedOffset = localTime * clip.speed.rate;
  }

  if (clip.speed.reverse) {
    const endSource = clip.sourceStart + clip.duration * clip.speed.rate;
    return clamp(endSource - mappedOffset, 0, Math.max(0.01, clip.sourceDuration));
  }

  return clamp(clip.sourceStart + mappedOffset, 0, Math.max(0.01, clip.sourceDuration));
}

/**
 * Parses .SRT or .VTT subtitle files into caption clip entries with word-level timings
 */
export interface ParsedSubtitle {
  startTime: number;
  duration: number;
  text: string;
  words: TextWordTiming[];
}

function parseTimestampToSeconds(ts: string): number {
  const cleaned = ts.trim().replace(',', '.');
  const parts = cleaned.split(':').map(Number);
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

export function buildWordTimings(text: string, duration: number): TextWordTiming[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const totalChars = words.reduce((acc, w) => acc + Math.max(2, w.length), 0);
  let cursor = 0;
  return words.map((word) => {
    const share = (Math.max(2, word.length) / totalChars) * duration;
    const item = { word, start: cursor, end: cursor + share };
    cursor += share;
    return item;
  });
}

export function parseSubtitles(raw: string): ParsedSubtitle[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^WEBVTT[^\n]*\n+/, '');
  const blocks = normalized.split(/\n{2,}/);
  const results: ParsedSubtitle[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const [startRaw, endRaw] = lines[timeLineIdx].split('-->').map((s) => s.trim().split(' ')[0]);
    const startTime = parseTimestampToSeconds(startRaw);
    const endTime = parseTimestampToSeconds(endRaw);
    const duration = Math.max(0.4, endTime - startTime);
    const text = lines
      .slice(timeLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '');

    if (text) {
      results.push({
        startTime,
        duration,
        text,
        words: buildWordTimings(text, duration),
      });
    }
  }
  return results;
}

function formatSubTime(seconds: number, vtt: boolean): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 1000);
  const sep = vtt ? '.' : ',';
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}${sep}${String(ms).padStart(3, '0')}`;
}

export function exportSubtitles(clips: Clip[], format: 'srt' | 'vtt'): string {
  const textClips = clips
    .filter((c) => (c.type === 'caption' || c.type === 'text') && c.text?.content)
    .sort((a, b) => a.startTime - b.startTime);

  const vtt = format === 'vtt';
  const header = vtt ? 'WEBVTT\n\n' : '';
  const body = textClips
    .map((clip, idx) => {
      const start = formatSubTime(clip.startTime, vtt);
      const end = formatSubTime(clip.startTime + clip.duration, vtt);
      return `${idx + 1}\n${start} --> ${end}\n${clip.text?.content ?? ''}`;
    })
    .join('\n\n');
  return header + body + '\n';
}

/**
 * Parses an Adobe .cube 3D LUT file into a compact RGB tint & contrast profile + full LUT samples
 */
export function parseCubeLUT(text: string): { size: number; data: number[]; title: string } {
  const lines = text.split(/\r?\n/);
  let size = 17;
  let title = 'Custom LUT';
  const data: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s*/, '').replace(/^"|"$/g, '') || title;
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      const parsed = parseInt(line.split(/\s+/)[1], 10);
      if (parsed >= 2 && parsed <= 65) size = parsed;
      continue;
    }
    const parts = line.split(/\s+/).map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      data.push(parts[0], parts[1], parts[2]);
    }
  }

  return { size, data, title };
}

export function hexToRgbNormalized(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}
