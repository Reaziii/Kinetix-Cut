import React, { useRef, useState } from 'react';
import type { SpeedCurvePoint, SpeedPreset } from '../types/editor';
import { clamp, getSpeedPresetPoints } from '../lib/utils';
import { Button } from './ui/primitives';

interface SpeedCurveEditorProps {
  preset: SpeedPreset;
  points: SpeedCurvePoint[];
  onChange: (preset: SpeedPreset, points: SpeedCurvePoint[]) => void;
}

const PRESETS: Array<{ id: SpeedPreset; label: string }> = [
  { id: 'none', label: 'Normal' },
  { id: 'montage', label: 'Montage' },
  { id: 'hero', label: 'Hero' },
  { id: 'bullet', label: 'Bullet' },
  { id: 'jump-cut', label: 'Jump Cut' },
];

export const SpeedCurveEditor: React.FC<SpeedCurveEditorProps> = ({ preset, points, onChange }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const W = 248;
  const H = 112;
  const maxSpeed = 6;
  const minSpeed = 0.2;

  const toX = (t: number) => 12 + t * (W - 24);
  const toY = (spd: number) => {
    const norm = clamp((spd - minSpeed) / (maxSpeed - minSpeed), 0, 1);
    return H - 14 - norm * (H - 28);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIdx === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    const next = points.map((p) => ({ ...p }));
    const isEdge = dragIdx === 0 || dragIdx === next.length - 1;
    const prevT = dragIdx > 0 ? next[dragIdx - 1].t + 0.05 : 0;
    const nextT = dragIdx < next.length - 1 ? next[dragIdx + 1].t - 0.05 : 1;

    const tVal = isEdge
      ? dragIdx === 0
        ? 0
        : 1
      : clamp((px - 12) / (W - 24), prevT, nextT);

    const normY = clamp((H - 14 - py) / (H - 28), 0, 1);
    const speedVal = Number((minSpeed + normY * (maxSpeed - minSpeed)).toFixed(2));

    next[dragIdx] = { t: Number(tVal.toFixed(3)), speed: speedVal };
    onChange('custom', next);
  };

  // Build smooth SVG path through control points
  const sorted = [...points].sort((a, b) => a.t - b.t);
  let pathD = '';
  sorted.forEach((pt, idx) => {
    const x = toX(pt.t);
    const y = toY(pt.speed);
    if (idx === 0) {
      pathD = `M ${x} ${y}`;
    } else {
      const prev = sorted[idx - 1];
      const px = toX(prev.t);
      const py = toY(prev.speed);
      const midX = (px + x) / 2;
      pathD += ` C ${midX} ${py}, ${midX} ${y}, ${x} ${y}`;
    }
  });

  const y1x = toY(1.0);

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-3 gap-1">
        {PRESETS.map((p) => (
          <Button
            key={p.id}
            variant={preset === p.id ? 'default' : 'secondary'}
            size="xs"
            onClick={() => onChange(p.id, getSpeedPresetPoints(p.id))}
          >
            {p.label}
          </Button>
        ))}
      </div>

      <div className="rounded-md border border-[#252A36] bg-[#0D0F14] p-1">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-[112px] touch-none select-none cursor-crosshair"
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDragIdx(null)}
          onPointerLeave={() => setDragIdx(null)}
        >
          {/* Reference grid */}
          <line x1={12} y1={y1x} x2={W - 12} y2={y1x} stroke="#2B3242" strokeDasharray="3 3" strokeWidth={1} />
          <text x={14} y={y1x - 3} fill="#6F798E" fontSize="9" fontFamily="JetBrains Mono, monospace">
            1.0x
          </text>
          <text x={14} y={14} fill="#6F798E" fontSize="9" fontFamily="JetBrains Mono, monospace">
            6.0x
          </text>

          {/* Curve line */}
          <path d={pathD} fill="none" stroke="#00C2D1" strokeWidth={2} />

          {/* Draggable control points */}
          {sorted.map((pt, idx) => (
            <g key={idx}>
              <circle
                cx={toX(pt.t)}
                cy={toY(pt.speed)}
                r={5.5}
                fill={dragIdx === idx ? '#FFFFFF' : '#0B0C0F'}
                stroke="#00C2D1"
                strokeWidth={2}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDragIdx(idx);
                }}
              />
            </g>
          ))}
        </svg>
        <p className="text-[10px] text-[#7D8699] text-center pb-0.5">
          Drag points vertically to shape custom speed ramp
        </p>
      </div>
    </div>
  );
};
