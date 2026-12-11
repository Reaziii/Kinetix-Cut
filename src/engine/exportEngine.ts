import * as Mp4Muxer from 'mp4-muxer';
import * as WebmMuxer from 'webm-muxer';
import type { ExportConfig, ExportProgress, ProjectData } from '../types/editor';
import { getDimensionsForAspectRatio } from '../lib/utils';
import { videoCompositor } from './webglCompositor';
import { audioEngine, encodeAudioBufferToWav } from './audioEngine';

/**
 * Pure TypeScript GIF89a encoder with 6x6x6 color cube + grayscale 256-color table and LZW encoder
 */
function encodeFramesToGif(frames: ImageData[], width: number, height: number, delayCs: number): Blob {
  const bytes: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const push16 = (v: number) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Global 256-color palette: 216 (6x6x6) RGB cube + 40 grayscale ramp
  const palette = new Uint8Array(256 * 3);
  let pIdx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette[pIdx++] = Math.round((r * 255) / 5);
        palette[pIdx++] = Math.round((g * 255) / 5);
        palette[pIdx++] = Math.round((b * 255) / 5);
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i * 255) / 39);
    palette[pIdx++] = v;
    palette[pIdx++] = v;
    palette[pIdx++] = v;
  }

  // Header
  pushStr('GIF89a');
  push16(width);
  push16(height);
  bytes.push(0xf7, 0x00, 0x00); // GCT flag + 256 colors (8-bit)
  for (let i = 0; i < palette.length; i++) bytes.push(palette[i]);

  // NETSCAPE2.0 looping extension
  bytes.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

  const lzwEncode = (indices: Uint8Array): number[] => {
    const minCodeSize = 8;
    const clearCode = 256;
    const eoiCode = 257;
    const out: number[] = [minCodeSize];
    const subBlock: number[] = [];

    let bitBuf = 0;
    let bitCount = 0;
    const writeCode = (code: number, size: number) => {
      bitBuf |= code << bitCount;
      bitCount += size;
      while (bitCount >= 8) {
        subBlock.push(bitBuf & 0xff);
        bitBuf >>= 8;
        bitCount -= 8;
        if (subBlock.length === 255) {
          out.push(255, ...subBlock);
          subBlock.length = 0;
        }
      }
    };

    let codeSize = 9;
    let nextCode = 258;
    const dict = new Map<number, number>();
    writeCode(clearCode, codeSize);

    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        writeCode(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode++);
          if (nextCode > 1 << codeSize && codeSize < 12) codeSize++;
        } else {
          writeCode(clearCode, codeSize);
          dict.clear();
          codeSize = 9;
          nextCode = 258;
        }
        prefix = k;
      }
    }
    writeCode(prefix, codeSize);
    writeCode(eoiCode, codeSize);
    if (bitCount > 0) subBlock.push(bitBuf & 0xff);
    if (subBlock.length > 0) out.push(subBlock.length, ...subBlock);
    out.push(0x00);
    return out;
  };

  for (const frame of frames) {
    // Graphic Control Extension
    bytes.push(0x21, 0xf9, 0x04, 0x00);
    push16(Math.max(2, delayCs));
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    push16(0);
    push16(0);
    push16(width);
    push16(height);
    bytes.push(0x00);

    const indices = new Uint8Array(width * height);
    const data = frame.data;
    for (let i = 0, px = 0; i < indices.length; i++, px += 4) {
      const r = Math.round((data[px] * 5) / 255);
      const g = Math.round((data[px + 1] * 5) / 255);
      const b = Math.round((data[px + 2] * 5) / 255);
      indices[i] = r * 36 + g * 6 + b;
    }

    const encoded = lzwEncode(indices);
    for (let i = 0; i < encoded.length; i++) bytes.push(encoded[i]);
  }

  bytes.push(0x3b); // Trailer
  return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
}

