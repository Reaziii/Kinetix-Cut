import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { temporal } from 'zundo';
import type {
  AspectRatio,
  AudioState,
  ChromaKeyState,
  Clip,
  ClipAnimationState,
  ClipType,
  ColorAdjustments,
  CropState,
  EasingType,
  EffectConfig,
  KeyframeProperty,
  MaskState,
  MediaAsset,
  ProjectData,
  SpeedPreset,
  SpeedState,
  TextStyleState,
  TimelineMarker,
  Track,
  TrackType,
  TransformState,
  TransitionId,
  VideoEffectId,
} from '../types/editor';
import {
  buildWordTimings,
  clamp,
  generateId,
  getDimensionsForAspectRatio,
  getSpeedPresetPoints,
  parseSubtitles,
} from '../lib/utils';

// Default state factories
export function createDefaultTransform(): TransformState {
  return {
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    scaleLinked: true,
    rotation: 0,
    opacity: 100,
    blendMode: 'normal',
    flipH: false,
    flipV: false,
  };
}

export function createDefaultCrop(): CropState {
  return { top: 0, right: 0, bottom: 0, left: 0, aspectLock: 'free' };
}

export function createDefaultMask(): MaskState {
  return {
    type: 'none',
    x: 0.5,
    y: 0.5,
    width: 0.6,
    height: 0.6,
    rotation: 0,
    feather: 8,
    invert: false,
  };
}

export function createDefaultChromaKey(): ChromaKeyState {
  return {
    enabled: false,
    color: '#00d846',
    strength: 38,
    spillSuppression: 45,
    feather: 14,
    aiMatteEnabled: false,
  };
}

export function createDefaultColor(): ColorAdjustments {
  return {
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    saturation: 0,
    vibrance: 0,
    temperature: 0,
    tint: 0,
    sharpen: 0,
    vignette: 0,
    grain: 0,
    filterPreset: 'none',
    filterIntensity: 100,
  };
}

export function createDefaultSpeed(): SpeedState {
  return {
    rate: 1,
    preservePitch: true,
    reverse: false,
    freezeFrameAt: null,
    curvePreset: 'none',
    curvePoints: getSpeedPresetPoints('none'),
  };
}

export function createDefaultAnimation(): ClipAnimationState {
  return {
    inEffect: 'none',
    inDuration: 0.45,
    outEffect: 'none',
    outDuration: 0.45,
    loopEffect: 'none',
  };
}

export function createDefaultAudio(): AudioState {
  return {
    volume: 100,
    muted: false,
    pan: 0,
    fadeIn: 0,
    fadeOut: 0,
    noiseReduction: false,
    highPassFreq: 80,
    eqPreset: 'flat',
    eqBands: [0, 0, 0, 0, 0],
    voiceEffect: 'none',
    pitchShift: 0,
    reverbMix: 0,
    echoMix: 0,
  };
}

export function createDefaultEffect(): EffectConfig {
  return { effectId: 'none', intensity: 65, speed: 50 };
}

export function createDefaultTextStyle(content = 'Headline Title'): TextStyleState {
  return {
    content,
    fontFamily: 'Plus Jakarta Sans',
    fontSize: 64,
    fontWeight: 700,
    italic: false,
    align: 'center',
    letterSpacing: 1,
    lineHeight: 1.2,
    color: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 0,
    shadowEnabled: true,
    shadowColor: 'rgba(0,0,0,0.65)',
    shadowBlur: 16,
    shadowOffsetX: 0,
    shadowOffsetY: 4,
    glowEnabled: false,
    glowColor: '#00C2D1',
    glowBlur: 18,
    backgroundEnabled: false,
    backgroundColor: '#0B0C0F',
    backgroundOpacity: 70,
    backgroundPadding: 14,
    backgroundRadius: 8,
    karaokeHighlight: false,
    karaokeColor: '#00C2D1',
    words: buildWordTimings(content, 4),
  };
}

