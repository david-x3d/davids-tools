import { useState } from "react";
import {
  Exports,
  Field,
  FilePicker,
  Job,
  size,
  stem,
  tr,
  useFiles,
  useJob,
} from "../shared";
import type { ToolProps } from "../registry";

export default function PdfOptimize({
  tool,
  files: incoming,
  lang,
  transfer,
}: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [password, setPassword] = useState("");
  const [operation, setOperation] = useState("encrypt");
  const [outputs, setOutputs] = useState<File[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  const compress = tool.id === "pdf-compress";
  async function process() {
    setOutputs([]);
    setNotes([]);
    const done = await job.run(async (signal, report) => {
      const output: File[] = [];
      const notes: string[] = [];
      for (const [index, file] of files.entries()) {
        signal.throwIfAborted();
        report(file.name, index / files.length);
        const bytes = await file.arrayBuffer();
        signal.throwIfAborted();
        const result = await new Promise<{
          bytes: ArrayBuffer;
          warnings: string[];
        }>((resolve, reject) => {
          const worker = new Worker(
            new URL("./pdf.worker.ts", import.meta.url),
            { type: "module" },
          );
          function cleanup() {
            worker.terminate();
            signal.removeEventListener("abort", cancel);
          }
          function cancel() {
            cleanup();
            reject(signal.reason);
          }
          signal.addEventListener("abort", cancel, { once: true });
          worker.onmessage = ({ data }) => {
            cleanup();
            if (data.error) reject(new Error(data.error));
            else resolve(data);
          };
          worker.onerror = (event) => {
            cleanup();
            reject(
              new Error(event.message || "The PDF worker failed to load."),
            );
          };
          worker.postMessage(
            { bytes, password, operation: compress ? "optimize" : operation },
            [bytes],
          );
        });
        if (compress) {
          notes.push(
            `${file.name} · ${size(file.size)} → ${size(result.bytes.byteLength)}`,
          );
          if (result.bytes.byteLength >= file.size)
            notes.push(
              t(
                "The optimized document is no smaller.",
                "Das optimierte Dokument ist nicht kleiner.",
              ),
            );
        }
        notes.push(...result.warnings);
        const suffix = compress
          ? "optimized"
          : operation === "encrypt"
            ? "protected"
            : "unlocked";
        output.push(
          new File([result.bytes], `${stem(file.name)}-${suffix}.pdf`, {
            type: "application/pdf",
          }),
        );
      }
      return { output, notes };
    });
    if (done) {
      setOutputs(done.output);
      setNotes(done.notes);
    }
  }
  return (
    <>
      <FilePicker
        files={files}
        set={(next) => {
          setFiles(next);
          setOutputs([]);
          setNotes([]);
        }}
        accept={tool.accepts}
        lang={lang}
        disabled={job.busy}
        multiple={compress}
      />
      {compress ? (
        <p className="note">
          {t(
            "Recompresses PDF streams without downsampling images. Savings depend on the document.",
            "Komprimiert PDF-Datenströme, ohne die Bildauflösung zu senken. Die Ersparnis hängt vom Dokument ab.",
          )}
        </p>
      ) : (
        <div className="fields">
          <Field label={t("Operation", "Vorgang")}>
            <select
              value={operation}
              onChange={(event) => {
                setOperation(event.target.value);
                setPassword("");
                setOutputs([]);
              }}
            >
              <option value="encrypt">
                {t("Encrypt with AES-256", "Mit AES-256 verschlüsseln")}
              </option>
              <option value="decrypt">
                {t("Remove password protection", "Passwortschutz entfernen")}
              </option>
            </select>
          </Field>
          <Field
            label={
              operation === "encrypt"
                ? t("New document password", "Neues Dokumentpasswort")
                : t("Current document password", "Aktuelles Dokumentpasswort")
            }
          >
            <input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
        </div>
      )}
      <button
        className="primary"
        onClick={process}
        disabled={
          job.busy ||
          !files.length ||
          (!compress && operation === "encrypt" && !password)
        }
      >
        {t("Process files", "Dateien verarbeiten")}
      </button>
      <Job job={job} lang={lang} />
      {notes.length > 0 && <pre className="result">{notes.join("\n")}</pre>}
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}
