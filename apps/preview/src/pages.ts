const FONT = `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

const BASE_CSS = `
:root{color-scheme:light dark;--paper:#F3EFE6;--ink:#17181B;--ink3:#5E5D56;--signal:#C8381C;--rule:rgba(23,24,27,.14)}
@media (prefers-color-scheme:dark){:root{--paper:#141517;--ink:#ECE8DD;--ink3:#8C897F;--signal:#FF6A4A;--rule:rgba(236,232,221,.16)}}
html,body{height:100%;margin:0;background:var(--paper);color:var(--ink);font:15px/24px ${FONT}}
`;

const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * `parents` are the origins allowed to frame the platform preview. Only the `stage` kind (the author's own
 * workbench) lists them in the page: share links never talk to a parent window.
 */
export function shellPage(kind: 'share' | 'stage', scriptHash: string, parents: readonly string[] = []): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><title>App preview</title>
${kind === 'share' ? `<meta name="theme-color" content="#F3EFE6" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#141517" media="(prefers-color-scheme: dark)">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Gayflo preview"><meta name="apple-mobile-web-app-status-bar-style" content="default">
` : ''}<style>${BASE_CSS}
body{display:flex;flex-direction:column}
#stage{position:relative;flex:1;min-height:0}
.frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent}
.gone{margin:0;padding:48px 24px;text-align:center;color:var(--ink3)}
#notice{position:absolute;left:8px;right:8px;bottom:8px;z-index:5;padding:8px 12px;border:1px solid var(--rule);background:var(--paper);font-size:13px;line-height:20px}
#notice[data-tone=error]{border-color:var(--signal);color:var(--signal)}
#bar{display:flex;align-items:center;justify-content:space-between;height:24px;padding:0 12px env(safe-area-inset-bottom);box-sizing:content-box;border-top:1px solid var(--rule);font-size:12px;line-height:16px;color:var(--ink3)}
#bar.closed span{display:none}#bar.closed{justify-content:flex-end}#bar button{all:unset;cursor:pointer;padding:0 4px;min-width:24px;min-height:24px;text-align:center}
#bar button:focus-visible{outline:2px solid var(--signal);outline-offset:2px}
body[data-kind=stage] #bar{display:none}
</style></head>
<body data-kind="${kind}"${kind === 'stage' ? ` data-parents="${attr(parents.join(' '))}"` : ''}>
<main id="stage"></main><div id="notice" role="status" hidden></div>
<footer id="bar"><span>Hosted by Gayflo · made by its author</span><button type="button" aria-label="Collapse footer" aria-expanded="true">×</button></footer>
<script src="/_shell/${scriptHash}.js"></script>
</body></html>`;
}

export function passwordPage(token: string, wrong: boolean): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Password needed</title>
<style>${BASE_CSS}
main{max-width:360px;margin:0 auto;padding:64px 24px}
h1{font:400 28px/32px Georgia,"Times New Roman",serif;margin:0 0 16px}
label{display:block;margin-bottom:8px}
input{box-sizing:border-box;width:100%;padding:12px;border:1px solid var(--ink);background:transparent;color:inherit;border-radius:6px;font:inherit;font-size:16px}
input:focus-visible,button:focus-visible{outline:2px solid var(--signal);outline-offset:2px}
button{margin-top:16px;padding:12px 16px;min-height:44px;border:0;border-radius:6px;background:var(--signal);color:var(--paper);font:inherit;font-weight:600;cursor:pointer}
.err{color:var(--signal);margin:0 0 16px}
</style></head><body><main>
<h1>This preview is protected</h1>
${wrong ? '<p class="err" role="alert">That password is not right.</p>' : ''}
<form method="post" action="/s/${encodeURIComponent(token)}/unlock">
<label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Open preview</button></form></main></body></html>`;
}

export function goneHtml(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Link not available</title>
<style>${BASE_CSS}main{max-width:360px;margin:0 auto;padding:64px 24px}h1{font:400 28px/32px Georgia,"Times New Roman",serif;margin:0 0 8px}p{color:var(--ink3);margin:0}</style>
</head><body><main><h1>This link isn't available</h1><p>It may have expired, been turned off, or never existed.</p></main></body></html>`;
}