function buildStarterProject(): ProjectData {
  const demoTokyoId = 'asset_tokyo_night';
  const demoAlpineId = 'asset_alpine_dawn';
  const demoChromaId = 'asset_studio_chroma';
  const demoAudioId = 'asset_synth_pulse';

  const mediaAssets: MediaAsset[] = [
    {
      id: demoTokyoId,
      name: 'Tokyo_Rain_Alley.jpg',
      type: 'image',
      mimeType: 'image/jpeg',
      url: '/src/assets/images/demo_tokyo_night_1796922256630.jpg',
      duration: 6,
      width: 1920,
      height: 1080,
      sizeBytes: 1_420_000,
      thumbnails: ['/src/assets/images/demo_tokyo_night_1796922256630.jpg'],
      isDemo: true,
      createdAt: Date.now() - 3000,
    },
    {
      id: demoAlpineId,
      name: 'Alpine_Sunrise_Aerial.jpg',
      type: 'image',
      mimeType: 'image/jpeg',
      url: '/src/assets/images/demo_alpine_dawn_1796922256726.jpg',
      duration: 6,
      width: 1920,
      height: 1080,
      sizeBytes: 1_280_000,
      thumbnails: ['/src/assets/images/demo_alpine_dawn_1796922256726.jpg'],
      isDemo: true,
      createdAt: Date.now() - 2000,
    },
    {
      id: demoChromaId,
      name: 'Studio_Headphones_GreenScreen.jpg',
      type: 'image',
      mimeType: 'image/jpeg',
      url: '/src/assets/images/demo_studio_chroma_1796922266750.jpg',
      duration: 4.5,
      width: 1920,
      height: 1080,
      sizeBytes: 940_000,
      thumbnails: ['/src/assets/images/demo_studio_chroma_1796922266750.jpg'],
      isDemo: true,
      createdAt: Date.now() - 1000,
    },
    {
      id: demoAudioId,
      name: 'Midnight_Pulse_120BPM.wav',
      type: 'audio',
      mimeType: 'audio/wav',
      url: '',
      duration: 12,
      sizeBytes: 2_116_800,
      waveform: Array.from({ length: 120 }, (_, i) => {
        const beat = i % 10 === 0 ? 0.92 : i % 5 === 0 ? 0.65 : 0.25 + Math.abs(Math.sin(i * 0.42)) * 0.42;
        return Number(clamp(beat, 0.12, 0.98).toFixed(2));
      }),
      beats: [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0],
      isDemo: true,
      synthPreset: 'midnight-pulse',
      createdAt: Date.now() - 500,
    },
  ];

  const tracks: Track[] = [
    { id: 'track_text_1', name: 'Titles & Captions', type: 'text', muted: false, hidden: false, locked: false, solo: false, volume: 100, height: 44 },
    { id: 'track_video_2', name: 'Overlay / Chroma', type: 'video', muted: false, hidden: false, locked: false, solo: false, volume: 100, height: 56 },
    { id: 'track_video_1', name: 'Main Video', type: 'video', muted: false, hidden: false, locked: false, solo: false, volume: 100, height: 64 },
    { id: 'track_audio_1', name: 'Soundtrack', type: 'audio', muted: false, hidden: false, locked: false, solo: false, volume: 85, height: 52 },
  ];

  const clips: Clip[] = [
    {
      id: 'clip_tokyo',
      trackId: 'track_video_1',
      assetId: demoTokyoId,
      type: 'image',
      name: 'Tokyo_Rain_Alley.jpg',
      startTime: 0,
      duration: 6,
      sourceStart: 0,
      sourceDuration: 6,
      transform: { ...createDefaultTransform(), scaleX: 1.04, scaleY: 1.04 },
      crop: createDefaultCrop(),
      mask: createDefaultMask(),
      chromaKey: createDefaultChromaKey(),
      color: { ...createDefaultColor(), contrast: 8, vignette: 18 },
      speed: createDefaultSpeed(),
      animation: createDefaultAnimation(),
      audio: createDefaultAudio(),
      effect: createDefaultEffect(),
      transitionOut: { id: 'cross-dissolve', duration: 0.8 },
      keyframes: [
        { id: 'kf_t1', time: 0, property: 'scaleX', value: 1.0, easing: 'ease-in-out' },
        { id: 'kf_t2', time: 6, property: 'scaleX', value: 1.12, easing: 'ease-in-out' },
        { id: 'kf_t3', time: 0, property: 'scaleY', value: 1.0, easing: 'ease-in-out' },
        { id: 'kf_t4', time: 6, property: 'scaleY', value: 1.12, easing: 'ease-in-out' },
      ],
    },
    {
      id: 'clip_alpine',
      trackId: 'track_video_1',
      assetId: demoAlpineId,
      type: 'image',
      name: 'Alpine_Sunrise_Aerial.jpg',
      startTime: 6,
      duration: 6,
      sourceStart: 0,
      sourceDuration: 6,
      transform: createDefaultTransform(),
      crop: createDefaultCrop(),
      mask: createDefaultMask(),
      chromaKey: createDefaultChromaKey(),
      color: { ...createDefaultColor(), vibrance: 14, temperature: 6 },
      speed: createDefaultSpeed(),
      animation: createDefaultAnimation(),
      audio: createDefaultAudio(),
      effect: createDefaultEffect(),
      transitionIn: { id: 'cross-dissolve', duration: 0.8 },
      keyframes: [
        { id: 'kf_a1', time: 0, property: 'scaleX', value: 1.1, easing: 'ease-out' },
        { id: 'kf_a2', time: 6, property: 'scaleX', value: 1.0, easing: 'ease-out' },
        { id: 'kf_a3', time: 0, property: 'scaleY', value: 1.1, easing: 'ease-out' },
        { id: 'kf_a4', time: 6, property: 'scaleY', value: 1.0, easing: 'ease-out' },
      ],
    },
    {
      id: 'clip_chroma_overlay',
      trackId: 'track_video_2',
      assetId: demoChromaId,
      type: 'image',
      name: 'Headphones (Chroma Key)',
      startTime: 6.8,
      duration: 4.4,
      sourceStart: 0,
      sourceDuration: 4.4,
      transform: { ...createDefaultTransform(), x: 24, y: 4, scaleX: 0.56, scaleY: 0.56, rotation: -6 },
      crop: createDefaultCrop(),
      mask: createDefaultMask(),
      chromaKey: {
        enabled: true,
        color: '#04d648',
        strength: 42,
        spillSuppression: 55,
        feather: 14,
        aiMatteEnabled: false,
      },
      color: createDefaultColor(),
      speed: createDefaultSpeed(),
      animation: { inEffect: 'slide-up', inDuration: 0.5, outEffect: 'fade', outDuration: 0.4, loopEffect: 'float' },
      audio: createDefaultAudio(),
      effect: createDefaultEffect(),
      keyframes: [],
    },
    {
      id: 'clip_title_1',
      trackId: 'track_text_1',
      type: 'text',
      name: 'Title: NIGHTFALL IN TOKYO',
      startTime: 0.5,
      duration: 4.5,
      sourceStart: 0,
      sourceDuration: 4.5,
      transform: { ...createDefaultTransform(), y: -4 },
      crop: createDefaultCrop(),
      mask: createDefaultMask(),
      chromaKey: createDefaultChromaKey(),
      color: createDefaultColor(),
      speed: createDefaultSpeed(),
      text: {
        ...createDefaultTextStyle('NIGHTFALL IN TOKYO'),
        fontFamily: 'Oswald',
        fontSize: 82,
        letterSpacing: 6,
        shadowEnabled: true,
        shadowBlur: 24,
        glowEnabled: true,
        glowColor: '#00C2D1',
        glowBlur: 14,
      },
      animation: { inEffect: 'slide-up', inDuration: 0.55, outEffect: 'fade', outDuration: 0.45, loopEffect: 'none' },
      audio: createDefaultAudio(),
      effect: createDefaultEffect(),
      keyframes: [],
    },
    {
      id: 'clip_caption_1',
      trackId: 'track_text_1',
      type: 'caption',
      name: 'Caption: Pure sound above the clouds',
      startTime: 6.4,
      duration: 4.8,
      sourceStart: 0,
      sourceDuration: 4.8,
      transform: { ...createDefaultTransform(), x: -16, y: 26 },
      crop: createDefaultCrop(),
      mask: createDefaultMask(),
      chromaKey: createDefaultChromaKey(),
      color: createDefaultColor(),
      speed: createDefaultSpeed(),
      text: {
        ...createDefaultTextStyle('Pure sound engineered above the clouds'),
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 38,
        fontWeight: 600,
        backgroundEnabled: true,
        backgroundColor: '#0B0C0F',
        backgroundOpacity: 72,
        backgroundPadding: 14,
        backgroundRadius: 8,
        karaokeHighlight: true,
        karaokeColor: '#00C2D1',
        words: buildWordTimings('Pure sound engineered above the clouds', 4.8),
      },
      animation: { inEffect: 'fade', inDuration: 0.3, outEffect: 'fade', outDuration: 0.3, loopEffect: 'none' },
      audio: createDefaultAudio(),
      effect: createDefaultEffect(),
      keyframes: [],
    },
    {
      id: 'clip_audio_1',
      trackId: 'track_audio_1',
      assetId: demoAudioId,
      type: 'audio',
      name: 'Midnight_Pulse_120BPM.wav',
      startTime: 0,
      duration: 12,
      sourceStart: 0,
      sourceDuration: 12,
      transform: createDefaultTransform(),
      crop: createDefaultCrop(),
      mask: createDefaultMask(),
      chromaKey: createDefaultChromaKey(),
      color: createDefaultColor(),
      speed: createDefaultSpeed(),
      animation: createDefaultAnimation(),
      audio: { ...createDefaultAudio(), volume: 80, fadeIn: 0.8, fadeOut: 1.2 },
      effect: createDefaultEffect(),
      keyframes: [],
    },
  ];

  const markers: TimelineMarker[] = [
    { id: 'mk_1', time: 0.5, label: 'Title Intro', color: '#00C2D1' },
    { id: 'mk_2', time: 6.0, label: 'Scene Cut', color: '#F59E0B' },
    { id: 'mk_3', time: 6.8, label: 'Chroma Reveal', color: '#10B981' },
  ];

  return {
    id: 'proj_kinetix_starter',
    name: 'Tokyo to Alps — Director Cut',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    backgroundColor: '#000000',
    tracks,
    clips,
    markers,
    mediaAssets,
    updatedAt: Date.now(),
  };
}

