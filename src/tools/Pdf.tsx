import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  PDFDocument,
  PDFName,
  PDFRef,
  PDFTextField,
  PDFCheckBox,
  PDFDropdown,
  PDFRadioGroup,
  PDFOptionList,
  StandardFonts,
  degrees,
  rgb,
} from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  RotateCw,
  Undo2,
  Redo2,
  Copy,
  Trash2,
  Plus,
  ChevronUp,
  ChevronDown,
  Pencil,
} from "lucide-react";
import type { ToolProps } from "../registry";
import {
  decodeImage,
  binary,
  canvasBlob,
  Exports,
  Field,
  FilePicker,
  Job,
  stem,
  tr,
  useFiles,
  useJob,
} from "../shared";
import PdfTextEdit from "./PdfTextEdit";
import PdfOptimize from "./PdfOptimize";
import { openPdf, renderPage } from "./pdf-engine";

type Point = { x: number; y: number };
type Mark = {
  kind: string;
  points: Point[];
  text: string;
  color: string;
  background?: string;
  size: number;
};
type Sheet = { id: string; source: number; rotation: number; marks: Mark[] };
const fresh = (source: number): Sheet => ({
  id: crypto.randomUUID(),
  source,
  rotation: 0,
  marks: [],
});
function color(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
function parsePages(value: string, total: number) {
  if (!value.trim()) return Array.from({ length: total }, (_, i) => i);
  return value.split(",").flatMap((entry) => {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(entry.trim());
    if (!match)
      throw new Error(
        "Use page numbers or ranges such as 1, 3–5 (with a hyphen).",
      );
    const start = +match[1],
      end = +(match[2] ?? match[1]);
    if (start < 1 || end < start || end > total)
      throw new Error(`Page range must be within 1–${total}.`);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i - 1);
  });
}
export default function Pdf(props: ToolProps) {
  if (props.tool.id === "pdf-edit-text") return <PdfTextEdit {...props} />;
  if (["pdf-studio", "pdf-replace-region"].includes(props.tool.id))
    return <Studio {...props} />;
  if (["pdf-password", "pdf-compress"].includes(props.tool.id))
    return <PdfOptimize {...props} />;
  if (props.tool.id === "pdf-form") return <Forms {...props} />;
  return <Utility {...props} />;
}
function Utility({ tool, files: incoming, lang, transfer }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [outputs, setOutputs] = useState<File[]>([]);
  const [pages, setPages] = useState("");
  const [split, setSplit] = useState(false);
  const [format, setFormat] = useState("png");
  const [password, setPassword] = useState("");
  const [metadata, setMetadata] = useState("");
  const [clear, setClear] = useState(false);
  const [scale, setScale] = useState(1.5);
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  async function process() {
    setOutputs([]);
    setMetadata("");
    const result = await job.run(async (signal, report) => {
      const name = stem(files[0].name);
      const bytes = () => files[0].arrayBuffer();
      const pdfFile = async (doc: PDFDocument, filename: string) =>
        new File([binary(await doc.save())], filename, {
          type: "application/pdf",
        });
      if (tool.id === "pdf-merge" || tool.id === "images-pdf") {
        const output = await PDFDocument.create();
        for (const [i, file] of files.entries()) {
          signal.throwIfAborted();
          report(file.name, i / files.length);
          if (tool.id === "pdf-merge") {
            const input = await PDFDocument.load(await file.arrayBuffer());
            for (const page of await output.copyPages(
              input,
              input.getPageIndices(),
            ))
              output.addPage(page);
          } else {
            const img = await decodeImage(file);
            const canvas = document.createElement("canvas");
            try {
              canvas.width = img.width;
              canvas.height = img.height;
              canvas.getContext("2d")!.drawImage(img, 0, 0);
              const embedded = await output.embedPng(
                await (await canvasBlob(canvas)).arrayBuffer(),
              );
              const factor = Math.min(
                1,
                14400 / Math.max(img.width, img.height),
              );
              const page = output.addPage([
                img.width * factor,
                img.height * factor,
              ]);
              page.drawImage(embedded, {
                width: page.getWidth(),
                height: page.getHeight(),
              });
            } finally {
              img.close();
              canvas.width = 0;
            }
          }
        }
        return [
          await pdfFile(
            output,
            tool.id === "pdf-merge" ? "merged.pdf" : "images.pdf",
          ),
        ];
      }
      if (tool.id === "pdf-extract") {
        const input = await PDFDocument.load(await bytes());
        const selected = parsePages(pages, input.getPageCount());
        const groups = split ? selected.map((index) => [index]) : [selected];
        const output: File[] = [];
        for (const [i, group] of groups.entries()) {
          signal.throwIfAborted();
          report(`${i + 1} / ${groups.length}`, i / groups.length);
          const doc = await PDFDocument.create();
          for (const page of await doc.copyPages(input, group))
            doc.addPage(page);
          output.push(
            await pdfFile(
              doc,
              `${name}-${split ? `page-${group[0] + 1}` : "pages"}.pdf`,
            ),
          );
        }
        return output;
      }
      if (tool.id === "pdf-metadata") {
        const input = await PDFDocument.load(await bytes(), {
          updateMetadata: false,
        });
        setMetadata(
          JSON.stringify(
            {
              title: input.getTitle(),
              author: input.getAuthor(),
              subject: input.getSubject(),
              keywords: input.getKeywords(),
              creator: input.getCreator(),
              producer: input.getProducer(),
              creationDate: input.getCreationDate(),
              modificationDate: input.getModificationDate(),
              pages: input.getPageCount(),
            },
            null,
            2,
          ),
        );
        if (!clear) return [];
        const info = input.context.trailerInfo.Info;
        if (info instanceof PDFRef) input.context.delete(info);
        delete input.context.trailerInfo.Info;
        input.catalog.delete(PDFName.of("Metadata"));
        return [await pdfFile(input, `${name}-properties-cleared.pdf`)];
      }
      const task = openPdf(await bytes(), password);
      const abort = () => {
        void task.destroy().catch(() => undefined);
      };
      signal.addEventListener("abort", abort, { once: true });
      const canvas = document.createElement("canvas");
      try {
        signal.throwIfAborted();
        const doc = await task.promise;
        const chosen = parsePages(pages, doc.numPages);
        const result: File[] = [];
        const text: string[] = [];
        for (const [i, index] of chosen.entries()) {
          signal.throwIfAborted();
          report(`${i + 1} / ${chosen.length}`, i / chosen.length);
          if (tool.id === "pdf-text") {
            const content = await (
              await doc.getPage(index + 1)
            ).getTextContent();
            text.push(
              content.items
                .map((item) =>
                  "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "",
                )
                .join("")
                .trimEnd(),
            );
          } else {
            await renderPage(doc, index + 1, canvas, scale);
            const blob = await canvasBlob(canvas, `image/${format}`, 0.92);
            result.push(
              new File(
                [blob],
                `${name}-${index + 1}.${format === "jpeg" ? "jpg" : format}`,
                { type: blob.type },
              ),
            );
          }
        }
        if (tool.id === "pdf-text") {
          if (!text.some((part) => part.trim()))
            throw new Error(
              t(
                "No selectable text found. This document may contain scans.",
                "Kein auswählbarer Text gefunden. Das Dokument enthält möglicherweise Scans.",
              ),
            );
          result.push(
            new File([text.join("\n\n")], `${name}.txt`, {
              type: "text/plain",
            }),
          );
        }
        return result;
      } finally {
        signal.removeEventListener("abort", abort);
        canvas.width = 0;
        await task.destroy().catch(() => undefined);
      }
    });
    if (result) setOutputs(result);
  }
  return (
    <>
      <FilePicker
        disabled={job.busy}
        files={files}
        set={(next) => {
          setFiles(next);
          setOutputs([]);
          setMetadata("");
        }}
        lang={lang}
        accept={tool.accepts}
        reorder={["pdf-merge", "images-pdf"].includes(tool.id)}
        multiple={["pdf-merge", "images-pdf"].includes(tool.id)}
      />
      <div className="fields">
        {["pdf-extract", "pdf-render", "pdf-text"].includes(tool.id) && (
          <Field label={t("Pages · blank for all", "Seiten · leer für alle")}>
            <input
              value={pages}
              onChange={(e) => setPages(e.target.value)}
              placeholder="1, 3-5"
            />
          </Field>
        )}
        {tool.id === "pdf-extract" && (
          <label>
            <input
              type="checkbox"
              checked={split}
              onChange={(e) => setSplit(e.target.checked)}
            />{" "}
            {t("One file per page", "Eine Datei pro Seite")}
          </label>
        )}
        {tool.id === "pdf-render" && (
          <>
            <Field label={t("Format", "Format")}>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                <option>png</option>
                <option>jpeg</option>
                <option>webp</option>
              </select>
            </Field>
            <Field label={t("Render scale", "Skalierung")}>
              <select value={scale} onChange={(e) => setScale(+e.target.value)}>
                {[0.75, 1, 1.5, 2, 3].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
          </>
        )}
        {["pdf-render", "pdf-text"].includes(tool.id) && (
          <Field
            label={t(
              "Document password (optional)",
              "Dokumentpasswort (optional)",
            )}
          >
            <input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        )}
        {tool.id === "pdf-metadata" && (
          <label>
            <input
              type="checkbox"
              checked={clear}
              onChange={(e) => setClear(e.target.checked)}
            />{" "}
            {t(
              "Export with document properties cleared",
              "Mit bereinigten Dokumenteigenschaften exportieren",
            )}
          </label>
        )}
      </div>
      <button
        className="primary"
        disabled={!files.length || job.busy}
        onClick={process}
      >
        {tool.id === "pdf-metadata"
          ? t("Inspect", "Ansehen")
          : t("Process files", "Dateien verarbeiten")}
      </button>
      <Job job={job} lang={lang} />
      {metadata && <pre className="result">{metadata}</pre>}
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}

function Studio({
  files: incoming,
  lang,
  transfer,
  tool,
  openTool,
}: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [sourceError, setSourceError] = useState("");
  const [viewError, setViewError] = useState("");
  const [sheetId, setSheetId] = useState("");
  const [history, setHistory] = useState<Sheet[][]>([[]]);
  const [step, setStep] = useState(0);
  const [zoom, setZoom] = useState(0.85);
  const [mode, setMode] = useState(
    tool.id === "pdf-replace-region" ? "replace" : "text",
  );
  const [background, setBackground] = useState("#ffffff");
  const [ink, setInk] = useState("#151515");
  const [fontSize, setFontSize] = useState(18);
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState(-1);
  const [draft, setDraft] = useState<Point[]>([]);
  const drawing = useRef<Point[]>([]);
  const [outputs, setOutputs] = useState<File[]>([]);
  const [dimensions, setDimensions] = useState([612, 792]);
  const [intrinsicRotation, setIntrinsicRotation] = useState(0);
  const surface = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const dragged = useRef("");
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  const pages = history[step] ?? [];
  const page = pages.find((item) => item.id === sheetId) ?? pages[0];
  const index = pages.indexOf(page);
  const file = files[0];
  function commit(next: Sheet[]) {
    setHistory([...history.slice(0, step + 1), next]);
    setStep(step + 1);
    setOutputs([]);
  }
  function update(updatePage: (sheet: Sheet) => Sheet) {
    commit(
      pages.map((item) => (item.id === page.id ? updatePage(item) : item)),
    );
  }
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= pages.length || from === to) return;
    const next = [...pages];
    next.splice(to, 0, next.splice(from, 1)[0]);
    commit(next);
  }
  function undo(delta: number) {
    setStep((i) => Math.max(0, Math.min(history.length - 1, i + delta)));
    setSelected(-1);
    setOutputs([]);
  }
  useEffect(() => {
    let valid = true;
    let task: ReturnType<typeof openPdf> | undefined;
    setDoc(undefined);
    setSourceError("");
    setHistory([[]]);
    setStep(0);
    setOutputs([]);
    if (file)
      void file
        .arrayBuffer()
        .then(async (data) => {
          if (!valid) return;
          task = openPdf(data);
          const input = await task.promise;
          if (!valid) return;
          const sheets = Array.from({ length: input.numPages }, (_, i) =>
            fresh(i + 1),
          );
          setDoc(input);
          setHistory([sheets]);
          setSheetId(sheets[0]?.id ?? "");
        })
        .catch((error) => {
          if (valid) setSourceError(String(error.message ?? error));
        });
    return () => {
      valid = false;
      void task?.destroy().catch(() => undefined);
    };
  }, [file]);
  const source = page?.source;
  const rotation = page?.rotation ?? 0;
  useEffect(() => {
    if (source === undefined) return;
    const canvas = document.createElement("canvas");
    const host = canvasHost.current;
    let valid = true;
    let render:
      | ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]>
      | undefined;
    setViewError("");
    async function draw() {
      if (!source) {
        canvas.width = Math.round(612 * zoom);
        canvas.height = Math.round(792 * zoom);
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        setDimensions([612, 792]);
        setIntrinsicRotation(0);
      } else if (doc) {
        const pdfPage = await doc.getPage(source);
        if (!valid) return;
        const original = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({ scale: zoom });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        render = pdfPage.render({ canvas, viewport });
        await render.promise;
        if (!valid) return;
        setDimensions([original.width, original.height]);
        setIntrinsicRotation(pdfPage.rotate);
      }
      if (valid) host?.replaceChildren(canvas);
    }
    void draw().catch((error) => {
      if (valid) setViewError(String(error.message ?? error));
    });
    return () => {
      valid = false;
      render?.cancel();
      host?.replaceChildren();
    };
  }, [doc, source, zoom]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target as HTMLElement)?.closest(
          "input,textarea,select,[contenteditable]",
        )
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        setStep((i) =>
          Math.max(0, Math.min(history.length - 1, i + (e.shiftKey ? 1 : -1))),
        );
        setSelected(-1);
        setOutputs([]);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [history.length]);
  function point(event: PointerEvent<HTMLDivElement>): Point {
    const el = surface.current!;
    const rect = el.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width,
      y = (event.clientY - rect.top) / rect.height;
    const [a, b] =
      rotation === 90
        ? [y, 1 - x]
        : rotation === 180
          ? [1 - x, 1 - y]
          : rotation === 270
            ? [1 - y, x]
            : [x, y];
    return { x: Math.min(1, Math.max(0, a)), y: Math.min(1, Math.max(0, b)) };
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (!page || event.button !== 0) return;
    const p = point(event);
    if (mode === "select") {
      const match = page.marks.findLastIndex((mark) =>
        mark.points.some(
          (q) =>
            Math.hypot(
              (q.x - p.x) * dimensions[0],
              (q.y - p.y) * dimensions[1],
            ) < 24,
        ),
      );
      setSelected(match);
      if (match < 0) return;
    } else if (["text", "signature"].includes(mode)) {
      if (value.trim())
        update((sheet) => ({
          ...sheet,
          marks: [
            ...sheet.marks,
            {
              kind: mode,
              text: value.replace(/[\r\n]/g, " "),
              points: [p],
              size: fontSize,
              color: ink,
            },
          ],
        }));
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = [p];
    setDraft([p]);
  }
  function finish(event: PointerEvent<HTMLDivElement>) {
    if (!drawing.current.length || !page) return;
    const end = point(event),
      start = drawing.current[0];
    const points = mode === "draw" ? [...drawing.current, end] : [start, end];
    if (mode === "select" && selected >= 0) {
      update((sheet) => ({
        ...sheet,
        marks: sheet.marks.map((mark, i) =>
          i === selected
            ? {
                ...mark,
                points: mark.points.map((p) => ({
                  x: p.x + end.x - start.x,
                  y: p.y + end.y - start.y,
                })),
              }
            : mark,
        ),
      }));
    } else if (mode === "replace") {
      if (
        value.trim() &&
        Math.abs(start.x - end.x) * dimensions[0] >= 3 &&
        Math.abs(start.y - end.y) * dimensions[1] >= 3
      ) {
        update((sheet) => ({
          ...sheet,
          marks: [
            ...sheet.marks,
            {
              kind: "replace",
              points,
              text: value,
              color: ink,
              background,
              size: fontSize,
            },
          ],
        }));
      }
    } else if (mode !== "select") {
      update((sheet) => ({
        ...sheet,
        marks: [
          ...sheet.marks,
          { kind: mode, points, text: "", size: fontSize, color: ink },
        ],
      }));
    }
    drawing.current = [];
    setDraft([]);
  }
  async function exportPdf() {
    const output = await job.run(async (signal, report) => {
      const hasRedactions = pages.some((sheet) =>
        sheet.marks.some((mark) => mark.kind === "redact"),
      );
      const hasReplacements = pages.some((sheet) =>
        sheet.marks.some((mark) => mark.kind === "replace"),
      );
      const original = file
        ? await PDFDocument.load(await file.arrayBuffer())
        : await PDFDocument.create();
      const result = await PDFDocument.create();
      const font = await result.embedFont(StandardFonts.Helvetica);
      const signature = await result.embedFont(StandardFonts.TimesRomanItalic);
      const originals = pages.filter((sheet) => sheet.source);
      // Reusing a copied page object would share its rotation and marks with duplicates.
      const copies = [];
      for (const sheet of originals) {
        signal.throwIfAborted();
        copies.push((await result.copyPages(original, [sheet.source - 1]))[0]);
      }
      for (const [i, sheet] of pages.entries()) {
        signal.throwIfAborted();
        report(`${i + 1} / ${pages.length}`, i / pages.length);
        const pdfPage = sheet.source
          ? result.addPage(copies.shift()!)
          : result.addPage([612, 792]);
        const old = ((pdfPage.getRotation().angle % 360) + 360) % 360;
        pdfPage.setRotation(degrees((old + sheet.rotation) % 360));
        const box = pdfPage.getCropBox();
        const locate = (p: Point) => {
          const [x, y] =
            old === 90
              ? [p.y, p.x]
              : old === 180
                ? [1 - p.x, p.y]
                : old === 270
                  ? [1 - p.y, 1 - p.x]
                  : [p.x, 1 - p.y];
          return { x: box.x + x * box.width, y: box.y + y * box.height };
        };
        for (const mark of sheet.marks.toSorted(
          (a, b) => Number(a.kind === "redact") - Number(b.kind === "redact"),
        )) {
          const a = locate(mark.points[0]),
            b = locate(mark.points.at(-1)!);
          const fill = color(mark.color);
          if (mark.kind === "replace") {
            const [first, last] = [mark.points[0], mark.points.at(-1)!];
            const w =
              Math.abs(first.x - last.x) * (old % 180 ? box.height : box.width);
            const h =
              Math.abs(first.y - last.y) * (old % 180 ? box.width : box.height);
            const position = locate({
              x: Math.min(first.x, last.x),
              y: Math.max(first.y, last.y),
            });
            const canvas = document.createElement("canvas");
            try {
              canvas.width = Math.ceil(w * 3);
              canvas.height = Math.ceil(h * 3);
              const ctx = canvas.getContext("2d")!;
              ctx.scale(3, 3);
              ctx.fillStyle = mark.background ?? "#ffffff";
              ctx.fillRect(0, 0, w, h);
              ctx.fillStyle = mark.color;
              ctx.font = `${Math.min(mark.size, h * 0.9)}px Helvetica, Arial, sans-serif`;
              ctx.textBaseline = "middle";
              ctx.fillText(mark.text, 0, h / 2, w);
              const image = await result.embedPng(
                await (await canvasBlob(canvas)).arrayBuffer(),
              );
              pdfPage.drawImage(image, {
                ...position,
                width: w,
                height: h,
                rotate: degrees(old),
              });
            } finally {
              canvas.width = 0;
            }
            continue;
          }
          if (mark.kind === "text" || mark.kind === "signature")
            pdfPage.drawText(mark.text, {
              ...a,
              size: mark.size,
              font: mark.kind === "signature" ? signature : font,
              color: fill,
              rotate: degrees(old),
            });
          else if (
            mark.kind === "highlight" ||
            mark.kind === "rect" ||
            mark.kind === "redact"
          ) {
            const rect = {
              x: Math.min(a.x, b.x),
              y: Math.min(a.y, b.y),
              width: Math.abs(a.x - b.x),
              height: Math.abs(a.y - b.y),
            };
            pdfPage.drawRectangle(
              mark.kind === "rect"
                ? { ...rect, borderColor: fill, borderWidth: 2 }
                : {
                    ...rect,
                    color: mark.kind === "redact" ? rgb(0, 0, 0) : fill,
                    opacity: mark.kind === "highlight" ? 0.35 : 1,
                  },
            );
          } else {
            for (let j = 1; j < mark.points.length; j++)
              pdfPage.drawLine({
                start: locate(mark.points[j - 1]),
                end: locate(mark.points[j]),
                thickness: 2,
                color: fill,
              });
          }
        }
      }
      let bytes = binary(await result.save());
      if (hasRedactions || hasReplacements) {
        // Secure redaction rebuilds every page. Visual replacements rebuild only
        // affected pages so untouched pages keep their selectable content.
        const task = openPdf(bytes);
        const clean = await PDFDocument.create();
        const canvas = document.createElement("canvas");
        const cancel = () => {
          void task.destroy().catch(() => undefined);
        };
        signal.addEventListener("abort", cancel, { once: true });
        try {
          const rendered = await task.promise;
          for (let n = 1; n <= rendered.numPages; n++) {
            signal.throwIfAborted();
            report(
              `${t("Flattening", "Reduziere")} ${n} / ${rendered.numPages}`,
              (n - 1) / rendered.numPages,
            );
            if (
              !hasRedactions &&
              !pages[n - 1].marks.some((mark) => mark.kind === "replace")
            ) {
              const [unchanged] = await clean.copyPages(result, [n - 1]);
              clean.addPage(unchanged);
              continue;
            }
            const { viewport } = await renderPage(rendered, n, canvas, 2);
            const embed = await clean.embedPng(
              await (await canvasBlob(canvas)).arrayBuffer(),
            );
            const next = clean.addPage([
              viewport.width / 2,
              viewport.height / 2,
            ]);
            next.drawImage(embed, {
              width: next.getWidth(),
              height: next.getHeight(),
            });
          }
          bytes = binary(await clean.save());
        } finally {
          signal.removeEventListener("abort", cancel);
          canvas.width = 0;
          await task.destroy().catch(() => undefined);
        }
      }
      return new File(
        [bytes],
        `${file ? stem(file.name) : "document"}-${hasRedactions ? "redacted" : "edited"}.pdf`,
        { type: "application/pdf" },
      );
    });
    if (output) setOutputs([output]);
  }
  const [w, h] = dimensions;
  const measure = useRef<CanvasRenderingContext2D | null>(null);
  function showMark(mark: Mark, i: number) {
    const a = mark.points[0],
      b = mark.points.at(-1)!;
    const paint = mark.kind === "redact" ? "black" : mark.color;
    const x = a.x * w,
      y = a.y * h;
    const regionWidth = Math.abs(x - b.x * w);
    const regionFontSize = Math.min(mark.size, Math.abs(y - b.y * h) * 0.9);
    let fittedLength: number | undefined;
    if (mark.kind === "replace" && i >= 0) {
      measure.current ??= document.createElement("canvas").getContext("2d");
      if (measure.current) {
        measure.current.font = `${regionFontSize}px Helvetica, Arial, sans-serif`;
        if (measure.current.measureText(mark.text).width > regionWidth)
          fittedLength = regionWidth;
      }
    }
    return (
      <g key={i} style={{ opacity: i === selected ? 0.65 : undefined }}>
        {["text", "signature"].includes(mark.kind) ? (
          <text
            x={x}
            y={y}
            fontFamily={
              mark.kind === "signature" ? "serif" : "Helvetica,sans-serif"
            }
            fontStyle={mark.kind === "signature" ? "italic" : undefined}
            fontSize={mark.size}
            fill={paint}
          >
            {mark.text}
          </text>
        ) : mark.kind === "replace" && i === -1 ? (
          <rect
            x={Math.min(x, b.x * w)}
            y={Math.min(y, b.y * h)}
            width={regionWidth}
            height={Math.abs(y - b.y * h)}
            fill="none"
            stroke="#2867d8"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
        ) : mark.kind === "replace" ? (
          <svg
            x={Math.min(x, b.x * w)}
            y={Math.min(y, b.y * h)}
            width={Math.abs(x - b.x * w)}
            height={Math.abs(y - b.y * h)}
            overflow="hidden"
          >
            <rect
              width="100%"
              height="100%"
              fill={mark.background ?? "#ffffff"}
            />
            <text
              x="0"
              y="50%"
              dominantBaseline="central"
              fill={mark.color}
              fontFamily="Helvetica, Arial, sans-serif"
              fontSize={regionFontSize}
              textLength={fittedLength}
              lengthAdjust="spacingAndGlyphs"
            >
              {mark.text}
            </text>
          </svg>
        ) : ["highlight", "rect", "redact"].includes(mark.kind) ? (
          <rect
            x={Math.min(x, b.x * w)}
            y={Math.min(y, b.y * h)}
            width={Math.abs(x - b.x * w)}
            height={Math.abs(y - b.y * h)}
            fill={mark.kind === "rect" ? "none" : paint}
            stroke={mark.kind === "rect" ? paint : undefined}
            strokeWidth={2}
            fillOpacity={mark.kind === "highlight" ? 0.35 : 1}
          />
        ) : (
          <polyline
            points={mark.points.map((p) => `${p.x * w},${p.y * h}`).join(" ")}
            stroke={paint}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>
    );
  }
  return (
    <>
      <div className="workbar">
        <FilePicker
          disabled={job.busy}
          files={files}
          set={setFiles}
          lang={lang}
          accept={tool.accepts}
          multiple={false}
        />
        <button
          disabled={job.busy}
          onClick={() => {
            if (
              step &&
              !window.confirm(
                t(
                  "Leave this workspace and discard its current edits?",
                  "Arbeitsbereich verlassen und aktuelle Änderungen verwerfen?",
                ),
              )
            )
              return;
            openTool("pdf-edit-text", file ? [file] : undefined);
          }}
        >
          <Pencil size={16} />
          {t("Edit existing text", "Vorhandenen Text bearbeiten")}
        </button>
      </div>
      <p className="note">
        {t(
          "Redaction exports image-only pages.",
          "Schwärzungen werden als Bildseiten exportiert.",
        )}
      </p>
      {sourceError && (
        <p role="alert" className="error">
          {sourceError}
        </p>
      )}
      <fieldset disabled={job.busy} className="editor-chrome">
        <div className="toolbar">
          <button
            title={t("Add blank page", "Leere Seite einfügen")}
            aria-label={t("Add blank page", "Leere Seite einfügen")}
            onClick={() => {
              const added = fresh(0);
              commit([...pages, added]);
              setSheetId(added.id);
              setSelected(-1);
            }}
          >
            <Plus size={17} />
          </button>
          <button
            title={t("Undo", "Rückgängig")}
            aria-label={t("Undo", "Rückgängig")}
            disabled={!step}
            onClick={() => undo(-1)}
          >
            <Undo2 size={17} />
          </button>
          <button
            title={t("Redo", "Wiederholen")}
            aria-label={t("Redo", "Wiederholen")}
            disabled={step >= history.length - 1}
            onClick={() => undo(1)}
          >
            <Redo2 size={17} />
          </button>
          {page && (
            <>
              <button
                aria-label={t("Rotate page", "Seite drehen")}
                title={t("Rotate page", "Seite drehen")}
                onClick={() =>
                  update((p) => ({ ...p, rotation: (p.rotation + 90) % 360 }))
                }
              >
                <RotateCw size={17} />
              </button>
              <button
                aria-label={t("Duplicate page", "Seite duplizieren")}
                title={t("Duplicate page", "Seite duplizieren")}
                onClick={() => {
                  const clone = { ...page, id: crypto.randomUUID() };
                  const next = [...pages];
                  next.splice(index + 1, 0, clone);
                  commit(next);
                  setSheetId(clone.id);
                }}
              >
                <Copy size={17} />
              </button>
              <button
                aria-label={t("Delete page", "Seite löschen")}
                title={t("Delete page", "Seite löschen")}
                onClick={() => {
                  commit(pages.filter((p) => p.id !== page.id));
                  setSelected(-1);
                }}
              >
                <Trash2 size={17} />
              </button>
              <button
                aria-label={t("Move page earlier", "Seite nach vorne")}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ChevronUp size={17} />
              </button>
              <button
                aria-label={t("Move page later", "Seite nach hinten")}
                disabled={index === pages.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ChevronDown size={17} />
              </button>
            </>
          )}
          <select
            aria-label={t("Zoom", "Zoom")}
            value={zoom}
            onChange={(e) => setZoom(+e.target.value)}
          >
            {[0.35, 0.55, 0.7, 0.85, 1, 1.25, 1.5, 2].map((v) => (
              <option key={v} value={v}>
                {v * 100}%
              </option>
            ))}
          </select>
          <button
            className="primary"
            disabled={!pages.length}
            onClick={exportPdf}
          >
            {t("Export PDF", "PDF exportieren")}
          </button>
        </div>
        {page && (
          <>
            <div className="fields">
              <Field label={t("Annotation tool", "Anmerkungswerkzeug")}>
                <select
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value);
                    setSelected(-1);
                  }}
                >
                  {[
                    ["text", "Text", "Text"],
                    [
                      "replace",
                      "Replace text on page",
                      "Text auf der Seite ersetzen",
                    ],
                    ["signature", "Typed signature", "Getippte Unterschrift"],
                    ["draw", "Freehand / signature", "Freihand / Unterschrift"],
                    ["line", "Line", "Linie"],
                    ["rect", "Rectangle", "Rechteck"],
                    ["highlight", "Highlight region", "Bereich markieren"],
                    ["redact", "Secure redaction", "Sichere Schwärzung"],
                    [
                      "select",
                      "Move or delete mark",
                      "Markierung verschieben oder löschen",
                    ],
                  ].map(([id, en, de]) => (
                    <option value={id} key={id}>
                      {t(en, de)}
                    </option>
                  ))}
                </select>
              </Field>
              {["text", "signature", "replace"].includes(mode) && (
                <>
                  <Field label={t("Text to place", "Einzufügender Text")}>
                    <input
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                    />
                  </Field>
                  <Field label={t("Font size", "Schriftgröße")}>
                    <input
                      type="number"
                      min="6"
                      max="200"
                      value={fontSize}
                      onChange={(e) =>
                        setFontSize(Math.max(6, Math.min(200, +e.target.value)))
                      }
                    />
                  </Field>
                </>
              )}
              {!["select", "redact"].includes(mode) && (
                <Field label={t("Color", "Farbe")}>
                  <input
                    type="color"
                    value={ink}
                    onChange={(e) => setInk(e.target.value)}
                  />
                </Field>
              )}
              {mode === "replace" && (
                <Field label={t("Background", "Hintergrund")}>
                  <input
                    type="color"
                    value={background}
                    onChange={(event) => setBackground(event.target.value)}
                  />
                </Field>
              )}
              {mode === "select" && (
                <button
                  disabled={selected < 0}
                  onClick={() => {
                    update((sheet) => ({
                      ...sheet,
                      marks: sheet.marks.filter((_, i) => i !== selected),
                    }));
                    setSelected(-1);
                  }}
                >
                  {t("Delete mark", "Markierung löschen")}
                </button>
              )}
            </div>
            {mode === "replace" && (
              <p className="note">
                {t(
                  "Enter the replacement, then drag a box around the original text. Edited pages export as images and lose selectable text.",
                  "Gib den Ersatztext ein und ziehe dann einen Rahmen um den alten Text. Bearbeitete Seiten werden als Bilder exportiert und verlieren auswählbaren Text.",
                )}
              </p>
            )}
            <div className="pdf-layout">
              <nav className="pages" aria-label={t("Pages", "Seiten")}>
                {pages.map((sheet, i) => (
                  <button
                    key={sheet.id}
                    draggable
                    onDragStart={(e) => {
                      dragged.current = sheet.id;
                      e.dataTransfer.setData("text/plain", sheet.id);
                    }}
                    onDragOver={(e) => {
                      if (dragged.current) e.preventDefault();
                    }}
                    onDragEnd={() => {
                      dragged.current = "";
                    }}
                    onDrop={(e) => {
                      if (dragged.current) {
                        e.preventDefault();
                        move(
                          pages.findIndex((p) => p.id === dragged.current),
                          i,
                        );
                        dragged.current = "";
                      }
                    }}
                    aria-current={page.id === sheet.id}
                    onClick={() => {
                      setSheetId(sheet.id);
                      setSelected(-1);
                    }}
                  >
                    <Thumbnail document={doc} sheet={sheet} />
                    <span>
                      {t("Page", "Seite")} {i + 1}
                    </span>
                  </button>
                ))}
              </nav>
              <div className="canvas-area">
                {viewError && <p className="error">{viewError}</p>}
                <div
                  style={{
                    width: (rotation % 180 ? h : w) * zoom,
                    height: (rotation % 180 ? w : h) * zoom,
                    position: "relative",
                  }}
                >
                  <div
                    className="pdf-surface"
                    aria-label={t("Document canvas", "Dokumentfläche")}
                    ref={surface}
                    style={{
                      width: w * zoom,
                      height: h * zoom,
                      position: "absolute",
                      top: "50%",
                      left: "50%",
                      transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                    }}
                    onPointerDown={start}
                    onPointerMove={(event) => {
                      if (!drawing.current.length) return;
                      const p = point(event);
                      drawing.current =
                        mode === "draw"
                          ? [...drawing.current, p]
                          : [drawing.current[0], p];
                      setDraft(drawing.current);
                    }}
                    onPointerUp={finish}
                    onPointerCancel={() => {
                      drawing.current = [];
                      setDraft([]);
                    }}
                  >
                    <div ref={canvasHost} data-rotation={intrinsicRotation} />
                    <svg className="pdf-overlay" viewBox={`0 0 ${w} ${h}`}>
                      {page.marks.map(showMark)}
                      {draft.length > 1 &&
                        mode !== "select" &&
                        showMark(
                          {
                            kind: mode,
                            points: draft,
                            color: ink,
                            text: "",
                            size: fontSize,
                          },
                          -1,
                        )}
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </fieldset>
      <Job job={job} lang={lang} />
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}

function Thumbnail({
  document: pdf,
  sheet,
}: {
  document?: PDFDocumentProxy;
  sheet: Sheet;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host || !pdf || !sheet.source) return;
    let valid = true;
    let task:
      | ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]>
      | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void pdf
        .getPage(sheet.source)
        .then(async (page) => {
          if (!valid) return;
          const canvas = document.createElement("canvas");
          const base = page.getViewport({
            scale: 1,
            rotation: page.rotate + sheet.rotation,
          });
          const viewport = page.getViewport({
            scale: Math.min(50 / base.width, 58 / base.height),
            rotation: page.rotate + sheet.rotation,
          });
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          task = page.render({ canvas, viewport });
          await task.promise;
          if (valid) host.replaceChildren(canvas);
        })
        .catch(() => undefined);
    });
    observer.observe(host);
    return () => {
      valid = false;
      observer.disconnect();
      task?.cancel();
      host.replaceChildren();
    };
  }, [pdf, sheet.source, sheet.rotation]);
  return <span aria-hidden="true" className="thumbnail" ref={ref} />;
}
type FormValue = string | boolean | string[];
type FormField = {
  name: string;
  value: FormValue;
  choices?: string[];
  readonly: boolean;
  multiline?: boolean;
};
function Forms({ tool, files: incoming, lang, transfer }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [fields, setFields] = useState<FormField[]>([]);
  const [flatten, setFlatten] = useState(false);
  const [notice, setNotice] = useState("");
  const [outputs, setOutputs] = useState<File[]>([]);
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  const file = files[0];
  async function load() {
    setFields([]);
    setOutputs([]);
    setNotice("");
    const next = await job.run(async () => {
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const form = doc.getForm();
      if (form.hasXFA())
        throw new Error(
          t(
            "This PDF uses unsupported XFA forms.",
            "Dieses PDF verwendet nicht unterstützte XFA-Formulare.",
          ),
        );
      const result: FormField[] = [];
      for (const field of form.getFields()) {
        const base = { name: field.getName(), readonly: field.isReadOnly() };
        if (field instanceof PDFTextField)
          result.push({
            ...base,
            value: field.getText() ?? "",
            multiline: field.isMultiline(),
          });
        else if (field instanceof PDFCheckBox)
          result.push({ ...base, value: field.isChecked() });
        else if (field instanceof PDFRadioGroup)
          result.push({
            ...base,
            value: field.getSelected() ?? "",
            choices: field.getOptions(),
          });
        else if (field instanceof PDFDropdown || field instanceof PDFOptionList)
          result.push({
            ...base,
            value: field.isMultiselect()
              ? field.getSelected()
              : (field.getSelected()[0] ?? ""),
            choices: field.getOptions(),
          });
      }
      return result;
    });
    if (next) {
      setFields(next);
      if (!next.length)
        setNotice(
          t(
            "No supported form fields found.",
            "Keine unterstützten Formularfelder gefunden.",
          ),
        );
    }
  }
  async function save() {
    setOutputs([]);
    const result = await job.run(async (signal) => {
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const form = doc.getForm();
      for (const item of fields) {
        signal.throwIfAborted();
        if (item.readonly) continue;
        const field = form.getField(item.name);
        if (field instanceof PDFTextField) field.setText(String(item.value));
        else if (field instanceof PDFCheckBox)
          item.value ? field.check() : field.uncheck();
        else if (field instanceof PDFRadioGroup)
          typeof item.value === "string" && item.value
            ? field.select(item.value)
            : field.clear();
        else if (
          field instanceof PDFDropdown ||
          field instanceof PDFOptionList
        ) {
          const selected = Array.isArray(item.value)
            ? item.value
            : item.value
              ? [String(item.value)]
              : [];
          if (selected.length) field.select(selected);
          else field.clear();
        }
      }
      if (flatten) form.flatten();
      return new File(
        [binary(await doc.save())],
        stem(file.name) + (flatten ? "-flattened.pdf" : "-filled.pdf"),
        { type: "application/pdf" },
      );
    });
    if (result) setOutputs([result]);
  }
  useEffect(() => {
    setFields([]);
    setOutputs([]);
    setNotice("");
  }, [file]);
  const change = (name: string, value: FormValue) => {
    setFields((items) =>
      items.map((item) => (item.name === name ? { ...item, value } : item)),
    );
    setOutputs([]);
  };
  return (
    <>
      <FilePicker
        disabled={job.busy}
        files={files}
        set={setFiles}
        lang={lang}
        accept={tool.accepts}
        multiple={false}
      />
      <button className="primary" disabled={!file || job.busy} onClick={load}>
        {t("Read form fields", "Formularfelder lesen")}
      </button>
      {notice && <p role="status">{notice}</p>}
      {fields.length > 0 && (
        <fieldset disabled={job.busy} className="editor-chrome">
          <div className="form-grid">
            {fields.map((item) => (
              <Field key={item.name} label={item.name}>
                {typeof item.value === "boolean" ? (
                  <input
                    type="checkbox"
                    checked={item.value}
                    disabled={item.readonly}
                    onChange={(event) =>
                      change(item.name, event.target.checked)
                    }
                  />
                ) : item.choices ? (
                  <select
                    value={item.value}
                    multiple={Array.isArray(item.value)}
                    disabled={item.readonly}
                    onChange={(event) =>
                      change(
                        item.name,
                        Array.isArray(item.value)
                          ? [...event.target.selectedOptions].map(
                              (option) => option.value,
                            )
                          : event.target.value,
                      )
                    }
                  >
                    {!Array.isArray(item.value) && <option value="">—</option>}
                    {item.choices.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : item.multiline ? (
                  <textarea
                    value={item.value as string}
                    disabled={item.readonly}
                    onChange={(event) => change(item.name, event.target.value)}
                  />
                ) : (
                  <input
                    value={item.value as string}
                    disabled={item.readonly}
                    onChange={(event) => change(item.name, event.target.value)}
                  />
                )}
              </Field>
            ))}
          </div>
          <div className="toolbar">
            <label>
              <input
                type="checkbox"
                checked={flatten}
                onChange={(event) => setFlatten(event.target.checked)}
              />{" "}
              {t(
                "Flatten form fields into page content",
                "Formularfelder im Seiteninhalt fixieren",
              )}
            </label>
            <button className="primary" onClick={save}>
              {t("Export PDF", "PDF exportieren")}
            </button>
          </div>
        </fieldset>
      )}
      <Job job={job} lang={lang} />
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}
