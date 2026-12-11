export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5';

export type TrackType = 'video' | 'audio' | 'text' | 'sticker' | 'effect' | 'adjustment';

export type ClipType =
  | 'video'
  | 'image'
  | 'audio'
  | 'text'
  | 'caption'
  | 'sticker'
  | 'effect'
  | 'adjustment'
  | 'compound';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten';

export type MaskType = 'none' | 'linear' | 'mirror' | 'circle' | 'rectangle' | 'star';

export type EasingType = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'cubic-bezier';

export type KeyframeProperty =
  | 'x'
  | 'y'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'opacity'
  | 'volume'
  | 'filterIntensity';

export type SpeedPreset = 'none' | 'montage' | 'hero' | 'bullet' | 'jump-cut' | 'custom';

export type FilterPresetId =
  | 'none'
  | 'teal-orange'
  | 'kodak-2383'
  | 'noir-bw'
  | 'warm-dusk'
  | 'alpine-crisp'
  | 'cyber-neon'
  | 'bleach-bypass'
  | 'vintage-70s'
  | 'custom-lut';

export type VideoEffectId =
  | 'none'
  // Trending / Viral (9)
  | 'halo-blur'
  | 'diamond-zoom'
  | 'shake'
  | 'flash-warning'
  | 'play-pendulum'
  | 'rebound-swing'
  | 'mini-zoom'
  | 'astral-glow'
  | 'shockwave'
  // Glitch & Cyber (9)
  | 'glitch'
  | 'rgb-split'
  | 'chromatic-aberration'
  | 'bad-tv'
  | 'datamosh-tear'
  | 'scanline-cyber'
  | 'glitch-flash'
  | 'electric-edge'
  | 'matrix-rain'
  // Retro & Film (9)
  | 'retro-vhs'
  | 'film-burn'
  | 'vintage-dv'
  | 'super-8'
  | 'cctv-cam'
  | 'polaroid-fade'
  | 'halftone-comic'
  | 'old-cinema'
  | 'thermal-vision'
  // Lens & Blur (8)
  | 'blur'
  | 'motion-blur'
  | 'radial-zoom-blur'
  | 'fisheye'
  | 'tilt-shift'
  | 'bokeh-dream'
  | 'vignette-tunnel'
  | 'anamorphic-flare'
  // Distortion & Mirror (8)
  | 'prism'
  | 'mirror-h'
  | 'mirror-quad'
  | 'split-9'
  | 'water-ripple'
  | 'swirl-vortex'
  | 'pixelate-mosaic'
  | 'bulge-pop'
  // Party & Light (7)
  | 'disco-strobe'
  | 'rainbow-prism'
  | 'sparkle-stars'
  | 'light-leak-pink'
  | 'heart-vignette'
  | 'golden-hour-flare'
  | 'laser-sweep'
  // Comic & Stylize (6)
  | 'sketch-ink'
  | 'posterize-pop'
  | 'negative-invert'
  | 'duotone-cyber'
  | 'duotone-sunset'
  | 'emboss-relief';

export type TransitionId =
  | 'none'
  | 'cross-dissolve'
  | 'dip-to-black'
  | 'slide-left'
  | 'slide-right'
  | 'zoom-in'
  | 'glitch'
  | 'wipe-right';

export type TextAnimationId =
  | 'none'
  | 'fade'
  | 'typewriter'
  | 'pop'
  | 'bounce'
  | 'slide-up'
  | 'slide-left'
  | 'glitch-in';

export type EqPresetId = 'flat' | 'bass-boost' | 'vocal-clarity' | 'cinema' | 'podcast' | 'lofi';

export type VoiceEffectId = 'none' | 'deep' | 'chipmunk' | 'studio-reverb' | 'stadium-echo' | 'radio';

export interface Keyframe {
  id: string;
  time: number; // local time inside clip in seconds
  property: KeyframeProperty;
  value: number;
  easing: EasingType;
  bezier?: [number, number, number, number];
}

export interface TransformState {
  x: number; // percentage offset (-100 to 100, 0 = center)
  y: number;
  scaleX: number; // 1 = 100%
  scaleY: number;
  scaleLinked: boolean;
  rotation: number; // degrees
  opacity: number; // 0 to 100
  blendMode: BlendMode;
  flipH: boolean;
  flipV: boolean;
}

export interface CropState {
  top: number; // 0 to 0.49
  right: number;
  bottom: number;
  left: number;
  aspectLock: 'free' | '16:9' | '9:16' | '1:1' | '4:5';
}

export interface MaskState {
  type: MaskType;
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  width: number; // 0..1
  height: number; // 0..1
  rotation: number; // degrees
  feather: number; // 0..100
  invert: boolean;
}

export interface ChromaKeyState {
  enabled: boolean;
  color: string; // hex e.g. #00d846
  strength: number; // 0..100
  spillSuppression: number; // 0..100
  feather: number; // 0..100
  aiMatteEnabled: boolean;
}

