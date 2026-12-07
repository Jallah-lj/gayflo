'use client';
import { useEffect, useState } from 'react';
import { api, type ProjectState } from '@/lib/api';
import { PREVIEW_ORIGIN } from '@/lib/env';
import { Button } from './ui';

/**
 * The embedded preview. The frame points at the PREVIEW origin, which must differ from this app's origin:
 * if the host name ever matched, the browser would send the session cookie to the preview server, so we refuse to render (threat T-03).
 */
export function Stage({ projectId, state }: { projectId: string; state: ProjectState | null }) {
  const [token, setToken] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [failed, setFailed] = useState(false);
  // Cookies are scoped to a HOST, not a port: localhost:3000 and localhost:4100 would share the session cookie.
  // So the guard compares hostnames, which also covers the identical-origin case.
  const sameOrigin = typeof window !== 'undefined' && new URL(PREVIEW_ORIGIN).hostname === window.location.hostname;

  useEffect(() => {
    if (sameOrigin) return;
    let live = true;
    api.stage(projectId).then((r) => live && setToken(r.token)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [projectId, sameOrigin, nonce]);

  const noBuildYet = !state?.publish;

  return (
    <section aria-label="App preview" className="flex h-full min-h-0 flex-col items-center gap-2 overflow-auto bg-paper-2 p-4">
      <div className="relative w-full max-w-[390px] flex-1 border border-ink bg-paper" style={{ minHeight: 320, maxHeight: 844 }}>
        {sameOrigin ? (
          <p role="alert" className="p-4 text-ui text-signal">Preview is disabled: its host name matches this app&apos;s host name, so they would share cookies. Set NEXT_PUBLIC_PREVIEW_ORIGIN to a different host name (for example 127.0.0.1 instead of localhost).</p>
        ) : failed ? (
          <p role="alert" className="p-4 text-ui text-signal">Could not open the preview.</p>
        ) : token ? (
          <iframe
            key={`${token}`}
            title="App preview"
            src={`${PREVIEW_ORIGIN}/s/${token}`}
            // The frame keeps its own (preview) origin; the app inside it runs in a further sandbox with an opaque origin.
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : null}
        {noBuildYet && token && (
          <p className="pointer-events-none absolute inset-x-0 top-0 bg-paper p-3 text-ui text-ink-2" role="status">
            {state?.status === 'error' || state?.status === 'timeout' ? 'Fix the build error to see your app here.' : 'Building the first version…'}
          </p>
        )}
      </div>
      <div className="flex w-full max-w-[390px] items-center justify-between text-meta text-ink-3">
        <span>Web preview · react-native-web</span>
        <Button variant="quiet" className="h-6! px-1!" onClick={() => { setToken(null); setNonce((n) => n + 1); }}>
          Reload preview
        </Button>
      </div>
    </section>
  );
}
