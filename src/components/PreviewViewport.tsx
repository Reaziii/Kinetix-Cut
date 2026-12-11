import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Grid,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  RotateCw,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { videoCompositor } from '../engine/webglCompositor';
import { audioEngine, type AudioMeterReading } from '../engine/audioEngine';
import { clamp, evaluateKeyframeProperty, formatTimecode } from '../lib/utils';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui/primitives';

type DragMode =
  | null
  | {
      type: 'move' | 'scale' | 'rotate';
      corner?: 'tl' | 'tr' | 'bl' | 'br';
      startX: number;
      startY: number;
      initX: number;
      initY: number;
      initScaleX: number;
      initScaleY: number;
      initRot: number;
      centerX: number;
      centerY: number;
    };

export const PreviewViewport: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const playbackRate = useEditorStore((s) => s.playbackRate);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const safeAreaGuides = useEditorStore((s) => s.safeAreaGuides);
  const viewportZoom = useEditorStore((s) => s.viewportZoom);

  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const stepFrames = useEditorStore((s) => s.stepFrames);
  const toggleSafeAreaGuides = useEditorStore((s) => s.toggleSafeAreaGuides);
  const setViewportZoom = useEditorStore((s) => s.setViewportZoom);
  const updateClip = useEditorStore((s) => s.updateClip);
  const getTimelineDuration = useEditorStore((s) => s.getTimelineDuration);

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stageSize, setStageSize] = useState({ w: 640, h: 360 });
  const [dragState, setDragState] = useState<DragMode>(null);
  const [meter, setMeter] = useState<AudioMeterReading>({
    leftDb: -60,
    rightDb: -60,
    peakDb: -60,
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  });

  const totalDuration = getTimelineDuration();

  // Compute fitted display size for preview canvas
  useEffect(() => {
    const updateSize = () => {
      if (!stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const pad = 28;
      const availW = Math.max(160, rect.width - pad * 2);
      const availH = Math.max(120, rect.height - pad * 2);
      const aspect = project.width / Math.max(1, project.height);

      let w = availW;
      let h = w / aspect;
      if (h > availH) {
        h = availH;
        w = h * aspect;
      }

      if (viewportZoom !== 'fit') {
        w *= viewportZoom;
        h *= viewportZoom;
      }
      setStageSize({ w: Math.round(w), h: Math.round(h) });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [project.width, project.height, viewportZoom]);

  // 60fps real-time playback RAF loop & Web Audio sync
  useEffect(() => {
    if (!isPlaying) {
      audioEngine.stopAll();
      videoCompositor.pauseAllVideos();
      return;
    }

    const startStoreTime = useEditorStore.getState().currentTime;
    audioEngine.startPlayback(useEditorStore.getState().project, startStoreTime, playbackRate);

    let lastTick = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTick) / 1000);
      lastTick = now;
      const state = useEditorStore.getState();
      if (!state.isPlaying) return;

      const dur = state.getTimelineDuration();
      const nextTime = state.currentTime + dt * state.playbackRate;

      if (nextTime >= dur && state.playbackRate > 0) {
        state.setCurrentTime(dur);
        state.setIsPlaying(false);
        return;
      }
      if (nextTime <= 0 && state.playbackRate < 0) {
        state.setCurrentTime(0);
        state.setIsPlaying(false);
        return;
      }

      state.setCurrentTime(nextTime);
      setMeter(audioEngine.getMeterReading());
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      audioEngine.stopAll();
      videoCompositor.pauseAllVideos();
      setMeter({ leftDb: -60, rightDb: -60, peakDb: -60, bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
    };
  }, [isPlaying, playbackRate]);

  // Reactive live audio synchronization: deleting, muting, soloing, trimming, moving,
  // or adjusting volume/EQ on clips while playing immediately updates or silences audio!
  useEffect(() => {
    if (!isPlaying) return;
    const state = useEditorStore.getState();
    audioEngine.syncLivePlayback(state.project, state.currentTime, state.playbackRate);
  }, [project.clips, project.tracks, isPlaying]);

  // Render composite frame whenever project state or playhead updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Render internal resolution capped cleanly at 1280px max dimension for silky 60fps preview
    const scale = Math.min(1, 1280 / Math.max(project.width, project.height));
    const rw = Math.max(320, Math.round((project.width * scale) / 2) * 2);
    const rh = Math.max(180, Math.round((project.height * scale) / 2) * 2);
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw;
      canvas.height = rh;
    }

    videoCompositor.renderFrame(canvas, project, currentTime, {
      isPlaying,
      selectedClipId: selectedClipIds[0] ?? null,
      safeAreaGuides,
    });
  }, [project, currentTime, isPlaying, selectedClipIds, safeAreaGuides]);

  // Re-render once images finish loading
  useEffect(() => {
    const timer = setTimeout(() => {
      if (canvasRef.current) {
        videoCompositor.renderFrame(canvasRef.current, useEditorStore.getState().project, useEditorStore.getState().currentTime, {
          isPlaying: useEditorStore.getState().isPlaying,
          safeAreaGuides: useEditorStore.getState().safeAreaGuides,
        });
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [project.mediaAssets.length]);

  // Selected visual clip for interactive bounding box overlay
  const selectedClip = project.clips.find(
    (c) =>
      c.id === selectedClipIds[0] &&
      c.type !== 'audio' &&
      c.type !== 'effect' &&
      c.type !== 'adjustment' &&
      currentTime >= c.startTime &&
      currentTime <= c.startTime + c.duration
  );

  // Interactive pointer handlers for move / scale / rotate on bounding box
  useEffect(() => {
    if (!dragState || !selectedClip) return;

    const handleMove = (e: PointerEvent) => {
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;

      if (dragState.type === 'move') {
        let nextX = dragState.initX + (dx / Math.max(1, stageSize.w)) * 100;
        let nextY = dragState.initY + (dy / Math.max(1, stageSize.h)) * 100;
        // Soft center magnetic snap
        if (Math.abs(nextX) < 1.2) nextX = 0;
        if (Math.abs(nextY) < 1.2) nextY = 0;
        updateClip(selectedClip.id, (c) => {
          c.transform.x = Number(clamp(nextX, -120, 120).toFixed(2));
          c.transform.y = Number(clamp(nextY, -120, 120).toFixed(2));
        });
      } else if (dragState.type === 'scale') {
        const signX = dragState.corner === 'tl' || dragState.corner === 'bl' ? -1 : 1;
        const signY = dragState.corner === 'tl' || dragState.corner === 'tr' ? -1 : 1;
        const delta = (dx * signX + dy * signY) / Math.max(120, stageSize.w);
        const factor = clamp(1 + delta * 1.4, 0.08, 5);
        updateClip(selectedClip.id, (c) => {
          c.transform.scaleX = Number(clamp(dragState.initScaleX * factor, 0.08, 6).toFixed(3));
          c.transform.scaleY = Number(clamp(dragState.initScaleY * factor, 0.08, 6).toFixed(3));
        });
      } else if (dragState.type === 'rotate') {
        const angle =
          (Math.atan2(e.clientY - dragState.centerY, e.clientX - dragState.centerX) * 180) / Math.PI + 90;
        let snapped = angle;
        for (const cardinal of [0, 90, 180, -90, -180]) {
          if (Math.abs(angle - cardinal) < 4) snapped = cardinal;
        }
        updateClip(selectedClip.id, (c) => {
          c.transform.rotation = Math.round(snapped);
        });
      }
    };

    const handleUp = () => setDragState(null);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragState, selectedClip, stageSize, updateClip]);

  const handleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      containerRef.current.requestFullscreen?.().catch(() => {});
    }
  };

  // Compute bounding box geometry in stage CSS pixels
  const boxStyle = (() => {
    if (!selectedClip) return null;
    const localTime = currentTime - selectedClip.startTime;
    const x = evaluateKeyframeProperty(selectedClip.keyframes, 'x', localTime, selectedClip.transform.x);
    const y = evaluateKeyframeProperty(selectedClip.keyframes, 'y', localTime, selectedClip.transform.y);
    const sx = evaluateKeyframeProperty(selectedClip.keyframes, 'scaleX', localTime, selectedClip.transform.scaleX);
    const sy = evaluateKeyframeProperty(selectedClip.keyframes, 'scaleY', localTime, selectedClip.transform.scaleY);
    const rot = evaluateKeyframeProperty(selectedClip.keyframes, 'rotation', localTime, selectedClip.transform.rotation);

    const isTextOrSticker = selectedClip.type === 'text' || selectedClip.type === 'caption' || selectedClip.type === 'sticker';
    const baseW = isTextOrSticker ? stageSize.w * 0.56 : stageSize.w;
    const baseH = isTextOrSticker ? stageSize.h * 0.22 : stageSize.h;
    const boxW = Math.max(40, baseW * sx);
    const boxH = Math.max(28, baseH * sy);
    const left = stageSize.w * 0.5 + (x / 100) * stageSize.w - boxW / 2;
    const top = stageSize.h * 0.5 + (y / 100) * stageSize.h - boxH / 2;

    return { left, top, width: boxW, height: boxH, rotation: rot, x, y, sx, sy };
  })();

  return (
    <section ref={containerRef} className="flex-1 min-w-0 h-full flex flex-col bg-[#0B0C0F] select-none overflow-hidden">
      {/* Canvas Stage */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto p-4"
      >
        <div
          style={{ width: stageSize.w, height: stageSize.h }}
          className="relative bg-checkerboard shadow-[0_0_0_1px_rgba(255,255,255,0.08)] overflow-hidden shrink-0"
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full block"
          />

          {/* Interactive Transform Bounding Box */}
          {boxStyle && selectedClip && !isPlaying && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                setDragState({
                  type: 'move',
                  startX: e.clientX,
                  startY: e.clientY,
                  initX: boxStyle.x,
                  initY: boxStyle.y,
                  initScaleX: boxStyle.sx,
                  initScaleY: boxStyle.sy,
                  initRot: boxStyle.rotation,
                  centerX: 0,
                  centerY: 0,
                });
              }}
              style={{
                left: boxStyle.left,
                top: boxStyle.top,
                width: boxStyle.width,
                height: boxStyle.height,
                transform: `rotate(${boxStyle.rotation}deg)`,
              }}
              className="absolute border border-[#00C2D1] cursor-move group"
            >
              {/* Top Rotation Handle */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const parentRect = e.currentTarget.parentElement!.getBoundingClientRect();
                  setDragState({
                    type: 'rotate',
                    startX: e.clientX,
                    startY: e.clientY,
                    initX: boxStyle.x,
                    initY: boxStyle.y,
                    initScaleX: boxStyle.sx,
                    initScaleY: boxStyle.sy,
                    initRot: boxStyle.rotation,
                    centerX: parentRect.left + parentRect.width / 2,
                    centerY: parentRect.top + parentRect.height / 2,
                  });
                }}
                title="Drag to rotate"
                className="absolute -top-7 left-1/2 -translate-x-1/2 h-5 w-5 rounded-full bg-[#13161E] border border-[#00C2D1] text-[#00C2D1] flex items-center justify-center cursor-grab shadow"
              >
                <RotateCw className="h-2.5 w-2.5" />
              </div>
              <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-px h-2.5 bg-[#00C2D1]" />

              {/* 4 Corner Scale Handles */}
              {(['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
                <div
                  key={corner}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragState({
                      type: 'scale',
                      corner,
                      startX: e.clientX,
                      startY: e.clientY,
                      initX: boxStyle.x,
                      initY: boxStyle.y,
                      initScaleX: boxStyle.sx,
                      initScaleY: boxStyle.sy,
                      initRot: boxStyle.rotation,
                      centerX: 0,
                      centerY: 0,
                    });
                  }}
                  className={
                    'absolute h-2.5 w-2.5 rounded-full bg-white border-2 border-[#00C2D1] ' +
                    (corner === 'tl'
                      ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                      : corner === 'tr'
                      ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                      : corner === 'bl'
                      ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                      : '-bottom-1.5 -right-1.5 cursor-nwse-resize')
                  }
                />
              ))}
            </div>
          )}

          {/* Center Crosshair Snap Guide while dragging */}
          {dragState?.type === 'move' && (
            <>
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[#00C2D1]/40" />
              <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-[#00C2D1]/40" />
            </>
          )}
        </div>
      </div>

      {/* Bottom Transport & Player Controls Bar */}
      <div className="h-10 shrink-0 bg-[#12141A] border-t border-[#222633] px-3 flex items-center justify-between gap-3">
        {/* Timecode Display */}
        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums min-w-[165px]">
          <span className="text-[#00C2D1] font-medium">
            {formatTimecode(currentTime, project.fps)}
          </span>
          <span className="text-[#596275]">/</span>
          <span className="text-[#8B95A7]">{formatTimecode(totalDuration, project.fps)}</span>
          {playbackRate !== 1 && (
            <span className="ml-1 text-[10px] text-[#F59E0B]">{playbackRate}x</span>
          )}
        </div>

        {/* Center Playback Buttons */}
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={() => setCurrentTime(0)} aria-label="Jump to start">
                <SkipBack className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Jump to Start (Home)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={() => stepFrames(-1)} aria-label="Previous frame">
                <ChevronLeft className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Previous Frame (Left Arrow)</TooltipContent>
          </Tooltip>

          <Button
            variant="default"
            size="icon"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="h-7 w-7 rounded-full mx-1"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
            )}
          </Button>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={() => stepFrames(1)} aria-label="Next frame">
                <ChevronRight className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Next Frame (Right Arrow)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setCurrentTime(totalDuration)}
                aria-label="Jump to end"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Jump to End (End)</TooltipContent>
          </Tooltip>
        </div>

        {/* Right Canvas Tools: Live Stereo VU dBFS Meter, Safe Guides, Zoom, Fullscreen */}
        <div className="flex items-center gap-2 min-w-[235px] justify-end">
          {/* Compact Broadcast Stereo VU Meter (-60 to 0 dBFS) */}
          <div
            title={`Master Output: L ${meter.leftDb.toFixed(1)} dBFS / R ${meter.rightDb.toFixed(1)} dBFS (48 kHz)`}
            className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded bg-[#0D0F14] border border-[#222734]"
          >
            <div className="flex flex-col gap-[2px] w-14">
              {[meter.leftDb, meter.rightDb].map((db, ch) => {
                const pct = clamp(((db + 60) / 60) * 100, 0, 100);
                const barColor =
                  db > -3 ? 'bg-[#EF4444]' : db > -12 ? 'bg-[#F59E0B]' : 'bg-[#10B981]';
                return (
                  <div key={ch} className="h-[3px] w-full bg-[#1C212D] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full transition-[width] duration-75 ${barColor}`}
                    />
                  </div>
                );
              })}
            </div>
            <span className="text-[10px] font-mono tabular-nums text-[#8F99AC] w-9 text-right">
              {meter.peakDb <= -58 ? '-∞' : `${Math.round(meter.peakDb)}dB`}
            </span>
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={safeAreaGuides ? 'secondary' : 'ghost'}
                size="icon-sm"
                onClick={toggleSafeAreaGuides}
                aria-label="Toggle safe area guides"
                className={safeAreaGuides ? 'text-[#00C2D1] border-[#00C2D1]/40' : ''}
              >
                <Grid className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Safe Area & Rule of Thirds Guides</TooltipContent>
          </Tooltip>

          <Select
            value={String(viewportZoom)}
            onValueChange={(v) => setViewportZoom(v === 'fit' ? 'fit' : (Number(v) as 0.5 | 1 | 1.5 | 2))}
          >
            <SelectTrigger className="w-[72px] h-6 text-[11px] font-mono px-2">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fit">Fit</SelectItem>
              <SelectItem value="0.5">50%</SelectItem>
              <SelectItem value="1">100%</SelectItem>
              <SelectItem value="1.5">150%</SelectItem>
              <SelectItem value="2">200%</SelectItem>
            </SelectContent>
          </Select>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={handleFullscreen} aria-label="Fullscreen">
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Fullscreen Preview</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </section>
  );
};
