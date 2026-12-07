export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  fetch?: typeof fetch;
  /** read a secret (no echo) from the person; returns null when there is no terminal */
  promptSecret: (question: string) => Promise<string | null>;
  readStdin: () => Promise<string>;
  /** open a URL in the default browser; resolves false if that was not possible */
  openUrl: (url: string) => Promise<boolean>;
  /** resolves when the person presses Ctrl+C; used by long-running commands */
  signal: AbortSignal;
}

/** A failure with a message for the person and an exit code. Never carries a token. */
export class CliError extends Error {
  readonly exit: number;
  constructor(message: string, exit = 1) {
    super(message);
    this.name = 'CliError';
    this.exit = exit;
  }
}
