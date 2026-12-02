import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, RotateCcw } from "lucide-react";
import type { ToolProps } from "../registry";
import {
  Exports,
  Field,
  FilePicker,
  Job,
  stem,
  tr,
  useFiles,
  useJob,
} from "../shared";
import { openPdf } from "./pdf-engine";
import {
  canEncode,
  inspectText,
  replaceText,
  type TextRun,
} from "./pdf-text-edit";

type Edits = Record<number, Record<string, string>>;
export default function PdfTextEdit({
  files: incoming,
  lang,
  tool,
  transfer,
  openTool,
}: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [index, setIndex] = useState(0);
  const [pages, setPages] = useState(0);
  const [runs, setRuns] = useState<TextRun[]>([]);
  const [edits, setEdits] = useState<Edits>({});
  const [selected, setSelected] = useState<TextRun>();
  const [replacement, setReplacement] = useState("");
  const [sourceError, setSourceError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [working, setWorking] = useState(false);
  const [exports, setExports] = useState<File[]>([]);
  const preview = useRef<HTMLDivElement>(null);
  const job = useJob();
  const file = files[0];
  const t = (en: string, de: string) => tr(lang, en, de);
  useEffect(() => {
    setIndex(0);
    setPages(0);
    setEdits({});
    setExports([]);
  }, [file]);
  useEffect(() => {
    let current = true;
    setRuns([]);
    setSelected(undefined);
    setSourceError("");
    if (file)
      void inspectText(file, index)
        .then((next) => {
          if (!current) return;
          setPages(next.pages);
          setRuns(next.runs);
        })
        .catch((error) => {
          if (current) setSourceError(String(error.message ?? error));
        });
    return () => {
      current = false;
    };
  }, [file, index]);
  useEffect(() => {
    if (!file) return;
    const host = preview.current;
    let active = true;
    let task: ReturnType<typeof openPdf> | undefined;
    setPreviewError("");
    setWorking(true);
    async function draw() {
      const buffer = Object.keys(edits).length
        ? await replaceText(file, edits)
        : await file.arrayBuffer();
      if (!active) return;
      task = openPdf(buffer);
      const pdf = await task.promise;
      const page = await pdf.getPage(index + 1);
      const original = page.getViewport({ scale: 1 });
      const width = Math.max(240, (host?.clientWidth ?? 680) - 32);
      const viewport = page.getViewport({
        scale: Math.min(1.6, width / original.width),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      if (active) {
        host?.replaceChildren(canvas);
        setWorking(false);
      }
    }
    void draw().catch((error) => {
      if (active) {
        setPreviewError(String(error.message ?? error));
        setWorking(false);
      }
    });
    return () => {
      active = false;
      host?.replaceChildren();
      void task?.destroy().catch(() => undefined);
    };
  }, [file, index, edits]);
  function update(value: string) {
    if (!selected) return;
    const next = { ...(edits[index] ?? {}) };
    if (value === selected.text) delete next[selected.id];
    else next[selected.id] = value;
    const all = { ...edits };
    if (Object.keys(next).length) all[index] = next;
    else delete all[index];
    setEdits(all);
    setExports([]);
  }
  async function save() {
    const result = await job.run(
      async () =>
        new File(
          [await replaceText(file, edits)],
          `${stem(file.name)}-text-edited.pdf`,
          { type: "application/pdf" },
        ),
    );
    if (result) setExports([result]);
  }
  return (
    <>
      <div className="workbar">
        <FilePicker
          files={files}
          set={setFiles}
          lang={lang}
          accept={tool.accepts}
          multiple={false}
          disabled={job.busy}
        />
        {file && (
          <div className="toolbar">
            <button
              aria-label={t("Previous page", "Vorherige Seite")}
              disabled={index === 0 || job.busy}
              onClick={() => setIndex(index - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span className="page-counter">
              {pages ? `${index + 1} / ${pages}` : "—"}
            </span>
            <button
              aria-label={t("Next page", "Nächste Seite")}
              disabled={index + 1 >= pages || job.busy}
              onClick={() => setIndex(index + 1)}
            >
              <ChevronRight size={18} />
            </button>
            <button
              className="primary"
              disabled={!Object.keys(edits).length || job.busy}
              onClick={save}
            >
              {t("Export PDF", "PDF exportieren")}
            </button>
          </div>
        )}
      </div>
      {sourceError && (
        <p className="error" role="alert">
          {sourceError}
        </p>
      )}
      {file && (
        <div className="text-pdf-layout">
          <section className="text-pdf-preview">
            <div className="pane-label">
              {t("Page preview", "Seitenvorschau")}
              {working && (
                <span role="status">{t("Rendering…", "Wird gerendert…")}</span>
              )}
            </div>
            {previewError && (
              <p className="error" role="alert">
                {previewError}
              </p>
            )}
            <div className="canvas-area" ref={preview} />
          </section>
          <section className="text-pdf-inspector">
            <div className="pane-label">
              {t("Editable text", "Bearbeitbarer Text")}
              <span>{runs.length}</span>
            </div>
            {selected && (
              <form
                className="text-pdf-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (canEncode(selected, replacement)) update(replacement);
                }}
              >
                <Field label={t("Replacement text", "Ersatztext")}>
                  <input
                    value={replacement}
                    onChange={(event) => setReplacement(event.target.value)}
                    disabled={job.busy}
                  />
                </Field>
                {!canEncode(selected, replacement) && (
                  <p className="error">
                    {t(
                      "Some characters are unavailable in this font.",
                      "Einige Zeichen sind in dieser Schrift nicht verfügbar.",
                    )}
                  </p>
                )}
                <div className="toolbar">
                  <button
                    className="primary"
                    disabled={job.busy || !canEncode(selected, replacement)}
                  >
                    {t("Apply change", "Änderung übernehmen")}
                  </button>
                  {Object.hasOwn(edits[index] ?? {}, selected.id) && (
                    <button
                      type="button"
                      disabled={job.busy}
                      onClick={() => {
                        setReplacement(selected.text);
                        update(selected.text);
                      }}
                    >
                      <RotateCcw size={15} />
                      {t("Reset", "Zurücksetzen")}
                    </button>
                  )}
                </div>
              </form>
            )}
            {runs.length ? (
              <ol className="text-run-list">
                {runs.map((run, i) => (
                  <li key={run.id}>
                    <button
                      aria-pressed={selected?.id === run.id}
                      disabled={job.busy}
                      onClick={() => {
                        setSelected(run);
                        setReplacement(edits[index]?.[run.id] ?? run.text);
                      }}
                    >
                      <span className="page-counter">{i + 1}</span>
                      <span>
                        {edits[index]?.[run.id] === ""
                          ? t("Removed", "Entfernt")
                          : (edits[index]?.[run.id] ?? run.text)}
                      </span>
                      <Pencil size={14} />
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="empty">
                {t(
                  "No supported text runs on this page.",
                  "Keine unterstützten Textabschnitte auf dieser Seite.",
                )}
              </p>
            )}
          </section>
        </div>
      )}
      <div className="toolbar">
        <button
          disabled={job.busy}
          onClick={() => {
            if (
              Object.keys(edits).length &&
              !window.confirm(
                t(
                  "Switch tools and discard current edits?",
                  "Werkzeug wechseln und aktuelle Änderungen verwerfen?",
                ),
              )
            )
              return;
            openTool("pdf-replace-region", file ? [file] : undefined);
          }}
        >
          {t(
            "Replace text visually instead",
            "Text direkt auf der Seite ersetzen",
          )}
        </button>
      </div>
      <p className="note">
        {t(
          "Supports compatible standard-font text runs. Scans, subset fonts and complex text layouts may be unavailable. Replacements don’t reflow the page. Use secure redaction to remove sensitive content.",
          "Unterstützt kompatible Textabschnitte in Standardschriften. Scans, eingebettete Teilschriften und komplexe Layouts können nicht bearbeitbar sein. Änderungen brechen das Layout nicht neu um. Verwende für vertrauliche Inhalte die sichere Schwärzung.",
        )}
      </p>
      <Job job={job} lang={lang} />
      <Exports files={exports} lang={lang} transfer={transfer} />
    </>
  );
}
