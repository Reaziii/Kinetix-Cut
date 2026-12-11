import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Copy,
  Crop,
  Eye,
  EyeOff,
  Film,
  GripVertical,
  Group,
  Layers,
  Lock,
  Magnet,
  Music,
  Pencil,
  Plus,
  Rewind,
  Scissors,
  Sliders,
  Snowflake,
  Sparkles,
  Sticker,
  Trash2,
  Type,
  Unlock,
  Unlink,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { Clip, MediaAsset, Track, TrackType, TransitionId, VideoEffectId } from '../types/editor';
import { SYNTH_AUDIO_LIBRARY, audioEngine } from '../engine/audioEngine';
import { clamp, cn, formatDurationShort, generateId } from '../lib/utils';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Slider,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui/primitives';

const TRACK_HEADER_WIDTH = 192;

const TRACK_COLORS: Record<TrackType, { clip: string; border: string; icon: React.ComponentType<{ className?: string }> }> = {
  video: { clip: 'bg-[#1D394F]', border: 'border-[#2E5D80]', icon: Film },
  audio: { clip: 'bg-[#113A30]', border: 'border-[#1F6A57]', icon: Music },
  text: { clip: 'bg-[#3D2754]', border: 'border-[#613E85]', icon: Type },
  sticker: { clip: 'bg-[#543618]', border: 'border-[#855526]', icon: Sticker },
  effect: { clip: 'bg-[#4E2042]', border: 'border-[#7E346B]', icon: Sparkles },
  adjustment: { clip: 'bg-[#2E3442]', border: 'border-[#4D576E]', icon: Sliders },
};

function isClipCompatibleWithTrack(clipType: Clip['type'], trackType: TrackType): boolean {
  return (
    (trackType === 'audio' && clipType === 'audio') ||
    (trackType === 'text' && (clipType === 'text' || clipType === 'caption')) ||
    (trackType === 'effect' && clipType === 'effect') ||
    (trackType === 'adjustment' && clipType === 'adjustment') ||
    (trackType === 'sticker' && clipType === 'sticker') ||
    (trackType === 'video' &&
      (clipType === 'video' || clipType === 'image' || clipType === 'compound' || clipType === 'sticker'))
  );
}

interface ClipDragAction {
  mode: 'move' | 'trim-left' | 'trim-right' | 'fade-in' | 'fade-out';
  clipId: string;
  clipType: Clip['type'];
  startX: number;
  startY: number;
  initStartTime: number;
  initDuration: number;
  initFadeIn: number;
  initFadeOut: number;
  initTrackId: string;
  // For multi-clip group dragging
  groupSnapshots: Array<{ clipId: string; initStartTime: number; initTrackId: string }>;
}

interface MarqueeBox {
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

/**
 * Broadcast-standard symmetric bipolar audio waveform canvas (0 dB centerline, peak + RMS fill, fade ramps, gain line)
 */
const AudioWaveformCanvas: React.FC<{
  waveform: number[];
  widthPx: number;
  volumePct: number;
  fadeInSec: number;
  fadeOutSec: number;
  durationSec: number;
}> = ({ waveform, widthPx, volumePct, fadeInSec, fadeOutSec, durationSec }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || waveform.length === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(20, Math.min(2400, Math.round(widthPx)));
    const h = 36;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const midY = h / 2;
    const gainScale = clamp(volumePct / 100, 0.05, 1.5);

    // Subtle 0 dB center axis line
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    // Symmetric continuous filled bipolar envelope (never stretches into dashed blocks on long clips)
    const samples = Math.max(24, Math.min(w, 1800));
    const ampAt = (idx: number) => {
      const normX = idx / Math.max(1, samples - 1);
      const tSec = normX * durationSec;
      let env = 1;
      if (fadeInSec > 0 && tSec < fadeInSec) env = Math.min(env, tSec / fadeInSec);
      if (fadeOutSec > 0 && durationSec - tSec < fadeOutSec) {
        env = Math.min(env, (durationSec - tSec) / fadeOutSec);
      }
      const wfPos = normX * (waveform.length - 1);
      const lo = Math.floor(wfPos);
      const hi = Math.min(waveform.length - 1, lo + 1);
      const frac = wfPos - lo;
      const raw = waveform[lo] * (1 - frac) + waveform[hi] * frac;
      // Gentle perceptual curve so quiet passages still show readable wave detail
      const shaped = Math.pow(clamp(raw, 0, 1), 0.72);
      return clamp(shaped * gainScale * env, 0.04, 1);
    };

    // Outer Peak filled polygon
    ctx.beginPath();
    for (let i = 0; i < samples; i++) {
      const x = (i / Math.max(1, samples - 1)) * w;
      const y = midY - ampAt(i) * (midY - 2);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = samples - 1; i >= 0; i--) {
      const x = (i / Math.max(1, samples - 1)) * w;
      const y = midY + ampAt(i) * (midY - 2);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(52, 211, 153, 0.42)';
    ctx.fill();

    // Inner RMS core filled polygon
    ctx.beginPath();
    for (let i = 0; i < samples; i++) {
      const x = (i / Math.max(1, samples - 1)) * w;
      const y = midY - ampAt(i) * (midY - 2) * 0.56;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = samples - 1; i >= 0; i--) {
      const x = (i / Math.max(1, samples - 1)) * w;
      const y = midY + ampAt(i) * (midY - 2) * 0.56;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(52, 211, 153, 0.85)';
    ctx.fill();

    // Volume level rubber-band line (0dB = 100%)
    const volLineY = clamp(h - (clamp(volumePct, 0, 150) / 150) * (h - 6) - 3, 2, h - 2);
    const fadeInPx = clamp((fadeInSec / Math.max(0.01, durationSec)) * w, 0, w * 0.45);
    const fadeOutPx = clamp((fadeOutSec / Math.max(0.01, durationSec)) * w, 0, w * 0.45);
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.72)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, fadeInPx > 1 ? h - 2 : volLineY);
    if (fadeInPx > 1) ctx.lineTo(fadeInPx, volLineY);
    ctx.lineTo(w - fadeOutPx, volLineY);
    if (fadeOutPx > 1) ctx.lineTo(w, h - 2);
    ctx.stroke();
  }, [waveform, widthPx, volumePct, fadeInSec, fadeOutSec, durationSec]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-x-0 bottom-0 top-3.5 w-full h-[calc(100%-14px)] pointer-events-none"
    />
  );
};

