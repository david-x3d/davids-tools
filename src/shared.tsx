import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, FolderOpen, X, ChevronUp, ChevronDown } from "lucide-react";
import type { Lang, ToolProps } from "./registry";

export const tr = (lang: Lang, en: string, de: string) => (lang ? de : en);
export const stem = (name: string) => name.replace(/\.[^.]+$/, "");
export function size(bytes: number) {
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1048576
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`;
}
export function binary(bytes: ArrayLike<number>) {
  return Uint8Array.from(bytes).buffer;
}
export function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function useUrl(blob?: Blob) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!blob) {
      set("");
      return;
    }
    const value = URL.createObjectURL(blob);
    set(value);
    return () => URL.revokeObjectURL(value);
  }, [blob]);
  return url;
}
export function useJob() {
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  async function run<T>(
    job: (
      signal: AbortSignal,
      report: (message: string, progress?: number) => void,
    ) => Promise<T>,
  ) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setStatus("");
    setProgress(undefined);
    setBusy(true);
    try {
      const result = await job(controller.signal, (message, value) => {
        if (!controller.signal.aborted) {
          setStatus(message);
          setProgress(value);
        }
      });
      if (!controller.signal.aborted) return result;
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      active.current = null;
      setBusy(false);
      setStatus("");
    }
  }
  return {
    run,
    busy,
    error,
    status,
    progress,
    cancel: () => active.current?.abort(),
  };
}
export function Job({
  job,
  lang,
}: {
  job: ReturnType<typeof useJob>;
  lang: Lang;
}) {
  return (
    <>
      {job.busy && (
        <div className="job" role="status">
          <progress max={1} value={job.progress} />
          <span>{job.status || tr(lang, "Working…", "Verarbeitung…")}</span>
          <button onClick={job.cancel}>
            {tr(lang, "Cancel", "Abbrechen")}
          </button>
        </div>
      )}
      {job.error && (
        <p className="error" role="alert">
          {job.error}
        </p>
      )}
    </>
  );
}
export function useFiles(incoming: File[]) {
  const [files, setFiles] = useState(incoming);
  useEffect(() => {
    setFiles(incoming);
  }, [incoming]);
  return [files, setFiles] as const;
}
export function FilePicker({
  files,
  set,
  accept,
  lang,
  multiple = true,
  reorder = false,
  disabled = false,
}: {
  files: File[];
  set: (files: File[]) => void;
  accept?: string;
  lang: Lang;
  multiple?: boolean;
  reorder?: boolean;
  disabled?: boolean;
}) {
  function move(index: number, next: number) {
    const ordered = [...files];
    [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
    set(ordered);
  }
  return (
    <div className="file-picker">
      <label className="button">
        <FolderOpen size={17} />
        {tr(
          lang,
          multiple ? "Choose files" : "Choose file",
          multiple ? "Dateien wählen" : "Datei wählen",
        )}
        <input
          type="file"
          disabled={disabled}
          accept={accept === "*" ? undefined : accept}
          multiple={multiple}
          onChange={(event) => {
            if (event.target.files?.length)
              set(
                multiple
                  ? [...files, ...event.target.files]
                  : [...event.target.files],
              );
            event.target.value = "";
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="file-list">
          {files.map((file, index) => (
            <li key={index}>
              <span>
                {file.name} <small>{size(file.size)}</small>
              </span>
              <div className="file-actions">
                {reorder && (
                  <>
                    <button
                      disabled={disabled || index === 0}
                      aria-label={`${tr(lang, "Move earlier", "Nach vorne")} ${file.name}`}
                      onClick={() => move(index, index - 1)}
                    >
                      <ChevronUp size={15} />
                    </button>
                    <button
                      disabled={disabled || index === files.length - 1}
                      aria-label={`${tr(lang, "Move later", "Nach hinten")} ${file.name}`}
                      onClick={() => move(index, index + 1)}
                    >
                      <ChevronDown size={15} />
                    </button>
                  </>
                )}
                <button
                  disabled={disabled}
                  aria-label={`${tr(lang, "Remove", "Entfernen")} ${file.name}`}
                  onClick={() => set(files.filter((_, i) => i !== index))}
                >
                  <X size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
export function Exports({
  files,
  lang,
  transfer,
}: Pick<ToolProps, "lang" | "transfer"> & { files: File[] }) {
  const job = useJob();
  if (!files.length) return null;
  return (
    <section className="exports">
      <div className="toolbar">
        <strong>{tr(lang, "Output", "Ausgabe")}</strong>
        {files.length > 1 && (
          <button
            disabled={job.busy}
            onClick={async () => {
              const output = await job.run(async (signal) => {
                const { zipFiles } = await import("./tools/zip");
                return zipFiles(files, "exports.zip", signal);
              });
              if (output) download(output);
            }}
          >
            {tr(lang, "Download ZIP", "ZIP laden")}
          </button>
        )}
        <button onClick={() => transfer(files)}>
          {tr(lang, "Send to another tool", "An anderes Werkzeug senden")}
        </button>
      </div>
      <ul className="file-list">
        {files.map((file, index) => (
          <li key={index}>
            <span>
              {file.name} <small>{size(file.size)}</small>
            </span>
            <button
              aria-label={`${tr(lang, "Download", "Herunterladen")} ${file.name}`}
              onClick={() => download(file)}
            >
              <Download size={17} />
            </button>
          </li>
        ))}
      </ul>
      <Job job={job} lang={lang} />
    </section>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      {label}
      {children}
    </label>
  );
}
export function canvasBlob(
  canvas: HTMLCanvasElement,
  type = "image/png",
  quality?: number,
) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        if (blob?.type === type) resolve(blob);
        else reject(new Error(`The browser could not encode ${type}.`));
      },
      type,
      quality,
    ),
  );
}

export async function decodeImage(file: File) {
  if (file.type !== "image/svg+xml" && !/\.svg$/i.test(file.name))
    return createImageBitmap(file);
  const url = URL.createObjectURL(new Blob([file], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return await createImageBitmap(image);
  } finally {
    URL.revokeObjectURL(url);
  }
}
