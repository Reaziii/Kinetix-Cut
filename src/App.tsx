import React, { useEffect, useRef, useState } from 'react';
import { useEditorStore } from './store/useEditorStore';
import {
  loadLatestProjectFromIndexedDB,
  loadMediaBinary,
  saveProjectToIndexedDB,
} from './lib/storage';
import { clamp } from './lib/utils';
import { TooltipProvider } from './components/ui/primitives';
import { TopHeader } from './components/TopHeader';
import { LeftSidebar } from './components/LeftSidebar';
import { PreviewViewport } from './components/PreviewViewport';
import { InspectorPanel } from './components/InspectorPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { ExportModal } from './components/ExportModal';
import { ShortcutsModal } from './components/ShortcutsModal';

export default function App() {
  const project = useEditorStore((s) => s.project);
  const toastMessage = useEditorStore((s) => s.toastMessage);
  const setAutoSaveStatus = useEditorStore((s) => s.setAutoSaveStatus);
  const loadProject = useEditorStore((s) => s.loadProject);

  // Resizable 4-panel workspace geometry
  const [leftWidth, setLeftWidth] = useState(306);
  const [rightWidth, setRightWidth] = useState(300);
  const [timelineHeight, setTimelineHeight] = useState(292);
  const [resizing, setResizing] = useState<'left' | 'right' | 'timeline' | null>(null);
  const hydratedRef = useRef(false);

  // Restore saved project from IndexedDB / OPFS on mount
  useEffect(() => {
    let active = true;
    (async () => {
      const saved = await loadLatestProjectFromIndexedDB();
      if (!active) return;
      if (saved && Array.isArray(saved.tracks) && saved.tracks.length > 0) {
        // Rehydrate any locally stored OPFS/IDB binary blobs to fresh ObjectURLs
        const hydratedAssets = await Promise.all(
          saved.mediaAssets.map(async (asset) => {
            if (!asset.isDemo && asset.url.startsWith('blob:')) {
              const blob = await loadMediaBinary(asset.id);
              if (blob) {
                const freshUrl = URL.createObjectURL(blob);
                return {
                  ...asset,
                  url: freshUrl,
                  thumbnails: asset.type === 'image' ? [freshUrl] : asset.thumbnails,
                };
              }
            }
            return asset;
          })
        );
        loadProject({ ...saved, mediaAssets: hydratedAssets });
      }
      hydratedRef.current = true;
    })();
    return () => {
      active = false;
    };
  }, [loadProject]);

  // Debounced auto-save to IndexedDB whenever project mutates
  useEffect(() => {
    if (!hydratedRef.current) return;
    setAutoSaveStatus('saving');
    const timer = setTimeout(async () => {
      await saveProjectToIndexedDB(project);
      setAutoSaveStatus('saved');
    }, 850);
    return () => clearTimeout(timer);
  }, [project, setAutoSaveStatus]);

  // Panel resize pointer loop
  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: PointerEvent) => {
      if (resizing === 'left') {
        setLeftWidth(clamp(e.clientX, 230, 440));
      } else if (resizing === 'right') {
        setRightWidth(clamp(window.innerWidth - e.clientX, 250, 440));
      } else if (resizing === 'timeline') {
        setTimelineHeight(clamp(window.innerHeight - e.clientY, 180, window.innerHeight - 240));
      }
    };
    const onUp = () => setResizing(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizing]);

  // Full NLE Global Keyboard Shortcuts Map
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditingField) return;

      const state = useEditorStore.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.code === 'Space') {
        e.preventDefault();
        state.togglePlay();
        return;
      }

      if (ctrl && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) useEditorStore.temporal.getState().redo();
        else useEditorStore.temporal.getState().undo();
        return;
      }

      if (ctrl && key === 'y') {
        e.preventDefault();
        useEditorStore.temporal.getState().redo();
        return;
      }

      if (ctrl && key === 'b') {
        e.preventDefault();
        state.splitClipAtTime();
        state.showToast('Split clip at playhead');
        return;
      }

      if (ctrl && key === 'd') {
        e.preventDefault();
        state.duplicateSelectedClips();
        return;
      }

      if (ctrl && key === 'c') {
        e.preventDefault();
        state.copySelectedClips();
        state.showToast('Copied selected clip(s)');
        return;
      }

      if (ctrl && key === 'v') {
        e.preventDefault();
        state.pasteClipsAtPlayhead();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        state.deleteSelectedClips(e.shiftKey);
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.stepFrames(e.shiftKey ? -10 : -1);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        state.stepFrames(e.shiftKey ? 10 : 1);
        return;
      }

      if (e.key === 'Home') {
        e.preventDefault();
        state.setCurrentTime(0);
        return;
      }

      if (e.key === 'End') {
        e.preventDefault();
        state.setCurrentTime(state.getTimelineDuration());
        return;
      }

      // J / K / L shuttle controls
      if (!ctrl && key === 'j') {
        e.preventDefault();
        const next = state.playbackRate < 0 ? Math.max(-4, state.playbackRate * 2) : -1;
        state.setPlaybackRate(next);
        return;
      }
      if (!ctrl && key === 'k') {
        e.preventDefault();
        state.setIsPlaying(false);
        return;
      }
      if (!ctrl && key === 'l') {
        e.preventDefault();
        const next = state.isPlaying && state.playbackRate > 0 ? Math.min(4, state.playbackRate * 2) : 1;
        state.setPlaybackRate(next);
        return;
      }

      if (!ctrl && key === 'm') {
        e.preventDefault();
        state.addMarker();
        state.showToast('Added marker');
        return;
      }

      if (!ctrl && key === 'n') {
        e.preventDefault();
        state.toggleSnap();
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        state.setTimelineZoom(state.timelineZoom + 18);
        return;
      }

      if (e.key === '-') {
        e.preventDefault();
        state.setTimelineZoom(state.timelineZoom - 18);
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        state.setShortcutsModalOpen(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <TooltipProvider delayDuration={250}>
      <div className="h-screen w-screen flex flex-col bg-[#0B0C0F] text-[#F1F3F7] overflow-hidden">
        {/* Top Header Bar */}
        <TopHeader />

        {/* Upper 3-Column Resizable Workspace */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <LeftSidebar width={leftWidth} />

          {/* Left Horizontal Resize Handle */}
          <div
            onPointerDown={() => setResizing('left')}
            className="w-1 shrink-0 bg-transparent hover:bg-[#00C2D1]/60 cursor-col-resize transition-colors z-20"
          />

          {/* Center Preview Viewport */}
          <PreviewViewport />

          {/* Right Horizontal Resize Handle */}
          <div
            onPointerDown={() => setResizing('right')}
            className="w-1 shrink-0 bg-transparent hover:bg-[#00C2D1]/60 cursor-col-resize transition-colors z-20"
          />

          {/* Right Context-Sensitive Inspector Panel */}
          <InspectorPanel width={rightWidth} />
        </div>

        {/* Vertical Timeline Resize Handle */}
        <div
          onPointerDown={() => setResizing('timeline')}
          className="h-1 shrink-0 bg-transparent hover:bg-[#00C2D1]/60 cursor-row-resize transition-colors z-20"
        />

        {/* Bottom Multi-Track Timeline */}
        <TimelinePanel height={timelineHeight} />

        {/* Modals */}
        <ExportModal />
        <ShortcutsModal />

        {/* Quiet transient toast feedback */}
        {toastMessage && (
          <div className="fixed bottom-4 right-4 z-50 rounded-md border border-[#2D3548] bg-[#161A23] px-3 py-2 text-xs font-medium text-[#E9EEF7] shadow-xl pointer-events-none">
            {toastMessage}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
