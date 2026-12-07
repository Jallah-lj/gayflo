import { COMMAND_HELP, HELP } from './commands.ts';

/** The command order shown in the reference: the order of the overview table in `gayflo --help`. */
export function commandOrder(): string[] {
  const names = [...HELP.matchAll(/^ {2}([a-z]+)(?: |$)/gm)].map((m) => m[1]!);
  return names.filter((n) => Object.hasOwn(COMMAND_HELP, n));
}

/** The CLI reference, produced from the CLI's own help text so the page cannot drift from the program (RF-26). */
export function cliReferenceMarkdown(): string {
  const parts: string[] = ['## All commands', '', '```text', HELP.trimEnd(), '```', ''];
  for (const name of commandOrder()) {
    parts.push(`## gayflo ${name}`, '', '```text', COMMAND_HELP[name]!.trimEnd(), '```', '');
  }
  return parts.join('\n').trimEnd() + '\n';
}

export { COMMAND_HELP, HELP };
