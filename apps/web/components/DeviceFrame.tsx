'use client';
import type { ReactNode } from 'react';
import type { Resolved } from '@gayflo/devices';

/**
 * A flat drawing of the phone around the app (no gradients or shadows, per the design brief).
 * The app frame is laid out at the device's LOGICAL size and scaled with a CSS transform, so what the app
 * measures is the real device size. Status bar, cutout and home indicator are overlays that ignore the pointer.
 * Geometry is approximate and the UI says so (see the provenance details in Stage).
 */
export function DeviceFrame({ r, scale, children }: { r: Resolved; scale: number; children: ReactNode }) {
  const { device: d, width: W, height: H, orientation, env } = r;
  const k = scale;
  const ios = d.platform === 'ios';
  const landscape = orientation === 'landscape';
  const fg = env.colorScheme === 'dark' ? 'var(--screen-fg-dark)' : 'var(--screen-fg-light)';
  const c = d.cutout;
  const cut = landscape
    ? { left: c.top * k, top: ((H - c.width) / 2) * k, width: c.height * k, height: c.width * k }
    : { left: ((W - c.width) / 2) * k, top: c.top * k, width: c.width * k, height: c.height * k };
  const cutRadius = c.kind === 'notch' ? `0 0 ${14 * k}px ${14 * k}px` : '9999px';
  const notchSide = c.kind === 'notch';
  const showStatus = !(ios && landscape); // iPhones hide the status bar in landscape
  const barH = env.insets.top;
  const homeW = ios ? 134 : 108;
  const label = `${d.name}, ${orientation}, ${W} by ${H} ${ios ? 'points' : 'dp'}`;

  return (
    <div role="group" aria-label={label} data-testid="device-frame" data-device={d.id} data-orientation={orientation}
      style={{ background: 'var(--bezel)', padding: 6, borderRadius: (d.cornerRadius + 6) * k, display: 'inline-block', lineHeight: 0 }}>
      <div style={{ position: 'relative', width: W * k, height: H * k, borderRadius: d.cornerRadius * k, overflow: 'hidden', background: env.colorScheme === 'dark' ? 'var(--screen-dark)' : 'var(--screen-light)' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transform: `scale(${k})`, transformOrigin: '0 0' }}>{children}</div>

        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', color: fg, lineHeight: 1 }}>
          {showStatus && !landscape && (
            <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: barH * k, display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingLeft: (ios ? 32 : 20) * k, paddingRight: (ios ? 32 : 20) * k, paddingTop: ios ? 14 * k : 0, paddingBottom: 0, fontSize: 15 * k, fontWeight: 600 }}>
              <span>9:41</span>
              <Battery k={k} />
            </div>
          )}
          {showStatus && landscape && !ios && (
            <div style={{ position: 'absolute', left: env.insets.left * k, right: 20 * k, top: 0, height: barH * k, display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 * k, fontWeight: 600 }}>
              <span>9:41</span>
              <Battery k={k} />
            </div>
          )}
          <div style={{ position: 'absolute', ...cut, background: 'var(--bezel)', borderRadius: notchSide && landscape ? `0 ${14 * k}px ${14 * k}px 0` : cutRadius }} />
          {env.insets.bottom > 0 && (
            <div style={landscape
              ? { position: 'absolute', left: (W / 2 - homeW / 2) * k, bottom: 7 * k, width: homeW * k, height: (ios ? 5 : 4) * k, borderRadius: 9999, background: fg, opacity: 0.85 }
              : { position: 'absolute', left: (W / 2 - homeW / 2) * k, bottom: 8 * k, width: homeW * k, height: (ios ? 5 : 4) * k, borderRadius: 9999, background: fg, opacity: 0.85 }} />
          )}
        </div>
      </div>
    </div>
  );
}

function Battery({ k }: { k: number }) {
  return (
    <svg width={26 * k} height={12 * k} viewBox="0 0 26 12" fill="none" aria-hidden="true">
      <rect x="0.5" y="0.5" width="22" height="11" rx="3" stroke="currentColor" opacity="0.5" />
      <rect x="2" y="2" width="19" height="8" rx="1.8" fill="currentColor" />
      <rect x="24" y="4" width="1.6" height="4" rx="0.8" fill="currentColor" opacity="0.5" />
    </svg>
  );
}

export const FRAME_PAD = 12; // bezel (6 px each side)
