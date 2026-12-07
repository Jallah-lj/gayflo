'use client';
import { useRef } from 'react';

/** A hairline divider: drag it, or focus it and use the arrow keys (16 px steps). */
export function Splitter({ label, value, min, max, onChange, invert = false }: { label: string; value: number; min: number; max: number; onChange(v: number): void; invert?: boolean }) {
  const start = useRef<{ x: number; v: number } | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const sign = invert ? -1 : 1;
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className="group relative w-px shrink-0 cursor-col-resize bg-rule focus-visible:bg-signal"
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); start.current = { x: e.clientX, v: value }; }}
      onPointerMove={(e) => { if (start.current) onChange(clamp(start.current.v + sign * (e.clientX - start.current.x))); }}
      onPointerUp={() => { start.current = null; }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); onChange(clamp(value - sign * 16)); }
        if (e.key === 'ArrowRight') { e.preventDefault(); onChange(clamp(value + sign * 16)); }
      }}
    >
      <span className="absolute inset-y-0 -left-1 -right-1" />
    </div>
  );
}