export const TimelinePanel: React.FC<{ height: number }> = ({ height }) => {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const timelineZoom = useEditorStore((s) => s.timelineZoom);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const cropMode = useEditorStore((s) => s.cropMode);

  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const selectClip = useEditorStore((s) => s.selectClip);
  const setSelectedClipIds = useEditorStore((s) => s.setSelectedClipIds);
  const setTimelineZoom = useEditorStore((s) => s.setTimelineZoom);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const setCropMode = useEditorStore((s) => s.setCropMode);
  const addTrack = useEditorStore((s) => s.addTrack);
  const renameTrack = useEditorStore((s) => s.renameTrack);
  const reorderTracks = useEditorStore((s) => s.reorderTracks);
  const removeTrack = useEditorStore((s) => s.removeTrack);
  const toggleTrackFlag = useEditorStore((s) => s.toggleTrackFlag);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const addClipFromAsset = useEditorStore((s) => s.addClipFromAsset);
  const addStickerClip = useEditorStore((s) => s.addStickerClip);
  const addEffectTrackClip = useEditorStore((s) => s.addEffectTrackClip);
  const moveClipsBatch = useEditorStore((s) => s.moveClipsBatch);
  const trimClip = useEditorStore((s) => s.trimClip);
  const updateClip = useEditorStore((s) => s.updateClip);
  const splitClipAtTime = useEditorStore((s) => s.splitClipAtTime);
  const deleteSelectedClips = useEditorStore((s) => s.deleteSelectedClips);
  const duplicateSelectedClips = useEditorStore((s) => s.duplicateSelectedClips);
  const freezeFrameSelectedClip = useEditorStore((s) => s.freezeFrameSelectedClip);
  const reverseSelectedClip = useEditorStore((s) => s.reverseSelectedClip);
  const extractAudioFromSelectedClip = useEditorStore((s) => s.extractAudioFromSelectedClip);
  const createCompoundClip = useEditorStore((s) => s.createCompoundClip);
  const ungroupCompoundClip = useEditorStore((s) => s.ungroupCompoundClip);
  const addMarker = useEditorStore((s) => s.addMarker);
  const removeMarker = useEditorStore((s) => s.removeMarker);
  const deleteKeyframe = useEditorStore((s) => s.deleteKeyframe);
  const showToast = useEditorStore((s) => s.showToast);

  const scrollRef = useRef<HTMLDivElement>(null);
  const tracksContainerRef = useRef<HTMLDivElement>(null);

  const [clipDrag, setClipDrag] = useState<ClipDragAction | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [hoverTrackId, setHoverTrackId] = useState<string | null>(null);
  const [externalDropIndicator, setExternalDropIndicator] = useState<{ trackId: string; time: number } | null>(null);
  const [scrubbingPlayhead, setScrubbingPlayhead] = useState(false);

  // Track inline rename state
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [trackNameDraft, setTrackNameDraft] = useState('');

  // Track reorder drag state
  const [draggingTrackIdx, setDraggingTrackIdx] = useState<number | null>(null);
  const [dragOverTrackIdx, setDragOverTrackIdx] = useState<number | null>(null);

  // Marquee multi-select state
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);

  const assetMap = useMemo(
    () => new Map<string, MediaAsset>(project.mediaAssets.map((a) => [a.id, a])),
    [project.mediaAssets]
  );

  const selectedClip = project.clips.find((c) => c.id === selectedClipIds[0]);

  const timelineTotalSec = useMemo(() => {
    const maxEnd = project.clips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 12);
    return Math.max(20, Math.ceil(maxEnd + 10));
  }, [project.clips]);

  const timelineWidthPx = Math.round(timelineTotalSec * timelineZoom);

  // Hydrate authentic 48kHz FFT/peak waveform on demo synth audio clips on first mount
  useEffect(() => {
    const demoSynth = project.mediaAssets.find((a) => a.synthPreset && a.isDemo);
    if (!demoSynth) return;
    audioEngine.extractWaveformAndBeats(demoSynth).then((res) => {
      if (res) {
        useEditorStore.getState().updateMediaAsset(demoSynth.id, {
          waveform: res.waveform,
          beats: res.beats,
        });
      }
    });
  }, []);

  // Dual-edge magnetic snap (checks BOTH leading start edge and trailing end edge!)
  const computeSnappedTime = (
    rawStart: number,
    clipDuration: number,
    ignoreIds: Set<string>,
    checkEndEdge = true
  ): { time: number; snapped: number | null } => {
    if (!snapEnabled) return { time: Math.max(0, rawStart), snapped: null };
    const thresholdSec = 10 / timelineZoom;
    const candidates: number[] = [0, currentTime];
    for (const m of project.markers) candidates.push(m.time);
    for (const c of project.clips) {
      if (ignoreIds.has(c.id)) continue;
      candidates.push(c.startTime, c.startTime + c.duration);
    }

    let bestStart = rawStart;
    let bestDist = thresholdSec;
    let snapped: number | null = null;

    for (const cand of candidates) {
      // Snap leading edge
      const distStart = Math.abs(rawStart - cand);
      if (distStart < bestDist) {
        bestDist = distStart;
        bestStart = cand;
        snapped = cand;
      }
      // Snap trailing edge
      if (checkEndEdge) {
        const distEnd = Math.abs(rawStart + clipDuration - cand);
        if (distEnd < bestDist) {
          bestDist = distEnd;
          bestStart = Math.max(0, cand - clipDuration);
          snapped = cand;
        }
      }
    }
    return { time: Math.max(0, bestStart), snapped };
  };

  // Playhead scrubbing listener
  useEffect(() => {
    if (!scrubbingPlayhead) return;
    const handleMove = (e: PointerEvent) => {
      if (!scrollRef.current) return;
      const rect = scrollRef.current.getBoundingClientRect();
      const xInTimeline = e.clientX - rect.left + scrollRef.current.scrollLeft - TRACK_HEADER_WIDTH;
      setCurrentTime(Math.max(0, xInTimeline / timelineZoom));
    };
    const handleUp = () => setScrubbingPlayhead(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [scrubbingPlayhead, timelineZoom, setCurrentTime]);

  // Industry-standard Clip drag / multi-clip group drag / trim / fade pointer loop
  useEffect(() => {
    if (!clipDrag) return;
    let historyPaused = false;

    const pauseAfterFirstMutation = () => {
      if (!historyPaused) {
        useEditorStore.temporal.getState().pause();
        historyPaused = true;
      }
    };

    const ignoreIds = new Set(clipDrag.groupSnapshots.map((g) => g.clipId));
    ignoreIds.add(clipDrag.clipId);

    const handleMove = (e: PointerEvent) => {
      const dx = e.clientX - clipDrag.startX;
      const dt = dx / timelineZoom;

      if (clipDrag.mode === 'move') {
        const rawStart = Math.max(0, clipDrag.initStartTime + dt);
        const { time: snappedStart, snapped } = computeSnappedTime(
          rawStart,
          clipDrag.initDuration,
          ignoreIds,
          true
        );
        setSnapGuideTime(snapped);

        // Exact DOM hit-test for hovered track lane using elementsFromPoint
        let targetTrackId = clipDrag.initTrackId;
        const els = document.elementsFromPoint(e.clientX, e.clientY);
        const laneEl = els.find((el) => el instanceof HTMLElement && el.dataset.trackLaneId) as
          | HTMLElement
          | undefined;
        if (laneEl?.dataset.trackLaneId) {
          const hoveredTrack = useEditorStore
            .getState()
            .project.tracks.find((t) => t.id === laneEl.dataset.trackLaneId);
          if (hoveredTrack && !hoveredTrack.locked && isClipCompatibleWithTrack(clipDrag.clipType, hoveredTrack.type)) {
            targetTrackId = hoveredTrack.id;
            setHoverTrackId(hoveredTrack.id);
          } else {
            setHoverTrackId(null);
          }
        }

        const effectiveDelta = snappedStart - clipDrag.initStartTime;

        if (clipDrag.groupSnapshots.length > 1) {
          // Multi-clip group drag preserving relative spacing
          const minGroupStart = Math.min(...clipDrag.groupSnapshots.map((g) => g.initStartTime));
          const clampedDelta = Math.max(-minGroupStart, effectiveDelta);
          moveClipsBatch(
            clipDrag.groupSnapshots.map((g) => ({
              clipId: g.clipId,
              startTime: Math.max(0, g.initStartTime + clampedDelta),
              targetTrackId: g.clipId === clipDrag.clipId ? targetTrackId : g.initTrackId,
            }))
          );
        } else {
          moveClipsBatch([
            {
              clipId: clipDrag.clipId,
              startTime: snappedStart,
              targetTrackId,
            },
          ]);
        }
        pauseAfterFirstMutation();
      } else if (clipDrag.mode === 'trim-left') {
        const raw = Math.max(0, clipDrag.initStartTime + dt);
        const { time, snapped } = computeSnappedTime(raw, 0, ignoreIds, false);
        setSnapGuideTime(snapped);
        trimClip(clipDrag.clipId, 'left', time);
        pauseAfterFirstMutation();
      } else if (clipDrag.mode === 'trim-right') {
        const raw = Math.max(0.2, clipDrag.initStartTime + clipDrag.initDuration + dt);
        const { time, snapped } = computeSnappedTime(raw, 0, ignoreIds, false);
        setSnapGuideTime(snapped);
        trimClip(clipDrag.clipId, 'right', time);
        pauseAfterFirstMutation();
      } else if (clipDrag.mode === 'fade-in') {
        const nextFade = clamp(clipDrag.initFadeIn + dt, 0, clipDrag.initDuration * 0.45);
        updateClip(clipDrag.clipId, (c) => {
          c.audio.fadeIn = Number(nextFade.toFixed(2));
        });
        pauseAfterFirstMutation();
      } else if (clipDrag.mode === 'fade-out') {
        const nextFade = clamp(clipDrag.initFadeOut - dt, 0, clipDrag.initDuration * 0.45);
        updateClip(clipDrag.clipId, (c) => {
          c.audio.fadeOut = Number(nextFade.toFixed(2));
        });
        pauseAfterFirstMutation();
      }
    };

    const handleUp = () => {
      if (historyPaused) {
        useEditorStore.temporal.getState().resume();
      }
      setClipDrag(null);
      setSnapGuideTime(null);
      setHoverTrackId(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      if (historyPaused) {
        useEditorStore.temporal.getState().resume();
      }
    };
  }, [clipDrag, timelineZoom, snapEnabled, currentTime, project.markers, project.clips, moveClipsBatch, trimClip, updateClip]);

  // Marquee drag-box selection loop
  useEffect(() => {
    if (!marquee) return;
    const handleMove = (e: PointerEvent) => {
      if (!tracksContainerRef.current) return;
      const rect = tracksContainerRef.current.getBoundingClientRect();
      setMarquee((prev) =>
        prev
          ? {
              ...prev,
              currX: e.clientX - rect.left,
              currY: e.clientY - rect.top,
            }
          : null
      );
    };

    const handleUp = () => {
      if (marquee && tracksContainerRef.current) {
        const left = Math.min(marquee.startX, marquee.currX) - TRACK_HEADER_WIDTH;
        const right = Math.max(marquee.startX, marquee.currX) - TRACK_HEADER_WIDTH;
        const top = Math.min(marquee.startY, marquee.currY);
        const bottom = Math.max(marquee.startY, marquee.currY);

        if (right - left > 6 || bottom - top > 6) {
          const state = useEditorStore.getState();
          let yCursor = 0;
          const hitIds: string[] = [];
          for (const tr of state.project.tracks) {
            const trTop = yCursor;
            const trBottom = yCursor + tr.height;
            yCursor = trBottom;
            if (trBottom < top || trTop > bottom) continue;
            for (const c of state.project.clips) {
              if (c.trackId !== tr.id) continue;
              const cLeft = c.startTime * timelineZoom;
              const cRight = (c.startTime + c.duration) * timelineZoom;
              if (cRight >= left && cLeft <= right) {
                hitIds.push(c.id);
              }
            }
          }
          setSelectedClipIds(hitIds);
        }
      }
      setMarquee(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [marquee, timelineZoom, setSelectedClipIds]);

  const majorStepSec = timelineZoom >= 120 ? 1 : timelineZoom >= 55 ? 2 : timelineZoom >= 28 ? 5 : 10;
  const ticks: number[] = [];
  for (let s = 0; s <= timelineTotalSec; s += majorStepSec) ticks.push(s);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrollRef.current) return;
    setIsPlaying(false);
    const rect = scrollRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left + scrollRef.current.scrollLeft - TRACK_HEADER_WIDTH;
    setCurrentTime(Math.max(0, x / timelineZoom));
    setScrubbingPlayhead(true);
  };

  const commitTrackRename = (trackId: string) => {
    if (trackNameDraft.trim()) {
      renameTrack(trackId, trackNameDraft.trim());
    }
    setEditingTrackId(null);
  };

  // Drag-and-drop from Left Sidebar (Media, Synth Audio, Stickers, Effects, Transitions)
  const handleTrackDragOver = (e: React.DragEvent, track: Track) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const dropTime = Math.max(0, (e.clientX - rect.left) / timelineZoom);
    const { time } = computeSnappedTime(dropTime, 0, new Set(), false);
    setExternalDropIndicator({ trackId: track.id, time });
  };

  const handleTrackDrop = async (e: React.DragEvent, track: Track) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const rawTime = Math.max(0, (e.clientX - rect.left) / timelineZoom);
    const { time: dropTime } = computeSnappedTime(rawTime, 0, new Set(), false);
    setExternalDropIndicator(null);

    const assetId = e.dataTransfer.getData('application/x-kinetix-asset');
    if (assetId) {
      const asset = project.mediaAssets.find((a) => a.id === assetId);
      if (asset) {
        const compatible =
          (asset.type === 'audio' && track.type === 'audio') ||
          (asset.type !== 'audio' && track.type === 'video');
        addClipFromAsset(assetId, compatible && !track.locked ? track.id : undefined, Number(dropTime.toFixed(2)));
        showToast(`Dropped "${asset.name}" @ ${formatDurationShort(dropTime)}`);
      }
      return;
    }

    const synthId = e.dataTransfer.getData('application/x-kinetix-synth');
    if (synthId) {
      const preset = SYNTH_AUDIO_LIBRARY.find((p) => p.id === synthId);
      if (preset) {
        let existing = project.mediaAssets.find((a) => a.synthPreset === synthId);
        let resolvedAssetId = existing?.id;
        if (!resolvedAssetId) {
          resolvedAssetId = generateId('asset_aud');
          const newAsset: MediaAsset = {
            id: resolvedAssetId,
            name: `${preset.name}.wav`,
            type: 'audio',
            mimeType: 'audio/wav',
            url: '',
            duration: preset.duration,
            sizeBytes: Math.round(preset.duration * 48000 * 4),
            synthPreset: preset.id,
            waveform: Array.from({ length: 120 }, (_, i) => 0.2 + Math.abs(Math.sin(i * 0.45)) * 0.65),
            createdAt: Date.now(),
          };
          addMediaAsset(newAsset);
          audioEngine.extractWaveformAndBeats(newAsset).then((analysis) => {
            if (analysis) {
              useEditorStore.getState().updateMediaAsset(resolvedAssetId!, {
                waveform: analysis.waveform,
                beats: analysis.beats,
              });
            }
          });
        }
        addClipFromAsset(
          resolvedAssetId,
          track.type === 'audio' && !track.locked ? track.id : undefined,
          Number(dropTime.toFixed(2))
        );
        showToast(`Dropped "${preset.name}" @ ${formatDurationShort(dropTime)}`);
      }
      return;
    }

    const stickerJson = e.dataTransfer.getData('application/x-kinetix-sticker');
    if (stickerJson) {
      try {
        const { id, label } = JSON.parse(stickerJson) as { id: string; label: string };
        addStickerClip(id, label, Number(dropTime.toFixed(2)));
        showToast(`Dropped "${label}" @ ${formatDurationShort(dropTime)}`);
      } catch {
        // ignore
      }
      return;
    }

    const fxJson = e.dataTransfer.getData('application/x-kinetix-effect');
    if (fxJson) {
      try {
        const { id, name } = JSON.parse(fxJson) as { id: VideoEffectId; name: string };
        addEffectTrackClip(id, name, Number(dropTime.toFixed(2)));
        showToast(`Dropped "${name}" FX @ ${formatDurationShort(dropTime)}`);
      } catch {
        // ignore
      }
      return;
    }

    const transId = e.dataTransfer.getData('application/x-kinetix-transition') as TransitionId;
    if (transId) {
      const targetClip = project.clips.find(
        (c) => c.trackId === track.id && dropTime >= c.startTime && dropTime <= c.startTime + c.duration
      );
      if (targetClip) {
        const edge = dropTime - targetClip.startTime < targetClip.duration / 2 ? 'in' : 'out';
        updateClip(targetClip.id, (c) => {
          if (edge === 'in') c.transitionIn = { id: transId, duration: 0.75 };
          else c.transitionOut = { id: transId, duration: 0.75 };
        });
        showToast(`Applied ${transId} transition (${edge})`);
      }
    }
  };

  return (
    <section
      style={{ height }}
      className="shrink-0 bg-[#111319] border-t border-[#242836] flex flex-col select-none overflow-hidden"
    >
      {/* Quick Action Toolbar */}
      <div className="h-9 shrink-0 bg-[#14171F] border-b border-[#222633] px-3 flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="xs" onClick={() => splitClipAtTime()}>
                <Scissors className="h-3.5 w-3.5" />
                <span>Split</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Split at Playhead (Ctrl+B)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={selectedClipIds.length === 0}
                onClick={() => deleteSelectedClips(false)}
                aria-label="Delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Delete Clip (Del)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                disabled={selectedClipIds.length === 0}
                onClick={() => {
                  deleteSelectedClips(true);
                  showToast('Ripple deleted clip');
                }}
              >
                <span>Ripple Del</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Ripple Delete (Shift+Del)</TooltipContent>
          </Tooltip>

          <span className="h-4 w-px bg-[#262B38] mx-0.5" />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={selectedClipIds.length === 0}
                onClick={duplicateSelectedClips}
                aria-label="Duplicate"
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Duplicate Clip (Ctrl+D)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!selectedClip || (selectedClip.type !== 'video' && selectedClip.type !== 'image')}
                onClick={() => {
                  freezeFrameSelectedClip();
                  showToast('Inserted Freeze Frame');
                }}
                aria-label="Freeze Frame"
              >
                <Snowflake className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Insert Freeze Frame</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={selectedClip?.speed.reverse ? 'secondary' : 'ghost'}
                size="icon-sm"
                disabled={!selectedClip}
                onClick={() => {
                  reverseSelectedClip();
                  showToast('Toggled Reverse Playback');
                }}
                aria-label="Reverse"
              >
                <Rewind className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Reverse Clip</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={cropMode ? 'secondary' : 'ghost'}
                size="icon-sm"
                disabled={!selectedClip}
                onClick={() => {
                  setCropMode(!cropMode);
                  useEditorStore.getState().setActiveInspectorTab('basic');
                }}
                aria-label="Crop"
              >
                <Crop className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Crop Controls</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!selectedClip || selectedClip.type !== 'video'}
                onClick={() => {
                  extractAudioFromSelectedClip();
                  showToast('Extracted audio to audio track');
                }}
                aria-label="Extract Audio"
              >
                <Unlink className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Extract Audio Track</TooltipContent>
          </Tooltip>

          {selectedClipIds.length >= 2 && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                createCompoundClip();
                showToast('Grouped into Compound Clip');
              }}
            >
              <Group className="h-3.5 w-3.5 text-[#00C2D1]" />
              <span>Compound ({selectedClipIds.length})</span>
            </Button>
          )}

          {selectedClip?.type === 'compound' && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                ungroupCompoundClip(selectedClip.id);
                showToast('Ungrouped Compound Clip');
              }}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Ungroup</span>
            </Button>
          )}

          <span className="h-4 w-px bg-[#262B38] mx-0.5" />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  addMarker();
                  showToast('Added timeline marker');
                }}
              >
                <Bookmark className="h-3.5 w-3.5 text-[#00C2D1]" />
                <span>Marker</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Add Marker at Playhead (M)</TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="xs">
                <Plus className="h-3.5 w-3.5" />
                <span>Track</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => addTrack('video')}>+ Video Track</DropdownMenuItem>
              <DropdownMenuItem onClick={() => addTrack('audio')}>+ Audio Track</DropdownMenuItem>
              <DropdownMenuItem onClick={() => addTrack('text')}>+ Text / Caption Track</DropdownMenuItem>
              <DropdownMenuItem onClick={() => addTrack('sticker')}>+ Sticker Track</DropdownMenuItem>
              <DropdownMenuItem onClick={() => addTrack('effect')}>+ Effect Track</DropdownMenuItem>
              <DropdownMenuItem onClick={() => addTrack('adjustment')}>+ Adjustment Layer Track</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Right: Snap Toggle + Timeline Zoom */}
        <div className="flex items-center gap-2 shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={snapEnabled ? 'secondary' : 'ghost'}
                size="xs"
                onClick={toggleSnap}
                className={snapEnabled ? 'text-[#00C2D1] border-[#00C2D1]/40' : ''}
              >
                <Magnet className="h-3.5 w-3.5" />
                <span>Snap</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Toggle Dual-Edge Magnetic Snapping (N)</TooltipContent>
          </Tooltip>

          <div className="flex items-center gap-1.5 w-36">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setTimelineZoom(timelineZoom - 16)}
              aria-label="Zoom out timeline"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <Slider
              min={18}
              max={240}
              step={2}
              value={[timelineZoom]}
              onValueChange={([v]) => setTimelineZoom(v)}
              className="flex-1"
            />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setTimelineZoom(timelineZoom + 16)}
              aria-label="Zoom in timeline"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-auto relative">
        <div style={{ width: TRACK_HEADER_WIDTH + timelineWidthPx }} className="relative min-h-full flex flex-col">
          {/* Sticky Time Ruler Row */}
          <div className="sticky top-0 z-30 isolate flex h-7 bg-[#151821] border-b border-[#252A38]">
            <div
              style={{ width: TRACK_HEADER_WIDTH }}
              className="sticky left-0 z-50 shrink-0 bg-[#151821] border-r border-[#252A38] px-3 flex items-center justify-between text-[10px] font-mono text-[#7C8599] shadow-[2px_0_6px_rgba(0,0,0,0.4)]"
            >
              <span>TRACKS ({project.tracks.length})</span>
              <span>48kHz · {project.fps}p</span>
            </div>

            <div
              onPointerDown={handleRulerPointerDown}
              style={{ width: timelineWidthPx }}
              className="relative z-0 isolate overflow-hidden h-full cursor-pointer"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: sec * timelineZoom }}
                  className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                >
                  <span className="pl-1 pt-0.5 text-[10px] font-mono tabular-nums text-[#8892A6]">
                    {formatDurationShort(sec)}
                  </span>
                  <div className="h-2 w-px bg-[#384054]" />
                </div>
              ))}

              {/* Timeline Markers on Ruler */}
              {project.markers.map((mk) => (
                <button
                  key={mk.id}
                  type="button"
                  title={`${mk.label} (${formatDurationShort(mk.time)}) — Right-click to remove`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentTime(mk.time);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    removeMarker(mk.id);
                  }}
                  style={{ left: mk.time * timelineZoom }}
                  className="absolute bottom-0 -translate-x-1/2 z-10 cursor-pointer group"
                >
                  <div
                    style={{ backgroundColor: mk.color }}
                    className={cn(
                      'w-2.5 h-2.5 rotate-45 border border-black/50',
                      mk.isBeat && 'w-2 h-2'
                    )}
                  />
                </button>
              ))}

              {/* Playhead Draggable Cap inside Ruler (clips cleanly behind z-50 left header on scroll) */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setIsPlaying(false);
                  setScrubbingPlayhead(true);
                }}
                style={{
                  left: currentTime * timelineZoom,
                  clipPath: 'polygon(0 0, 100% 0, 100% 60%, 50% 100%, 0 60%)',
                }}
                className="absolute bottom-0 -translate-x-1/2 z-20 w-3 h-3.5 bg-[#00C2D1] cursor-ew-resize"
              />
            </div>
          </div>

          {/* Tracks Stack */}
          <div ref={tracksContainerRef} className="relative z-10 isolate flex-1">
            {project.tracks.map((track, trackIndex) => {
              const styleDef = TRACK_COLORS[track.type];
              const TrackIcon = styleDef.icon;
              const trackClips = project.clips.filter((c) => c.trackId === track.id);
              const isDropHighlight =
                hoverTrackId === track.id || externalDropIndicator?.trackId === track.id;

              return (
                <div
                  key={track.id}
                  style={{ height: track.height }}
                  onDragOver={(e) => {
                    if (draggingTrackIdx !== null) {
                      e.preventDefault();
                      setDragOverTrackIdx(trackIndex);
                    }
                  }}
                  onDrop={() => {
                    if (draggingTrackIdx !== null && draggingTrackIdx !== trackIndex) {
                      reorderTracks(draggingTrackIdx, trackIndex);
                      showToast('Reordered track layer');
                    }
                    setDraggingTrackIdx(null);
                    setDragOverTrackIdx(null);
                  }}
                  className={cn(
                    'flex border-b border-[#1D212C] group/track relative',
                    dragOverTrackIdx === trackIndex &&
                      draggingTrackIdx !== null &&
                      draggingTrackIdx !== trackIndex &&
                      'border-t-2 border-t-[#00C2D1]'
                  )}
                >
                  {/* Sticky Track Header with Inline Rename & Reorder Grip */}
                  <div
                    style={{ width: TRACK_HEADER_WIDTH }}
                    className="sticky left-0 z-40 shrink-0 bg-[#14171F] border-r border-[#242836] px-2 flex flex-col justify-center gap-1 shadow-[2px_0_6px_rgba(0,0,0,0.4)]"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1 min-w-0 flex-1">
                        <span
                          draggable
                          onDragStart={() => setDraggingTrackIdx(trackIndex)}
                          onDragEnd={() => {
                            setDraggingTrackIdx(null);
                            setDragOverTrackIdx(null);
                          }}
                          title="Drag to reorder track"
                          className="text-[#596275] hover:text-[#AEB7C7] cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical className="h-3 w-3" />
                        </span>
                        <TrackIcon className="h-3 w-3 text-[#8E98AC] shrink-0" />

                        {editingTrackId === track.id ? (
                          <input
                            autoFocus
                            value={trackNameDraft}
                            onChange={(e) => setTrackNameDraft(e.target.value)}
                            onBlur={() => commitTrackRename(track.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitTrackRename(track.id);
                              if (e.key === 'Escape') setEditingTrackId(null);
                            }}
                            className="h-5 w-full min-w-0 rounded border border-[#00C2D1] bg-[#0B0D12] px-1 text-[11px] font-medium text-white outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onDoubleClick={() => {
                              setTrackNameDraft(track.name);
                              setEditingTrackId(track.id);
                            }}
                            title="Double-click to rename track"
                            className="text-left text-[11px] font-medium text-[#D6DDEA] hover:text-white truncate flex-1 cursor-text"
                          >
                            {track.name}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {editingTrackId !== track.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setTrackNameDraft(track.name);
                              setEditingTrackId(track.id);
                            }}
                            title="Rename track"
                            className="opacity-0 group-hover/track:opacity-100 text-[#6B7487] hover:text-[#00C2D1] transition-opacity p-0.5 cursor-pointer"
                          >
                            <Pencil className="h-2.5 w-2.5" />
                          </button>
                        )}
                        {project.tracks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeTrack(track.id)}
                            title="Delete track"
                            className="opacity-0 group-hover/track:opacity-100 text-[#6B7487] hover:text-[#F87171] transition-opacity p-0.5 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 pl-3.5">
                      <button
                        type="button"
                        onClick={() => toggleTrackFlag(track.id, 'muted')}
                        title={track.muted ? 'Unmute track' : 'Mute track'}
                        className={cn(
                          'h-5 w-5 rounded flex items-center justify-center transition-colors cursor-pointer',
                          track.muted ? 'bg-[#EF4444]/20 text-[#F87171]' : 'text-[#7C869A] hover:bg-[#1F2430]'
                        )}
                      >
                        {track.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                      </button>

                      {track.type !== 'audio' && (
                        <button
                          type="button"
                          onClick={() => toggleTrackFlag(track.id, 'hidden')}
                          title={track.hidden ? 'Show track' : 'Hide track'}
                          className={cn(
                            'h-5 w-5 rounded flex items-center justify-center transition-colors cursor-pointer',
                            track.hidden ? 'bg-[#F59E0B]/20 text-[#FBBF24]' : 'text-[#7C869A] hover:bg-[#1F2430]'
                          )}
                        >
                          {track.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                        </button>
                      )}

                      {track.type === 'audio' && (
                        <button
                          type="button"
                          onClick={() => toggleTrackFlag(track.id, 'solo')}
                          title="Solo audio track"
                          className={cn(
                            'h-5 px-1 rounded text-[10px] font-bold transition-colors cursor-pointer',
                            track.solo ? 'bg-[#00C2D1]/25 text-[#00C2D1]' : 'text-[#7C869A] hover:bg-[#1F2430]'
                          )}
                        >
                          S
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleTrackFlag(track.id, 'locked')}
                        title={track.locked ? 'Unlock track' : 'Lock track'}
                        className={cn(
                          'h-5 w-5 rounded flex items-center justify-center transition-colors cursor-pointer',
                          track.locked ? 'bg-[#64748B]/30 text-[#E2E8F0]' : 'text-[#7C869A] hover:bg-[#1F2430]'
                        )}
                      >
                        {track.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                      </button>
                    </div>
                  </div>

                  {/* Track Clip Lane */}
                  <div
                    data-track-lane-id={track.id}
                    style={{ width: timelineWidthPx }}
                    onDragOver={(e) => handleTrackDragOver(e, track)}
                    onDragLeave={() =>
                      setExternalDropIndicator((prev) => (prev?.trackId === track.id ? null : prev))
                    }
                    onDrop={(e) => handleTrackDrop(e, track)}
                    onPointerDown={(e) => {
                      if (e.target !== e.currentTarget || !tracksContainerRef.current) return;
                      selectClip(null);
                      const rect = tracksContainerRef.current.getBoundingClientRect();
                      const sx = e.clientX - rect.left;
                      const sy = e.clientY - rect.top;
                      setMarquee({ startX: sx, startY: sy, currX: sx, currY: sy });
                    }}
                    className={cn(
                      'relative z-0 isolate overflow-hidden h-full bg-[#0E1015] transition-colors',
                      isDropHighlight && 'bg-[#00C2D1]/10',
                      track.locked && 'opacity-55',
                      track.hidden && 'opacity-40'
                    )}
                  >
                    {/* Live Drop Time Indicator when dragging from Left Sidebar */}
                    {externalDropIndicator?.trackId === track.id && (
                      <div
                        style={{ left: externalDropIndicator.time * timelineZoom }}
                        className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#00C2D1] z-30"
                      />
                    )}

                    {trackClips.map((clip) => (
                      <TimelineClipBlock
                        key={clip.id}
                        clip={clip}
                        track={track}
                        asset={clip.assetId ? assetMap.get(clip.assetId) : undefined}
                        zoom={timelineZoom}
                        isSelected={selectedClipIds.includes(clip.id)}
                        isDragging={clipDrag?.clipId === clip.id}
                        colorClass={styleDef.clip}
                        borderClass={styleDef.border}
                        onSelect={(additive) => selectClip(clip.id, additive)}
                        onStartDrag={(mode, e) => {
                          if (track.locked) return;
                          e.stopPropagation();

                          const alreadySelected = selectedClipIds.includes(clip.id);
                          const effectiveSelectedIds =
                            alreadySelected && !e.shiftKey
                              ? selectedClipIds
                              : e.shiftKey
                              ? alreadySelected
                                ? selectedClipIds
                                : [...selectedClipIds, clip.id]
                              : [clip.id];

                          if (!alreadySelected || e.shiftKey) {
                            selectClip(clip.id, e.shiftKey);
                          }

                          const groupSnapshots = project.clips
                            .filter((c) => effectiveSelectedIds.includes(c.id))
                            .map((c) => ({
                              clipId: c.id,
                              initStartTime: c.startTime,
                              initTrackId: c.trackId,
                            }));

                          setClipDrag({
                            mode,
                            clipId: clip.id,
                            clipType: clip.type,
                            startX: e.clientX,
                            startY: e.clientY,
                            initStartTime: clip.startTime,
                            initDuration: clip.duration,
                            initFadeIn: clip.audio.fadeIn,
                            initFadeOut: clip.audio.fadeOut,
                            initTrackId: clip.trackId,
                            groupSnapshots,
                          });
                        }}
                        onJumpToKeyframe={(absTime) => setCurrentTime(absTime)}
                        onDeleteKeyframe={(kfId) => deleteKeyframe(clip.id, kfId)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Marquee Selection Rectangle (below z-40 sticky track headers) */}
            {marquee && (
              <div
                style={{
                  left: Math.max(TRACK_HEADER_WIDTH, Math.min(marquee.startX, marquee.currX)),
                  top: Math.min(marquee.startY, marquee.currY),
                  width: Math.abs(marquee.currX - marquee.startX),
                  height: Math.abs(marquee.currY - marquee.startY),
                }}
                className="pointer-events-none absolute z-20 border border-[#00C2D1] bg-[#00C2D1]/15"
              />
            )}

            {/* Magnetic Snap Vertical Guideline (strictly below z-40 sticky track headers) */}
            {snapGuideTime !== null && (
              <div
                style={{ left: TRACK_HEADER_WIDTH + snapGuideTime * timelineZoom }}
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#F59E0B] z-20"
              />
            )}

            {/* Vertical Playhead Line (strictly below z-40 sticky track headers so it hides cleanly on scroll) */}
            <div
              style={{ left: TRACK_HEADER_WIDTH + currentTime * timelineZoom }}
              className="pointer-events-none absolute top-0 bottom-0 z-20"
            >
              <div className="w-[1.5px] h-full bg-[#00C2D1] -ml-[0.5px]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

interface TimelineClipBlockProps {
  clip: Clip;
  track: Track;
  asset?: MediaAsset;
  zoom: number;
  isSelected: boolean;
  isDragging: boolean;
  colorClass: string;
  borderClass: string;
  onSelect: (additive: boolean) => void;
  onStartDrag: (mode: ClipDragAction['mode'], e: React.PointerEvent) => void;
  onJumpToKeyframe: (absTime: number) => void;
  onDeleteKeyframe: (kfId: string) => void;
}

const TimelineClipBlock: React.FC<TimelineClipBlockProps> = ({
  clip,
  asset,
  zoom,
  isSelected,
  isDragging,
  colorClass,
  borderClass,
  onSelect,
  onStartDrag,
  onJumpToKeyframe,
  onDeleteKeyframe,
}) => {
  const left = clip.startTime * zoom;
  const width = Math.max(16, clip.duration * zoom);
  const thumbs = asset?.thumbnails || (asset?.type === 'image' && asset.url ? [asset.url] : []);
  const waveform = asset?.waveform || [];

  const uniqueKfs = useMemo(() => {
    const map = new Map<string, { id: string; time: number; props: string[] }>();
    for (const kf of clip.keyframes) {
      const key = kf.time.toFixed(2);
      const ex = map.get(key);
      if (ex) ex.props.push(kf.property);
      else map.set(key, { id: kf.id, time: kf.time, props: [kf.property] });
    }
    return Array.from(map.values());
  }, [clip.keyframes]);

  const volDb = clip.audio.volume <= 0 ? '-∞' : `${(20 * Math.log10(clip.audio.volume / 100)).toFixed(1)}dB`;

  return (
    <div
      style={{ left, width }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.shiftKey || e.metaKey || e.ctrlKey) onSelect(true);
      }}
      onPointerDown={(e) => onStartDrag('move', e)}
      className={cn(
        'absolute top-1 bottom-1 rounded overflow-hidden border transition-shadow cursor-grab active:cursor-grabbing group/clip',
        colorClass,
        isSelected ? 'border-[#00C2D1] ring-1 ring-[#00C2D1] z-10' : borderClass,
        isDragging && 'opacity-90 shadow-lg z-20'
      )}
    >
      {/* Filmstrip thumbnails for video/image clips */}
      {(clip.type === 'video' || clip.type === 'image') && thumbs.length > 0 && (
        <div className="absolute inset-0 flex opacity-50 pointer-events-none overflow-hidden">
          {Array.from({ length: Math.max(1, Math.ceil(width / 64)) }).map((_, i) => (
            <img
              key={i}
              src={thumbs[i % thumbs.length]}
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-16 object-cover shrink-0"
            />
          ))}
        </div>
      )}

      {/* Broadcast-standard symmetric bipolar waveform canvas for audio clips */}
      {clip.type === 'audio' && waveform.length > 0 && (
        <AudioWaveformCanvas
          waveform={waveform}
          widthPx={width}
          volumePct={clip.audio.muted ? 0 : clip.audio.volume}
          fadeInSec={clip.audio.fadeIn}
          fadeOutSec={clip.audio.fadeOut}
          durationSec={clip.duration}
        />
      )}

      {/* Draggable Fade In / Fade Out Handles for audio clips */}
      {clip.type === 'audio' && (
        <>
          <div
            onPointerDown={(e) => onStartDrag('fade-in', e)}
            style={{ left: clamp(clip.audio.fadeIn * zoom, 5, width / 2) }}
            title={`Fade In: ${clip.audio.fadeIn}s (drag horizontally)`}
            className="absolute top-0.5 h-2.5 w-2.5 -ml-1 rounded-full bg-white border border-[#10B981] opacity-0 group-hover/clip:opacity-100 cursor-ew-resize z-20"
          />
          <div
            onPointerDown={(e) => onStartDrag('fade-out', e)}
            style={{ right: clamp(clip.audio.fadeOut * zoom, 5, width / 2) }}
            title={`Fade Out: ${clip.audio.fadeOut}s (drag horizontally)`}
            className="absolute top-0.5 h-2.5 w-2.5 -mr-1 rounded-full bg-white border border-[#10B981] opacity-0 group-hover/clip:opacity-100 cursor-ew-resize z-20"
          />
        </>
      )}

      {/* Clip Header Label */}
      <div className="relative z-10 px-2 pt-0.5 flex items-center justify-between gap-1 pointer-events-none">
        <span className="text-[10px] font-medium text-white truncate drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">
          {clip.speed.reverse ? '◀ ' : ''}
          {clip.speed.freezeFrameAt !== null ? '❄ ' : ''}
          {clip.name}
        </span>
        {clip.type === 'audio' && (
          <span className="text-[9px] font-mono text-[#A7F3D0] bg-black/50 px-1 rounded shrink-0">
            {volDb}
          </span>
        )}
        {clip.type !== 'audio' && clip.speed.rate !== 1 && (
          <span className="text-[9px] font-mono text-[#00C2D1] bg-black/55 px-1 rounded shrink-0">
            {clip.speed.rate}x
          </span>
        )}
      </div>

      {/* Transition Badges */}
      {clip.transitionIn && (
        <div
          title={`Transition In: ${clip.transitionIn.id} (${clip.transitionIn.duration}s)`}
          className="absolute left-0 bottom-0 h-3 px-1 bg-[#00C2D1]/85 text-[#081014] text-[8px] font-bold leading-3 pointer-events-none"
        >
          IN
        </div>
      )}
      {clip.transitionOut && (
        <div
          title={`Transition Out: ${clip.transitionOut.id} (${clip.transitionOut.duration}s)`}
          className="absolute right-0 bottom-0 h-3 px-1 bg-[#00C2D1]/85 text-[#081014] text-[8px] font-bold leading-3 pointer-events-none"
        >
          OUT
        </div>
      )}

      {/* Keyframe Diamonds */}
      {uniqueKfs.map((kf) => (
        <button
          key={kf.id}
          type="button"
          title={`Keyframe @ ${kf.time.toFixed(2)}s (${kf.props.join(', ')}) — Click to jump, Right-click to delete`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onJumpToKeyframe(clip.startTime + kf.time);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDeleteKeyframe(kf.id);
          }}
          style={{ left: clamp(kf.time * zoom, 4, width - 4) }}
          className="absolute bottom-1.5 -translate-x-1/2 z-20 h-2.5 w-2.5 rotate-45 bg-[#00C2D1] border border-[#081014] hover:scale-125 transition-transform cursor-pointer"
        />
      ))}

      {/* Left & Right Trim Handles */}
      <div
        onPointerDown={(e) => onStartDrag('trim-left', e)}
        className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#00C2D1]/75 z-20"
      />
      <div
        onPointerDown={(e) => onStartDrag('trim-right', e)}
        className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-[#00C2D1]/75 z-20"
      />
    </div>
  );
};
