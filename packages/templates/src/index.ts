import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, type TemplateId } from '@gayflo/core';

const ROOT = fileURLToPath(new URL('../files', import.meta.url));

function walk(dir: string, prefix: string, out: Record<string, string>): void {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const rel = prefix ? posix.join(prefix, name) : name;
    if (statSync(full).isDirectory()) walk(full, rel, out);
    else out[rel] = readFileSync(full, 'utf8');
  }
}

/** Returns a fresh path -> content map for a template. */
export function loadTemplate(id: TemplateId): Record<string, string> {
  if (!(TEMPLATES as readonly string[]).includes(id)) throw new Error(`unknown template ${id}`);
  const out: Record<string, string> = {};
  walk(join(ROOT, id), '', out);
  return out;
}

export const TEMPLATE_INFO: Record<TemplateId, { title: string; blurb: string }> = {
  blank: { title: 'Run log', blurb: 'One screen, one piece of state. The smallest app that does something.' },
  tabs: { title: 'Run tracker with tabs', blurb: 'Today, History and Settings, with a dark-mode switch and a list.' },
  'list-detail': { title: 'Transit board', blurb: 'A list of lines that opens a detail view with live-style arrivals.' },
};
