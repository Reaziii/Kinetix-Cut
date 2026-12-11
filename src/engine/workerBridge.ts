import type { WorkerRequest, WorkerResponse } from '../workers/mediaWorker';
import { generateId, parseCubeLUT } from '../lib/utils';

type PendingResolver = {
  resolve: (res: WorkerResponse) => void;
  reject: (err: Error) => void;
};

class MediaWorkerBridge {
  private worker: Worker | null = null;
  private pending = new Map<string, PendingResolver>();

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') return null;
    try {
      this.worker = new Worker(new URL('../workers/mediaWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const res = e.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        if (res.type === 'error') {
          entry.reject(new Error(res.error));
        } else {
          entry.resolve(res);
        }
      };
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = null;
      };
      return this.worker;
    } catch {
      return null;
    }
  }

  async extractWaveform(channelData: Float32Array, sampleRate: number, buckets = 140): Promise<number[]> {
    const worker = this.ensureWorker();
    if (!worker) {
      return this.extractWaveformFallback(channelData, buckets);
    }
    const id = generateId('wk');
    const copy = new Float32Array(channelData);
    return new Promise((resolve) => {
      this.pending.set(id, {
        resolve: (res) => {
          if (res.type === 'extract-waveform') resolve(res.peaks);
          else resolve(this.extractWaveformFallback(channelData, buckets));
        },
        reject: () => resolve(this.extractWaveformFallback(channelData, buckets)),
      });
      const req: WorkerRequest = {
        id,
        type: 'extract-waveform',
        channelData: copy,
        sampleRate,
        buckets,
      };
      worker.postMessage(req, [copy.buffer]);
    });
  }

  async detectBeats(
    channelData: Float32Array,
    sampleRate: number,
    sensitivity = 0.65
  ): Promise<{ beats: number[]; estimatedBpm: number }> {
    const worker = this.ensureWorker();
    if (!worker) {
      return { beats: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], estimatedBpm: 120 };
    }
    const id = generateId('wk');
    const copy = new Float32Array(channelData);
    return new Promise((resolve) => {
      this.pending.set(id, {
        resolve: (res) => {
          if (res.type === 'detect-beats') {
            resolve({ beats: res.beats, estimatedBpm: res.estimatedBpm });
          } else {
            resolve({ beats: [], estimatedBpm: 120 });
          }
        },
        reject: () => resolve({ beats: [], estimatedBpm: 120 }),
      });
      const req: WorkerRequest = {
        id,
        type: 'detect-beats',
        channelData: copy,
        sampleRate,
        sensitivity,
      };
      worker.postMessage(req, [copy.buffer]);
    });
  }

  async parseLutInWorker(text: string): Promise<{ size: number; data: number[]; title: string }> {
    const worker = this.ensureWorker();
    if (!worker) return parseCubeLUT(text);
    const id = generateId('wk');
    return new Promise((resolve) => {
      this.pending.set(id, {
        resolve: (res) => {
          if (res.type === 'parse-lut') {
            resolve({ size: res.size, data: res.data, title: res.title });
          } else {
            resolve(parseCubeLUT(text));
          }
        },
        reject: () => resolve(parseCubeLUT(text)),
      });
      const req: WorkerRequest = { id, type: 'parse-lut', text };
      worker.postMessage(req);
    });
  }

  private extractWaveformFallback(channelData: Float32Array, buckets: number): number[] {
    const blockSize = Math.max(1, Math.floor(channelData.length / buckets));
    const peaks: number[] = [];
    let maxGlobal = 0.001;
    for (let i = 0; i < buckets; i++) {
      let peak = 0;
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      for (let j = start; j < end; j += 16) {
        const a = Math.abs(channelData[j]);
        if (a > peak) peak = a;
      }
      peaks.push(peak);
      if (peak > maxGlobal) maxGlobal = peak;
    }
    return peaks.map((p) => Math.min(1, p / maxGlobal));
  }
}

export const mediaWorkerBridge = new MediaWorkerBridge();
