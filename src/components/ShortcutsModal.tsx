import React from 'react';
import { Keyboard } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/primitives';

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<{ keys: string; desc: string }> }> = [
  {
    title: 'Transport & Playback',
    items: [
      { keys: 'Space', desc: 'Play / Pause' },
      { keys: 'J / K / L', desc: 'Shuttle Reverse / Pause / Forward (1x–4x)' },
      { keys: 'Left / Right', desc: 'Step 1 Frame Backward / Forward' },
      { keys: 'Home / End', desc: 'Jump to Timeline Start / End' },
    ],
  },
  {
    title: 'Timeline Editing',
    items: [
      { keys: 'Ctrl + B', desc: 'Split Clip at Playhead' },
      { keys: 'Delete / Backspace', desc: 'Delete Selected Clip(s)' },
      { keys: 'Shift + Delete', desc: 'Ripple Delete Selected Clip(s)' },
      { keys: 'Ctrl + D', desc: 'Duplicate Selected Clip(s)' },
      { keys: 'Ctrl + C / V', desc: 'Copy / Paste Clip at Playhead' },
      { keys: 'M', desc: 'Add Timeline Marker at Playhead' },
      { keys: 'N', desc: 'Toggle Magnetic Snapping' },
    ],
  },
  {
    title: 'History & View',
    items: [
      { keys: 'Ctrl + Z', desc: 'Undo' },
      { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: 'Redo' },
      { keys: '+ / -', desc: 'Zoom In / Out Timeline' },
      { keys: '?', desc: 'Open Keyboard Shortcuts' },
    ],
  },
];

export const ShortcutsModal: React.FC = () => {
  const open = useEditorStore((s) => s.shortcutsModalOpen);
  const setOpen = useEditorStore((s) => s.setShortcutsModalOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[#00C2D1]" />
            <span>Keyboard Shortcuts</span>
          </DialogTitle>
          <DialogDescription>Pro non-linear editing hotkeys active across the workspace.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-3 max-h-[62vh] overflow-y-auto pr-1">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <h3 className="text-[11px] font-semibold text-[#00C2D1]">{group.title}</h3>
              <div className="divide-y divide-[#202430] border border-[#232835] rounded-md bg-[#0E1015]">
                {group.items.map((item) => (
                  <div key={item.keys} className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="text-[#CBD3E1]">{item.desc}</span>
                    <kbd className="font-mono text-[11px] text-[#E8EDF5] bg-[#1B1F2A] border border-[#2F3647] rounded px-1.5 py-0.5">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
