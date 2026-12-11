import React, { useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Captions,
  Film,
  Layers,
  Music,
  Play,
  Plus,
  Search,
  Sliders,
  Sparkles,
  Square,
  Sticker,
  Trash2,
  Type,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type {
  AspectRatio,
  FilterPresetId,
  TransitionId,
} from '../types/editor';
import {
  EFFECT_CATEGORIES,
  VIDEO_EFFECTS_CATALOG,
  type EffectCategoryId,
} from '../data/effectsCatalog';
import { importMediaFile } from '../engine/mediaImporter';
import { SYNTH_AUDIO_LIBRARY, audioEngine } from '../engine/audioEngine';
import { STICKER_LIBRARY } from '../engine/webglCompositor';
import { mediaWorkerBridge } from '../engine/workerBridge';
import {
  buildCaptionWords,
  detectBrowserAICapabilities,
  runAutoCaptionsHook,
  runAutoReframeHook,
} from '../engine/aiHooks';
import { downloadTextFile } from '../lib/storage';
import { cn, exportSubtitles, formatDurationShort, generateId } from '../lib/utils';
import { Button } from './ui/primitives';

const NAV_TABS = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'stickers', label: 'Stickers', icon: Sticker },
  { id: 'effects', label: 'Effects', icon: Sparkles },
  { id: 'transitions', label: 'Transitions', icon: ArrowRightLeft },
  { id: 'filters', label: 'Filters', icon: Layers },
  { id: 'adjustments', label: 'Adjust', icon: Sliders },
] as const;

const FILTER_PRESETS: Array<{ id: FilterPresetId; name: string; swatch: string }> = [
  { id: 'none', name: 'Original', swatch: 'linear-gradient(135deg,#2a303c,#1a1f29)' },
  { id: 'teal-orange', name: 'Teal & Orange', swatch: 'linear-gradient(135deg,#0d5b69,#d97b38)' },
  { id: 'kodak-2383', name: 'Kodak 2383', swatch: 'linear-gradient(135deg,#3b2e26,#d4a16a)' },
  { id: 'noir-bw', name: 'Noir Monochrome', swatch: 'linear-gradient(135deg,#111111,#a6a6a6)' },
  { id: 'warm-dusk', name: 'Warm Dusk', swatch: 'linear-gradient(135deg,#5a2c24,#e3a668)' },
  { id: 'alpine-crisp', name: 'Alpine Crisp', swatch: 'linear-gradient(135deg,#1c3d5a,#85b8d9)' },
  { id: 'cyber-neon', name: 'Night Electric', swatch: 'linear-gradient(135deg,#1a1c4d,#00c2d1)' },
  { id: 'bleach-bypass', name: 'Bleach Bypass', swatch: 'linear-gradient(135deg,#2c3235,#8e9491)' },
  { id: 'vintage-70s', name: 'Vintage 70s', swatch: 'linear-gradient(135deg,#5b4a2f,#c7a96f)' },
];

const TRANSITIONS: Array<{ id: TransitionId; name: string; desc: string }> = [
  { id: 'cross-dissolve', name: 'Cross Dissolve', desc: 'Smooth alpha opacity blend' },
  { id: 'dip-to-black', name: 'Dip to Black', desc: 'Fade out and reveal from black' },
  { id: 'slide-left', name: 'Slide Left', desc: 'Push incoming frame from right' },
  { id: 'slide-right', name: 'Slide Right', desc: 'Push incoming frame from left' },
  { id: 'zoom-in', name: 'Zoom Reveal', desc: 'Dynamic scale punch-in' },
  { id: 'glitch', name: 'Glitch Cut', desc: 'High-energy digital tear cut' },
  { id: 'wipe-right', name: 'Linear Wipe', desc: 'Crisp horizontal sweep mask' },
];

