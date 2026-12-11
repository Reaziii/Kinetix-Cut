import React, { useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  Keyboard,
  Redo2,
  RotateCcw,
  Save,
  Undo2,
  Clapperboard,
  ChevronDown,
} from 'lucide-react';
import { useStore } from 'zustand';
import { useEditorStore } from '../store/useEditorStore';
import type { AspectRatio, ProjectData } from '../types/editor';
import { downloadProjectJSON } from '../lib/storage';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './ui/primitives';

export const TopHeader: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const autoSaveStatus = useEditorStore((s) => s.autoSaveStatus);
  const setProjectName = useEditorStore((s) => s.setProjectName);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const loadProject = useEditorStore((s) => s.loadProject);
  const resetProject = useEditorStore((s) => s.resetProject);
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen);
  const setShortcutsModalOpen = useEditorStore((s) => s.setShortcutsModalOpen);
  const showToast = useEditorStore((s) => s.showToast);

  const pastStates = useStore(useEditorStore.temporal, (s) => s.pastStates);
  const futureStates = useStore(useEditorStore.temporal, (s) => s.futureStates);
  const undo = () => useEditorStore.temporal.getState().undo();
  const redo = () => useEditorStore.temporal.getState().redo();

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.name);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== project.name) {
      setProjectName(trimmed);
    } else {
      setTitleDraft(project.name);
    }
  };

  const handleImportProjectJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ProjectData;
        if (parsed && Array.isArray(parsed.tracks) && Array.isArray(parsed.clips)) {
          loadProject(parsed);
          showToast(`Loaded project "${parsed.name}"`);
        } else {
          showToast('Invalid project JSON structure');
        }
      } catch {
        showToast('Could not parse project file');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <header className="h-12 shrink-0 bg-[#13151A] border-b border-[#232734] px-3.5 flex items-center justify-between gap-4 select-none">
      {/* Left Zone: Brand + Project Menu + Editable Title */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="h-7 w-7 rounded-md bg-[#00C2D1]/15 border border-[#00C2D1]/35 flex items-center justify-center">
            <Clapperboard className="h-3.5 w-3.5 text-[#00C2D1]" />
          </div>
          <span className="text-sm font-bold tracking-tight text-[#F4F6FA] whitespace-nowrap">
            Kinetix Cut
          </span>
        </div>

        <span className="h-4 w-px bg-[#262B38] shrink-0" />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="text-[#B8C0CF] gap-1 px-2">
              <span>Project</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem
              onClick={() => {
                downloadProjectJSON(project);
                showToast('Exported project JSON');
              }}
            >
              <Save className="h-3.5 w-3.5 text-[#8D96A8]" />
              <span>Save Project JSON</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
              <FolderOpen className="h-3.5 w-3.5 text-[#8D96A8]" />
              <span>Import Project JSON</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                resetProject();
                showToast('Reset to starter director cut');
              }}
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#8D96A8]" />
              <span>Reset Starter Project</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportProjectJson}
        />

        {editingTitle ? (
          <input
            autoFocus
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTitle();
              if (e.key === 'Escape') {
                setTitleDraft(project.name);
                setEditingTitle(false);
              }
            }}
            className="h-7 w-56 rounded border border-[#00C2D1] bg-[#0D0F14] px-2 text-xs font-medium text-white outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setTitleDraft(project.name);
              setEditingTitle(true);
            }}
            title="Click to rename project"
            className="max-w-[220px] truncate rounded px-2 py-1 text-xs font-medium text-[#D9E0EC] hover:bg-[#1D212B] transition-colors cursor-pointer"
          >
            {project.name}
          </button>
        )}

        <span className="hidden lg:inline-block text-[11px] text-[#7A8499] whitespace-nowrap">
          {autoSaveStatus === 'saving'
            ? 'Saving locally…'
            : autoSaveStatus === 'saved'
            ? 'Saved locally'
            : 'Unsaved changes'}
        </span>
      </div>

      {/* Center Zone: Undo/Redo + Aspect Ratio */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-0.5 border border-[#242936] rounded-md p-0.5 bg-[#0E1015]">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={undo}
                disabled={pastStates.length === 0}
                aria-label="Undo"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Undo (Ctrl+Z)</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={redo}
                disabled={futureStates.length === 0}
                aria-label="Redo"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Redo (Ctrl+Y)</TooltipContent>
          </Tooltip>
        </div>

        <Select
          value={project.aspectRatio}
          onValueChange={(v) => {
            setAspectRatio(v as AspectRatio);
            showToast(`Canvas ratio set to ${v}`);
          }}
        >
          <SelectTrigger className="w-[104px] h-7 text-[11px] font-mono tabular-nums">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="16:9">16:9 Wide</SelectItem>
            <SelectItem value="9:16">9:16 Vertical</SelectItem>
            <SelectItem value="1:1">1:1 Square</SelectItem>
            <SelectItem value="4:5">4:5 Portrait</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Right Zone: Shortcuts + Export CTA */}
      <div className="flex items-center gap-2 shrink-0">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShortcutsModalOpen(true)}
              aria-label="Keyboard Shortcuts"
            >
              <Keyboard className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Keyboard Shortcuts (?)</TooltipContent>
        </Tooltip>

        <Button
          variant="default"
          size="default"
          onClick={() => setExportModalOpen(true)}
          className="h-8 px-4 gap-1.5"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export</span>
        </Button>
      </div>
    </header>
  );
};
