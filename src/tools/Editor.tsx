import { useEffect, useRef } from "react";
import { EditorState, Compartment, type Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { json } from "@codemirror/lang-json";
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";
import { xml } from "@codemirror/lang-xml";

const languages: Record<string, () => Extension> = {
  json,
  markdown,
  xml,
  html: xml,
  typescript: () => javascript({ typescript: true }),
  javascript,
};
const theme = EditorView.theme({
  "&": { color: "var(--fg)", backgroundColor: "var(--panel)" },
  ".cm-gutters": {
    backgroundColor: "var(--panel)",
    color: "var(--muted)",
    borderColor: "var(--line)",
  },
  ".cm-activeLine": { backgroundColor: "var(--raise)" },
  "&.cm-focused": { outline: "1px solid var(--accent)" },
  ".cm-cursor": { borderLeftColor: "var(--fg)" },
  ".cm-content": { caretColor: "var(--fg)" },
});
export default function Editor({
  value,
  set,
  label,
  language = "text",
}: {
  value: string;
  set: (value: string) => void;
  label: string;
  language?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const change = useRef(set);
  const compartment = useRef(new Compartment());
  const internal = useRef(false);
  change.current = set;
  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          theme,
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          compartment.current.of(languages[language]?.() ?? []),
          EditorView.contentAttributes.of({ "aria-label": label }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !internal.current)
              change.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [label]);
  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value) {
      internal.current = true;
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: value },
      });
      internal.current = false;
    }
  }, [value]);
  useEffect(() => {
    view.current?.dispatch({
      effects: compartment.current.reconfigure(languages[language]?.() ?? []),
    });
  }, [language]);
  return <div ref={host} />;
}
