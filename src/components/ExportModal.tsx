import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Film, XCircle } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type {
  ExportConfig,
  ExportFormat,
  ExportProgress,
  ExportQuality,
  ExportResolution,
} from '../types/editor';
import { runProjectExport } from '../engine/exportEngine';
import { formatDurationShort, getDimensionsForAspectRatio } from '../lib/utils';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/primitives';

const BITRATE_BY_QUALITY: Record<ExportQuality, number> = {
  low: 4,
  medium: 8,
  high: 16,
  ultra: 28,
};

export const ExportModal: React.FC = () => {
  const open = useEditorStore((s) => s.exportModalOpen);
  const setOpen = useEditorStore((s) => s.setExportModalOpen);
  const project = useEditorStore((s) => s.project);
  const getTimelineDuration = useEditorStore((s) => s.getTimelineDuration);

  const [config, setConfig] = useState<ExportConfig>({
    filename: project.name.replace(/[^a-z0-9-_]+/gi, '_') || 'kinetix_export',
    format: 'mp4',
    resolution: '1080p',
    fps: project.fps,
    quality: 'high',
    bitrateMbps: 16,
    includeAudio: true,
  });

  const [progress, setProgress] = useState<ExportProgress>({
    status: 'idle',
    progress: 0,
    currentFrame: 0,
    totalFrames: 0,
    etaSeconds: 0,
    message: '',
  });

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setConfig((prev) => ({
        ...prev,
        filename: project.name.replace(/[^a-z0-9-_]+/gi, '_') || 'kinetix_export',
        fps: project.fps,
      }));
    } else {
      if (progress.outputUrl) URL.revokeObjectURL(progress.outputUrl);
      setProgress({ status: 'idle', progress: 0, currentFrame: 0, totalFrames: 0, etaSeconds: 0, message: '' });
    }
  }, [open, project.name, project.fps]);

  const duration = getTimelineDuration();
  const dims = getDimensionsForAspectRatio(project.aspectRatio, config.resolution);
  const estSizeMb =
    config.format === 'wav'
      ? ((duration * 48000 * 4) / (1024 * 1024)).toFixed(1)
      : ((duration * config.bitrateMbps) / 8).toFixed(1);

  const isRunning =
    progress.status === 'preparing' ||
    progress.status === 'rendering' ||
    progress.status === 'encoding';

  const handleStartExport = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    if (progress.outputUrl) URL.revokeObjectURL(progress.outputUrl);

    try {
      const { blob, extension } = await runProjectExport(
        project,
        config,
        duration,
        (p) => setProgress(p),
        controller.signal
      );
      const url = URL.createObjectURL(blob);
      setProgress((prev) => ({
        ...prev,
        status: 'completed',
        progress: 100,
        outputUrl: url,
        outputSizeBytes: blob.size,
      }));

      // Trigger automatic browser download
      const a = document.createElement('a');
      a.href = url;
      a.download = `${config.filename || 'kinetix_cut'}.${extension}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed';
      setProgress((prev) => ({
        ...prev,
        status: controller.signal.aborted ? 'cancelled' : 'error',
        message: msg,
      }));
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isRunning && setOpen(next)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="h-4 w-4 text-[#00C2D1]" />
            <span>Export Project</span>
          </DialogTitle>
          <DialogDescription>
            100% client-side encoding via WebCodecs &amp; Web Audio API — no server upload.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 py-3 text-xs">
          <div className="space-y-1">
            <label className="text-[11px] text-[#9EA7B8]">File Name</label>
            <input
              type="text"
              disabled={isRunning}
              value={config.filename}
              onChange={(e) => setConfig({ ...config, filename: e.target.value })}
              className="h-8 w-full rounded-md border border-[#2A2F3D] bg-[#0E1015] px-2.5 text-xs text-white outline-none focus:border-[#00C2D1]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] text-[#9EA7B8]">Format</label>
              <Select
                disabled={isRunning}
                value={config.format}
                onValueChange={(v) => setConfig({ ...config, format: v as ExportFormat })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mp4">MP4 (H.264 / AVC)</SelectItem>
                  <SelectItem value="webm">WebM (VP9)</SelectItem>
                  <SelectItem value="gif">Animated GIF</SelectItem>
                  <SelectItem value="wav">Audio Only (WAV PCM)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[#9EA7B8]">Resolution</label>
              <Select
                disabled={isRunning || config.format === 'wav'}
                value={config.resolution}
                onValueChange={(v) => setConfig({ ...config, resolution: v as ExportResolution })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="720p">720p HD</SelectItem>
                  <SelectItem value="1080p">1080p Full HD</SelectItem>
                  <SelectItem value="2k">2K QHD (1440p)</SelectItem>
                  <SelectItem value="4k">4K UHD (2160p)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] text-[#9EA7B8]">Frame Rate</label>
              <Select
                disabled={isRunning || config.format === 'wav'}
                value={String(config.fps)}
                onValueChange={(v) => setConfig({ ...config, fps: Number(v) as 24 | 30 | 60 })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="24">24 fps</SelectItem>
                  <SelectItem value="30">30 fps</SelectItem>
                  <SelectItem value="60">60 fps</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[#9EA7B8]">Quality / Bitrate</label>
              <Select
                disabled={isRunning || config.format === 'wav' || config.format === 'gif'}
                value={config.quality}
                onValueChange={(v) => {
                  const q = v as ExportQuality;
                  setConfig({ ...config, quality: q, bitrateMbps: BITRATE_BY_QUALITY[q] });
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Compact (4 Mbps)</SelectItem>
                  <SelectItem value="medium">Standard (8 Mbps)</SelectItem>
                  <SelectItem value="high">High (16 Mbps)</SelectItem>
                  <SelectItem value="ultra">Master (28 Mbps)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Summary metadata row */}
          <div className="flex items-center justify-between pt-2 border-t border-[#232835] text-[11px] text-[#8E97A9] font-mono tabular-nums">
            <span>{config.format === 'wav' ? '48 kHz Stereo' : `${dims.width}×${dims.height} · ${config.fps}fps`}</span>
            <span>{formatDurationShort(duration)} · ~{estSizeMb} MB</span>
          </div>

          {/* Progress bar */}
          {progress.status !== 'idle' && (
            <div className="rounded-md border border-[#262C3A] bg-[#0E1015] p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#E5EAF2] flex items-center gap-1.5">
                  {progress.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />}
                  {(progress.status === 'error' || progress.status === 'cancelled') && (
                    <XCircle className="h-3.5 w-3.5 text-[#F87171]" />
                  )}
                  <span>{progress.message}</span>
                </span>
                <span className="font-mono tabular-nums text-[#00C2D1]">{progress.progress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#222735] overflow-hidden">
                <div
                  style={{ width: `${progress.progress}%` }}
                  className="h-full bg-[#00C2D1] transition-[width] duration-150"
                />
              </div>
              {isRunning && (
                <div className="flex justify-between text-[10px] font-mono text-[#7D8699] tabular-nums">
                  <span>Frame {progress.currentFrame} / {progress.totalFrames}</span>
                  <span>ETA ~{progress.etaSeconds}s</span>
                </div>
              )}
              {progress.status === 'completed' && progress.outputUrl && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] font-mono text-[#8E97A9]">
                    Output size: {((progress.outputSizeBytes || 0) / (1024 * 1024)).toFixed(2)} MB
                  </span>
                  <a
                    href={progress.outputUrl}
                    download={`${config.filename || 'kinetix_cut'}.${config.format === 'wav' ? 'wav' : config.format}`}
                    className="text-[11px] font-medium text-[#00C2D1] hover:underline"
                  >
                    Download again
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#232835]">
          {isRunning ? (
            <Button variant="destructive" size="default" onClick={handleCancel}>
              Cancel Render
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="default" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button variant="default" size="default" onClick={handleStartExport} className="gap-1.5">
                <Download className="h-3.5 w-3.5" />
                <span>Start Export</span>
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
