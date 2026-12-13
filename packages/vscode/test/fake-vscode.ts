/** Just enough of the VS Code API for the extension's glue code, recording what it does. */
export const state = {
  commands: new Map<string, () => unknown>(),
  saveHandlers: [] as ((doc: any) => unknown)[],
  messages: [] as { kind: string; text: string }[],
  inputs: [] as string[],
  picks: [] as string[],
  config: { server: '', pushOnSave: true } as Record<string, unknown>,
  folders: [] as { uri: { fsPath: string } }[],
  opened: [] as string[],
  diagnostics: new Map<string, any[]>(),
  provider: null as any,
  status: { text: '', shown: false },
  output: [] as string[],
  secrets: new Map<string, string>(),
};
const disp = { dispose() {} };
export class Position { constructor(public line: number, public character: number) {} }
export class Range { constructor(public sl: number, public sc: number, public el: number, public ec: number) {} }
export class Diagnostic { source = ''; constructor(public range: Range, public message: string, public severity: number) {} }
export const DiagnosticSeverity = { Error: 0, Warning: 1 };
export const StatusBarAlignment = { Left: 1 };
export class EventEmitter<T> { private h: ((e: T) => void)[] = []; event = (f: (e: T) => void) => { this.h.push(f); return disp; }; fire(e?: T) { this.h.forEach((f) => f(e as T)); } dispose() {} }
export class McpStdioServerDefinition { constructor(public label: string, public command: string, public args: string[], public env: Record<string, string>, public version?: string) {} }
export const Uri = { file: (p: string) => ({ fsPath: p, scheme: 'file', toString: () => `file://${p}` }), parse: (s: string) => ({ fsPath: s, scheme: 'https', toString: () => s }) };
const msg = (kind: string) => async (text: string, ...rest: unknown[]) => { state.messages.push({ kind, text }); return rest.find((r) => typeof r === 'string'); };
export const window = {
  createOutputChannel: () => ({ appendLine: (s: string) => state.output.push(s), clear: () => { state.output.length = 0; }, show() {}, dispose() {} }),
  createStatusBarItem: () => ({ set text(v: string) { state.status.text = v; }, get text() { return state.status.text; }, tooltip: '', command: '', show: () => { state.status.shown = true; }, hide: () => { state.status.shown = false; }, dispose() {} }),
  showInformationMessage: msg('info'), showWarningMessage: msg('warn'), showErrorMessage: msg('error'),
  showInputBox: async () => state.inputs.shift(),
  showQuickPick: async (items: any[]) => items.find((i) => i.label === state.picks.shift()),
};
export const languages = { createDiagnosticCollection: () => ({ clear: () => state.diagnostics.clear(), set: (u: any, d: any[]) => state.diagnostics.set(u.fsPath, d), dispose() {} }) };
export const commands = {
  registerCommand: (id: string, fn: () => unknown) => { state.commands.set(id, fn); return disp; },
  executeCommand: async (id: string) => state.commands.get(id)?.(),
};
export const workspace = {
  get workspaceFolders() { return state.folders; },
  getConfiguration: () => ({ get: (k: string, d?: unknown) => (k in state.config ? state.config[k] : d) }),
  onDidSaveTextDocument: (f: (d: any) => unknown) => { state.saveHandlers.push(f); return disp; },
  onDidChangeWorkspaceFolders: () => disp,
};
export const env = { openExternal: async (u: any) => { state.opened.push(String(u)); return true; } };
export const lm = { registerMcpServerDefinitionProvider: (_id: string, p: any) => { state.provider = p; return disp; } };
