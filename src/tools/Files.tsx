import { useEffect, useState } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import Papa from "papaparse";
import type { ToolProps } from "../registry";
import {
  download,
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
import Editor from "./Editor";
import { zipFiles, unzipFiles } from "./zip";

export default function Files(props: ToolProps) {
  return ["markdown", "csv", "text"].includes(props.tool.id) ? (
    <TextFiles {...props} />
  ) : (
    <BinaryFiles {...props} />
  );
}
function TextFiles({ tool, files: incoming, lang }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [value, setValue] = useState("");
  const [output, setOutput] = useState("");
  const [format, setFormat] = useState("csv");
  const [error, setError] = useState("");
  const [action, setAction] = useState("trim");
  const t = (en: string, de: string) => tr(lang, en, de);
  useEffect(() => {
    const file = files[0];
    let valid = true;
    if (file)
      void file
        .text()
        .then((text) => {
          if (valid) {
            setValue(text);
            setOutput("");
            setError("");
            if (tool.id === "csv")
              setFormat(file.name.endsWith(".json") ? "json" : "csv");
          }
        })
        .catch((error) => {
          if (valid) setError(error.message);
        });
    return () => {
      valid = false;
    };
  }, [files, tool.id]);
  function convert() {
    try {
      if (format === "csv") {
        const data = Papa.parse(value, {
          header: true,
          skipEmptyLines: "greedy",
        });
        if (data.errors.length) throw new Error(data.errors[0].message);
        setOutput(JSON.stringify(data.data, null, 2));
      } else {
        const data: unknown = JSON.parse(value);
        if (
          !Array.isArray(data) ||
          !data.every(
            (row) => row && typeof row === "object" && !Array.isArray(row),
          )
        )
          throw new Error(
            t(
              "Expected a JSON array of records.",
              "Erwartet wird ein JSON-Array mit Objekten.",
            ),
          );
        const fields = [...new Set(data.flatMap((item) => Object.keys(item)))];
        setOutput(
          Papa.unparse(
            {
              fields,
              data: data.map((row) =>
                fields.map((field) => {
                  const cell = row[field];
                  return cell && typeof cell === "object"
                    ? JSON.stringify(cell)
                    : (cell ?? "");
                }),
              ),
            },
            { escapeFormulae: true },
          ),
        );
      }
      setError("");
    } catch (reason) {
      setOutput("");
      setError(String(reason instanceof Error ? reason.message : reason));
    }
  }
  const doc = tool.id === "markdown",
    csv = tool.id === "csv";
  const markup = doc
    ? DOMPurify.sanitize(marked.parse(value, { async: false }), {
        FORBID_TAGS: [
          "img",
          "svg",
          "video",
          "audio",
          "iframe",
          "style",
          "link",
          "form",
          "input",
          "button",
          "source",
          "object",
          "embed",
        ],
        FORBID_ATTR: ["src", "srcset", "style", "ping", "poster", "autofocus"],
      })
    : "";
  const words = [
    ...new Intl.Segmenter(lang ? "de" : "en", { granularity: "word" }).segment(
      value,
    ),
  ].filter((word) => word.isWordLike).length;
  return (
    <>
      <div className="no-print">
        <FilePicker
          files={files}
          set={setFiles}
          lang={lang}
          accept={tool.accepts}
          multiple={false}
        />
      </div>
      {doc ? (
        <>
          <div className="two">
            <div className="no-print">
              <Editor
                value={value}
                set={setValue}
                label="Markdown"
                language="markdown"
              />
            </div>
            <article
              aria-label={t("Markdown preview", "Markdown-Vorschau")}
              className="markdown"
              dangerouslySetInnerHTML={{ __html: markup }}
            />
          </div>
          <div className="toolbar no-print">
            <button className="primary" onClick={() => window.print()}>
              {t("Print / Save as PDF", "Drucken / Als PDF speichern")}
            </button>
            <button
              onClick={() =>
                download(
                  new File(
                    [value],
                    (files[0] ? stem(files[0].name) : "document") + ".md",
                    { type: "text/markdown" },
                  ),
                )
              }
            >
              {t("Download Markdown", "Markdown laden")}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="fields">
            {csv ? (
              <>
                <Field label={t("Input format", "Eingabeformat")}>
                  <select
                    value={format}
                    onChange={(e) => {
                      setFormat(e.target.value);
                      setOutput("");
                    }}
                  >
                    <option value="csv">CSV</option>
                    <option value="json">JSON</option>
                  </select>
                </Field>
                <button className="primary" onClick={convert}>
                  {t("Convert", "Konvertieren")}
                </button>
              </>
            ) : (
              <>
                <Field label={t("Action", "Aktion")}>
                  <select
                    value={action}
                    onChange={(e) => setAction(e.target.value)}
                  >
                    <option value="trim">
                      {t("Trim lines", "Zeilen kürzen")}
                    </option>
                    <option value="blank">
                      {t("Remove blank lines", "Leerzeilen entfernen")}
                    </option>
                    <option value="upper">
                      {t("Uppercase", "Großbuchstaben")}
                    </option>
                    <option value="lower">
                      {t("Lowercase", "Kleinbuchstaben")}
                    </option>
                    <option value="dedupe">
                      {t("Remove duplicate lines", "Doppelte Zeilen entfernen")}
                    </option>
                  </select>
                </Field>
                <button
                  className="primary"
                  onClick={() => {
                    const lines = value.split(/\r?\n/);
                    setValue(
                      action === "upper"
                        ? value.toLocaleUpperCase(lang ? "de" : "en")
                        : action === "lower"
                          ? value.toLocaleLowerCase(lang ? "de" : "en")
                          : action === "trim"
                            ? lines.map((line) => line.trim()).join("\n")
                            : action === "blank"
                              ? lines.filter((line) => line.trim()).join("\n")
                              : [...new Set(lines)].join("\n"),
                    );
                  }}
                >
                  {t("Apply", "Anwenden")}
                </button>
                <span>
                  {words} {t("words", "Wörter")} · {[...value].length}{" "}
                  {t("characters", "Zeichen")}
                </span>
              </>
            )}
          </div>
          <div className={csv ? "two" : ""}>
            <Editor
              value={value}
              set={setValue}
              label={t("Input text", "Eingabetext")}
              language={format === "json" && csv ? "json" : "text"}
            />
            {csv && (
              <pre
                className="result"
                aria-label={t("Converted output", "Konvertierte Ausgabe")}
              >
                {output}
              </pre>
            )}
          </div>
          <button
            disabled={csv && !output}
            onClick={() =>
              download(
                new File(
                  [csv ? output : value],
                  csv
                    ? `data.${format === "csv" ? "json" : "csv"}`
                    : "text.txt",
                ),
              )
            }
          >
            {t("Download", "Herunterladen")}
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
function BinaryFiles({ tool, files: incoming, lang, transfer }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [mode, setMode] = useState("pack");
  const [names, setNames] = useState<string[]>([]);
  const [prefix, setPrefix] = useState("file-");
  const [target, setTarget] = useState("");
  const [outputs, setOutputs] = useState<File[]>([]);
  const [report, setReport] = useState<
    {
      name: string;
      type: string;
      bytes: number;
      date: string;
      checksum: string;
    }[]
  >([]);
  const [packaged, setPackaged] = useState<string[]>([]);
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  useEffect(() => {
    setNames(files.map((f) => f.name));
    setOutputs([]);
    setReport([]);
    setPackaged([]);
    if (
      tool.id === "zip" &&
      files.length === 1 &&
      /\.zip$/i.test(files[0].name)
    )
      setMode("unpack");
  }, [files, tool.id]);
  const rename = tool.id === "file-rename",
    inspect = tool.id === "file-inspect";
  async function process() {
    setOutputs([]);
    setReport([]);
    setPackaged([]);
    const done = await job.run(async (signal, notify) => {
      if (inspect) {
        const result = [];
        for (const [index, file] of files.entries()) {
          signal.throwIfAborted();
          notify(file.name, index / files.length);
          const digest = await crypto.subtle.digest(
            "SHA-256",
            await file.arrayBuffer(),
          );
          const checksum = [...new Uint8Array(digest)]
            .map((n) => n.toString(16).padStart(2, "0"))
            .join("");
          result.push({
            name: file.name,
            type: file.type,
            bytes: file.size,
            date: new Date(file.lastModified).toISOString(),
            checksum,
          });
        }
        return { result };
      }
      if (rename) {
        if (
          names.some(
            (name) =>
              !name.trim() ||
              /[\\/\0]/.test(name) ||
              [".", ".."].includes(name),
          ) ||
          new Set(names).size !== names.length
        )
          throw new Error(
            t(
              "Enter unique, valid file names.",
              "Gib eindeutige, gültige Dateinamen ein.",
            ),
          );
        return {
          files: [
            await zipFiles(
              files.map(
                (file, i) =>
                  new File([file], names[i], {
                    type: file.type,
                    lastModified: file.lastModified,
                  }),
              ),
              "renamed.zip",
              signal,
            ),
          ],
        };
      }
      if (mode === "unpack") {
        const result = await unzipFiles(files[0], signal);
        return { files: result, empty: !result.length };
      }
      return { files: [await zipFiles(files, "archive.zip", signal)] };
    });
    if (done?.result) setReport(done.result);
    if (done?.files) setOutputs(done.files);
    if (done?.empty)
      setPackaged([
        t(
          "The archive contains no files.",
          "Das Archiv enthält keine Dateien.",
        ),
      ]);
  }
  return (
    <>
      <FilePicker
        disabled={job.busy}
        files={files}
        set={setFiles}
        lang={lang}
        multiple={!(!rename && !inspect && mode === "unpack")}
        accept={mode === "unpack" ? ".zip" : undefined}
      />
      {tool.id === "zip" && (
        <Field label={t("Operation", "Vorgang")}>
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setOutputs([]);
              setPackaged([]);
              if (e.target.value === "unpack" && files.length > 1)
                setFiles(files.slice(0, 1));
            }}
          >
            <option value="pack">{t("Create ZIP", "ZIP erstellen")}</option>
            <option value="unpack">
              {t("Inspect & extract", "Ansehen & entpacken")}
            </option>
          </select>
        </Field>
      )}
      {rename && files.length > 0 && (
        <>
          <div className="fields">
            <Field label={t("Numbering prefix", "Präfix für Nummerierung")}>
              <input
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
              />
            </Field>
            <button
              onClick={() =>
                setNames(
                  files.map(
                    (file, i) =>
                      prefix +
                      String(i + 1).padStart(String(files.length).length, "0") +
                      file.name.slice(stem(file.name).length),
                  ),
                )
              }
            >
              {t("Apply numbering", "Nummerierung übernehmen")}
            </button>
          </div>
          {files.map((file, i) => (
            <Field key={i} label={file.name}>
              <input
                value={names[i] ?? ""}
                onChange={(e) =>
                  setNames(
                    names.map((name, j) => (i === j ? e.target.value : name)),
                  )
                }
              />
            </Field>
          ))}
        </>
      )}
      <div className="toolbar">
        <button
          className="primary"
          disabled={!files.length || job.busy}
          onClick={process}
        >
          {inspect
            ? t("Inspect files", "Dateien ansehen")
            : rename
              ? t("Export ZIP", "ZIP exportieren")
              : mode === "pack"
                ? t("Create ZIP", "ZIP erstellen")
                : t("Extract files", "Dateien entpacken")}
        </button>
      </div>
      {inspect && (
        <Field
          label={t(
            "Expected SHA-256 (optional)",
            "Erwarteter SHA-256-Wert (optional)",
          )}
        >
          <input value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
      )}
      {report.length > 0 && (
        <>
          <p>
            {t("Total", "Gesamt")} ·{" "}
            {size(report.reduce((total, row) => total + row.bytes, 0))}
          </p>
          {report.map((row, index) => (
            <pre key={index} className="result">
              {row.name}
              {"\n"}
              {row.type || t("Unknown type", "Unbekannter Typ")} ·{" "}
              {size(row.bytes)} · {row.date}
              {"\n"}SHA-256 {row.checksum}
              {target.trim() &&
                "\n" +
                  (row.checksum === target.trim().toLowerCase()
                    ? t("Checksum matches", "Prüfsumme stimmt überein")
                    : t("Checksum differs", "Prüfsumme weicht ab"))}
            </pre>
          ))}
        </>
      )}
      {packaged.map((text) => (
        <p key={text}>{text}</p>
      ))}
      <Job job={job} lang={lang} />
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}