export interface EditorStoreState {
  // Undoable Project Document
  project: ProjectData;

  // Ephemeral UI & Transport state (excluded from Undo/Redo via zundo partialize)
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number; // for J/K/L shuttle (-4, -2, -1, 1, 2, 4)
  selectedClipIds: string[];
  selectedTrackId: string | null;
  clipboardClips: Clip[];
  timelineZoom: number; // pixels per second (15..240)
  snapEnabled: boolean;
  safeAreaGuides: boolean;
  viewportZoom: 'fit' | 0.5 | 1 | 1.5 | 2;
  cropMode: boolean;
  activeLeftTab: 'media' | 'audio' | 'text' | 'stickers' | 'effects' | 'transitions' | 'filters' | 'adjustments';
  activeInspectorTab: string;
  autoSaveStatus: 'saved' | 'saving' | 'unsaved';
  lastSavedAt: number;
  exportModalOpen: boolean;
  shortcutsModalOpen: boolean;
  toastMessage: string | null;

  // Transport & UI actions
  setCurrentTime: (t: number) => void;
  stepFrames: (deltaFrames: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setPlaybackRate: (rate: number) => void;
  selectClip: (id: string | null, additive?: boolean) => void;
  setSelectedClipIds: (ids: string[]) => void;
  setTimelineZoom: (pxPerSec: number) => void;
  toggleSnap: () => void;
  toggleSafeAreaGuides: () => void;
  setViewportZoom: (z: 'fit' | 0.5 | 1 | 1.5 | 2) => void;
  setCropMode: (enabled: boolean) => void;
  setActiveLeftTab: (tab: EditorStoreState['activeLeftTab']) => void;
  setActiveInspectorTab: (tab: string) => void;
  setAutoSaveStatus: (s: 'saved' | 'saving' | 'unsaved') => void;
  setExportModalOpen: (open: boolean) => void;
  setShortcutsModalOpen: (open: boolean) => void;
  showToast: (msg: string) => void;

  // Project mutations (tracked in Undo/Redo)
  setProjectName: (name: string) => void;
  setAspectRatio: (ratio: AspectRatio) => void;
  setFps: (fps: 24 | 30 | 60) => void;
  setBackgroundColor: (color: string) => void;
  loadProject: (project: ProjectData) => void;
  resetProject: () => void;

  // Media assets
  addMediaAsset: (asset: MediaAsset) => void;
  updateMediaAsset: (id: string, patch: Partial<MediaAsset>) => void;
  removeMediaAsset: (id: string) => void;

  // Track mutations
  addTrack: (type: TrackType, name?: string) => string;
  renameTrack: (trackId: string, name: string) => void;
  reorderTracks: (fromIndex: number, toIndex: number) => void;
  removeTrack: (trackId: string) => void;
  toggleTrackFlag: (trackId: string, flag: 'muted' | 'hidden' | 'locked' | 'solo') => void;
  setTrackVolume: (trackId: string, volume: number) => void;

  // Clip mutations
  addClipFromAsset: (assetId: string, trackId?: string, startTime?: number) => string | null;
  addTextClip: (presetName: string, stylePatch?: Partial<TextStyleState>, startTime?: number, isCaption?: boolean) => string;
  addStickerClip: (stickerId: string, label: string, startTime?: number) => string;
  addEffectTrackClip: (effectId: VideoEffectId, label: string, startTime?: number) => string;
  addAdjustmentLayerClip: (startTime?: number) => string;
  updateClip: (clipId: string, updater: (clip: Clip) => void) => void;
  moveClip: (clipId: string, startTime: number, targetTrackId?: string) => void;
  moveClipsBatch: (updates: Array<{ clipId: string; startTime: number; targetTrackId?: string }>) => void;
  trimClip: (clipId: string, edge: 'left' | 'right', newTime: number) => void;
  splitClipAtTime: (time?: number) => void;
  deleteSelectedClips: (ripple?: boolean) => void;
  duplicateSelectedClips: () => void;
  copySelectedClips: () => void;
  pasteClipsAtPlayhead: () => void;
  freezeFrameSelectedClip: () => void;
  reverseSelectedClip: () => void;
  extractAudioFromSelectedClip: () => void;
  createCompoundClip: () => void;
  ungroupCompoundClip: (clipId: string) => void;
  applyTransitionToSelected: (transitionId: TransitionId, edge?: 'in' | 'out', duration?: number) => void;
  applyFilterToSelected: (preset: ColorAdjustments['filterPreset'], lut?: { name: string; data: number[]; size: number }) => void;

  // Keyframes
  addOrUpdateKeyframe: (clipId: string, property: KeyframeProperty, value: number, localTime?: number, easing?: EasingType) => void;
  deleteKeyframe: (clipId: string, keyframeId: string) => void;
  updateKeyframeEasing: (clipId: string, keyframeId: string, easing: EasingType) => void;

  // Markers & Subtitles
  addMarker: (time?: number, label?: string, color?: string, isBeat?: boolean) => void;
  updateMarkerLabel: (id: string, label: string) => void;
  removeMarker: (id: string) => void;
  importSubtitlesToTimeline: (raw: string) => number;
  addBeatMarkersFromClip: (clipId: string, beats: number[]) => void;

  // Computed helpers
  getTimelineDuration: () => number;
}

const initialProject = buildStarterProject();

export const useEditorStore = create<EditorStoreState>()(
  temporal(
    immer((set, get) => ({
      project: initialProject,
      currentTime: 0,
      isPlaying: false,
      playbackRate: 1,
      selectedClipIds: ['clip_tokyo'],
      selectedTrackId: 'track_video_1',
      clipboardClips: [],
      timelineZoom: 72,
      snapEnabled: true,
      safeAreaGuides: false,
      viewportZoom: 'fit',
      cropMode: false,
      activeLeftTab: 'media',
      activeInspectorTab: 'basic',
      autoSaveStatus: 'saved',
      lastSavedAt: Date.now(),
      exportModalOpen: false,
      shortcutsModalOpen: false,
      toastMessage: null,

      setCurrentTime: (t) =>
        set((state) => {
          state.currentTime = Math.max(0, Number.isFinite(t) ? t : 0);
        }),

      stepFrames: (deltaFrames) =>
        set((state) => {
          const step = deltaFrames / state.project.fps;
          state.isPlaying = false;
          state.currentTime = Math.max(0, state.currentTime + step);
        }),

      setIsPlaying: (playing) =>
        set((state) => {
          state.isPlaying = playing;
          if (!playing) state.playbackRate = 1;
        }),

      togglePlay: () =>
        set((state) => {
          const duration = get().getTimelineDuration();
          if (!state.isPlaying && state.currentTime >= Math.max(0.1, duration - 0.05)) {
            state.currentTime = 0;
          }
          state.isPlaying = !state.isPlaying;
          state.playbackRate = 1;
        }),

      setPlaybackRate: (rate) =>
        set((state) => {
          state.playbackRate = rate;
          state.isPlaying = rate !== 0;
        }),

      selectClip: (id, additive = false) =>
        set((state) => {
          if (!id) {
            state.selectedClipIds = [];
            return;
          }
          if (additive) {
            if (state.selectedClipIds.includes(id)) {
              state.selectedClipIds = state.selectedClipIds.filter((c) => c !== id);
            } else {
              state.selectedClipIds.push(id);
            }
          } else {
            state.selectedClipIds = [id];
          }
          const found = state.project.clips.find((c) => c.id === id);
          if (found) {
            state.selectedTrackId = found.trackId;
            if (found.type === 'text' || found.type === 'caption') {
              state.activeInspectorTab = 'text';
            } else if (found.type === 'audio') {
              state.activeInspectorTab = 'audio';
            } else if (found.type === 'effect') {
              state.activeInspectorTab = 'effect';
            } else if (found.type === 'adjustment') {
              state.activeInspectorTab = 'color';
            } else if (state.activeInspectorTab === 'text' || state.activeInspectorTab === 'effect') {
              state.activeInspectorTab = 'basic';
            }
          }
        }),

      setSelectedClipIds: (ids) =>
        set((state) => {
          state.selectedClipIds = ids;
        }),

      setTimelineZoom: (pxPerSec) =>
        set((state) => {
          state.timelineZoom = clamp(pxPerSec, 18, 240);
        }),

      toggleSnap: () =>
        set((state) => {
          state.snapEnabled = !state.snapEnabled;
        }),

      toggleSafeAreaGuides: () =>
        set((state) => {
          state.safeAreaGuides = !state.safeAreaGuides;
        }),

      setViewportZoom: (z) =>
        set((state) => {
          state.viewportZoom = z;
        }),

      setCropMode: (enabled) =>
        set((state) => {
          state.cropMode = enabled;
        }),

      setActiveLeftTab: (tab) =>
        set((state) => {
          state.activeLeftTab = tab;
        }),

      setActiveInspectorTab: (tab) =>
        set((state) => {
          state.activeInspectorTab = tab;
        }),

      setAutoSaveStatus: (s) =>
        set((state) => {
          state.autoSaveStatus = s;
          if (s === 'saved') state.lastSavedAt = Date.now();
        }),

      setExportModalOpen: (open) =>
        set((state) => {
          state.exportModalOpen = open;
          if (open) state.isPlaying = false;
        }),

      setShortcutsModalOpen: (open) =>
        set((state) => {
          state.shortcutsModalOpen = open;
        }),

      showToast: (msg) => {
        set((state) => {
          state.toastMessage = msg;
        });
        setTimeout(() => {
          set((state) => {
            if (state.toastMessage === msg) state.toastMessage = null;
          });
        }, 2800);
      },

      setProjectName: (name) =>
        set((state) => {
          state.project.name = name || 'Untitled Project';
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      setAspectRatio: (ratio) =>
        set((state) => {
          const dims = getDimensionsForAspectRatio(ratio, '1080p');
          state.project.aspectRatio = ratio;
          state.project.width = dims.width;
          state.project.height = dims.height;
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      setFps: (fps) =>
        set((state) => {
          state.project.fps = fps;
          state.project.updatedAt = Date.now();
        }),

      setBackgroundColor: (color) =>
        set((state) => {
          state.project.backgroundColor = color;
          state.project.updatedAt = Date.now();
        }),

      loadProject: (project) =>
        set((state) => {
          state.project = project;
          state.currentTime = 0;
          state.isPlaying = false;
          state.selectedClipIds = project.clips[0] ? [project.clips[0].id] : [];
          state.autoSaveStatus = 'saved';
        }),

      resetProject: () =>
        set((state) => {
          state.project = buildStarterProject();
          state.currentTime = 0;
          state.isPlaying = false;
          state.selectedClipIds = ['clip_tokyo'];
          state.autoSaveStatus = 'unsaved';
        }),

      addMediaAsset: (asset) =>
        set((state) => {
          state.project.mediaAssets.unshift(asset);
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      updateMediaAsset: (id, patch) =>
        set((state) => {
          const idx = state.project.mediaAssets.findIndex((a) => a.id === id);
          if (idx !== -1) {
            Object.assign(state.project.mediaAssets[idx], patch);
          }
        }),

      removeMediaAsset: (id) =>
        set((state) => {
          const asset = state.project.mediaAssets.find((a) => a.id === id);
          if (asset && asset.url.startsWith('blob:')) {
            URL.revokeObjectURL(asset.url);
          }
          state.project.mediaAssets = state.project.mediaAssets.filter((a) => a.id !== id);
          state.project.clips = state.project.clips.filter((c) => c.assetId !== id);
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      addTrack: (type, name) => {
        const id = generateId(`track_${type}`);
        set((state) => {
          const count = state.project.tracks.filter((t) => t.type === type).length + 1;
          const labelMap: Record<TrackType, string> = {
            video: `Video ${count}`,
            audio: `Audio ${count}`,
            text: `Text ${count}`,
            sticker: `Sticker ${count}`,
            effect: `Effect ${count}`,
            adjustment: `Adjustment ${count}`,
          };
          const newTrack: Track = {
            id,
            name: name || labelMap[type],
            type,
            muted: false,
            hidden: false,
            locked: false,
            solo: false,
            volume: 100,
            height: type === 'video' ? 58 : type === 'audio' ? 52 : 44,
          };
          if (type === 'audio') {
            state.project.tracks.push(newTrack);
          } else {
            state.project.tracks.unshift(newTrack);
          }
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        });
        return id;
      },

      renameTrack: (trackId, name) =>
        set((state) => {
          const track = state.project.tracks.find((t) => t.id === trackId);
          const trimmed = name.trim();
          if (track && trimmed) {
            track.name = trimmed;
            state.project.updatedAt = Date.now();
            state.autoSaveStatus = 'unsaved';
          }
        }),

      reorderTracks: (fromIndex, toIndex) =>
        set((state) => {
          if (
            fromIndex === toIndex ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= state.project.tracks.length ||
            toIndex >= state.project.tracks.length
          ) {
            return;
          }
          const [moved] = state.project.tracks.splice(fromIndex, 1);
          state.project.tracks.splice(toIndex, 0, moved);
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      removeTrack: (trackId) =>
        set((state) => {
          if (state.project.tracks.length <= 1) return;
          state.project.tracks = state.project.tracks.filter((t) => t.id !== trackId);
          state.project.clips = state.project.clips.filter((c) => c.trackId !== trackId);
          state.selectedClipIds = state.selectedClipIds.filter((cid) =>
            state.project.clips.some((c) => c.id === cid)
          );
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      toggleTrackFlag: (trackId, flag) =>
        set((state) => {
          const track = state.project.tracks.find((t) => t.id === trackId);
          if (track) {
            track[flag] = !track[flag];
            state.project.updatedAt = Date.now();
          }
        }),

      setTrackVolume: (trackId, volume) =>
        set((state) => {
          const track = state.project.tracks.find((t) => t.id === trackId);
          if (track) {
            track.volume = clamp(volume, 0, 150);
          }
        }),

      addClipFromAsset: (assetId, trackId, startTime) => {
        const asset = get().project.mediaAssets.find((a) => a.id === assetId);
        if (!asset) return null;
        const targetType: TrackType = asset.type === 'audio' ? 'audio' : 'video';
        let resolvedTrackId = trackId;
        if (!resolvedTrackId) {
          const existing = get().project.tracks.find((t) => t.type === targetType && !t.locked);
          resolvedTrackId = existing ? existing.id : get().addTrack(targetType);
        }

        const clipId = generateId('clip');
        set((state) => {
          const trackClips = state.project.clips.filter((c) => c.trackId === resolvedTrackId);
          const defaultStart =
            startTime !== undefined
              ? startTime
              : trackClips.reduce((maxEnd, c) => Math.max(maxEnd, c.startTime + c.duration), 0);

          const clip: Clip = {
            id: clipId,
            trackId: resolvedTrackId!,
            assetId: asset.id,
            type: asset.type as ClipType,
            name: asset.name,
            startTime: Math.max(0, defaultStart),
            duration: Math.max(0.5, asset.duration || 5),
            sourceStart: 0,
            sourceDuration: Math.max(0.5, asset.duration || 5),
            transform: createDefaultTransform(),
            crop: createDefaultCrop(),
            mask: createDefaultMask(),
            chromaKey: createDefaultChromaKey(),
            color: createDefaultColor(),
            speed: createDefaultSpeed(),
            animation: createDefaultAnimation(),
            audio: createDefaultAudio(),
            effect: createDefaultEffect(),
            keyframes: [],
          };
          state.project.clips.push(clip);
          state.selectedClipIds = [clipId];
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        });
        return clipId;
      },

      addTextClip: (presetName, stylePatch, startTime, isCaption = false) => {
        let track = get().project.tracks.find((t) => t.type === 'text' && !t.locked);
        const trackId = track ? track.id : get().addTrack('text');
        const clipId = generateId('clip_txt');
        const at = startTime !== undefined ? startTime : get().currentTime;

        set((state) => {
          const textStyle: TextStyleState = {
            ...createDefaultTextStyle(stylePatch?.content || presetName),
            ...stylePatch,
          };
          textStyle.words = buildWordTimings(textStyle.content, 4);
          const clip: Clip = {
            id: clipId,
            trackId,
            type: isCaption ? 'caption' : 'text',
            name: presetName,
            startTime: Math.max(0, at),
            duration: 4,
            sourceStart: 0,
            sourceDuration: 4,
            transform: { ...createDefaultTransform(), y: isCaption ? 30 : 0 },
            crop: createDefaultCrop(),
            mask: createDefaultMask(),
            chromaKey: createDefaultChromaKey(),
            color: createDefaultColor(),
            speed: createDefaultSpeed(),
            text: textStyle,
            animation: { inEffect: 'pop', inDuration: 0.4, outEffect: 'fade', outDuration: 0.35, loopEffect: 'none' },
            audio: createDefaultAudio(),
            effect: createDefaultEffect(),
            keyframes: [],
          };
          state.project.clips.push(clip);
          state.selectedClipIds = [clipId];
          state.activeInspectorTab = 'text';
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        });
        return clipId;
      },

      addStickerClip: (stickerId, label, startTime) => {
        let track = get().project.tracks.find((t) => (t.type === 'sticker' || t.type === 'video') && !t.locked);
        const trackId = track && track.type === 'sticker' ? track.id : get().addTrack('sticker', 'Stickers');
        const clipId = generateId('clip_stk');
        const at = startTime !== undefined ? startTime : get().currentTime;

        set((state) => {
          const clip: Clip = {
            id: clipId,
            trackId,
            type: 'sticker',
            stickerId,
            name: label,
            startTime: Math.max(0, at),
            duration: 3.5,
            sourceStart: 0,
            sourceDuration: 3.5,
            transform: { ...createDefaultTransform(), scaleX: 0.75, scaleY: 0.75 },
            crop: createDefaultCrop(),
            mask: createDefaultMask(),
            chromaKey: createDefaultChromaKey(),
            color: createDefaultColor(),
            speed: createDefaultSpeed(),
            animation: { inEffect: 'pop', inDuration: 0.35, outEffect: 'fade', outDuration: 0.3, loopEffect: 'none' },
            audio: createDefaultAudio(),
            effect: createDefaultEffect(),
            keyframes: [],
          };
          state.project.clips.push(clip);
          state.selectedClipIds = [clipId];
          state.activeInspectorTab = 'basic';
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        });
        return clipId;
      },

      addEffectTrackClip: (effectId, label, startTime) => {
        const existing = get().project.tracks.find((t) => t.type === 'effect' && !t.locked);
        const trackId = existing ? existing.id : get().addTrack('effect', 'FX Layer');
        const clipId = generateId('clip_fx');
        const at = startTime !== undefined ? startTime : get().currentTime;

        set((state) => {
          const clip: Clip = {
            id: clipId,
            trackId,
            type: 'effect',
            name: `FX: ${label}`,
            startTime: Math.max(0, at),
            duration: 3.0,
            sourceStart: 0,
            sourceDuration: 3.0,
            transform: createDefaultTransform(),
            crop: createDefaultCrop(),
            mask: createDefaultMask(),
            chromaKey: createDefaultChromaKey(),
            color: createDefaultColor(),
            speed: createDefaultSpeed(),
            animation: createDefaultAnimation(),
            audio: createDefaultAudio(),
            effect: { effectId, intensity: 70, speed: 55 },
            keyframes: [],
          };
          state.project.clips.push(clip);
          state.selectedClipIds = [clipId];
          state.activeInspectorTab = 'effect';
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        });
        return clipId;
      },

      addAdjustmentLayerClip: (startTime) => {
        const existing = get().project.tracks.find((t) => t.type === 'adjustment' && !t.locked);
        const trackId = existing ? existing.id : get().addTrack('adjustment', 'Adjustment');
        const clipId = generateId('clip_adj');
        const at = startTime !== undefined ? startTime : get().currentTime;

        set((state) => {
          const clip: Clip = {
            id: clipId,
            trackId,
            type: 'adjustment',
            name: 'Adjustment Layer',
            startTime: Math.max(0, at),
            duration: 5.0,
            sourceStart: 0,
            sourceDuration: 5.0,
            transform: createDefaultTransform(),
            crop: createDefaultCrop(),
            mask: createDefaultMask(),
            chromaKey: createDefaultChromaKey(),
            color: { ...createDefaultColor(), contrast: 12, saturation: 10 },
            speed: createDefaultSpeed(),
            animation: createDefaultAnimation(),
            audio: createDefaultAudio(),
            effect: createDefaultEffect(),
            keyframes: [],
          };
          state.project.clips.push(clip);
          state.selectedClipIds = [clipId];
          state.activeInspectorTab = 'color';
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        });
        return clipId;
      },

      updateClip: (clipId, updater) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip) return;
          const track = state.project.tracks.find((t) => t.id === clip.trackId);
          if (track?.locked) return;
          updater(clip);
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      moveClip: (clipId, startTime, targetTrackId) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip) return;
          const srcTrack = state.project.tracks.find((t) => t.id === clip.trackId);
          if (srcTrack?.locked) return;

          clip.startTime = Math.max(0, Number(startTime.toFixed(3)));
          if (targetTrackId && targetTrackId !== clip.trackId) {
            const dstTrack = state.project.tracks.find((t) => t.id === targetTrackId);
            if (dstTrack && !dstTrack.locked) {
              const compatible =
                (dstTrack.type === 'audio' && clip.type === 'audio') ||
                (dstTrack.type === 'text' && (clip.type === 'text' || clip.type === 'caption')) ||
                (dstTrack.type === 'effect' && clip.type === 'effect') ||
                (dstTrack.type === 'adjustment' && clip.type === 'adjustment') ||
                (dstTrack.type === 'sticker' && clip.type === 'sticker') ||
                (dstTrack.type === 'video' &&
                  (clip.type === 'video' || clip.type === 'image' || clip.type === 'compound' || clip.type === 'sticker'));
              if (compatible) {
                clip.trackId = targetTrackId;
              }
            }
          }
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      moveClipsBatch: (updates) =>
        set((state) => {
          let changed = false;
          for (const u of updates) {
            const clip = state.project.clips.find((c) => c.id === u.clipId);
            if (!clip) continue;
            const srcTrack = state.project.tracks.find((t) => t.id === clip.trackId);
            if (srcTrack?.locked) continue;

            clip.startTime = Math.max(0, Number(u.startTime.toFixed(3)));
            changed = true;
            if (u.targetTrackId && u.targetTrackId !== clip.trackId) {
              const dstTrack = state.project.tracks.find((t) => t.id === u.targetTrackId);
              if (dstTrack && !dstTrack.locked) {
                const compatible =
                  (dstTrack.type === 'audio' && clip.type === 'audio') ||
                  (dstTrack.type === 'text' && (clip.type === 'text' || clip.type === 'caption')) ||
                  (dstTrack.type === 'effect' && clip.type === 'effect') ||
                  (dstTrack.type === 'adjustment' && clip.type === 'adjustment') ||
                  (dstTrack.type === 'sticker' && clip.type === 'sticker') ||
                  (dstTrack.type === 'video' &&
                    (clip.type === 'video' || clip.type === 'image' || clip.type === 'compound' || clip.type === 'sticker'));
                if (compatible) {
                  clip.trackId = u.targetTrackId;
                }
              }
            }
          }
          if (changed) {
            state.project.updatedAt = Date.now();
            state.autoSaveStatus = 'unsaved';
          }
        }),

      trimClip: (clipId, edge, newTime) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip) return;
          const track = state.project.tracks.find((t) => t.id === clip.trackId);
          if (track?.locked) return;

          const minDuration = 0.2;
          if (edge === 'left') {
            const end = clip.startTime + clip.duration;
            const clampedStart = clamp(newTime, 0, end - minDuration);
            const delta = clampedStart - clip.startTime;
            if (clip.type === 'video' || clip.type === 'audio') {
              const nextSourceStart = Math.max(0, clip.sourceStart + delta * clip.speed.rate);
              const actualDelta = (nextSourceStart - clip.sourceStart) / Math.max(0.1, clip.speed.rate);
              clip.sourceStart = nextSourceStart;
              clip.startTime = Math.max(0, clip.startTime + actualDelta);
              clip.duration = Math.max(minDuration, end - clip.startTime);
            } else {
              clip.startTime = clampedStart;
              clip.duration = Math.max(minDuration, end - clampedStart);
            }
          } else {
            let maxDur = 3600;
            if (clip.type === 'video' || clip.type === 'audio') {
              maxDur = Math.max(minDuration, (clip.sourceDuration - clip.sourceStart) / Math.max(0.1, clip.speed.rate));
            }
            const nextDur = clamp(newTime - clip.startTime, minDuration, maxDur);
            clip.duration = Number(nextDur.toFixed(3));
          }
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      splitClipAtTime: (time) =>
        set((state) => {
          const splitAt = time !== undefined ? time : state.currentTime;
          const targetIds =
            state.selectedClipIds.length > 0
              ? state.selectedClipIds
              : state.project.clips
                  .filter((c) => splitAt > c.startTime + 0.1 && splitAt < c.startTime + c.duration - 0.1)
                  .map((c) => c.id);

          const newlyCreated: string[] = [];
          for (const cid of targetIds) {
            const clip = state.project.clips.find((c) => c.id === cid);
            if (!clip) continue;
            const track = state.project.tracks.find((t) => t.id === clip.trackId);
            if (track?.locked) continue;

            if (splitAt <= clip.startTime + 0.1 || splitAt >= clip.startTime + clip.duration - 0.1) {
              continue;
            }

            const firstDur = Number((splitAt - clip.startTime).toFixed(3));
            const secondDur = Number((clip.duration - firstDur).toFixed(3));
            const secondId = generateId('clip');

            const secondClip: Clip = JSON.parse(JSON.stringify(clip));
            secondClip.id = secondId;
            secondClip.startTime = Number(splitAt.toFixed(3));
            secondClip.duration = secondDur;
            secondClip.sourceStart = clip.sourceStart + firstDur * clip.speed.rate;
            secondClip.transitionIn = undefined;
            secondClip.keyframes = clip.keyframes
              .filter((k) => k.time >= firstDur)
              .map((k) => ({ ...k, id: generateId('kf'), time: Number((k.time - firstDur).toFixed(3)) }));

            clip.duration = firstDur;
            clip.transitionOut = undefined;
            clip.keyframes = clip.keyframes.filter((k) => k.time <= firstDur);

            state.project.clips.push(secondClip);
            newlyCreated.push(secondId);
          }

          if (newlyCreated.length > 0) {
            state.selectedClipIds = newlyCreated;
            state.project.updatedAt = Date.now();
            state.autoSaveStatus = 'unsaved';
          }
        }),

      deleteSelectedClips: (ripple = false) =>
        set((state) => {
          if (state.selectedClipIds.length === 0) return;
          const toDelete = state.project.clips.filter((c) => {
            if (!state.selectedClipIds.includes(c.id)) return false;
            const tr = state.project.tracks.find((t) => t.id === c.trackId);
            return !tr?.locked;
          });
          if (toDelete.length === 0) return;

          const deleteSet = new Set(toDelete.map((c) => c.id));
          state.project.clips = state.project.clips.filter((c) => !deleteSet.has(c.id));

          if (ripple) {
            for (const removed of toDelete) {
              for (const other of state.project.clips) {
                if (other.trackId === removed.trackId && other.startTime >= removed.startTime + removed.duration - 0.01) {
                  other.startTime = Math.max(0, Number((other.startTime - removed.duration).toFixed(3)));
                }
              }
            }
          }

          state.selectedClipIds = [];
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      duplicateSelectedClips: () =>
        set((state) => {
          const newIds: string[] = [];
          for (const cid of state.selectedClipIds) {
            const clip = state.project.clips.find((c) => c.id === cid);
            if (!clip) continue;
            const copy: Clip = JSON.parse(JSON.stringify(clip));
            copy.id = generateId('clip');
            copy.startTime = Number((clip.startTime + clip.duration + 0.1).toFixed(3));
            copy.name = `${clip.name} Copy`;
            state.project.clips.push(copy);
            newIds.push(copy.id);
          }
          if (newIds.length > 0) {
            state.selectedClipIds = newIds;
            state.project.updatedAt = Date.now();
            state.autoSaveStatus = 'unsaved';
          }
        }),

      copySelectedClips: () =>
        set((state) => {
          state.clipboardClips = state.project.clips
            .filter((c) => state.selectedClipIds.includes(c.id))
            .map((c) => JSON.parse(JSON.stringify(c)));
        }),

      pasteClipsAtPlayhead: () =>
        set((state) => {
          if (state.clipboardClips.length === 0) return;
          const minStart = Math.min(...state.clipboardClips.map((c) => c.startTime));
          const newIds: string[] = [];
          for (const src of state.clipboardClips) {
            const copy: Clip = JSON.parse(JSON.stringify(src));
            copy.id = generateId('clip');
            copy.startTime = Math.max(0, Number((state.currentTime + (src.startTime - minStart)).toFixed(3)));
            state.project.clips.push(copy);
            newIds.push(copy.id);
          }
          state.selectedClipIds = newIds;
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      freezeFrameSelectedClip: () =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === state.selectedClipIds[0]);
          if (!clip || (clip.type !== 'video' && clip.type !== 'image')) return;
          const localTime = clamp(state.currentTime - clip.startTime, 0, clip.duration);
          const freezeClip: Clip = JSON.parse(JSON.stringify(clip));
          freezeClip.id = generateId('clip_frz');
          freezeClip.name = `${clip.name} (Freeze)`;
          freezeClip.startTime = Number(state.currentTime.toFixed(3));
          freezeClip.duration = 2.5;
          freezeClip.speed.freezeFrameAt = clip.sourceStart + localTime * clip.speed.rate;
          freezeClip.audio.muted = true;
          state.project.clips.push(freezeClip);
          state.selectedClipIds = [freezeClip.id];
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      reverseSelectedClip: () =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === state.selectedClipIds[0]);
          if (!clip) return;
          clip.speed.reverse = !clip.speed.reverse;
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      extractAudioFromSelectedClip: () => {
        const state = get();
        const clip = state.project.clips.find((c) => c.id === state.selectedClipIds[0]);
        if (!clip || clip.type !== 'video' || !clip.assetId) return;
        let audioTrack = state.project.tracks.find((t) => t.type === 'audio' && !t.locked);
        const audioTrackId = audioTrack ? audioTrack.id : get().addTrack('audio', 'Extracted Audio');

        set((s) => {
          const target = s.project.clips.find((c) => c.id === clip.id);
          if (!target) return;
          target.audio.muted = true;
          const audioClip: Clip = {
            ...JSON.parse(JSON.stringify(target)),
            id: generateId('clip_aud'),
            trackId: audioTrackId,
            type: 'audio',
            name: `${target.name} (Audio)`,
            audio: { ...target.audio, muted: false },
          };
          s.project.clips.push(audioClip);
          s.selectedClipIds = [audioClip.id];
          s.project.updatedAt = Date.now();
          s.autoSaveStatus = 'unsaved';
        });
      },

      createCompoundClip: () =>
        set((state) => {
          if (state.selectedClipIds.length < 2) return;
          const chosen = state.project.clips.filter((c) => state.selectedClipIds.includes(c.id));
          if (chosen.length < 2) return;
          const minStart = Math.min(...chosen.map((c) => c.startTime));
          const maxEnd = Math.max(...chosen.map((c) => c.startTime + c.duration));
          const primaryTrackId = chosen[0].trackId;
          const compoundId = generateId('clip_cmp');

          const nested = chosen.map((c) => ({
            ...JSON.parse(JSON.stringify(c)),
            startTime: Number((c.startTime - minStart).toFixed(3)),
          }));

          const chosenSet = new Set(chosen.map((c) => c.id));
          state.project.clips = state.project.clips.filter((c) => !chosenSet.has(c.id));

          const compoundClip: Clip = {
            id: compoundId,
            trackId: primaryTrackId,
            type: 'compound',
            name: `Compound Clip (${nested.length})`,
            startTime: minStart,
            duration: Math.max(0.5, Number((maxEnd - minStart).toFixed(3))),
            sourceStart: 0,
            sourceDuration: Math.max(0.5, Number((maxEnd - minStart).toFixed(3))),
            transform: createDefaultTransform(),
            crop: createDefaultCrop(),
            mask: createDefaultMask(),
            chromaKey: createDefaultChromaKey(),
            color: createDefaultColor(),
            speed: createDefaultSpeed(),
            animation: createDefaultAnimation(),
            audio: createDefaultAudio(),
            effect: createDefaultEffect(),
            keyframes: [],
            nestedClips: nested,
          };

          state.project.clips.push(compoundClip);
          state.selectedClipIds = [compoundId];
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      ungroupCompoundClip: (clipId) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip || clip.type !== 'compound' || !clip.nestedClips?.length) return;
          const restoredIds: string[] = [];
          for (const sub of clip.nestedClips) {
            const copy: Clip = JSON.parse(JSON.stringify(sub));
            copy.id = generateId('clip');
            copy.startTime = Number((clip.startTime + sub.startTime).toFixed(3));
            state.project.clips.push(copy);
            restoredIds.push(copy.id);
          }
          state.project.clips = state.project.clips.filter((c) => c.id !== clipId);
          state.selectedClipIds = restoredIds;
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      applyTransitionToSelected: (transitionId, edge = 'in', duration = 0.7) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === state.selectedClipIds[0]);
          if (!clip) return;
          const cfg = transitionId === 'none' ? undefined : { id: transitionId, duration };
          if (edge === 'in') clip.transitionIn = cfg;
          else clip.transitionOut = cfg;
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      applyFilterToSelected: (preset, lut) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === state.selectedClipIds[0]);
          if (!clip) return;
          clip.color.filterPreset = preset;
          if (lut) {
            clip.color.lutName = lut.name;
            clip.color.lutData = lut.data;
            clip.color.lutSize = lut.size;
          }
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      addOrUpdateKeyframe: (clipId, property, value, localTime, easing = 'ease-in-out') =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip) return;
          const t = clamp(
            localTime !== undefined ? localTime : state.currentTime - clip.startTime,
            0,
            clip.duration
          );
          const rounded = Number(t.toFixed(3));
          const existing = clip.keyframes.find(
            (k) => k.property === property && Math.abs(k.time - rounded) < 0.06
          );
          if (existing) {
            existing.value = value;
            existing.easing = easing;
          } else {
            clip.keyframes.push({
              id: generateId('kf'),
              time: rounded,
              property,
              value,
              easing,
            });
          }
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      deleteKeyframe: (clipId, keyframeId) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip) return;
          clip.keyframes = clip.keyframes.filter((k) => k.id !== keyframeId);
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      updateKeyframeEasing: (clipId, keyframeId, easing) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip) return;
          const kf = clip.keyframes.find((k) => k.id === keyframeId);
          if (kf) kf.easing = easing;
          state.project.updatedAt = Date.now();
        }),

      addMarker: (time, label, color = '#00C2D1', isBeat = false) =>
        set((state) => {
          const at = Number(Math.max(0, time !== undefined ? time : state.currentTime).toFixed(3));
          state.project.markers.push({
            id: generateId('mk'),
            time: at,
            label: label || (isBeat ? 'Beat' : `Marker ${state.project.markers.length + 1}`),
            color,
            isBeat,
          });
          state.project.markers.sort((a, b) => a.time - b.time);
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      updateMarkerLabel: (id, label) =>
        set((state) => {
          const mk = state.project.markers.find((m) => m.id === id);
          if (mk) mk.label = label;
          state.project.updatedAt = Date.now();
        }),

      removeMarker: (id) =>
        set((state) => {
          state.project.markers = state.project.markers.filter((m) => m.id !== id);
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        }),

      importSubtitlesToTimeline: (raw) => {
        const parsed = parseSubtitles(raw);
        if (parsed.length === 0) return 0;
        const existingTrack = get().project.tracks.find((t) => t.type === 'text' && !t.locked);
        const trackId = existingTrack ? existingTrack.id : get().addTrack('text', 'Captions');

        set((state) => {
          for (const sub of parsed) {
            const clip: Clip = {
              id: generateId('clip_cap'),
              trackId,
              type: 'caption',
              name: sub.text.slice(0, 26),
              startTime: sub.startTime,
              duration: sub.duration,
              sourceStart: 0,
              sourceDuration: sub.duration,
              transform: { ...createDefaultTransform(), y: 34 },
              crop: createDefaultCrop(),
              mask: createDefaultMask(),
              chromaKey: createDefaultChromaKey(),
              color: createDefaultColor(),
              speed: createDefaultSpeed(),
              text: {
                ...createDefaultTextStyle(sub.text),
                fontSize: 40,
                backgroundEnabled: true,
                backgroundOpacity: 75,
                karaokeHighlight: true,
                words: sub.words,
              },
              animation: { inEffect: 'fade', inDuration: 0.2, outEffect: 'fade', outDuration: 0.2, loopEffect: 'none' },
              audio: createDefaultAudio(),
              effect: createDefaultEffect(),
              keyframes: [],
            };
            state.project.clips.push(clip);
          }
          state.project.updatedAt = Date.now();
          state.autoSaveStatus = 'unsaved';
        });
        return parsed.length;
      },

      addBeatMarkersFromClip: (clipId, beats) =>
        set((state) => {
          const clip = state.project.clips.find((c) => c.id === clipId);
          if (!clip) return;
          // Remove old auto-beat markers in clip range
          state.project.markers = state.project.markers.filter(
            (m) => !(m.isBeat && m.time >= clip.startTime && m.time <= clip.startTime + clip.duration)
          );
          for (const b of beats) {
            const t = clip.startTime + b;
            if (t <= clip.startTime + clip.duration) {
              state.project.markers.push({
                id: generateId('beat'),
                time: Number(t.toFixed(3)),
                label: 'Beat',
                color: '#F59E0B',
                isBeat: true,
              });
            }
          }
          state.project.markers.sort((a, b) => a.time - b.time);
          state.project.updatedAt = Date.now();
        }),

      getTimelineDuration: () => {
        const clips = get().project.clips;
        if (clips.length === 0) return 10;
        return Math.max(10, ...clips.map((c) => c.startTime + c.duration));
      },
    })),
    {
      limit: 60,
      partialize: (state) => ({ project: state.project }),
    }
  )
);
