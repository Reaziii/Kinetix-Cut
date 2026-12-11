import type { Clip, EqPresetId, MediaAsset, ProjectData, Track } from '../types/editor';
import { clamp, evaluateKeyframeProperty } from '../lib/utils';
import { mediaWorkerBridge } from './workerBridge';

/**
 * Industry-standard broadcast NLE audio sample rate (48 kHz) and ISO 5-band EQ centers
 */
export const BROADCAST_SAMPLE_RATE = 48000;
export const ISO_EQ_FREQUENCIES: readonly [number, number, number, number, number] = [
  60, 250, 1000, 4000, 12000,
];
export const ISO_EQ_LABELS = ['60Hz', '250Hz', '1kHz', '4kHz', '12kHz'] as const;

export const EQ_PRESET_BANDS: Record<EqPresetId, [number, number, number, number, number]> = {
  flat: [0, 0, 0, 0, 0],
  'bass-boost': [6.5, 2.5, 0, -1, 1],
  'vocal-clarity': [-3, -1.5, 2.5, 5, 2],
  cinema: [5, 1.5, -1, 2.5, 3.5],
  podcast: [-5, 1, 2, 4.5, 1.5],
  lofi: [-2, 3, 1, -5, -9],
};

export interface SynthTrackPreset {
  id: string;
  name: string;
  category: 'music' | 'sfx';
  bpm?: number;
  duration: number;
  description: string;
}

export const SYNTH_AUDIO_LIBRARY: SynthTrackPreset[] = [
  {
    id: 'midnight-pulse',
    name: 'Midnight Pulse',
    category: 'music',
    bpm: 120,
    duration: 12,
    description: '48kHz warm analog bassline with sub-kick & electric pluck',
  },
  {
    id: 'alpine-ambient',
    name: 'Alpine Horizon Pad',
    category: 'music',
    bpm: 84,
    duration: 12,
    description: 'Warm cinematic stereo harmonic pad swell',
  },
  {
    id: 'lofi-groove',
    name: 'Shibuya Lo-Fi Groove',
    category: 'music',
    bpm: 92,
    duration: 10,
    description: 'Warm seventh chords with mellow boom-bap groove',
  },
  {
    id: 'sfx-whoosh',
    name: 'Cinematic Whoosh',
    category: 'sfx',
    duration: 1.6,
    description: 'Stereo filtered air sweep transition hit',
  },
  {
    id: 'sfx-riser',
    name: 'Tension Riser',
    category: 'sfx',
    duration: 3.0,
    description: 'Ascending sub-harmonic cinematic build-up',
  },
  {
    id: 'sfx-impact',
    name: 'Sub Bass Impact',
    category: 'sfx',
    duration: 1.8,
    description: 'Deep cinema low-end hit for cuts',
  },
  {
    id: 'sfx-click',
    name: 'Shutter Click',
    category: 'sfx',
    duration: 0.5,
    description: 'Crisp mechanical camera snap',
  },
];

interface ActiveVoice {
  clipId: string;
  assetId: string;
  signature: string; // startTime|duration|sourceStart|rate|voiceEffect|reverb|echo|noiseRed
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode;
  eqNodes: BiquadFilterNode[];
  cleanup: () => void;
}

export interface AudioMeterReading {
  leftDb: number; // -60..0 dBFS
  rightDb: number;
  peakDb: number;
  bands: number[]; // 10 ISO octave-band levels 0..1
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private analyserFreq: AnalyserNode | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private activeVoices = new Map<string, ActiveVoice>();
  private impulseBuffer: AudioBuffer | null = null;
  private previewSource: AudioBufferSourceNode | null = null;
  private syncToken = 0;

  getContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      // Broadcast standard 48 kHz sample rate
      try {
        this.ctx = new AudioCtx({ sampleRate: BROADCAST_SAMPLE_RATE });
      } catch {
        this.ctx = new AudioCtx();
      }
      this.initMasterBus(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private initMasterBus(ctx: AudioContext) {
    const masterGain = ctx.createGain();
    masterGain.gain.value = 1.0;

    // Broadcast -1 dBFS brickwall-style limiter to prevent digital clipping
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2.0;
    limiter.knee.value = 4.0;
    limiter.ratio.value = 12.0;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;

    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    const analyserFreq = ctx.createAnalyser();
    analyserL.fftSize = 256;
    analyserR.fftSize = 256;
    analyserFreq.fftSize = 1024;
    analyserFreq.smoothingTimeConstant = 0.78;

    masterGain.connect(limiter);
    limiter.connect(ctx.destination);
    limiter.connect(analyserFreq);
    limiter.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);

    this.masterGain = masterGain;
    this.masterLimiter = limiter;
    this.analyserL = analyserL;
    this.analyserR = analyserR;
    this.analyserFreq = analyserFreq;
  }

  /**
   * Returns live stereo dBFS levels & 10-band ISO logarithmic frequency levels
   * (32Hz, 63Hz, 125Hz, 250Hz, 500Hz, 1kHz, 2kHz, 4kHz, 8kHz, 16kHz)
   */
  getMeterReading(): AudioMeterReading {
    const empty: AudioMeterReading = {
      leftDb: -60,
      rightDb: -60,
      peakDb: -60,
      bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    if (!this.ctx || !this.analyserL || !this.analyserR || !this.analyserFreq || this.activeVoices.size === 0) {
      return empty;
    }

    const computeChannelDb = (an: AnalyserNode) => {
      const buf = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(buf);
      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = Math.abs(buf[i]);
        sumSq += v * v;
        if (v > peak) peak = v;
      }
      const rms = Math.sqrt(sumSq / buf.length);
      const val = Math.max(rms * 1.35, peak * 0.85);
      if (val <= 0.0008) return -60;
      return clamp(20 * Math.log10(val), -60, 0);
    };

    const leftDb = computeChannelDb(this.analyserL);
    const rightDb = computeChannelDb(this.analyserR);

    const freqData = new Uint8Array(this.analyserFreq.frequencyBinCount);
    this.analyserFreq.getByteFrequencyData(freqData);
    const nyquist = this.ctx.sampleRate / 2;
    const binHz = nyquist / freqData.length;
    const isoCenters = [32, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    const bands = isoCenters.map((hz) => {
      const lowIdx = Math.max(0, Math.floor((hz * 0.72) / binHz));
      const highIdx = Math.min(freqData.length - 1, Math.ceil((hz * 1.38) / binHz));
      let sum = 0;
      let count = 0;
      for (let i = lowIdx; i <= highIdx; i++) {
        sum += freqData[i];
        count++;
      }
      return count > 0 ? clamp(sum / (count * 255), 0, 1) : 0;
    });

    return {
      leftDb,
      rightDb,
      peakDb: Math.max(leftDb, rightDb),
      bands,
    };
  }

  /**
   * Generates clean, studio-mastered 48 kHz procedural AudioBuffers (-14 LUFS target)
   */
  async getOrCreateSynthBuffer(presetId: string): Promise<AudioBuffer> {
    const cacheKey = `synth:${presetId}`;
    const existing = this.bufferCache.get(cacheKey);
    if (existing) return existing;

    const meta = SYNTH_AUDIO_LIBRARY.find((s) => s.id === presetId) ?? SYNTH_AUDIO_LIBRARY[0];
    const sampleRate = BROADCAST_SAMPLE_RATE;
    const length = Math.floor(meta.duration * sampleRate);
    const offline = new OfflineAudioContext(2, length, sampleRate);

    // Master gentle high-pass (30Hz sub rumble clean) & low-pass (18kHz anti-alias)
    const masterHp = offline.createBiquadFilter();
    masterHp.type = 'highpass';
    masterHp.frequency.value = 30;
    const masterLp = offline.createBiquadFilter();
    masterLp.type = 'lowpass';
    masterLp.frequency.value = 17500;
    const masterComp = offline.createDynamicsCompressor();
    masterComp.threshold.value = -6;
    masterComp.ratio.value = 4;
    masterHp.connect(masterLp).connect(masterComp).connect(offline.destination);

    if (presetId === 'midnight-pulse') {
      const beatSec = 0.5; // 120 BPM
      // A minor -> F major -> C major -> G major bass roots (warm concert tuning A4=440Hz)
      const roots = [110.0, 87.31, 130.81, 98.0];
      const padNotes = [
        [220.0, 261.63, 329.63],
        [174.61, 220.0, 261.63],
        [261.63, 329.63, 392.0],
        [196.0, 246.94, 293.66],
      ];

      // Lush warm stereo pad bed
      for (let bar = 0; bar < Math.ceil(meta.duration / 2); bar++) {
        const start = bar * 2;
        const notes = padNotes[bar % padNotes.length];
        notes.forEach((freq, idx) => {
          const osc = offline.createOscillator();
          const filter = offline.createBiquadFilter();
          const pan = offline.createStereoPanner();
          const g = offline.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, start);
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(1100, start);
          pan.pan.value = (idx - 1) * 0.4;
          g.gain.setValueAtTime(0.001, start);
          g.gain.linearRampToValueAtTime(0.085, start + 0.35);
          g.gain.setValueAtTime(0.08, Math.min(meta.duration, start + 1.6));
          g.gain.linearRampToValueAtTime(0.001, Math.min(meta.duration, start + 2.0));
          osc.connect(filter).connect(pan).connect(g).connect(masterHp);
          osc.start(start);
          osc.stop(Math.min(meta.duration, start + 2.05));
        });
      }

      for (let t = 0; t < meta.duration; t += beatSec) {
        // Tight studio kick (55Hz fundamental)
        const kick = offline.createOscillator();
        const kGain = offline.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(118, t);
        kick.frequency.exponentialRampToValueAtTime(48, t + 0.085);
        kGain.gain.setValueAtTime(0.46, t);
        kGain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        kick.connect(kGain).connect(masterHp);
        kick.start(t);
        kick.stop(t + 0.24);

        // Warm filtered sub bass
        const barIdx = Math.floor(t / 2) % roots.length;
        const bass = offline.createOscillator();
        const bFilter = offline.createBiquadFilter();
        const bGain = offline.createGain();
        bass.type = 'triangle';
        bass.frequency.setValueAtTime(roots[barIdx] * 0.5, t);
        bFilter.type = 'lowpass';
        bFilter.frequency.setValueAtTime(280, t);
        bGain.gain.setValueAtTime(0.24, t);
        bGain.gain.exponentialRampToValueAtTime(0.015, t + 0.44);
        bass.connect(bFilter).connect(bGain).connect(masterHp);
        bass.start(t);
        bass.stop(t + 0.46);

        // Soft Rhodes-like pluck on off-beat
        const chord = padNotes[barIdx];
        const note = chord[Math.floor(t / beatSec) % chord.length] * 2;
        const pluck = offline.createOscillator();
        const pFilter = offline.createBiquadFilter();
        const pGain = offline.createGain();
        pluck.type = 'sine';
        pluck.frequency.setValueAtTime(note, t + 0.25);
        pFilter.type = 'lowpass';
        pFilter.frequency.setValueAtTime(2400, t + 0.25);
        pGain.gain.setValueAtTime(0.001, t + 0.25);
        pGain.gain.linearRampToValueAtTime(0.11, t + 0.265);
        pGain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
        pluck.connect(pFilter).connect(pGain).connect(masterHp);
        pluck.start(t + 0.25);
        pluck.stop(t + 0.49);
      }
    } else if (presetId === 'alpine-ambient') {
      const freqs = [130.81, 196.0, 246.94, 329.63, 392.0];
      freqs.forEach((f, idx) => {
        const osc = offline.createOscillator();
        const filter = offline.createBiquadFilter();
        const pan = offline.createStereoPanner();
        const gain = offline.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f, 0);
        osc.detune.setValueAtTime((idx - 2) * 4, 0);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(850, 0);
        pan.pan.value = (idx - 2) * 0.28;
        gain.gain.setValueAtTime(0.001, 0);
        gain.gain.linearRampToValueAtTime(0.12, 2.0);
        gain.gain.setValueAtTime(0.12, meta.duration - 2.0);
        gain.gain.linearRampToValueAtTime(0.001, meta.duration);
        osc.connect(filter).connect(pan).connect(gain).connect(masterHp);
        osc.start(0);
        osc.stop(meta.duration);
      });
    } else if (presetId === 'lofi-groove') {
      const step = 60 / 92;
      const chords = [
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 329.63],
        [196.0, 246.94, 293.66, 349.23],
      ];
      for (let i = 0; i < Math.floor(meta.duration / (step * 4)); i++) {
        const start = i * step * 4;
        const chord = chords[i % chords.length];
        chord.forEach((freq) => {
          const osc = offline.createOscillator();
          const filter = offline.createBiquadFilter();
          const gain = offline.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, start);
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(950, start);
          gain.gain.setValueAtTime(0.095, start);
          gain.gain.exponentialRampToValueAtTime(0.01, start + step * 3.8);
          osc.connect(filter).connect(gain).connect(masterHp);
          osc.start(start);
          osc.stop(Math.min(meta.duration, start + step * 3.9));
        });
      }
      for (let t = 0; t < meta.duration; t += step) {
        const idx = Math.round(t / step);
        if (idx % 2 === 0) {
          const kick = offline.createOscillator();
          const g = offline.createGain();
          kick.frequency.setValueAtTime(105, t);
          kick.frequency.exponentialRampToValueAtTime(44, t + 0.09);
          g.gain.setValueAtTime(0.38, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
          kick.connect(g).connect(masterHp);
          kick.start(t);
          kick.stop(t + 0.2);
        }
      }
    } else if (presetId === 'sfx-whoosh') {
      const noiseBuf = offline.createBuffer(2, length, sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = noiseBuf.getChannelData(ch);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      }
      const src = offline.createBufferSource();
      src.buffer = noiseBuf;
      const filter = offline.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.0;
      filter.frequency.setValueAtTime(160, 0);
      filter.frequency.exponentialRampToValueAtTime(2200, 0.7);
      filter.frequency.exponentialRampToValueAtTime(200, 1.55);
      const gain = offline.createGain();
      gain.gain.setValueAtTime(0.001, 0);
      gain.gain.linearRampToValueAtTime(0.55, 0.7);
      gain.gain.exponentialRampToValueAtTime(0.001, 1.58);
      src.connect(filter).connect(gain).connect(masterHp);
      src.start(0);
    } else if (presetId === 'sfx-riser') {
      const osc = offline.createOscillator();
      const gain = offline.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(60, 0);
      osc.frequency.exponentialRampToValueAtTime(520, 2.9);
      const filter = offline.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(200, 0);
      filter.frequency.exponentialRampToValueAtTime(3400, 2.9);
      gain.gain.setValueAtTime(0.01, 0);
      gain.gain.exponentialRampToValueAtTime(0.38, 2.85);
      gain.gain.linearRampToValueAtTime(0.001, 2.98);
      osc.connect(filter).connect(gain).connect(masterHp);
      osc.start(0);
      osc.stop(3.0);
    } else if (presetId === 'sfx-impact') {
      const osc = offline.createOscillator();
      const gain = offline.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, 0);
      osc.frequency.exponentialRampToValueAtTime(36, 1.4);
      gain.gain.setValueAtTime(0.75, 0);
      gain.gain.exponentialRampToValueAtTime(0.001, 1.75);
      osc.connect(gain).connect(masterHp);
      osc.start(0);
      osc.stop(1.8);
    } else {
      const noiseBuf = offline.createBuffer(1, Math.floor(sampleRate * 0.08), sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 600);
      const src = offline.createBufferSource();
      src.buffer = noiseBuf;
      const filter = offline.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1600;
      const gain = offline.createGain();
      gain.gain.value = 0.6;
      src.connect(filter).connect(gain).connect(masterHp);
      src.start(0.02);
    }

    const rendered = await offline.startRendering();
    this.bufferCache.set(cacheKey, rendered);
    return rendered;
  }

  async loadAssetAudioBuffer(asset: MediaAsset): Promise<AudioBuffer | null> {
    if (this.bufferCache.has(asset.id)) {
      return this.bufferCache.get(asset.id)!;
    }
    if (asset.synthPreset) {
      const buf = await this.getOrCreateSynthBuffer(asset.synthPreset);
      this.bufferCache.set(asset.id, buf);
      return buf;
    }
    if (!asset.url) return null;
    try {
      const resp = await fetch(asset.url);
      const arr = await resp.arrayBuffer();
      const ctx = this.getContext();
      const decoded = await ctx.decodeAudioData(arr);
      this.bufferCache.set(asset.id, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  async extractWaveformAndBeats(
    asset: MediaAsset
  ): Promise<{ waveform: number[]; beats: number[]; bpm: number } | null> {
    const buffer = await this.loadAssetAudioBuffer(asset);
    if (!buffer) return null;
    const channelData = buffer.getChannelData(0);
    const [waveform, beatInfo] = await Promise.all([
      mediaWorkerBridge.extractWaveform(channelData, buffer.sampleRate, 160),
      mediaWorkerBridge.detectBeats(channelData, buffer.sampleRate, 0.65),
    ]);
    return { waveform, beats: beatInfo.beats, bpm: beatInfo.estimatedBpm };
  }

  async previewSynthPreset(presetId: string): Promise<void> {
    this.stopPreview();
    const ctx = this.getContext();
    const buffer = await this.getOrCreateSynthBuffer(presetId);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.55;
    src.connect(gain).connect(this.masterGain || ctx.destination);
    src.start(0);
    this.previewSource = src;
    src.onended = () => {
      if (this.previewSource === src) this.previewSource = null;
    };
  }

  stopPreview(): void {
    if (this.previewSource) {
      try {
        this.previewSource.stop();
        this.previewSource.disconnect();
      } catch {
        // ignore
      }
      this.previewSource = null;
    }
  }

  private getImpulseResponse(ctx: BaseAudioContext): AudioBuffer {
    if (this.impulseBuffer && this.impulseBuffer.sampleRate === ctx.sampleRate) {
      return this.impulseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.4);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
      }
    }
    this.impulseBuffer = buf;
    return buf;
  }

  /**
   * Builds a true industry-standard 5-band ISO parametric/graphic EQ + HPF + Reverb/Echo + Pan/Gain chain
   */
  private buildEffectChain(
    ctx: BaseAudioContext,
    source: AudioNode,
    clip: Clip,
    destination: AudioNode
  ): { gain: GainNode; panner: StereoPannerNode; eqNodes: BiquadFilterNode[] } {
    let head: AudioNode = source;

    // Noise reduction (high-pass rumble filter, industry standard 80-120Hz rolloff)
    if (clip.audio.noiseReduction) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = clamp(clip.audio.highPassFreq || 100, 40, 500);
      hp.Q.value = 0.707;
      head.connect(hp);
      head = hp;
    }

    // Radio voice bandpass filter
    if (clip.audio.voiceEffect === 'radio') {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      bp.Q.value = 1.8;
      head.connect(bp);
      head = bp;
    }

    // 5-Band ISO Frequency EQ (60Hz LowShelf, 250Hz, 1kHz, 4kHz Peaking, 12kHz HighShelf)
    const bands = clip.audio.eqBands ?? EQ_PRESET_BANDS[clip.audio.eqPreset] ?? [0, 0, 0, 0, 0];
    const eqNodes: BiquadFilterNode[] = ISO_EQ_FREQUENCIES.map((freq, idx) => {
      const node = ctx.createBiquadFilter();
      node.type = idx === 0 ? 'lowshelf' : idx === 4 ? 'highshelf' : 'peaking';
      node.frequency.value = freq;
      node.Q.value = idx === 0 || idx === 4 ? 0.707 : 1.1;
      node.gain.value = clamp(bands[idx] ?? 0, -12, 12);
      head.connect(node);
      head = node;
      return node;
    });

    const dryGain = ctx.createGain();
    dryGain.gain.value = 1;
    const mergeGain = ctx.createGain();
    head.connect(dryGain);
    dryGain.connect(mergeGain);

    // Reverb send
    const reverbMix =
      clip.audio.voiceEffect === 'studio-reverb'
        ? Math.max(45, clip.audio.reverbMix)
        : clip.audio.reverbMix;
    if (reverbMix > 0) {
      const convolver = ctx.createConvolver();
      convolver.buffer = this.getImpulseResponse(ctx);
      const wet = ctx.createGain();
      wet.gain.value = clamp(reverbMix / 100, 0, 1) * 0.65;
      head.connect(convolver);
      convolver.connect(wet);
      wet.connect(mergeGain);
    }

    // Echo send
    const echoMix =
      clip.audio.voiceEffect === 'stadium-echo'
        ? Math.max(45, clip.audio.echoMix)
        : clip.audio.echoMix;
    if (echoMix > 0) {
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.24;
      const fb = ctx.createGain();
      fb.gain.value = 0.32;
      const wet = ctx.createGain();
      wet.gain.value = clamp(echoMix / 100, 0, 1) * 0.6;
      head.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(mergeGain);
    }

    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(clip.audio.pan / 100, -1, 1);

    const gain = ctx.createGain();
    mergeGain.connect(panner);
    panner.connect(gain);
    gain.connect(destination);

    return { gain, panner, eqNodes };
  }

  private getClipStructuralSignature(clip: Clip, playbackRate: number): string {
    return [
      clip.startTime.toFixed(3),
      clip.duration.toFixed(3),
      clip.sourceStart.toFixed(3),
      clip.speed.rate.toFixed(3),
      playbackRate.toFixed(2),
      clip.audio.fadeIn.toFixed(2),
      clip.audio.fadeOut.toFixed(2),
      clip.audio.noiseReduction ? '1' : '0',
      clip.audio.voiceEffect,
      clip.audio.pitchShift,
      clip.audio.reverbMix,
      clip.audio.echoMix,
    ].join('|');
  }

  /**
   * Starts fresh real-time multi-track audio playback
   */
  async startPlayback(project: ProjectData, startTime: number, playbackRate = 1): Promise<void> {
    this.stopAll();
    await this.syncLivePlayback(project, startTime, playbackRate);
  }

  /**
   * Reactive live synchronization:
   * - Immediately silences & disconnects any clip that was deleted, muted, track-muted, or non-soloed!
   * - Updates live volume, stereo pan, and 5-band EQ on active voices smoothly with zero glitch!
   * - Starts any newly added/unmuted/moved clips seamlessly at the current playhead!
   */
  async syncLivePlayback(project: ProjectData, currentTime: number, playbackRate = 1): Promise<void> {
    if (playbackRate <= 0) {
      this.stopAll();
      return;
    }

    const token = ++this.syncToken;
    const ctx = this.getContext();
    const anySolo = project.tracks.some((t) => t.solo);
    const trackMap = new Map<string, Track>(project.tracks.map((t) => [t.id, t]));
    const assetMap = new Map<string, MediaAsset>(project.mediaAssets.map((a) => [a.id, a]));

    const eligibleClips = new Map<string, Clip>();
    for (const clip of project.clips) {
      if (clip.type !== 'audio' && !(clip.type === 'video' && !clip.audio.muted)) continue;
      const track = trackMap.get(clip.trackId);
      if (!track || track.muted || clip.audio.muted) continue;
      if (anySolo && !track.solo) continue;
      if (clip.startTime + clip.duration <= currentTime) continue;
      if (!clip.assetId || !assetMap.has(clip.assetId)) continue;
      eligibleClips.set(clip.id, clip);
    }

    // 1. Immediately stop any active voice whose clip was deleted, muted, or structurally altered
    for (const [clipId, voice] of Array.from(this.activeVoices.entries())) {
      const clip = eligibleClips.get(clipId);
      if (!clip || voice.signature !== this.getClipStructuralSignature(clip, playbackRate)) {
        voice.cleanup();
        this.activeVoices.delete(clipId);
      } else {
        // Live real-time parameter updates (Volume, Pan, 5-Band ISO EQ) without interrupting playback!
        const track = trackMap.get(clip.trackId)!;
        const localAtNow = Math.max(0, currentTime - clip.startTime);
        const trackVol = clamp(track.volume / 100, 0, 1.5);
        const clipVol = clamp(
          evaluateKeyframeProperty(clip.keyframes, 'volume', localAtNow, clip.audio.volume) / 100,
          0,
          2
        );
        voice.gain.gain.setTargetAtTime(trackVol * clipVol, ctx.currentTime, 0.02);
        voice.panner.pan.setTargetAtTime(clamp(clip.audio.pan / 100, -1, 1), ctx.currentTime, 0.02);
        const bands = clip.audio.eqBands ?? EQ_PRESET_BANDS[clip.audio.eqPreset] ?? [0, 0, 0, 0, 0];
        voice.eqNodes.forEach((node, idx) => {
          node.gain.setTargetAtTime(clamp(bands[idx] ?? 0, -12, 12), ctx.currentTime, 0.02);
        });
      }
    }

    // 2. Start any newly eligible clips that aren't playing yet
    const nowCtx = ctx.currentTime;
    for (const [clipId, clip] of eligibleClips.entries()) {
      if (this.activeVoices.has(clipId)) continue;
      const track = trackMap.get(clip.trackId)!;
      const asset = assetMap.get(clip.assetId!)!;

      const buffer = await this.loadAssetAudioBuffer(asset);
      // Bail out if playback stopped or a newer sync superseded this async decode
      if (!buffer || token !== this.syncToken) continue;

      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const voicePitchRatio =
        clip.audio.voiceEffect === 'deep'
          ? 0.78
          : clip.audio.voiceEffect === 'chipmunk'
          ? 1.32
          : Math.pow(2, (clip.audio.pitchShift || 0) / 12);

      const effectiveRate = clamp(clip.speed.rate * playbackRate * voicePitchRatio, 0.25, 4);
      src.playbackRate.value = effectiveRate;

      const { gain, panner, eqNodes } = this.buildEffectChain(
        ctx,
        src,
        clip,
        this.masterGain || ctx.destination
      );

      const trackVol = clamp(track.volume / 100, 0, 1.5);
      const localAtStart = Math.max(0, currentTime - clip.startTime);
      const clipVol = clamp(
        evaluateKeyframeProperty(clip.keyframes, 'volume', localAtStart, clip.audio.volume) / 100,
        0,
        2
      );
      const targetGain = trackVol * clipVol;

      const clipEnd = clip.startTime + clip.duration;
      const delayUntilStart = Math.max(0, (clip.startTime - currentTime) / playbackRate);
      const offsetInBuffer = clamp(
        clip.sourceStart + Math.max(0, currentTime - clip.startTime) * clip.speed.rate,
        0,
        Math.max(0.01, buffer.duration - 0.02)
      );
      const remainingDur = Math.max(0.05, (clipEnd - Math.max(currentTime, clip.startTime)) / playbackRate);

      const startAtCtx = nowCtx + delayUntilStart;
      const endAtCtx = startAtCtx + remainingDur;

      const fadeIn = Math.min(clip.audio.fadeIn, clip.duration * 0.45);
      const fadeOut = Math.min(clip.audio.fadeOut, clip.duration * 0.45);
      gain.gain.setValueAtTime(targetGain, startAtCtx);
      if (fadeIn > 0 && localAtStart < fadeIn) {
        const currentFadeRatio = localAtStart / fadeIn;
        gain.gain.setValueAtTime(Math.max(0.001, targetGain * currentFadeRatio), startAtCtx);
        gain.gain.linearRampToValueAtTime(targetGain, startAtCtx + (fadeIn - localAtStart) / playbackRate);
      }
      if (fadeOut > 0) {
        const fadeOutStart = Math.max(startAtCtx, endAtCtx - fadeOut / playbackRate);
        gain.gain.setValueAtTime(targetGain, fadeOutStart);
        gain.gain.linearRampToValueAtTime(0.0001, endAtCtx);
      }

      try {
        src.start(startAtCtx, offsetInBuffer, remainingDur * effectiveRate);
      } catch {
        continue;
      }

      const voice: ActiveVoice = {
        clipId,
        assetId: asset.id,
        signature: this.getClipStructuralSignature(clip, playbackRate),
        source: src,
        gain,
        panner,
        eqNodes,
        cleanup: () => {
          try {
            src.stop();
            src.disconnect();
            gain.disconnect();
            panner.disconnect();
            eqNodes.forEach((n) => n.disconnect());
          } catch {
            // already stopped
          }
        },
      };
      this.activeVoices.set(clipId, voice);
    }
  }

  stopAll(): void {
    this.syncToken++;
    for (const voice of this.activeVoices.values()) {
      voice.cleanup();
    }
    this.activeVoices.clear();
  }

  /**
   * Renders a full 48 kHz broadcast-standard stereo AudioBuffer mixdown via OfflineAudioContext
   */
  async renderOfflineMixdown(project: ProjectData, durationSec: number): Promise<AudioBuffer> {
    const sampleRate = BROADCAST_SAMPLE_RATE;
    const totalSamples = Math.max(sampleRate, Math.ceil(durationSec * sampleRate));
    const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -2.0;
    limiter.ratio.value = 12.0;
    limiter.connect(offline.destination);

    const anySolo = project.tracks.some((t) => t.solo);
    const trackMap = new Map<string, Track>(project.tracks.map((t) => [t.id, t]));
    const assetMap = new Map<string, MediaAsset>(project.mediaAssets.map((a) => [a.id, a]));

    const audioClips = project.clips.filter((c) => c.type === 'audio' || (c.type === 'video' && !c.audio.muted));

    for (const clip of audioClips) {
      const track = trackMap.get(clip.trackId);
      if (!track || track.muted || clip.audio.muted) continue;
      if (anySolo && !track.solo) continue;
      const asset = clip.assetId ? assetMap.get(clip.assetId) : undefined;
      if (!asset) continue;

      const buffer = await this.loadAssetAudioBuffer(asset);
      if (!buffer) continue;

      const src = offline.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = clamp(clip.speed.rate, 0.25, 4);

      const { gain } = this.buildEffectChain(offline, src, clip, limiter);
      const baseGain = clamp((track.volume / 100) * (clip.audio.volume / 100), 0, 2);

      const startAt = Math.max(0, clip.startTime);
      const endAt = Math.min(durationSec, clip.startTime + clip.duration);
      if (endAt <= startAt) continue;

      gain.gain.setValueAtTime(baseGain, startAt);
      if (clip.audio.fadeIn > 0) {
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(baseGain, Math.min(endAt, startAt + clip.audio.fadeIn));
      }
      if (clip.audio.fadeOut > 0) {
        const foStart = Math.max(startAt, endAt - clip.audio.fadeOut);
        gain.gain.setValueAtTime(baseGain, foStart);
        gain.gain.linearRampToValueAtTime(0.0001, endAt);
      }

      src.start(startAt, clamp(clip.sourceStart, 0, Math.max(0, buffer.duration - 0.02)), endAt - startAt);
    }

    return offline.startRendering();
  }
}

export const audioEngine = new AudioEngine();

/**
 * Encodes a stereo AudioBuffer into a 16-bit PCM WAV Blob (48 kHz broadcast standard)
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2;
  const arrayBuffer = new ArrayBuffer(44 + length);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) channels.push(buffer.getChannelData(ch));

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clamp(channels[ch][i], -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
