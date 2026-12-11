import React, { useState } from 'react';
import {
  Activity,
  Diamond,
  FlipHorizontal,
  FlipVertical,
  Link2,
  Link2Off,
  RotateCcw,
  RotateCw,
  Trash2,
  Unlink,
  Wand2,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type {
  BlendMode,
  Clip,
  EasingType,
  EqPresetId,
  KeyframeProperty,
  MaskType,
  TextAnimationId,
  VideoEffectId,
  VoiceEffectId,
} from '../types/editor';
import { EFFECT_CATALOG_MAP, VIDEO_EFFECTS_CATALOG } from '../data/effectsCatalog';
import { buildWordTimings, cn, evaluateKeyframeProperty } from '../lib/utils';
import { audioEngine, EQ_PRESET_BANDS, ISO_EQ_LABELS } from '../engine/audioEngine';
import { runBackgroundRemovalHook } from '../engine/aiHooks';
import { SpeedCurveEditor } from './SpeedCurveEditor';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from './ui/primitives';

const FONTS = [
  'Plus Jakarta Sans',
  'Oswald',
  'Playfair Display',
  'Bricolage Grotesque',
  'Outfit',
  'DM Sans',
  'JetBrains Mono',
];

interface ParamRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
  keyframe?: {
    active: boolean;
    onToggle: () => void;
  };
}

const ParamRow: React.FC<ParamRowProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
  keyframe,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-[#AEB7C7]">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] font-mono tabular-nums text-[#E5EAF2] min-w-[42px] text-right">
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(2)}
          {suffix}
        </span>
        {keyframe && (
          <button
            type="button"
            onClick={keyframe.onToggle}
            title="Add/update keyframe at playhead"
            className={cn(
              'p-0.5 rounded transition-colors cursor-pointer',
              keyframe.active ? 'text-[#00C2D1]' : 'text-[#626B7E] hover:text-[#B9C2D4]'
            )}
          >
            <Diamond className={cn('h-3 w-3', keyframe.active && 'fill-current')} />
          </button>
        )}
      </div>
    </div>
    <Slider min={min} max={max} step={step} value={[value]} onValueChange={([v]) => onChange(v)} />
  </div>
);