export interface ColorAdjustments {
  exposure: number; // -100 to 100
  contrast: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  saturation: number; // -100 to 100
  vibrance: number; // -100 to 100
  temperature: number; // -100 to 100
  tint: number; // -100 to 100
  sharpen: number; // 0 to 100
  vignette: number; // 0 to 100
  grain: number; // 0 to 100
  filterPreset: FilterPresetId;
  filterIntensity: number; // 0 to 100
  lutName?: string;
  lutData?: number[]; // flattened RGB 3D LUT or color matrix
  lutSize?: number;
}

export interface SpeedCurvePoint {
  t: number; // 0..1 normalized position along clip
  speed: number; // 0.1..10
}

export interface SpeedState {
  rate: number; // 0.1 to 100
  preservePitch: boolean;
  reverse: boolean;
  freezeFrameAt: number | null; // local source time if frozen
  curvePreset: SpeedPreset;
  curvePoints: SpeedCurvePoint[];
}

export interface TextWordTiming {
  word: string;
  start: number; // local seconds
  end: number;
}

export interface TextStyleState {
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  glowEnabled: boolean;
  glowColor: string;
  glowBlur: number;
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundPadding: number;
  backgroundRadius: number;
  karaokeHighlight: boolean;
  karaokeColor: string;
  words?: TextWordTiming[];
}

export interface ClipAnimationState {
  inEffect: TextAnimationId;
  inDuration: number;
  outEffect: TextAnimationId;
  outDuration: number;
  loopEffect: 'none' | 'pulse' | 'float' | 'shake' | 'spin-slow';
}

export interface AudioState {
  volume: number; // 0 to 200 (100 = 0dB)
  muted: boolean;
  pan: number; // -100 to 100
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  noiseReduction: boolean;
  highPassFreq: number; // Hz
  eqPreset: EqPresetId;
  eqBands: [number, number, number, number, number]; // dB (-12..+12) at 60Hz, 250Hz, 1kHz, 4kHz, 12kHz
  voiceEffect: VoiceEffectId;
  pitchShift: number; // -12 to +12 semitones
  reverbMix: number; // 0 to 100
  echoMix: number; // 0 to 100
  beats?: number[]; // detected beat timestamps in seconds
}

export interface EffectConfig {
  effectId: VideoEffectId;
  intensity: number; // 0 to 100
  speed: number; // 0 to 100
}

export interface TransitionConfig {
  id: TransitionId;
  duration: number; // seconds (0.1 to 3.0)
}

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'image' | 'audio';
  mimeType: string;
  url: string; // ObjectURL or local asset path
  duration: number; // seconds
  width?: number;
  height?: number;
  sizeBytes: number;
  thumbnails?: string[]; // data URLs for filmstrip
  waveform?: number[]; // normalized peak array (0..1)
  beats?: number[]; // beat timestamps
  storedInOpfs?: boolean;
  isDemo?: boolean;
  synthPreset?: string; // for built-in procedural audio tracks
  createdAt: number;
}

export interface Clip {
  id: string;
  trackId: string;
  assetId?: string;
  type: ClipType;
  name: string;
  startTime: number; // timeline position in seconds
  duration: number; // visible duration on timeline in seconds
  sourceStart: number; // offset in source media in seconds
  sourceDuration: number; // total source duration in seconds
  transform: TransformState;
  crop: CropState;
  mask: MaskState;
  chromaKey: ChromaKeyState;
  color: ColorAdjustments;
  speed: SpeedState;
  text?: TextStyleState;
  stickerId?: string;
  animation: ClipAnimationState;
  audio: AudioState;
  effect: EffectConfig;
  transitionIn?: TransitionConfig;
  transitionOut?: TransitionConfig;
  keyframes: Keyframe[];
  nestedClips?: Clip[]; // for compound clips
  colorTag?: string;
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  solo: boolean;
  volume: number; // 0..100 for audio tracks
  height: number; // px
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
  isBeat?: boolean;
}

export interface ProjectData {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  backgroundColor: string;
  tracks: Track[];
  clips: Clip[];
  markers: TimelineMarker[];
  mediaAssets: MediaAsset[];
  updatedAt: number;
}

export type ExportFormat = 'mp4' | 'webm' | 'gif' | 'wav' | 'audio-webm';
export type ExportResolution = '720p' | '1080p' | '2k' | '4k';
export type ExportQuality = 'low' | 'medium' | 'high' | 'ultra';

export interface ExportConfig {
  filename: string;
  format: ExportFormat;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  bitrateMbps: number;
  includeAudio: boolean;
}

export interface ExportProgress {
  status: 'idle' | 'preparing' | 'rendering' | 'encoding' | 'completed' | 'cancelled' | 'error';
  progress: number; // 0..100
  currentFrame: number;
  totalFrames: number;
  etaSeconds: number;
  message: string;
  outputUrl?: string;
  outputSizeBytes?: number;
}

export interface LeftPanelTab {
  id: 'media' | 'audio' | 'text' | 'stickers' | 'effects' | 'transitions' | 'filters' | 'adjustments';
  label: string;
}
