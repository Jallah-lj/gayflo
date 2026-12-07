import { ClientError, redactTokens } from '@gayflo/client';
import { flagOn, parseArgs } from './args.ts';
import { COMMAND_HELP, HELP, VERSION, dev, init, link, login, logout, logs, mcp, open, realOpenUrl, realPrompt, realReadStdin, token } from './commands.ts';
import { CliError, type Io } from './io.ts';

const COMMANDS: Record<string, (io: Io, p: ReturnType<typeof parseArgs>) => Promise<number>> = { login, logout, token, init, link, open, logs, dev, mcp };

/** Run one command. Returns the exit code: 0 ok, 1 failed, 2 wrong usage. Never prints a token. */
export async function run(argv: string[], io: Io): Promise<number> {
  const p = parseArgs(argv);
  if (flagOn(p, 'version') && !p.command) { io.out(`${VERSION}\n`); return 0; }
  if (!p.command || p.command === 'help') {
    const topic = p.command === 'help' ? p.positionals[0] : undefined;
    io.out(topic && Object.hasOwn(COMMAND_HELP, topic) ? COMMAND_HELP[topic] + '\n' : HELP);
    return p.command || flagOn(p, 'help') ? 0 : 2;
  }
  const cmd = Object.hasOwn(COMMANDS, p.command) ? COMMANDS[p.command] : undefined;
  if (!cmd) {
    io.err(`Unknown command "${p.command}". Run "gayflo --help" to see the commands.\n`);
    return 2;
  }
  if (flagOn(p, 'help')) { io.out((Object.hasOwn(COMMAND_HELP, p.command) ? COMMAND_HELP[p.command] : HELP) + '\n'); return 0; }
  try {
    return await cmd(io, p);
  } catch (e) {
    const message = redactTokens(e instanceof CliError || e instanceof ClientError ? e.message : `Unexpected error: ${(e as Error).message}`);
    if (flagOn(p, 'json')) io.out(JSON.stringify({ ok: false, error: { message, code: e instanceof ClientError ? e.code : 'cli' } }) + '\n');
    else io.err(`gayflo: ${message}\n`);
    return e instanceof CliError ? e.exit : 1;
  }
}

export async function main(argv: string[]): Promise<number> {
  const ctl = new AbortController();
  process.once('SIGINT', () => ctl.abort());
  return run(argv, {
    out: (s) => void process.stdout.write(s),
    err: (s) => void process.stderr.write(s),
    env: process.env,
    cwd: process.cwd(),
    promptSecret: realPrompt,
    readStdin: realReadStdin,
    openUrl: realOpenUrl,
    signal: ctl.signal,
  });
}