export const InspectorPanel: React.FC<{ width: number }> = ({ width }) => {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const activeTab = useEditorStore((s) => s.activeInspectorTab);
  const setActiveTab = useEditorStore((s) => s.setActiveInspectorTab);
  const updateClip = useEditorStore((s) => s.updateClip);
  const addOrUpdateKeyframe = useEditorStore((s) => s.addOrUpdateKeyframe);
  const deleteKeyframe = useEditorStore((s) => s.deleteKeyframe);
  const updateKeyframeEasing = useEditorStore((s) => s.updateKeyframeEasing);
  const extractAudioFromSelectedClip = useEditorStore((s) => s.extractAudioFromSelectedClip);
  const addBeatMarkersFromClip = useEditorStore((s) => s.addBeatMarkersFromClip);
  const setFps = useEditorStore((s) => s.setFps);
  const setBackgroundColor = useEditorStore((s) => s.setBackgroundColor);
  const showToast = useEditorStore((s) => s.showToast);

  const [busyAction, setBusyAction] = useState(false);

  const clip: Clip | undefined = project.clips.find((c) => c.id === selectedClipIds[0]);

  // Empty state: Canvas / Project settings
  if (!clip) {
    return (
      <aside
        style={{ width }}
        className="h-full shrink-0 bg-[#13151A] border-l border-[#232734] flex flex-col select-none overflow-hidden"
      >
        <div className="h-9 px-3.5 border-b border-[#222633] flex items-center justify-between">
          <span className="text-xs font-semibold text-[#E8EDF5]">Project Canvas</span>
          <span className="text-[11px] font-mono text-[#7C869A] tabular-nums">
            {project.width}×{project.height}
          </span>
        </div>
        <div className="p-3.5 space-y-4 overflow-y-auto text-xs">
          <div className="space-y-1.5">
            <label className="text-[11px] text-[#9EA7B8]">Frame Rate</label>
            <Select value={String(project.fps)} onValueChange={(v) => setFps(Number(v) as 24 | 30 | 60)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="24">24 fps (Cinema)</SelectItem>
                <SelectItem value="30">30 fps (Standard)</SelectItem>
                <SelectItem value="60">60 fps (Smooth)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] text-[#9EA7B8]">Canvas Background</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={project.backgroundColor}
                onChange={(e) => setBackgroundColor(e.target.value)}
                className="h-7 w-10 rounded border border-[#2C3242] bg-[#0E1015] cursor-pointer"
              />
              <span className="font-mono text-[11px] text-[#C8D0DF] uppercase">
                {project.backgroundColor}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#222633] text-[11px] text-[#838C9E] leading-relaxed">
            Select any clip on the timeline to inspect Transform, Keyframes, Chroma Key, Masks, Speed Curve, Color Grading, Text Styling, or Audio Effects.
          </div>
        </div>
      </aside>
    );
  }

  const localTime = Math.max(0, Math.min(clip.duration, currentTime - clip.startTime));

  const hasKfAtNow = (prop: KeyframeProperty) =>
    clip.keyframes.some((k) => k.property === prop && Math.abs(k.time - localTime) < 0.08);

  const toggleKf = (prop: KeyframeProperty, value: number) => {
    const existing = clip.keyframes.find((k) => k.property === prop && Math.abs(k.time - localTime) < 0.08);
    if (existing) {
      deleteKeyframe(clip.id, existing.id);
      showToast(`Removed ${prop} keyframe`);
    } else {
      addOrUpdateKeyframe(clip.id, prop, value, localTime);
      showToast(`Added ${prop} keyframe @ ${localTime.toFixed(2)}s`);
    }
  };

  // Determine available tabs based on selected clip type
  const tabDefs: Array<{ id: string; label: string }> = (() => {
    if (clip.type === 'audio') {
      return [
        { id: 'audio', label: 'Audio' },
        { id: 'speed', label: 'Speed' },
        { id: 'keyframes', label: 'Keys' },
      ];
    }
    if (clip.type === 'text' || clip.type === 'caption') {
      return [
        { id: 'text', label: 'Text' },
        { id: 'basic', label: 'Basic' },
        { id: 'animation', label: 'Anim' },
        { id: 'keyframes', label: 'Keys' },
      ];
    }
    if (clip.type === 'effect') {
      return [{ id: 'effect', label: 'Effect' }];
    }
    if (clip.type === 'adjustment') {
      return [{ id: 'color', label: 'Color' }];
    }
    return [
      { id: 'basic', label: 'Basic' },
      { id: 'effect', label: 'FX' },
      { id: 'cutout', label: 'Cutout' },
      { id: 'mask', label: 'Mask' },
      { id: 'color', label: 'Color' },
      { id: 'speed', label: 'Speed' },
      { id: 'animation', label: 'Anim' },
      ...(clip.type === 'video' ? [{ id: 'audio', label: 'Audio' }] : []),
      { id: 'keyframes', label: 'Keys' },
    ];
  })();

  const currentTabValue = tabDefs.some((t) => t.id === activeTab) ? activeTab : tabDefs[0].id;

  const evalX = evaluateKeyframeProperty(clip.keyframes, 'x', localTime, clip.transform.x);
  const evalY = evaluateKeyframeProperty(clip.keyframes, 'y', localTime, clip.transform.y);
  const evalSX = evaluateKeyframeProperty(clip.keyframes, 'scaleX', localTime, clip.transform.scaleX);
  const evalSY = evaluateKeyframeProperty(clip.keyframes, 'scaleY', localTime, clip.transform.scaleY);
  const evalRot = evaluateKeyframeProperty(clip.keyframes, 'rotation', localTime, clip.transform.rotation);
  const evalOp = evaluateKeyframeProperty(clip.keyframes, 'opacity', localTime, clip.transform.opacity);

  const handleDetectBeats = async () => {
    const asset = clip.assetId ? project.mediaAssets.find((a) => a.id === clip.assetId) : undefined;
    if (!asset) return;
    setBusyAction(true);
    try {
      const res = await audioEngine.extractWaveformAndBeats(asset);
      if (res && res.beats.length > 0) {
        addBeatMarkersFromClip(clip.id, res.beats);
        showToast(`Marked ${res.beats.length} beats (~${res.bpm} BPM)`);
      } else {
        showToast('No strong beat transients detected');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleAiBackgroundRemoval = async () => {
    setBusyAction(true);
    try {
      const res = await runBackgroundRemovalHook(clip);
      updateClip(clip.id, (c) => {
        if (res.useChroma) {
          c.chromaKey.enabled = true;
          c.chromaKey.strength = 42;
          c.chromaKey.spillSuppression = 55;
        } else {
          c.chromaKey.aiMatteEnabled = !c.chromaKey.aiMatteEnabled;
        }
      });
      showToast(res.useChroma ? 'Green screen matte applied' : 'Toggled client-side subject cutout');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <aside
      style={{ width }}
      className="h-full shrink-0 bg-[#13151A] border-l border-[#232734] flex flex-col select-none overflow-hidden"
    >
      {/* Inspector Header */}
      <div className="h-9 px-3 border-b border-[#222633] flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-semibold text-[#E8EDF5] truncate">{clip.name}</span>
        <span className="text-[10px] font-mono text-[#7E889B] uppercase shrink-0">{clip.type}</span>
      </div>

      <Tabs value={currentTabValue} onValueChange={setActiveTab} className="flex-1 min-h-0 flex flex-col">
        <div className="px-2.5 pt-2 pb-1.5 border-b border-[#202430] shrink-0 overflow-x-auto">
          <TabsList className="w-full justify-start">
            {tabDefs.map((t) => (
              <TabsTrigger key={t.id} value={t.id} className="px-2">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
          {/* BASIC / TRANSFORM / CROP */}
          <TabsContent value="basic" className="space-y-4 mt-0">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#D6DDEA]">Transform</span>
                <button
                  type="button"
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.transform.x = 0;
                      c.transform.y = 0;
                      c.transform.scaleX = 1;
                      c.transform.scaleY = 1;
                      c.transform.rotation = 0;
                      c.transform.opacity = 100;
                      c.transform.flipH = false;
                      c.transform.flipV = false;
                    })
                  }
                  className="text-[10px] text-[#7D879A] hover:text-[#00C2D1] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              </div>

              <ParamRow
                label="Position X"
                value={evalX}
                min={-100}
                max={100}
                step={0.5}
                suffix="%"
                onChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.transform.x = v;
                  })
                }
                keyframe={{ active: hasKfAtNow('x'), onToggle: () => toggleKf('x', evalX) }}
              />
              <ParamRow
                label="Position Y"
                value={evalY}
                min={-100}
                max={100}
                step={0.5}
                suffix="%"
                onChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.transform.y = v;
                  })
                }
                keyframe={{ active: hasKfAtNow('y'), onToggle: () => toggleKf('y', evalY) }}
              />

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-[#9AA3B5]">Uniform Scale</span>
                <button
                  type="button"
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.transform.scaleLinked = !c.transform.scaleLinked;
                    })
                  }
                  className="text-[#00C2D1] hover:opacity-80 cursor-pointer"
                  title="Toggle linked X/Y scale"
                >
                  {clip.transform.scaleLinked ? <Link2 className="h-3.5 w-3.5" /> : <Link2Off className="h-3.5 w-3.5 text-[#7A8499]" />}
                </button>
              </div>

              <ParamRow
                label={clip.transform.scaleLinked ? 'Scale' : 'Scale X'}
                value={Math.round(evalSX * 100)}
                min={10}
                max={400}
                step={1}
                suffix="%"
                onChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.transform.scaleX = v / 100;
                    if (c.transform.scaleLinked) c.transform.scaleY = v / 100;
                  })
                }
                keyframe={{ active: hasKfAtNow('scaleX'), onToggle: () => toggleKf('scaleX', evalSX) }}
              />

              {!clip.transform.scaleLinked && (
                <ParamRow
                  label="Scale Y"
                  value={Math.round(evalSY * 100)}
                  min={10}
                  max={400}
                  step={1}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.transform.scaleY = v / 100;
                    })
                  }
                  keyframe={{ active: hasKfAtNow('scaleY'), onToggle: () => toggleKf('scaleY', evalSY) }}
                />
              )}

              <ParamRow
                label="Rotation"
                value={evalRot}
                min={-180}
                max={180}
                step={1}
                suffix="°"
                onChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.transform.rotation = v;
                  })
                }
                keyframe={{ active: hasKfAtNow('rotation'), onToggle: () => toggleKf('rotation', evalRot) }}
              />

              <ParamRow
                label="Opacity"
                value={evalOp}
                min={0}
                max={100}
                step={1}
                suffix="%"
                onChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.transform.opacity = v;
                  })
                }
                keyframe={{ active: hasKfAtNow('opacity'), onToggle: () => toggleKf('opacity', evalOp) }}
              />

              <div className="space-y-1.5">
                <label className="text-[11px] text-[#AEB7C7]">Blend Mode</label>
                <Select
                  value={clip.transform.blendMode}
                  onValueChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.transform.blendMode = v as BlendMode;
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="multiply">Multiply</SelectItem>
                    <SelectItem value="screen">Screen</SelectItem>
                    <SelectItem value="overlay">Overlay</SelectItem>
                    <SelectItem value="darken">Darken</SelectItem>
                    <SelectItem value="lighten">Lighten</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <Button
                  variant={clip.transform.flipH ? 'default' : 'secondary'}
                  size="xs"
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.transform.flipH = !c.transform.flipH;
                    })
                  }
                >
                  <FlipHorizontal className="h-3 w-3" /> Flip H
                </Button>
                <Button
                  variant={clip.transform.flipV ? 'default' : 'secondary'}
                  size="xs"
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.transform.flipV = !c.transform.flipV;
                    })
                  }
                >
                  <FlipVertical className="h-3 w-3" /> Flip V
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.transform.rotation = (c.transform.rotation + 90) % 360;
                    })
                  }
                >
                  <RotateCw className="h-3 w-3" /> 90°
                </Button>
              </div>
            </div>

            {/* Crop Section */}
            {(clip.type === 'video' || clip.type === 'image') && (
              <div className="pt-3 border-t border-[#222633] space-y-2.5">
                <span className="text-[11px] font-semibold text-[#D6DDEA]">Crop Frame</span>
                <ParamRow
                  label="Crop Top"
                  value={Math.round(clip.crop.top * 100)}
                  min={0}
                  max={45}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.crop.top = v / 100;
                    })
                  }
                />
                <ParamRow
                  label="Crop Bottom"
                  value={Math.round(clip.crop.bottom * 100)}
                  min={0}
                  max={45}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.crop.bottom = v / 100;
                    })
                  }
                />
                <ParamRow
                  label="Crop Left"
                  value={Math.round(clip.crop.left * 100)}
                  min={0}
                  max={45}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.crop.left = v / 100;
                    })
                  }
                />
                <ParamRow
                  label="Crop Right"
                  value={Math.round(clip.crop.right * 100)}
                  min={0}
                  max={45}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.crop.right = v / 100;
                    })
                  }
                />
              </div>
            )}
          </TabsContent>

          {/* CUTOUT / CHROMA KEY */}
          <TabsContent value="cutout" className="space-y-4 mt-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E5EAF2]">Chroma Key (Green Screen)</span>
              <Switch
                checked={clip.chromaKey.enabled}
                onCheckedChange={(checked) =>
                  updateClip(clip.id, (c) => {
                    c.chromaKey.enabled = checked;
                  })
                }
              />
            </div>

            {clip.chromaKey.enabled && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#AEB7C7]">Key Color</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={clip.chromaKey.color}
                      onChange={(e) =>
                        updateClip(clip.id, (c) => {
                          c.chromaKey.color = e.target.value;
                        })
                      }
                      className="h-6 w-9 rounded border border-[#2C3242] bg-[#0E1015] cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-[#C8D0DF] uppercase">
                      {clip.chromaKey.color}
                    </span>
                  </div>
                </div>

                <ParamRow
                  label="Strength / Tolerance"
                  value={clip.chromaKey.strength}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.chromaKey.strength = v;
                    })
                  }
                />
                <ParamRow
                  label="Spill Suppression"
                  value={clip.chromaKey.spillSuppression}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.chromaKey.spillSuppression = v;
                    })
                  }
                />
                <ParamRow
                  label="Edge Feathering"
                  value={clip.chromaKey.feather}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.chromaKey.feather = v;
                    })
                  }
                />
              </div>
            )}

            <div className="pt-3 border-t border-[#222633] space-y-2">
              <span className="text-xs font-semibold text-[#E5EAF2]">Smart Background Removal</span>
              <p className="text-[11px] text-[#838C9E]">
                Client-side subject isolation hook (WebGPU / MediaPipe RMBG architecture).
              </p>
              <Button
                variant={clip.chromaKey.aiMatteEnabled ? 'default' : 'secondary'}
                size="sm"
                className="w-full"
                disabled={busyAction}
                onClick={handleAiBackgroundRemoval}
              >
                <Wand2 className="h-3.5 w-3.5" />
                <span>{clip.chromaKey.aiMatteEnabled ? 'Disable Subject Matte' : 'Auto Cutout Subject'}</span>
              </Button>
            </div>
          </TabsContent>

          {/* MASKING */}
          <TabsContent value="mask" className="space-y-3.5 mt-0">
            <span className="text-xs font-semibold text-[#E5EAF2] block">Shape Mask</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(['none', 'linear', 'mirror', 'circle', 'rectangle', 'star'] as MaskType[]).map((mt) => (
                <Button
                  key={mt}
                  variant={clip.mask.type === mt ? 'default' : 'secondary'}
                  size="xs"
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.mask.type = mt;
                    })
                  }
                  className="capitalize"
                >
                  {mt}
                </Button>
              ))}
            </div>

            {clip.mask.type !== 'none' && (
              <div className="space-y-3 pt-1">
                <ParamRow
                  label="Mask X"
                  value={Math.round(clip.mask.x * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.mask.x = v / 100;
                    })
                  }
                />
                <ParamRow
                  label="Mask Y"
                  value={Math.round(clip.mask.y * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.mask.y = v / 100;
                    })
                  }
                />
                <ParamRow
                  label="Width"
                  value={Math.round(clip.mask.width * 100)}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.mask.width = v / 100;
                    })
                  }
                />
                <ParamRow
                  label="Height"
                  value={Math.round(clip.mask.height * 100)}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.mask.height = v / 100;
                    })
                  }
                />
                <ParamRow
                  label="Rotation"
                  value={clip.mask.rotation}
                  min={-180}
                  max={180}
                  suffix="°"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.mask.rotation = v;
                    })
                  }
                />
                <ParamRow
                  label="Feather"
                  value={clip.mask.feather}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.mask.feather = v;
                    })
                  }
                />
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[#AEB7C7]">Invert Mask</span>
                  <Switch
                    checked={clip.mask.invert}
                    onCheckedChange={(checked) =>
                      updateClip(clip.id, (c) => {
                        c.mask.invert = checked;
                      })
                    }
                  />
                </div>
              </div>
            )}
          </TabsContent>

          {/* COLOR GRADING */}
          <TabsContent value="color" className="space-y-3 mt-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E5EAF2]">WebGL Color Grade</span>
              <button
                type="button"
                onClick={() =>
                  updateClip(clip.id, (c) => {
                    c.color.exposure = 0;
                    c.color.contrast = 0;
                    c.color.highlights = 0;
                    c.color.shadows = 0;
                    c.color.saturation = 0;
                    c.color.vibrance = 0;
                    c.color.temperature = 0;
                    c.color.tint = 0;
                    c.color.sharpen = 0;
                    c.color.vignette = 0;
                    c.color.grain = 0;
                    c.color.filterPreset = 'none';
                  })
                }
                className="text-[10px] text-[#7D879A] hover:text-[#00C2D1] cursor-pointer"
              >
                Reset All
              </button>
            </div>

            {clip.color.filterPreset !== 'none' && (
              <ParamRow
                label={`Filter (${clip.color.lutName || clip.color.filterPreset})`}
                value={clip.color.filterIntensity}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.color.filterIntensity = v;
                  })
                }
                keyframe={{
                  active: hasKfAtNow('filterIntensity'),
                  onToggle: () => toggleKf('filterIntensity', clip.color.filterIntensity),
                }}
              />
            )}

            <ParamRow label="Exposure" value={clip.color.exposure} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.exposure = v; })} />
            <ParamRow label="Contrast" value={clip.color.contrast} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.contrast = v; })} />
            <ParamRow label="Highlights" value={clip.color.highlights} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.highlights = v; })} />
            <ParamRow label="Shadows" value={clip.color.shadows} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.shadows = v; })} />
            <ParamRow label="Saturation" value={clip.color.saturation} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.saturation = v; })} />
            <ParamRow label="Vibrance" value={clip.color.vibrance} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.vibrance = v; })} />
            <ParamRow label="Temperature" value={clip.color.temperature} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.temperature = v; })} />
            <ParamRow label="Tint" value={clip.color.tint} min={-100} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.tint = v; })} />
            <ParamRow label="Sharpen" value={clip.color.sharpen} min={0} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.sharpen = v; })} />
            <ParamRow label="Vignette" value={clip.color.vignette} min={0} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.vignette = v; })} />
            <ParamRow label="Film Grain" value={clip.color.grain} min={0} max={100} onChange={(v) => updateClip(clip.id, (c) => { c.color.grain = v; })} />
          </TabsContent>

          {/* SPEED & SPEED RAMPING */}
          <TabsContent value="speed" className="space-y-4 mt-0">
            <div className="space-y-3">
              <span className="text-xs font-semibold text-[#E5EAF2] block">Normal Speed</span>
              <ParamRow
                label="Speed Multiplier"
                value={clip.speed.rate}
                min={0.1}
                max={10}
                step={0.1}
                suffix="x"
                onChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.speed.rate = v;
                  })
                }
              />

              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#AEB7C7]">Preserve Pitch</span>
                <Switch
                  checked={clip.speed.preservePitch}
                  onCheckedChange={(checked) =>
                    updateClip(clip.id, (c) => {
                      c.speed.preservePitch = checked;
                    })
                  }
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#AEB7C7]">Reverse Clip</span>
                <Switch
                  checked={clip.speed.reverse}
                  onCheckedChange={(checked) =>
                    updateClip(clip.id, (c) => {
                      c.speed.reverse = checked;
                    })
                  }
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[#222633] space-y-2.5">
              <span className="text-xs font-semibold text-[#E5EAF2] block">Curve Speed (Speed Ramp)</span>
              <SpeedCurveEditor
                preset={clip.speed.curvePreset}
                points={clip.speed.curvePoints}
                onChange={(preset, pts) =>
                  updateClip(clip.id, (c) => {
                    c.speed.curvePreset = preset;
                    c.speed.curvePoints = pts;
                  })
                }
              />
            </div>
          </TabsContent>

          {/* TEXT & CAPTION STYLING */}
          {clip.text && (
            <TabsContent value="text" className="space-y-3.5 mt-0">
              <div className="space-y-1.5">
                <label className="text-[11px] text-[#AEB7C7]">Text Content</label>
                <textarea
                  rows={3}
                  value={clip.text.content}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateClip(clip.id, (c) => {
                      if (!c.text) return;
                      c.text.content = val;
                      c.text.words = buildWordTimings(val, c.duration);
                      c.name = `${c.type === 'caption' ? 'Caption' : 'Title'}: ${val.slice(0, 22)}`;
                    });
                  }}
                  className="w-full rounded-md border border-[#2B3140] bg-[#0E1015] p-2 text-xs text-[#F1F3F7] outline-none focus:border-[#00C2D1] resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-[#AEB7C7]">Font Family</label>
                <Select
                  value={clip.text.fontFamily}
                  onValueChange={(v) =>
                    updateClip(clip.id, (c) => {
                      if (c.text) c.text.fontFamily = v;
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FONTS.map((f) => (
                      <SelectItem key={f} value={f}>
                        {f}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <ParamRow
                label="Font Size"
                value={clip.text.fontSize}
                min={18}
                max={180}
                suffix="px"
                onChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.fontSize = v; })}
              />
              <ParamRow
                label="Letter Spacing"
                value={clip.text.letterSpacing}
                min={-4}
                max={24}
                suffix="px"
                onChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.letterSpacing = v; })}
              />
              <ParamRow
                label="Line Height"
                value={clip.text.lineHeight}
                min={0.9}
                max={2.2}
                step={0.05}
                onChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.lineHeight = v; })}
              />

              <div className="grid grid-cols-3 gap-1">
                {(['left', 'center', 'right'] as const).map((al) => (
                  <Button
                    key={al}
                    variant={clip.text!.align === al ? 'default' : 'secondary'}
                    size="xs"
                    onClick={() => updateClip(clip.id, (c) => { if (c.text) c.text.align = al; })}
                    className="capitalize"
                  >
                    {al}
                  </Button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="flex items-center justify-between bg-[#0E1015] rounded px-2 py-1.5 border border-[#232835]">
                  <span className="text-[11px] text-[#AEB7C7]">Fill</span>
                  <input
                    type="color"
                    value={clip.text.color}
                    onChange={(e) => updateClip(clip.id, (c) => { if (c.text) c.text.color = e.target.value; })}
                    className="h-5 w-7 bg-transparent cursor-pointer"
                  />
                </div>
                <div className="flex items-center justify-between bg-[#0E1015] rounded px-2 py-1.5 border border-[#232835]">
                  <span className="text-[11px] text-[#AEB7C7]">Stroke</span>
                  <input
                    type="color"
                    value={clip.text.strokeColor}
                    onChange={(e) => updateClip(clip.id, (c) => { if (c.text) c.text.strokeColor = e.target.value; })}
                    className="h-5 w-7 bg-transparent cursor-pointer"
                  />
                </div>
              </div>

              <ParamRow
                label="Stroke Width"
                value={clip.text.strokeWidth}
                min={0}
                max={12}
                suffix="px"
                onChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.strokeWidth = v; })}
              />

              <div className="space-y-2 pt-2 border-t border-[#222633]">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#AEB7C7]">Drop Shadow</span>
                  <Switch
                    checked={clip.text.shadowEnabled}
                    onCheckedChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.shadowEnabled = v; })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#AEB7C7]">Neon Glow</span>
                  <Switch
                    checked={clip.text.glowEnabled}
                    onCheckedChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.glowEnabled = v; })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#AEB7C7]">Background Box</span>
                  <Switch
                    checked={clip.text.backgroundEnabled}
                    onCheckedChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.backgroundEnabled = v; })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#AEB7C7]">Karaoke Word Highlight</span>
                  <Switch
                    checked={clip.text.karaokeHighlight}
                    onCheckedChange={(v) => updateClip(clip.id, (c) => { if (c.text) c.text.karaokeHighlight = v; })}
                  />
                </div>
              </div>
            </TabsContent>
          )}

          {/* AUDIO MIXING & WEB AUDIO EFFECTS */}
          <TabsContent value="audio" className="space-y-3.5 mt-0">
            <ParamRow
              label="Volume"
              value={clip.audio.volume}
              min={0}
              max={200}
              suffix="%"
              onChange={(v) => updateClip(clip.id, (c) => { c.audio.volume = v; })}
              keyframe={{
                active: hasKfAtNow('volume'),
                onToggle: () => toggleKf('volume', clip.audio.volume),
              }}
            />
            <ParamRow
              label="Stereo Pan"
              value={clip.audio.pan}
              min={-100}
              max={100}
              onChange={(v) => updateClip(clip.id, (c) => { c.audio.pan = v; })}
            />
            <ParamRow
              label="Fade In"
              value={clip.audio.fadeIn}
              min={0}
              max={Math.min(5, clip.duration / 2)}
              step={0.1}
              suffix="s"
              onChange={(v) => updateClip(clip.id, (c) => { c.audio.fadeIn = v; })}
            />
            <ParamRow
              label="Fade Out"
              value={clip.audio.fadeOut}
              min={0}
              max={Math.min(5, clip.duration / 2)}
              step={0.1}
              suffix="s"
              onChange={(v) => updateClip(clip.id, (c) => { c.audio.fadeOut = v; })}
            />

            <div className="pt-2 border-t border-[#222633] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#AEB7C7]">Noise Reduction (HPF)</span>
                <Switch
                  checked={clip.audio.noiseReduction}
                  onCheckedChange={(v) => updateClip(clip.id, (c) => { c.audio.noiseReduction = v; })}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-[#AEB7C7]">Equalizer Preset (48 kHz ISO)</label>
                <Select
                  value={clip.audio.eqPreset}
                  onValueChange={(v) =>
                    updateClip(clip.id, (c) => {
                      const preset = v as EqPresetId;
                      c.audio.eqPreset = preset;
                      c.audio.eqBands = [...EQ_PRESET_BANDS[preset]];
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="flat">Flat (0 dB)</SelectItem>
                    <SelectItem value="bass-boost">Bass Boost (+6.5dB @ 60Hz)</SelectItem>
                    <SelectItem value="vocal-clarity">Vocal Clarity (+5dB @ 4kHz)</SelectItem>
                    <SelectItem value="cinema">Cinema Sub &amp; Air</SelectItem>
                    <SelectItem value="podcast">Podcast Broadcast</SelectItem>
                    <SelectItem value="lofi">Lo-Fi Bandlimited</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* 5-Band ISO Frequency Graphic EQ (-12 dB to +12 dB) */}
              <div className="rounded-md border border-[#242936] bg-[#0E1015] p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-[#C6CFDF]">5-Band Frequency EQ</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateClip(clip.id, (c) => {
                        c.audio.eqPreset = 'flat';
                        c.audio.eqBands = [0, 0, 0, 0, 0];
                      })
                    }
                    className="text-[10px] text-[#7D8699] hover:text-[#00C2D1] cursor-pointer"
                  >
                    Reset 0dB
                  </button>
                </div>
                <div className="space-y-2">
                  {ISO_EQ_LABELS.map((freqLabel, idx) => {
                    const bands = clip.audio.eqBands ?? EQ_PRESET_BANDS[clip.audio.eqPreset] ?? [0, 0, 0, 0, 0];
                    const db = bands[idx] ?? 0;
                    return (
                      <div key={freqLabel} className="grid grid-cols-[40px_1fr_42px] items-center gap-2">
                        <span className="text-[10px] font-mono text-[#8B95A7]">{freqLabel}</span>
                        <Slider
                          min={-12}
                          max={12}
                          step={0.5}
                          value={[db]}
                          onValueChange={([v]) =>
                            updateClip(clip.id, (c) => {
                              const next: [number, number, number, number, number] = [
                                ...(c.audio.eqBands ?? [0, 0, 0, 0, 0]),
                              ] as [number, number, number, number, number];
                              next[idx] = v;
                              c.audio.eqBands = next;
                            })
                          }
                        />
                        <span className="text-[10px] font-mono tabular-nums text-right text-[#D9E0EC]">
                          {db > 0 ? `+${db.toFixed(1)}` : db.toFixed(1)}dB
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-[#AEB7C7]">Voice Effect</label>
                <Select
                  value={clip.audio.voiceEffect}
                  onValueChange={(v) => updateClip(clip.id, (c) => { c.audio.voiceEffect = v as VoiceEffectId; })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    <SelectItem value="deep">Deep Voice</SelectItem>
                    <SelectItem value="chipmunk">High Pitch</SelectItem>
                    <SelectItem value="studio-reverb">Studio Reverb</SelectItem>
                    <SelectItem value="stadium-echo">Stadium Echo</SelectItem>
                    <SelectItem value="radio">Vintage Radio</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <ParamRow
                label="Reverb Mix"
                value={clip.audio.reverbMix}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) => updateClip(clip.id, (c) => { c.audio.reverbMix = v; })}
              />
              <ParamRow
                label="Echo Mix"
                value={clip.audio.echoMix}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) => updateClip(clip.id, (c) => { c.audio.echoMix = v; })}
              />
            </div>

            <div className="pt-2 border-t border-[#222633] flex flex-col gap-2">
              <Button variant="secondary" size="sm" disabled={busyAction} onClick={handleDetectBeats}>
                <Activity className="h-3.5 w-3.5 text-[#F59E0B]" />
                <span>Detect Beat Markers</span>
              </Button>
              {clip.type === 'video' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    extractAudioFromSelectedClip();
                    showToast('Audio extracted to audio track');
                  }}
                >
                  <Unlink className="h-3.5 w-3.5" />
                  <span>Extract Audio Track</span>
                </Button>
              )}
            </div>
          </TabsContent>

          {/* ANIMATION (IN / OUT / LOOP) */}
          <TabsContent value="animation" className="space-y-3.5 mt-0">
            <div className="space-y-1.5">
              <label className="text-[11px] text-[#AEB7C7]">In Animation</label>
              <Select
                value={clip.animation.inEffect}
                onValueChange={(v) => updateClip(clip.id, (c) => { c.animation.inEffect = v as TextAnimationId; })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="fade">Fade In</SelectItem>
                  <SelectItem value="pop">Pop Scale</SelectItem>
                  <SelectItem value="bounce">Bounce</SelectItem>
                  <SelectItem value="slide-up">Slide Up</SelectItem>
                  <SelectItem value="slide-left">Slide Left</SelectItem>
                  <SelectItem value="typewriter">Typewriter (Text)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <ParamRow
              label="In Duration"
              value={clip.animation.inDuration}
              min={0.1}
              max={2.5}
              step={0.05}
              suffix="s"
              onChange={(v) => updateClip(clip.id, (c) => { c.animation.inDuration = v; })}
            />

            <div className="space-y-1.5 pt-2 border-t border-[#222633]">
              <label className="text-[11px] text-[#AEB7C7]">Out Animation</label>
              <Select
                value={clip.animation.outEffect}
                onValueChange={(v) => updateClip(clip.id, (c) => { c.animation.outEffect = v as TextAnimationId; })}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="fade">Fade Out</SelectItem>
                  <SelectItem value="pop">Shrink Out</SelectItem>
                  <SelectItem value="slide-up">Slide Out</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-[#222633]">
              <label className="text-[11px] text-[#AEB7C7]">Loop Motion</label>
              <Select
                value={clip.animation.loopEffect}
                onValueChange={(v) =>
                  updateClip(clip.id, (c) => {
                    c.animation.loopEffect = v as Clip['animation']['loopEffect'];
                  })
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="float">Gentle Float</SelectItem>
                  <SelectItem value="pulse">Rhythm Pulse</SelectItem>
                  <SelectItem value="shake">Kinetic Shake</SelectItem>
                  <SelectItem value="spin-slow">Slow Rotate</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </TabsContent>

          {/* EFFECT LAYER & CLIP FX PARAMETERS */}
          <TabsContent value="effect" className="space-y-3.5 mt-0">
            {(() => {
              const activeDef = EFFECT_CATALOG_MAP.get(clip.effect.effectId);
              return (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E5EAF2]">
                      GPU Video Effect
                    </span>
                    {clip.type !== 'effect' && clip.effect.effectId !== 'none' && (
                      <button
                        type="button"
                        onClick={() => {
                          updateClip(clip.id, (c) => {
                            c.effect.effectId = 'none';
                          });
                          showToast('Cleared clip effect');
                        }}
                        className="text-[10px] text-[#F87171] hover:text-[#FCA5A5] cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {activeDef && (
                    <div className="rounded-md border border-[#252A36] bg-[#0E1015] overflow-hidden">
                      <div className="h-8 w-full" style={{ background: activeDef.swatch }} />
                      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#E5EAF2] truncate">
                          {activeDef.name}
                        </span>
                        <span className="text-[10px] text-[#838C9E] capitalize shrink-0">
                          {activeDef.category}
                        </span>
                      </div>
                      <p className="px-2.5 pb-2 text-[10px] text-[#7D8699]">
                        {activeDef.desc}
                      </p>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-[11px] text-[#AEB7C7]">Effect Preset (56 GPU FX)</label>
                    <Select
                      value={clip.effect.effectId}
                      onValueChange={(v) => {
                        const nextId = v as VideoEffectId;
                        const def = EFFECT_CATALOG_MAP.get(nextId);
                        updateClip(clip.id, (c) => {
                          c.effect.effectId = nextId;
                          if (nextId !== 'none' && c.effect.intensity < 10) {
                            c.effect.intensity = 72;
                          }
                          if (c.type === 'effect' && def) {
                            c.name = def.name;
                          }
                        });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {clip.type !== 'effect' && <SelectItem value="none">None</SelectItem>}
                        {VIDEO_EFFECTS_CATALOG.map((fx) => (
                          <SelectItem key={fx.id} value={fx.id}>
                            {fx.name} ({fx.category})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {clip.effect.effectId !== 'none' && (
                    <>
                      <ParamRow
                        label="Intensity"
                        value={clip.effect.intensity}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateClip(clip.id, (c) => { c.effect.intensity = v; })}
                      />
                      <ParamRow
                        label="Animation Speed"
                        value={clip.effect.speed}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateClip(clip.id, (c) => { c.effect.speed = v; })}
                      />
                    </>
                  )}
                </>
              );
            })()}
          </TabsContent>

          {/* KEYFRAME INSPECTOR & EASING CURVES */}
          <TabsContent value="keyframes" className="space-y-3 mt-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E5EAF2]">
                Keyframes ({clip.keyframes.length})
              </span>
              <span className="text-[10px] font-mono text-[#7D8699]">
                Local {localTime.toFixed(2)}s
              </span>
            </div>

            {clip.keyframes.length === 0 ? (
              <p className="text-[11px] text-[#7D8699] leading-relaxed">
                Click the diamond icon beside Position, Scale, Rotation, Opacity, Volume, or Filter Intensity to record keyframes at the playhead.
              </p>
            ) : (
              <div className="space-y-2">
                {[...clip.keyframes]
                  .sort((a, b) => a.time - b.time)
                  .map((kf) => (
                    <div
                      key={kf.id}
                      className="rounded-md border border-[#242936] bg-[#171A22] p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-[#E5EAF2]">{kf.property}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#00C2D1] tabular-nums">
                            {kf.time.toFixed(2)}s → {kf.value.toFixed(2)}
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteKeyframe(clip.id, kf.id)}
                            className="text-[#7D8699] hover:text-[#F87171] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <Select
                        value={kf.easing}
                        onValueChange={(v) => updateKeyframeEasing(clip.id, kf.id, v as EasingType)}
                      >
                        <SelectTrigger className="h-6 text-[10px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="linear">Linear</SelectItem>
                          <SelectItem value="ease-in">Ease In</SelectItem>
                          <SelectItem value="ease-out">Ease Out</SelectItem>
                          <SelectItem value="ease-in-out">Ease In-Out</SelectItem>
                          <SelectItem value="cubic-bezier">Cubic Bezier</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
              </div>
            )}
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
};
