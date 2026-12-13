'use client';
import { useEffect, useRef, useState } from 'react';
import type { workstation } from './workstation';

const duration = 3200;

export function Intro() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const replay = useRef<(() => void) | null>(null);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    const el = canvas.current!;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let disposed = false;
    let frame = 0;
    let scene: ReturnType<typeof workstation> | null = null;
    function stop() {
      cancelAnimationFrame(frame);
      scene?.dispose();
      scene = null;
      setAvailable(false);
      replay.current = null;
    }
    function play() {
      cancelAnimationFrame(frame);
      let start: number;
      function animate(now: number) {
        start ??= now;
        const elapsed = now - start;
        scene?.render(Math.min(elapsed, duration));
        if (elapsed < duration) frame = requestAnimationFrame(animate);
      }
      frame = requestAnimationFrame(animate);
    }
    async function load() {
      if (reduced.matches) return stop();
      try {
        const { workstation } = await import('./workstation');
        if (disposed || reduced.matches || scene) return;
        scene = workstation(el);
        if (!scene) return;
        scene.render(0);
        replay.current = play;
        setAvailable(true);
        play();
      } catch {
        stop();
      }
    }
    void load();
    el.addEventListener('webglcontextlost', stop);
    reduced.addEventListener('change', load);
    return () => {
      disposed = true;
      el.removeEventListener('webglcontextlost', stop);
      reduced.removeEventListener('change', load);
      stop();
    };
  }, []);

  return (
    <div className="login-art">
      <div className="relative aspect-4/3 w-full" aria-hidden="true">
        <canvas className="block h-full w-full" width="1280" height="960" ref={canvas} hidden={!available} />
        <div className="login-art-fallback" hidden={available}>
          <div className="login-art-monitor"><span /><span /><span /></div>
          <div className="login-art-phone"><i /><b /></div>
          <div className="login-art-route" />
        </div>
      </div>
      <button type="button" className="login-replay" onClick={() => replay.current?.()}
        aria-label="Replay intro" style={{ visibility: available ? 'visible' : 'hidden' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 11a9 9 0 1 1 2.5 7M3 4v7h7" />
        </svg>
        Replay intro
      </button>
    </div>
  );
}