export const LeftSidebar: React.FC<{ width: number }> = ({ width }) => {
  const activeTab = useEditorStore((s) => s.activeLeftTab);
  const setActiveTab = useEditorStore((s) => s.setActiveLeftTab);
  const project = useEditorStore((s) => s.project);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const addMediaAsset = useEditorStore((s) => s.addMediaAsset);
  const removeMediaAsset = useEditorStore((s) => s.removeMediaAsset);
  const addClipFromAsset = useEditorStore((s) => s.addClipFromAsset);
  const addTextClip = useEditorStore((s) => s.addTextClip);
  const addStickerClip = useEditorStore((s) => s.addStickerClip);
  const addEffectTrackClip = useEditorStore((s) => s.addEffectTrackClip);
  const addAdjustmentLayerClip = useEditorStore((s) => s.addAdjustmentLayerClip);
  const applyTransitionToSelected = useEditorStore((s) => s.applyTransitionToSelected);
  const applyFilterToSelected = useEditorStore((s) => s.applyFilterToSelected);
  const updateClip = useEditorStore((s) => s.updateClip);
  const importSubtitlesToTimeline = useEditorStore((s) => s.importSubtitlesToTimeline);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const addOrUpdateKeyframe = useEditorStore((s) => s.addOrUpdateKeyframe);
  const showToast = useEditorStore((s) => s.showToast);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const subInputRef = useRef<HTMLInputElement>(null);
  const lutInputRef = useRef<HTMLInputElement>(null);

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [importing, setImporting] = useState(false);
  const [previewingAudioId, setPreviewingAudioId] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [effectCategory, setEffectCategory] = useState<EffectCategoryId>('all');
  const [effectSearch, setEffectSearch] = useState('');

  const capabilities = detectBrowserAICapabilities();
  const selectedClip = project.clips.find((c) => c.id === selectedClipIds[0]);
  const normalizedFxQuery = effectSearch.trim().toLowerCase();
  const filteredEffects = VIDEO_EFFECTS_CATALOG.filter((fx) => {
    if (effectCategory !== 'all' && fx.category !== effectCategory) return false;
    if (!normalizedFxQuery) return true;
    return (
      fx.name.toLowerCase().includes(normalizedFxQuery) ||
      fx.desc.toLowerCase().includes(normalizedFxQuery) ||
      fx.category.toLowerCase().includes(normalizedFxQuery)
    );
  });

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImporting(true);
    let added = 0;
    for (const file of Array.from(fileList)) {
      const asset = await importMediaFile(file);
      if (asset) {
        addMediaAsset(asset);
        added++;
      }
    }
    setImporting(false);
    if (added > 0) {
      showToast(`Imported ${added} media file${added > 1 ? 's' : ''} locally`);
    } else {
      showToast('Unsupported file format');
    }
  };

  const handleAddSynthAudio = async (presetId: string) => {
    const preset = SYNTH_AUDIO_LIBRARY.find((p) => p.id === presetId);
    if (!preset) return;
    const existing = project.mediaAssets.find((a) => a.synthPreset === presetId);
    if (existing) {
      addClipFromAsset(existing.id);
      showToast(`Added "${preset.name}" to timeline`);
      return;
    }
    const id = generateId('asset_aud');
    const tempAsset = {
      id,
      name: `${preset.name}.wav`,
      type: 'audio' as const,
      mimeType: 'audio/wav',
      url: '',
      duration: preset.duration,
      sizeBytes: Math.round(preset.duration * 44100 * 4),
      synthPreset: preset.id,
      waveform: Array.from({ length: 100 }, (_, i) => 0.2 + Math.abs(Math.sin(i * 0.45)) * 0.7),
      createdAt: Date.now(),
    };
    addMediaAsset(tempAsset);
    addClipFromAsset(id);
    showToast(`Added "${preset.name}" to timeline`);

    // Populate real waveform + beats in background Web Worker
    const analysis = await audioEngine.extractWaveformAndBeats(tempAsset);
    if (analysis) {
      useEditorStore.getState().updateMediaAsset(id, {
        waveform: analysis.waveform,
        beats: analysis.beats,
      });
    }
  };

  const handleLutUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = await mediaWorkerBridge.parseLutInWorker(text);
    if (selectedClipIds.length === 0) {
      showToast('Select a video or image clip first to apply LUT');
    } else {
      applyFilterToSelected('custom-lut', {
        name: parsed.title || file.name,
        data: parsed.data,
        size: parsed.size,
      });
      showToast(`Applied .cube LUT "${parsed.title || file.name}"`);
    }
    e.target.value = '';
  };

  const handleSubtitleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const count = importSubtitlesToTimeline(text);
    if (count > 0) showToast(`Imported ${count} subtitle cues`);
    else showToast('No valid SRT/VTT cues found');
    e.target.value = '';
  };

  const handleRunAutoCaptions = async () => {
    setAiBusy('Generating captions…');
    try {
      const segs = await runAutoCaptionsHook(project);
      for (const seg of segs) {
        addTextClip(
          seg.text.slice(0, 24),
          {
            content: seg.text,
            fontSize: 40,
            backgroundEnabled: true,
            backgroundOpacity: 75,
            karaokeHighlight: true,
            words: buildCaptionWords(seg.text, seg.duration),
          },
          seg.startTime,
          true
        );
      }
      showToast(`Generated ${segs.length} synchronized caption clips`);
    } finally {
      setAiBusy(null);
    }
  };

  const handleRunAutoReframe = async (ratio: AspectRatio) => {
    setAiBusy(`Reframing to ${ratio}…`);
    try {
      const res = await runAutoReframeHook(project, ratio);
      setAspectRatio(ratio);
      for (const adj of res.clipAdjustments) {
        updateClip(adj.clipId, (c) => {
          c.transform.scaleX = adj.scale;
          c.transform.scaleY = adj.scale;
        });
        addOrUpdateKeyframe(adj.clipId, 'x', adj.startX, 0, 'ease-in-out');
        const clip = useEditorStore.getState().project.clips.find((c) => c.id === adj.clipId);
        if (clip) {
          addOrUpdateKeyframe(adj.clipId, 'x', adj.endX, clip.duration, 'ease-in-out');
        }
      }
      showToast(`Auto-Reframed timeline to ${ratio}`);
    } finally {
      setAiBusy(null);
    }
  };

  return (
    <aside
      style={{ width }}
      className="h-full shrink-0 flex bg-[#13151A] border-r border-[#232734] select-none overflow-hidden"
    >
      {/* Left vertical icon rail */}
      <nav className="w-[62px] shrink-0 bg-[#0F1116] border-r border-[#212532] flex flex-col items-center py-2 gap-1 overflow-y-auto">
        {NAV_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'w-12 py-2 rounded-md flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer',
                isActive
                  ? 'bg-[#1A202B] text-[#00C2D1]'
                  : 'text-[#8992A5] hover:text-[#E6EBF3] hover:bg-[#171A22]'
              )}
            >
              <Icon className="h-4 w-4" />
              <span className="text-[10px] font-medium leading-none">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active drawer body */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* MEDIA TAB */}
        {activeTab === 'media' && (
          <div className="flex flex-col h-full p-3 gap-3 overflow-hidden">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#E8EDF5]">Local Media</h2>
              <span className="text-[11px] text-[#788296] tabular-nums">
                {project.mediaAssets.length} items
              </span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFiles(false);
                handleFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                'rounded-md border border-dashed p-3.5 text-center transition-colors cursor-pointer',
                isDraggingFiles
                  ? 'border-[#00C2D1] bg-[#00C2D1]/10'
                  : 'border-[#2D3342] bg-[#0E1015] hover:border-[#3E475C]'
              )}
            >
              <Upload className="h-4 w-4 mx-auto text-[#00C2D1] mb-1.5" />
              <p className="text-xs font-medium text-[#E1E6F0]">
                {importing ? 'Processing media…' : 'Import video, image, or audio'}
              </p>
              <p className="text-[11px] text-[#7D8699] mt-0.5">
                Drop files here — stored locally in OPFS
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/*,image/*,audio/*"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-2 content-start pr-0.5">
              {project.mediaAssets.map((asset) => (
                <div
                  key={asset.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-kinetix-asset', asset.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  className="group relative rounded-md border border-[#252A36] bg-[#181B23] overflow-hidden hover:border-[#00C2D1]/70 transition-colors"
                >
                  <div className="aspect-video bg-[#0E1015] relative overflow-hidden flex items-center justify-center">
                    {asset.type !== 'audio' && (asset.thumbnails?.[0] || asset.url) ? (
                      <img
                        src={asset.thumbnails?.[0] || asset.url}
                        alt={asset.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#122629] to-[#11151E]">
                        <Music className="h-4 w-4 text-[#00C2D1]" />
                        <div className="flex items-end gap-0.5 h-4">
                          {(asset.waveform || [0.3, 0.7, 0.5, 0.9, 0.4, 0.8, 0.6]).slice(0, 14).map((v, idx) => (
                            <span
                              key={idx}
                              style={{ height: `${Math.max(20, v * 100)}%` }}
                              className="w-0.5 bg-[#00C2D1]/70 rounded-sm"
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    <span className="absolute bottom-1 right-1 bg-black/75 px-1 py-0.5 rounded text-[10px] font-mono tabular-nums text-[#E8EDF5]">
                      {formatDurationShort(asset.duration)}
                    </span>

                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          addClipFromAsset(asset.id);
                          showToast(`Added "${asset.name}" to timeline`);
                        }}
                        title="Add to timeline"
                        className="h-7 w-7 rounded-full bg-[#00C2D1] text-[#081014] flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                      {!asset.isDemo && (
                        <button
                          type="button"
                          onClick={() => removeMediaAsset(asset.id)}
                          title="Delete asset"
                          className="h-7 w-7 rounded-full bg-[#1D212B]/90 text-[#F87171] flex items-center justify-center hover:bg-[#2A2F3D] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="px-2 py-1.5">
                    <p className="text-[11px] font-medium text-[#D9E0EC] truncate">{asset.name}</p>
                    <p className="text-[10px] text-[#7D8699]">
                      {asset.type === 'video' ? 'Video' : asset.type === 'image' ? 'Image' : 'Audio'}
                      {asset.storedInOpfs ? ' · OPFS' : ''}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AUDIO & SFX TAB */}
        {activeTab === 'audio' && (
          <div className="flex flex-col h-full p-3 gap-2.5 overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#E8EDF5]">Audio & Sound FX</h2>
              <span className="text-[11px] text-[#7D8699]">Web Audio Synth</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {SYNTH_AUDIO_LIBRARY.map((track) => {
                const isPreviewing = previewingAudioId === track.id;
                return (
                  <div
                    key={track.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-kinetix-synth', track.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className="rounded-md border border-[#242936] bg-[#171A22] p-2.5 flex items-center justify-between gap-2 hover:border-[#00C2D1]/60 transition-colors cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={async () => {
                          if (isPreviewing) {
                            audioEngine.stopPreview();
                            setPreviewingAudioId(null);
                          } else {
                            setPreviewingAudioId(track.id);
                            await audioEngine.previewSynthPreset(track.id);
                          }
                        }}
                        className="h-7 w-7 shrink-0 rounded-full bg-[#222735] text-[#00C2D1] flex items-center justify-center hover:bg-[#2C3346] cursor-pointer"
                        title={isPreviewing ? 'Stop preview' : 'Preview audio'}
                      >
                        {isPreviewing ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current ml-0.5" />}
                      </button>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#E5EAF2] truncate">{track.name}</p>
                        <p className="text-[10px] text-[#838C9E] truncate">
                          {track.category === 'music' ? `${track.bpm} BPM` : 'SFX'} · {track.duration}s
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => handleAddSynthAudio(track.id)}
                      title="Add to timeline"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#00C2D1]" />
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TEXT & CAPTIONS TAB */}
        {activeTab === 'text' && (
          <div className="flex flex-col h-full p-3 gap-3 overflow-y-auto">
            <h2 className="text-xs font-semibold text-[#E8EDF5]">Titles & Captions</h2>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() =>
                  addTextClip('Cinema Title', {
                    content: 'CINEMA TITLE',
                    fontFamily: 'Oswald',
                    fontSize: 88,
                    letterSpacing: 8,
                    glowEnabled: true,
                    glowColor: '#00C2D1',
                  })
                }
                className="rounded-md border border-[#252A36] bg-[#171A22] p-3 text-left hover:border-[#00C2D1]/60 transition-colors cursor-pointer"
              >
                <span className="block font-bold tracking-widest text-sm text-white">CINEMA TITLE</span>
                <span className="text-[10px] text-[#7D8699]">Oswald bold with subtle glow</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  addTextClip('Editorial Serif', {
                    content: 'Chapter One',
                    fontFamily: 'Playfair Display',
                    fontSize: 74,
                    italic: true,
                    shadowEnabled: true,
                  })
                }
                className="rounded-md border border-[#252A36] bg-[#171A22] p-3 text-left hover:border-[#00C2D1]/60 transition-colors cursor-pointer"
              >
                <span className="block italic font-semibold text-base text-[#F1F3F7]" style={{ fontFamily: 'Playfair Display, serif' }}>
                  Chapter One
                </span>
                <span className="text-[10px] text-[#7D8699]">Editorial italic title card</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  addTextClip(
                    'Karaoke Caption',
                    {
                      content: 'Word-level karaoke caption highlight',
                      fontFamily: 'Plus Jakarta Sans',
                      fontSize: 40,
                      backgroundEnabled: true,
                      backgroundOpacity: 75,
                      karaokeHighlight: true,
                      karaokeColor: '#00C2D1',
                    },
                    undefined,
                    true
                  )
                }
                className="rounded-md border border-[#252A36] bg-[#171A22] p-3 text-left hover:border-[#00C2D1]/60 transition-colors cursor-pointer"
              >
                <span className="block text-xs font-semibold text-[#00C2D1]">Karaoke Highlight</span>
                <span className="text-[10px] text-[#7D8699]">Synchronized word-by-word captions</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  addTextClip('Outlined Impact', {
                    content: 'BOLD IMPACT',
                    fontFamily: 'Bricolage Grotesque',
                    fontSize: 78,
                    color: '#FACC15',
                    strokeColor: '#0B0C0F',
                    strokeWidth: 5,
                  })
                }
                className="rounded-md border border-[#252A36] bg-[#171A22] p-3 text-left hover:border-[#00C2D1]/60 transition-colors cursor-pointer"
              >
                <span className="block text-sm font-bold text-[#FACC15]">BOLD IMPACT</span>
                <span className="text-[10px] text-[#7D8699]">Heavy stroke social headline</span>
              </button>
            </div>

            <div className="pt-2 border-t border-[#232734] flex flex-col gap-2">
              <h3 className="text-[11px] font-semibold text-[#B4BDCE]">Subtitles (.SRT / .VTT)</h3>
              <div className="grid grid-cols-2 gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => subInputRef.current?.click()}>
                  <Upload className="h-3 w-3" />
                  <span>Import SRT</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const srt = exportSubtitles(project.clips, 'srt');
                    downloadTextFile(srt, `${project.name.replace(/\s+/g, '_')}.srt`);
                    showToast('Exported .SRT subtitles');
                  }}
                >
                  <Captions className="h-3 w-3" />
                  <span>Export SRT</span>
                </Button>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const vtt = exportSubtitles(project.clips, 'vtt');
                  downloadTextFile(vtt, `${project.name.replace(/\s+/g, '_')}.vtt`, 'text/vtt');
                  showToast('Exported .VTT subtitles');
                }}
              >
                Export WebVTT (.vtt)
              </Button>
              <input
                ref={subInputRef}
                type="file"
                accept=".srt,.vtt,text/plain"
                className="hidden"
                onChange={handleSubtitleImport}
              />
            </div>

            <div className="pt-2 border-t border-[#232734] flex flex-col gap-2">
              <h3 className="text-[11px] font-semibold text-[#B4BDCE]">Auto-Captions (Client-Side)</h3>
              <Button variant="default" size="sm" disabled={Boolean(aiBusy)} onClick={handleRunAutoCaptions}>
                <Wand2 className="h-3.5 w-3.5" />
                <span>{aiBusy || 'Generate Auto-Captions'}</span>
              </Button>
              <p className="text-[10px] text-[#788296] leading-relaxed">
                Uses local audio cadence analysis & Whisper.wasm hook without server uploads.
              </p>
            </div>
          </div>
        )}

        {/* STICKERS TAB */}
        {activeTab === 'stickers' && (
          <div className="flex flex-col h-full p-3 gap-2.5 overflow-y-auto">
            <h2 className="text-xs font-semibold text-[#E8EDF5]">Vector Motion Stickers</h2>
            <div className="grid grid-cols-2 gap-2">
              {STICKER_LIBRARY.map((stk) => (
                <button
                  key={stk.id}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      'application/x-kinetix-sticker',
                      JSON.stringify({ id: stk.id, label: stk.label })
                    );
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => {
                    addStickerClip(stk.id, stk.label);
                    showToast(`Added "${stk.label}" overlay`);
                  }}
                  className="rounded-md border border-[#252A36] bg-[#171A22] p-2.5 flex flex-col items-center gap-1.5 hover:border-[#00C2D1]/70 transition-colors cursor-grab active:cursor-grabbing"
                >
                  <div className="h-10 w-full rounded bg-[#0E1015] flex items-center justify-center text-[11px] font-mono text-[#00C2D1]">
                    {stk.id === 'rec-hud' && '[ ● REC ]'}
                    {stk.id === 'cinema-bars' && '2.39 : 1'}
                    {stk.id === 'arrow-accent' && '───▶'}
                    {stk.id === 'focus-frame' && '[ + ]'}
                    {stk.id === 'new-tag' && 'STUDIO'}
                    {stk.id === 'burst-ring' && '✺'}
                    {stk.id === 'subscribe-bar' && 'LOWER 3RD'}
                    {stk.id === 'timecode-burn' && '00:00:00'}
                  </div>
                  <span className="text-[11px] font-medium text-[#D8DFEB] truncate w-full text-center">
                    {stk.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* EFFECTS TAB (56 CapCut / TikTok GPU Effects) */}
        {activeTab === 'effects' && (
          <div className="flex flex-col h-full p-3 gap-2.5 overflow-hidden">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h2 className="text-xs font-semibold text-[#E8EDF5]">Video Effects</h2>
              <div className="flex items-center gap-2">
                {selectedClip && selectedClip.effect.effectId !== 'none' && (
                  <button
                    type="button"
                    onClick={() => {
                      updateClip(selectedClip.id, (c) => {
                        c.effect.effectId = 'none';
                      });
                      showToast('Removed clip effect');
                    }}
                    className="text-[10px] text-[#F87171] hover:text-[#FCA5A5] cursor-pointer"
                  >
                    Clear FX
                  </button>
                )}
                <span className="text-[11px] font-mono tabular-nums text-[#7E889B]">
                  {filteredEffects.length}/{VIDEO_EFFECTS_CATALOG.length}
                </span>
              </div>
            </div>

            {/* Search bar */}
            <div className="relative shrink-0">
              <Search className="h-3.5 w-3.5 text-[#707A8E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={effectSearch}
                onChange={(e) => setEffectSearch(e.target.value)}
                placeholder="Search 56 effects (glitch, shake, halo…)"
                className="w-full h-7 pl-7 pr-7 rounded-md border border-[#262B38] bg-[#0E1015] text-[11px] text-[#E6EBF3] placeholder:text-[#667084] outline-none focus:border-[#00C2D1]"
              />
              {effectSearch && (
                <button
                  type="button"
                  onClick={() => setEffectSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#788296] hover:text-[#E8EDF5] cursor-pointer"
                  title="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Category filter bar */}
            <div className="flex flex-wrap gap-1 shrink-0">
              {EFFECT_CATEGORIES.map((cat) => {
                const isCatActive = effectCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setEffectCategory(cat.id)}
                    className={cn(
                      'px-2 py-1 rounded text-[10px] font-medium transition-colors cursor-pointer',
                      isCatActive
                        ? 'bg-[#00C2D1] text-[#081014]'
                        : 'bg-[#181B24] text-[#98A2B3] hover:text-[#E8EDF5] hover:bg-[#222736]'
                    )}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {/* 2-column CapCut-style visual swatch grid */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
              {filteredEffects.length === 0 ? (
                <div className="h-32 flex flex-col items-center justify-center text-center px-4 text-[#7D8699]">
                  <p className="text-xs font-medium text-[#B8C0CF]">No matching effects</p>
                  <p className="text-[10px] mt-1">Try another keyword or switch category to All.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 content-start pb-2">
                  {filteredEffects.map((fx) => {
                    const isApplied = selectedClip?.effect.effectId === fx.id;
                    return (
                      <div
                        key={fx.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/x-kinetix-effect',
                            JSON.stringify({ id: fx.id, name: fx.name })
                          );
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        className={cn(
                          'group rounded-md border bg-[#171A22] overflow-hidden flex flex-col transition-colors cursor-grab active:cursor-grabbing',
                          isApplied
                            ? 'border-[#00C2D1] ring-1 ring-[#00C2D1]/40'
                            : 'border-[#252A36] hover:border-[#00C2D1]/65'
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedClip && (selectedClip.type === 'video' || selectedClip.type === 'image' || selectedClip.type === 'effect')) {
                              updateClip(selectedClip.id, (c) => {
                                c.effect.effectId = fx.id;
                                c.effect.intensity = Math.max(c.effect.intensity || 0, 72);
                                if (c.type === 'effect') c.name = fx.name;
                              });
                              showToast(`Applied ${fx.name} to "${selectedClip.name}"`);
                            } else {
                              addEffectTrackClip(fx.id, fx.name);
                              showToast(`Added ${fx.name} effect layer`);
                            }
                          }}
                          title={`${fx.name} — ${fx.desc}`}
                          className="h-11 w-full relative overflow-hidden cursor-pointer text-left"
                          style={{ background: fx.swatch }}
                        >
                          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                          <span className="absolute bottom-1 left-1.5 right-1.5 text-[10px] font-semibold text-white drop-shadow truncate">
                            {fx.name}
                          </span>
                        </button>
                        <div className="p-1.5 flex flex-col gap-1.5">
                          <p className="text-[9.5px] text-[#838C9E] truncate" title={fx.desc}>
                            {fx.desc}
                          </p>
                          <div className="grid grid-cols-2 gap-1">
                            <Button
                              variant={isApplied ? 'default' : 'ghost'}
                              size="xs"
                              className="h-5 px-1 text-[10px]"
                              onClick={() => {
                                if (selectedClip) {
                                  updateClip(selectedClip.id, (c) => {
                                    c.effect.effectId = fx.id;
                                    c.effect.intensity = 72;
                                    if (c.type === 'effect') c.name = fx.name;
                                  });
                                  showToast(`Applied ${fx.name} to clip`);
                                } else {
                                  showToast('Select a clip first');
                                }
                              }}
                            >
                              Clip
                            </Button>
                            <Button
                              variant="secondary"
                              size="xs"
                              className="h-5 px-1 text-[10px]"
                              onClick={() => {
                                addEffectTrackClip(fx.id, fx.name);
                                showToast(`Added ${fx.name} track layer`);
                              }}
                            >
                              + Track
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TRANSITIONS TAB */}
        {activeTab === 'transitions' && (
          <div className="flex flex-col h-full p-3 gap-2.5 overflow-y-auto">
            <h2 className="text-xs font-semibold text-[#E8EDF5]">Clip Transitions</h2>
            <p className="text-[11px] text-[#7E889B]">
              Apply an In or Out transition to the selected clip or drag onto the timeline.
            </p>
            <div className="flex flex-col gap-1.5">
              {TRANSITIONS.map((tr) => (
                <div
                  key={tr.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-kinetix-transition', tr.id);
                  }}
                  className="rounded-md border border-[#252A36] bg-[#171A22] p-2.5 flex items-center justify-between gap-2 hover:border-[#343C50]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#E5EAF2] truncate">{tr.name}</p>
                    <p className="text-[10px] text-[#7D8699] truncate">{tr.desc}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        if (!selectedClipIds[0]) {
                          showToast('Select a clip first');
                          return;
                        }
                        applyTransitionToSelected(tr.id, 'in', 0.75);
                        showToast(`Applied ${tr.name} (In)`);
                      }}
                    >
                      In
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        if (!selectedClipIds[0]) {
                          showToast('Select a clip first');
                          return;
                        }
                        applyTransitionToSelected(tr.id, 'out', 0.75);
                        showToast(`Applied ${tr.name} (Out)`);
                      }}
                    >
                      Out
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* FILTERS & LUT TAB */}
        {activeTab === 'filters' && (
          <div className="flex flex-col h-full p-3 gap-3 overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#E8EDF5]">Filters & 3D LUTs</h2>
              <Button variant="secondary" size="xs" onClick={() => lutInputRef.current?.click()}>
                + .cube LUT
              </Button>
              <input
                ref={lutInputRef}
                type="file"
                accept=".cube"
                className="hidden"
                onChange={handleLutUpload}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {FILTER_PRESETS.map((fp) => (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => {
                    if (!selectedClipIds[0]) {
                      showToast('Select a clip to apply filter');
                      return;
                    }
                    applyFilterToSelected(fp.id);
                    showToast(`Applied "${fp.name}" look`);
                  }}
                  className="rounded-md border border-[#252A36] bg-[#171A22] overflow-hidden text-left hover:border-[#00C2D1]/70 transition-colors cursor-pointer"
                >
                  <div className="h-12 w-full" style={{ background: fp.swatch }} />
                  <div className="px-2 py-1.5">
                    <span className="text-[11px] font-medium text-[#E0E6F0] block truncate">
                      {fp.name}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ADJUSTMENTS & SMART TOOLS TAB */}
        {activeTab === 'adjustments' && (
          <div className="flex flex-col h-full p-3 gap-3 overflow-y-auto">
            <h2 className="text-xs font-semibold text-[#E8EDF5]">Adjustment Layers</h2>
            <Button
              variant="secondary"
              size="default"
              onClick={() => {
                addAdjustmentLayerClip();
                showToast('Added global Adjustment Layer');
              }}
              className="w-full"
            >
              <Plus className="h-3.5 w-3.5 text-[#00C2D1]" />
              <span>Add Adjustment Layer</span>
            </Button>

            <div className="pt-2 border-t border-[#232734] flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[#E8EDF5]">Auto-Reframe Subject</h3>
              <p className="text-[11px] text-[#7D8699]">
                Automatically scales and generates pan keyframes when adapting aspect ratios.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {(['9:16', '1:1', '4:5', '16:9'] as AspectRatio[]).map((r) => (
                  <Button
                    key={r}
                    variant="outline"
                    size="sm"
                    disabled={Boolean(aiBusy)}
                    onClick={() => handleRunAutoReframe(r)}
                    className="font-mono tabular-nums"
                  >
                    Reframe {r}
                  </Button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-[#232734] flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold text-[#E8EDF5]">Client Compute Hooks</h3>
              <div className="text-[11px] text-[#8E97A9] space-y-1">
                <div className="flex justify-between">
                  <span>WebGPU Acceleration</span>
                  <span className="font-mono text-[#D8DFEB]">{capabilities.webgpu ? 'Available' : 'WebGL Fallback'}</span>
                </div>
                <div className="flex justify-between">
                  <span>WebCodecs Encoder</span>
                  <span className="font-mono text-[#D8DFEB]">{capabilities.webCodecs ? 'Available' : 'MediaRecorder'}</span>
                </div>
                <div className="flex justify-between">
                  <span>SharedArrayBuffer</span>
                  <span className="font-mono text-[#D8DFEB]">{capabilities.sharedArrayBuffer ? 'Enabled' : 'Single-Thread'}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
