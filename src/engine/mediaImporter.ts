import type { MediaAsset } from '../types/editor';
import { generateId } from '../lib/utils';
import { saveMediaBinary } from '../lib/storage';
import { mediaWorkerBridge } from './workerBridge';
import { audioEngine } from './audioEngine';

async function extractVideoThumbnails(videoUrl: string, duration: number, count = 6): Promise<string[]> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.src = videoUrl;
    vid.muted = true;
    vid.playsInline = true;
    vid.crossOrigin = 'anonymous';

    const thumbs: string[] = [];
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');

    const cleanup = () => {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    };

    vid.onloadeddata = async () => {
      try {
        for (let i = 0; i < count; i++) {
          const target = Math.min(Math.max(0.05, (i / count) * duration), Math.max(0.1, duration - 0.1));
          await new Promise<void>((resSeek) => {
            const onSeek = () => {
              vid.removeEventListener('seeked', onSeek);
              resSeek();
            };
            vid.addEventListener('seeked', onSeek, { once: true });
            vid.currentTime = target;
            setTimeout(resSeek, 300);
          });
          if (ctx) {
            ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
            thumbs.push(canvas.toDataURL('image/jpeg', 0.65));
          }
        }
      } catch {
        // fallback empty thumbs
      } finally {
        cleanup();
        resolve(thumbs);
      }
    };

    vid.onerror = () => {
      cleanup();
      resolve([]);
    };
  });
}

export async function importMediaFile(file: File): Promise<MediaAsset | null> {
  const mime = file.type || '';
  let type: MediaAsset['type'] | null = null;
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/i.test(file.name)) type = 'video';
  else if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif)$/i.test(file.name)) type = 'image';
  else if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name)) type = 'audio';

  if (!type) return null;

  const id = generateId('asset');
  const url = URL.createObjectURL(file);
  const storedInOpfs = await saveMediaBinary(id, file, file.name);

  if (type === 'image') {
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({ width: 1920, height: 1080 });
      img.src = url;
    });
    return {
      id,
      name: file.name,
      type: 'image',
      mimeType: mime || 'image/jpeg',
      url,
      duration: 5,
      width: dims.width,
      height: dims.height,
      sizeBytes: file.size,
      thumbnails: [url],
      storedInOpfs,
      createdAt: Date.now(),
    };
  }

  if (type === 'video') {
    const meta = await new Promise<{ duration: number; width: number; height: number }>((resolve) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => {
        resolve({
          duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 6,
          width: v.videoWidth || 1920,
          height: v.videoHeight || 1080,
        });
        v.removeAttribute('src');
        v.load();
      };
      v.onerror = () => resolve({ duration: 6, width: 1920, height: 1080 });
      v.src = url;
    });

    const thumbnails = await extractVideoThumbnails(url, meta.duration, 6);

    return {
      id,
      name: file.name,
      type: 'video',
      mimeType: mime || 'video/mp4',
      url,
      duration: Number(meta.duration.toFixed(2)),
      width: meta.width,
      height: meta.height,
      sizeBytes: file.size,
      thumbnails,
      storedInOpfs,
      createdAt: Date.now(),
    };
  }

  // Audio file: decode with Web Audio API and extract waveform + beats in Web Worker
  let duration = 5;
  let waveform: number[] = [];
  let beats: number[] = [];

  try {
    const arr = await file.arrayBuffer();
    const ctx = audioEngine.getContext();
    const decoded = await ctx.decodeAudioData(arr);
    duration = Number(decoded.duration.toFixed(2));
    const channelData = decoded.getChannelData(0);
    const adaptiveBuckets = Math.max(160, Math.min(1800, Math.round(duration * 18)));
    const [wf, beatInfo] = await Promise.all([
      mediaWorkerBridge.extractWaveform(channelData, decoded.sampleRate, adaptiveBuckets),
      mediaWorkerBridge.detectBeats(channelData, decoded.sampleRate, 0.65),
    ]);
    waveform = wf;
    beats = beatInfo.beats;
  } catch {
    waveform = Array.from({ length: 100 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.35)) * 0.55);
  }

  return {
    id,
    name: file.name,
    type: 'audio',
    mimeType: mime || 'audio/mpeg',
    url,
    duration,
    sizeBytes: file.size,
    waveform,
    beats,
    storedInOpfs,
    createdAt: Date.now(),
  };
}
