/** Limits from docs/00-plan/01-requirements.md RF-03 and 03-data-model.md. */
export const FILE_LIMITS = {
  maxFiles: 500,
  maxFileBytes: 2 * 1024 * 1024,
  maxProjectBytes: 20 * 1024 * 1024,
  maxPathLength: 255,
  maxSegmentLength: 100,
  maxDepth: 8,
  allowedExtensions: ['.ts', '.tsx', '.js', '.jsx', '.json', '.md', '.txt', '.css', '.svg', '.png', '.jpg', '.jpeg'],
} as const;

export const PROJECT_NAME_RE = /^[a-z0-9][a-z0-9-]{1,38}$/;

export const BUILD_LIMITS = {
  /** Wall-clock budget for one build in the worker (T-05). */
  timeoutMs: 10_000,
  /** V8 old-space cap for the worker process, in MB. */
  maxOldSpaceMb: 256,
  maxDiagnostics: 100,
  maxBundleBytes: 8 * 1024 * 1024,
} as const;

export const SESSION = {
  cookieName: 'gf_session',
  ttlMs: 30 * 24 * 3600 * 1000,
} as const;

export const LOGIN = {
  codeTtlMs: 10 * 60 * 1000,
  maxAttempts: 5,
} as const;

export const TEMPLATES = ['blank', 'tabs', 'list-detail'] as const;
export type TemplateId = (typeof TEMPLATES)[number];

/** Editor autosave delay. Part of the NFR-01 budget (edit → visible), so the benchmark reads the same constant. */
export const EDITOR = { saveDebounceMs: 150 } as const;
