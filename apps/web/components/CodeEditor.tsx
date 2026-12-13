'use client';
import { useEffect, useRef } from 'react';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { setDiagnostics, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { tags as t } from '@lezer/highlight';
import type { Diagnostic } from '@/lib/api';

/** Syntax colours come from the design tokens. Keywords are weight, not hue, so the signal colour stays rare. */
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--ink)', fontWeight: '600' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--ink-3)', fontStyle: 'italic' },
  { tag: [t.string, t.special(t.string)], color: 'var(--ok)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--warn)' },
  { tag: [t.typeName, t.className], color: 'var(--ink-2)', fontStyle: 'italic' },
  { tag: [t.tagName, t.angleBracket], color: 'var(--ink-2)', fontWeight: '600' },
  { tag: t.invalid, color: 'var(--signal)' },
]);

function langFor(path: string): Extension {
  return /\.(tsx?|jsx?|json)$/i.test(path) ? javascript({ jsx: true, typescript: /\.tsx?$/i.test(path) }) : [];
}

interface Props {
  docKey: string;
  initial: string;
  diagnostics: Diagnostic[];
  onChange(content: string): void;
  onSaveNow(): void;
  label: string;
  /** bump to replace the open document with `initial` (the project changed outside this editor) */
  version?: number;
}

export function CodeEditor({ docKey, initial, diagnostics, onChange, onSaveNow, label, version = 0 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const keyRef = useRef(docKey);
  const cbs = useRef({ onChange, onSaveNow });
  cbs.current = { onChange, onSaveNow };
  // Tab indents. Esc, then Tab, moves focus out (WCAG 2.1.2: no keyboard trap).
  const trap = useRef(true);

  const make = (key: string, doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        syntaxHighlighting(highlight),
        langFor(key),
        EditorView.lineWrapping,
        keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => (cbs.current.onSaveNow(), true) },
          { key: 'Escape', run: () => ((trap.current = false), false) },
          { key: 'Tab', run: (v) => (trap.current ? indentMore(v) : ((trap.current = true), false)) },
          { key: 'Shift-Tab', run: (v) => (trap.current ? indentLess(v) : false) },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.domEventHandlers({ keydown: (e) => (e.key !== 'Tab' && e.key !== 'Escape' && e.key !== 'Shift' ? ((trap.current = true), false) : false) }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) cbs.current.onChange(u.state.doc.toString());
        }),
        EditorView.contentAttributes.of({ 'aria-label': `Code editor. Tab indents. Press Escape then Tab to leave the editor.` }),
      ],
    });

  useEffect(() => {
    const v = new EditorView({ state: make(docKey, initial), parent: host.current! });
    // The scroll container must be keyboard-focusable so people who can't use a mouse can scroll long files (WCAG 2.1.1; axe: scrollable-region-focusable).
    v.scrollDOM.tabIndex = 0;
    v.scrollDOM.setAttribute('aria-label', 'Scrollable code area');
    view.current = v;
    keyRef.current = docKey;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // switching files keeps each file's undo history
  useEffect(() => {
    const v = view.current;
    if (!v || keyRef.current === docKey) return;
    states.current.set(keyRef.current, v.state);
    keyRef.current = docKey;
    v.setState(states.current.get(docKey) ?? make(docKey, initial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);

  // the project changed outside this editor: drop every remembered document and show the fresh one
  const lastVersion = useRef(version);
  useEffect(() => {
    const v = view.current;
    if (!v || lastVersion.current === version) return;
    lastVersion.current = version;
    states.current.clear();
    v.setState(make(docKey, initial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  // build diagnostics for the open file appear as underlines in the editor
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const doc = v.state.doc;
    const items: CmDiagnostic[] = [];
    for (const d of diagnostics) {
      if (d.file !== docKey || !d.line || d.line > doc.lines) continue;
      const line = doc.line(d.line);
      const from = Math.min(line.from + Math.max((d.col ?? 1) - 1, 0), line.to);
      const word = /^[\w$]+/.exec(doc.sliceString(from, line.to));
      items.push({ from, to: Math.min(from + Math.max(word?.[0].length ?? 1, 1), line.to), severity: d.severity === 'error' ? 'error' : 'warning', message: d.message });
    }
    v.dispatch(setDiagnostics(v.state, items));
  }, [diagnostics, docKey]);

  return <div ref={host} className="h-full min-h-0" role="group" aria-label={label} />;
}

/** Move the caret to a diagnostic. */
export function revealLine(view: EditorView | null, line: number, col: number) {
  if (!view) return;
  const l = view.state.doc.line(Math.min(line, view.state.doc.lines));
  view.dispatch({ selection: { anchor: l.from + Math.max(col - 1, 0) }, scrollIntoView: true });
  view.focus();
}