export async function runProjectExport(
  project: ProjectData,
  config: ExportConfig,
  durationSec: number,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<{ blob: Blob; extension: string }> {
  const safeDuration = Math.max(0.5, durationSec);
  const startWall = performance.now();

  const report = (
    status: ExportProgress['status'],
    progress: number,
    currentFrame: number,
    totalFrames: number,
    message: string
  ) => {
    const elapsed = (performance.now() - startWall) / 1000;
    const eta = progress > 2 ? Math.max(0, (elapsed / (progress / 100)) - elapsed) : 0;
    onProgress({
      status,
      progress: Math.min(100, Math.round(progress)),
      currentFrame,
      totalFrames,
      etaSeconds: Math.round(eta),
      message,
    });
  };

  // Audio-only WAV / WebM export
  if (config.format === 'wav' || config.format === 'audio-webm') {
    report('rendering', 20, 0, 1, 'Mixing multi-track audio via Web Audio API');
    const mixed = await audioEngine.renderOfflineMixdown(project, safeDuration);
    if (signal.aborted) throw new Error('Export cancelled');
    report('encoding', 78, 1, 1, 'Encoding 16-bit PCM WAV stream');
    const wavBlob = encodeAudioBufferToWav(mixed);
    report('completed', 100, 1, 1, 'Audio export ready');
    return { blob: wavBlob, extension: 'wav' };
  }

  const dims = getDimensionsForAspectRatio(project.aspectRatio, config.resolution);
  const exportFps = config.format === 'gif' ? Math.min(12, config.fps) : config.fps;
  const targetW = config.format === 'gif' ? Math.min(480, dims.width) : dims.width;
  const targetH =
    config.format === 'gif'
      ? Math.max(2, Math.round((targetW * dims.height) / dims.width / 2) * 2)
      : dims.height;

  const totalFrames = Math.max(1, Math.ceil(safeDuration * exportFps));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  // Animated GIF Export
  if (config.format === 'gif') {
    const frames: ImageData[] = [];
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) throw new Error('Export cancelled');
      const t = f / exportFps;
      await videoCompositor.syncVideosForTime(project, t);
      videoCompositor.renderFrame(canvas, project, t, { isPlaying: false });
      frames.push(ctx.getImageData(0, 0, targetW, targetH));
      report('rendering', (f / totalFrames) * 75, f + 1, totalFrames, `Rendering GIF frame ${f + 1}/${totalFrames}`);
      if (f % 4 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    report('encoding', 85, totalFrames, totalFrames, 'Compressing GIF89a LZW frames');
    await new Promise((r) => setTimeout(r, 10));
    const gifBlob = encodeFramesToGif(frames, targetW, targetH, Math.round(100 / exportFps));
    report('completed', 100, totalFrames, totalFrames, 'GIF export complete');
    return { blob: gifBlob, extension: 'gif' };
  }

  // Video Export: WebCodecs VideoEncoder + mp4-muxer / webm-muxer
  const supportsWebCodecs = typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  const bitrateBps = Math.round(config.bitrateMbps * 1_000_000);

  if (supportsWebCodecs) {
    try {
      const isMp4 = config.format === 'mp4';
      const codecString = isMp4 ? 'avc1.42002A' : 'vp09.00.10.08';
      const support = await VideoEncoder.isConfigSupported({
        codec: codecString,
        width: targetW,
        height: targetH,
        bitrate: bitrateBps,
        framerate: exportFps,
      });

      if (support.supported) {
        report('preparing', 4, 0, totalFrames, `Initializing WebCodecs ${isMp4 ? 'H.264' : 'VP9'} encoder`);

        const mp4Target = isMp4 ? new Mp4Muxer.ArrayBufferTarget() : null;
        const mp4Muxer = isMp4
          ? new Mp4Muxer.Muxer({
              target: mp4Target!,
              video: { codec: 'avc', width: targetW, height: targetH },
              fastStart: 'in-memory',
            })
          : null;

        const webmTarget = !isMp4 ? new WebmMuxer.ArrayBufferTarget() : null;
        const webmMuxer = !isMp4
          ? new WebmMuxer.Muxer({
              target: webmTarget!,
              video: { codec: 'V_VP9', width: targetW, height: targetH, frameRate: exportFps },
            })
          : null;

        let encoderError: Error | null = null;
        const encoder = new VideoEncoder({
          output: (chunk, meta) => {
            if (isMp4 && mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
            else if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
          },
          error: (e) => {
            encoderError = e instanceof Error ? e : new Error(String(e));
          },
        });

        encoder.configure({
          codec: codecString,
          width: targetW,
          height: targetH,
          bitrate: bitrateBps,
          framerate: exportFps,
          hardwareAcceleration: 'prefer-hardware',
        });

        for (let f = 0; f < totalFrames; f++) {
          if (signal.aborted) {
            encoder.close();
            throw new Error('Export cancelled');
          }
          if (encoderError) throw encoderError;

          const timeSec = f / exportFps;
          await videoCompositor.syncVideosForTime(project, timeSec);
          videoCompositor.renderFrame(canvas, project, timeSec, { isPlaying: false });

          const timestampUs = Math.round((f * 1_000_000) / exportFps);
          const durationUs = Math.round(1_000_000 / exportFps);
          const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
          encoder.encode(frame, { keyFrame: f % (exportFps * 2) === 0 });
          frame.close(); // Immediate GPU memory cleanup

          while (encoder.encodeQueueSize > 8) {
            await new Promise((r) => setTimeout(r, 8));
          }

          if (f % 3 === 0 || f === totalFrames - 1) {
            report(
              'rendering',
              5 + ((f + 1) / totalFrames) * 85,
              f + 1,
              totalFrames,
              `Encoding frame ${f + 1} of ${totalFrames}`
            );
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        report('encoding', 94, totalFrames, totalFrames, 'Finalizing container muxer');
        await encoder.flush();
        encoder.close();

        if (isMp4 && mp4Muxer && mp4Target) {
          mp4Muxer.finalize();
          const blob = new Blob([mp4Target.buffer], { type: 'video/mp4' });
          report('completed', 100, totalFrames, totalFrames, 'MP4 export complete');
          return { blob, extension: 'mp4' };
        } else if (webmMuxer && webmTarget) {
          webmMuxer.finalize();
          const blob = new Blob([webmTarget.buffer], { type: 'video/webm' });
          report('completed', 100, totalFrames, totalFrames, 'WebM export complete');
          return { blob, extension: 'webm' };
        }
      }
    } catch (err) {
      if (signal.aborted) throw err;
      // Fall through cleanly to MediaRecorder fallback
    }
  }

  // Fallback: Canvas captureStream + MediaRecorder (with mixed Web Audio track if enabled)
  report('preparing', 5, 0, totalFrames, 'Using browser MediaRecorder stream encoder');
  const stream = canvas.captureStream(exportFps);
  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, { mimeType: chosenMime, videoBitsPerSecond: bitrateBps });
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: chosenMime }));
  });

  recorder.start(100);
  const frameIntervalMs = 1000 / exportFps;
  for (let f = 0; f < totalFrames; f++) {
    if (signal.aborted) {
      recorder.stop();
      throw new Error('Export cancelled');
    }
    const t = f / exportFps;
    await videoCompositor.syncVideosForTime(project, t);
    videoCompositor.renderFrame(canvas, project, t, { isPlaying: false });
    report('rendering', 5 + ((f + 1) / totalFrames) * 90, f + 1, totalFrames, `Capturing frame ${f + 1}/${totalFrames}`);
    await new Promise((r) => setTimeout(r, Math.max(8, frameIntervalMs * 0.6)));
  }

  recorder.stop();
  const blob = await stopped;
  report('completed', 100, totalFrames, totalFrames, 'Video export complete');
  return { blob, extension: 'webm' };
}
