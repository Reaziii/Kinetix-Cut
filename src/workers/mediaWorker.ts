// Dedicated Web Worker for off-main-thread media DSP:
// - Audio waveform peak downsampling
// - Onset energy beat detection
// - .cube 3D LUT parsing

export type WorkerRequest =
  | {
      id: string;
      type: 'extract-waveform';
      channelData: Float32Array;
      sampleRate: number;
      buckets: number;
    }
  | {
      id: string;
      type: 'detect-beats';
      channelData: Float32Array;
      sampleRate: number;
      sensitivity: number;
    }
  | {
      id: string;
      type: 'parse-lut';
      text: string;
    };

export type WorkerResponse =
  | { id: string; type: 'extract-waveform'; peaks: number[] }
  | { id: string; type: 'detect-beats'; beats: number[]; estimatedBpm: number }
  | { id: string; type: 'parse-lut'; size: number; data: number[]; title: string }
  | { id: string; type: 'error'; error: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.type === 'extract-waveform') {
      const { channelData, buckets } = msg;
      const blockSize = Math.max(1, Math.floor(channelData.length / Math.max(1, buckets)));
      const peaks: number[] = new Array(buckets);
      let globalMax = 0.001;

      for (let i = 0; i < buckets; i++) {
        const start = i * blockSize;
        const end = Math.min(channelData.length, start + blockSize);
        let maxAmp = 0;
        const step = Math.max(1, Math.floor((end - start) / 64));
        for (let j = start; j < end; j += step) {
          const val = Math.abs(channelData[j]);
          if (val > maxAmp) maxAmp = val;
        }
        peaks[i] = maxAmp;
        if (maxAmp > globalMax) globalMax = maxAmp;
      }

      for (let i = 0; i < peaks.length; i++) {
        peaks[i] = Math.min(1, peaks[i] / globalMax);
      }

      const res: WorkerResponse = { id: msg.id, type: 'extract-waveform', peaks };
      self.postMessage(res);
      return;
    }

    if (msg.type === 'detect-beats') {
      const { channelData, sampleRate, sensitivity } = msg;
      const windowSize = Math.floor(sampleRate * 0.04); // 40ms energy windows
      const hopSize = Math.floor(windowSize / 2);
      const energies: number[] = [];

      for (let i = 0; i + windowSize < channelData.length; i += hopSize) {
        let sum = 0;
        for (let j = 0; j < windowSize; j += 4) {
          const s = channelData[i + j];
          sum += s * s;
        }
        energies.push(sum / (windowSize / 4));
      }

      const beats: number[] = [];
      const localWindow = 20;
      const thresholdMult = 1.65 - sensitivity * 0.5;
      let lastBeatTime = -1;

      for (let i = localWindow; i < energies.length - 1; i++) {
        let avg = 0;
        for (let k = i - localWindow; k < i; k++) avg += energies[k];
        avg /= localWindow;

        if (
          energies[i] > avg * thresholdMult &&
          energies[i] > energies[i - 1] &&
          energies[i] >= energies[i + 1] &&
          energies[i] > 0.002
        ) {
          const timeSec = (i * hopSize) / sampleRate;
          if (timeSec - lastBeatTime >= 0.28) {
            beats.push(Number(timeSec.toFixed(3)));
            lastBeatTime = timeSec;
          }
        }
      }

      let estimatedBpm = 120;
      if (beats.length >= 3) {
        const intervals: number[] = [];
        for (let i = 1; i < beats.length; i++) {
          const dt = beats[i] - beats[i - 1];
          if (dt > 0.28 && dt < 1.2) intervals.push(dt);
        }
        if (intervals.length > 0) {
          intervals.sort((a, b) => a - b);
          const median = intervals[Math.floor(intervals.length / 2)];
          estimatedBpm = Math.round(60 / median);
        }
      }

      const res: WorkerResponse = { id: msg.id, type: 'detect-beats', beats, estimatedBpm };
      self.postMessage(res);
      return;
    }

    if (msg.type === 'parse-lut') {
      const lines = msg.text.split(/\r?\n/);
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
      const res: WorkerResponse = { id: msg.id, type: 'parse-lut', size, data, title };
      self.postMessage(res);
    }
  } catch (err) {
    const res: WorkerResponse = {
      id: msg.id,
      type: 'error',
      error: err instanceof Error ? err.message : 'Worker processing failed',
    };
    self.postMessage(res);
  }
};
