import { useEffect, useState } from "react";
import type { ToolProps } from "../registry";
import {
  decodeImage,
  binary,
  download,
  Exports,
  Field,
  FilePicker,
  Job,
  tr,
  useFiles,
  useJob,
  useUrl,
  canvasBlob,
} from "../shared";
import Editor from "./Editor";

type Change = { value: string; added?: boolean; removed?: boolean };
const formats = ["json", "xml", "yaml", "toml"];
function compute(
  operation: string,
  value: string,
  auxiliary: string,
  option: string,
  target: string,
  signal: AbortSignal,
) {
  return new Promise<string | Change[]>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./dev.worker.ts", import.meta.url), {
      type: "module",
    });
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("The operation exceeded its computation time."));
    }, 15000);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    }
    function cancel() {
      cleanup();
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }) => {
      cleanup();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "The tool worker could not start."));
    };
    worker.postMessage({ operation, value, auxiliary, option, target });
  });
}
function toBase64(bytes: Uint8Array) {
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(text);
}
function fromBase64(value: string) {
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(
      atob(value.replaceAll("-", "+").replaceAll("_", "/")),
      (char) => char.charCodeAt(0),
    ),
  );
}
function timestamp(date: Date, lang: ToolProps["lang"]) {
  return JSON.stringify(
    {
      ISO: date.toISOString(),
      local: date.toLocaleString(lang ? "de" : "en"),
      seconds: date.getTime() / 1000,
      milliseconds: date.getTime(),
    },
    null,
    2,
  );
}
function password(length: number) {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*+-_=";
  const ceiling = 256 - (256 % chars.length);
  let result = "";
  while (result.length < length) {
    const sample = crypto.getRandomValues(
      new Uint8Array(Math.min(256, length - result.length)),
    );
    for (const n of sample) if (n < ceiling) result += chars[n % chars.length];
  }
  return result;
}
const entity: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export default function Developer(props: ToolProps) {
  if (["qr", "screenshot", "color", "cron", "http"].includes(props.tool.id))
    return <VisualTools {...props} />;
  return <TextTools {...props} />;
}
function TextTools({ tool, files: incoming, lang }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [value, setValue] = useState("");
  const [auxiliary, setAuxiliary] = useState("");
  const [option, setOption] = useState(
    (
      {
        structured: "json",
        encoding: "base64",
        format: "javascript",
        regex: "g",
        hash: "SHA-256",
        random: "uuid",
      } as Record<string, string>
    )[tool.id] ?? "",
  );
  const [target, setTarget] = useState("json");
  const [decode, setDecode] = useState(false);
  const [length, setLength] = useState(24);
  const [result, setResult] = useState<string | Change[]>("");
  const [copied, setCopied] = useState("");
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  useEffect(() => {
    let valid = true;
    const file = files[0];
    if (file)
      void file.text().then((text) => {
        if (!valid) return;
        setValue(text);
        setResult("");
        const ext = file.name
          .split(".")
          .at(-1)
          ?.toLowerCase()
          .replace(/^yml$/, "yaml");
        if (ext && formats.includes(ext)) {
          setOption(ext);
          setTarget(ext);
        }
      });
    return () => {
      valid = false;
    };
  }, [files]);
  async function process() {
    setResult("");
    setCopied("");
    const output = await job.run(async (signal) => {
      const id = tool.id;
      if (["structured", "regex", "diff", "format"].includes(id))
        return compute(id, value, auxiliary, option, target, signal);
      if (id === "encoding") {
        if (option === "base64")
          return decode
            ? fromBase64(value)
            : toBase64(new TextEncoder().encode(value));
        if (option === "url")
          return decode ? decodeURIComponent(value) : encodeURIComponent(value);
        if (!decode) return value.replace(/[&<>"']/g, (char) => entity[char]);
        return value.replace(
          /&(?:#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);/gi,
          (match) => {
            const el = document.createElement("textarea");
            el.innerHTML = match;
            return el.value;
          },
        );
      }
      if (id === "jwt") {
        const parts = value.trim().split(".");
        if (parts.length !== 3 || !parts[0] || !parts[1])
          throw new Error(
            t(
              "Expected a three-part JWT.",
              "Ein dreiteiliges JWT wird erwartet.",
            ),
          );
        return JSON.stringify(
          {
            header: JSON.parse(fromBase64(parts[0])),
            claims: JSON.parse(fromBase64(parts[1])),
          },
          null,
          2,
        );
      }
      if (id === "hash")
        return [
          ...new Uint8Array(
            await crypto.subtle.digest(option, new TextEncoder().encode(value)),
          ),
        ]
          .map((n) => n.toString(16).padStart(2, "0"))
          .join("");
      if (id === "random")
        return option === "uuid" ? crypto.randomUUID() : password(length);
      if (id === "time") {
        const input = value.trim();
        const date = !input
          ? new Date()
          : /^-?\d+(\.\d+)?$/.test(input)
            ? new Date(Number(input) * (option === "ms" ? 1 : 1000))
            : new Date(input);
        if (!Number.isFinite(date.getTime()))
          throw new Error(
            t(
              "Enter an ISO date or a Unix timestamp.",
              "Gib ein ISO-Datum oder einen Unix-Zeitstempel ein.",
            ),
          );
        return timestamp(date, lang);
      }
      return "";
    });
    if (output !== undefined) setResult(output);
  }
  const options = (
    label: string,
    values: string[],
    selected = option,
    set = setOption,
  ) => (
    <Field label={label}>
      <select value={selected} onChange={(e) => set(e.target.value)}>
        {values.map((value) => (
          <option key={value}>{value}</option>
        ))}
      </select>
    </Field>
  );
  const resultText =
    typeof result === "string"
      ? result
      : result
          .map(
            (part) =>
              (part.added ? "+ " : part.removed ? "- " : "  ") + part.value,
          )
          .join("");
  return (
    <>
      {tool.accepts && (
        <FilePicker
          disabled={job.busy}
          files={files}
          set={setFiles}
          lang={lang}
          multiple={false}
          accept={tool.accepts}
        />
      )}
      <div className="fields">
        {tool.id === "structured" && (
          <>
            {options(
              t("Input format", "Eingabeformat"),
              formats,
              option,
              (v) => {
                setOption(v);
                setTarget(v);
              },
            )}
            {options(
              t("Output format", "Ausgabeformat"),
              formats,
              target,
              setTarget,
            )}
          </>
        )}
        {tool.id === "encoding" && (
          <>
            {options(t("Encoding", "Kodierung"), ["base64", "url", "html"])}
            <Field label={t("Operation", "Vorgang")}>
              <select
                value={decode ? "decode" : "encode"}
                onChange={(e) => setDecode(e.target.value === "decode")}
              >
                <option value="encode">{t("Encode", "Kodieren")}</option>
                <option value="decode">{t("Decode", "Dekodieren")}</option>
              </select>
            </Field>
          </>
        )}
        {tool.id === "regex" && (
          <>
            <Field label={t("Pattern", "Muster")}>
              <input
                value={auxiliary}
                onChange={(e) => setAuxiliary(e.target.value)}
              />
            </Field>
            <Field label={t("Flags", "Flags")}>
              <input
                value={option}
                onChange={(e) => setOption(e.target.value)}
              />
            </Field>
          </>
        )}
        {tool.id === "format" &&
          options(t("Language", "Sprache"), [
            "javascript",
            "typescript",
            "css",
            "html",
          ])}
        {tool.id === "hash" &&
          options(t("Algorithm", "Algorithmus"), [
            "SHA-1",
            "SHA-256",
            "SHA-384",
            "SHA-512",
          ])}
        {tool.id === "random" && (
          <>
            {options(t("Type", "Typ"), ["uuid", "password"])}
            {option === "password" && (
              <Field label={t("Length", "Länge")}>
                <input
                  type="number"
                  min="1"
                  max="4096"
                  value={length}
                  onChange={(e) =>
                    setLength(
                      Math.max(1, Math.min(4096, Math.floor(+e.target.value))),
                    )
                  }
                />
              </Field>
            )}
          </>
        )}
        {tool.id === "time" && (
          <Field label={t("Numeric input unit", "Einheit für Zahlen")}>
            <select value={option} onChange={(e) => setOption(e.target.value)}>
              <option value="">{t("Seconds", "Sekunden")}</option>
              <option value="ms">{t("Milliseconds", "Millisekunden")}</option>
            </select>
          </Field>
        )}
        <button className="primary" disabled={job.busy} onClick={process}>
          {tool.id === "random"
            ? t("Generate", "Erzeugen")
            : tool.id === "format"
              ? t("Format code", "Code formatieren")
              : t("Run", "Ausführen")}
        </button>
      </div>
      {tool.id === "jwt" && (
        <p className="note">
          {t(
            "Decodes token content. Signature verification is unavailable.",
            "Dekodiert Token-Inhalte. Die Signaturprüfung ist nicht verfügbar.",
          )}
        </p>
      )}
      {tool.id === "time" && (
        <div className="fields">
          <Field
            label={t(
              "ISO date or Unix timestamp",
              "ISO-Datum oder Unix-Zeitstempel",
            )}
          >
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="2026-01-01T12:00:00Z"
            />
          </Field>
          <button
            onClick={() => {
              const now = new Date();
              setValue(now.toISOString());
              setResult(timestamp(now, lang));
              setCopied("");
            }}
          >
            {t("Use current time", "Aktuelle Zeit verwenden")}
          </button>
        </div>
      )}
      {!["random", "time"].includes(tool.id) && (
        <div className={tool.id === "diff" ? "two" : ""}>
          {tool.id === "diff" && (
            <Editor
              value={auxiliary}
              set={setAuxiliary}
              label={t("Original text", "Originaltext")}
            />
          )}
          <Editor
            value={value}
            set={setValue}
            label={
              tool.id === "diff"
                ? t("Changed text", "Geänderter Text")
                : t("Input text", "Eingabetext")
            }
            language={option}
          />
        </div>
      )}
      <Job job={job} lang={lang} />
      {result !== "" && (
        <div className="exports">
          <div className="toolbar">
            <strong>{t("Output", "Ausgabe")}</strong>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(resultText);
                  setCopied(t("Copied", "Kopiert"));
                } catch {
                  setCopied(
                    t(
                      "Clipboard unavailable",
                      "Zwischenablage nicht verfügbar",
                    ),
                  );
                }
              }}
            >
              {t("Copy", "Kopieren")}
            </button>
            <button
              onClick={() =>
                download(
                  new File(
                    [resultText],
                    tool.id === "structured"
                      ? `output.${target}`
                      : "output.txt",
                  ),
                )
              }
            >
              {t("Download", "Herunterladen")}
            </button>
            <span role="status">{copied}</span>
          </div>
          <pre className="result">
            {typeof result === "string"
              ? result
              : result.map((part, i) => (
                  <span
                    key={i}
                    className={
                      part.added
                        ? "diff-add"
                        : part.removed
                          ? "diff-remove"
                          : ""
                    }
                  >
                    {part.value}
                  </span>
                ))}
          </pre>
        </div>
      )}
    </>
  );
}
function VisualTools({ tool, files: incoming, lang, transfer }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [value, setValue] = useState("");
  const [output, setOutput] = useState("");
  const [results, setResults] = useState<File[]>([]);
  const [format, setFormat] = useState("png");
  const [action, setAction] = useState(incoming.length ? "scan" : "make");
  useEffect(() => {
    if (incoming.length) setAction("scan");
  }, [incoming]);
  const [first, setFirst] = useState("#d7ef97");
  const [second, setSecond] = useState("#304b17");
  const [angle, setAngle] = useState(135);
  const [cron, setCron] = useState(["0", "9", "*", "*", "1-5"]);
  const [method, setMethod] = useState("GET");
  const [headers, setHeaders] = useState("");
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  const img = useUrl(results[0]);
  const gradient = `linear-gradient(${angle}deg, ${first}, ${second})`;
  async function process() {
    setOutput("");
    setResults([]);
    setNotice("");
    const response = await job.run(async (signal, report) => {
      if (tool.id === "qr") {
        if (action === "scan") {
          const { default: scan } = await import("jsqr");
          const picture = await decodeImage(files[0]);
          const canvas = document.createElement("canvas");
          try {
            canvas.width = picture.width;
            canvas.height = picture.height;
            const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
            ctx.drawImage(picture, 0, 0);
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = scan(pixels.data, pixels.width, pixels.height);
            if (!decoded)
              throw new Error(
                t(
                  "No readable QR code found.",
                  "Kein lesbarer QR-Code gefunden.",
                ),
              );
            return { text: decoded.data };
          } finally {
            picture.close();
            canvas.width = 0;
          }
        }
        const { default: qr } = await import("qrcode");
        if (format === "svg")
          return {
            file: new File(
              [
                await qr.toString(value, {
                  type: "svg",
                  margin: 4,
                  errorCorrectionLevel: "M",
                }),
              ],
              "qr.svg",
              { type: "image/svg+xml" },
            ),
          };
        const canvas = document.createElement("canvas");
        try {
          await qr.toCanvas(canvas, value, {
            width: 768,
            margin: 4,
            errorCorrectionLevel: "M",
          });
          return {
            file: new File([await canvasBlob(canvas)], "qr.png", {
              type: "image/png",
            }),
          };
        } finally {
          canvas.width = 0;
        }
      }
      if (tool.id === "screenshot") {
        await document.fonts.load('17px "IBM Plex Mono"');
        signal.throwIfAborted();
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d")!;
        try {
          const lines = value
            .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
            .replaceAll("\t", "    ")
            .split(/\r?\n/);
          const font = '17px "IBM Plex Mono", monospace';
          ctx.font = font;
          canvas.width =
            Math.ceil(
              lines.reduce(
                (width, line) => Math.max(width, ctx.measureText(line).width),
                360,
              ),
            ) + 64;
          canvas.height = lines.length * 25 + 96;
          ctx.fillStyle = first;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = "#191919";
          ctx.fillRect(12, 12, canvas.width - 24, canvas.height - 24);
          ctx.fillStyle = "#8c8c8c";
          ctx.fillRect(25, 42, canvas.width - 50, 1);
          ctx.font = font;
          ctx.fillStyle = "#f8f8f3";
          ctx.textBaseline = "top";
          lines.forEach((line, i) => ctx.fillText(line, 32, 55 + i * 25));
          return {
            file: new File([await canvasBlob(canvas)], "screenshot.png", {
              type: "image/png",
            }),
          };
        } finally {
          canvas.width = 0;
        }
      }
      if (tool.id === "http") {
        const url = new URL(value);
        if (
          !["https:", "http:"].includes(url.protocol) ||
          url.username ||
          url.password
        )
          throw new Error(
            t(
              "Enter an HTTP or HTTPS URL without embedded credentials.",
              "Gib eine HTTP- oder HTTPS-URL ohne Anmeldedaten ein.",
            ),
          );
        const requestHeaders = new Headers();
        for (const line of headers
          .split(/\r?\n/)
          .filter((line) => line.trim())) {
          const i = line.indexOf(":");
          if (i < 1)
            throw new Error(
              t(
                "Use one Name: Value header per line.",
                "Verwende pro Zeile einen Header im Format Name: Wert.",
              ),
            );
          requestHeaders.append(
            line.slice(0, i).trim(),
            line.slice(i + 1).trim(),
          );
        }
        report(t("Waiting for response…", "Warte auf Antwort…"));
        const response = await fetch(url, {
          method,
          headers: requestHeaders,
          body: ["GET", "HEAD"].includes(method) ? undefined : body,
          credentials: "omit",
          cache: "no-store",
          signal,
          referrerPolicy: "no-referrer",
        });
        return {
          text: [
            `${response.status} ${response.statusText}`,
            ...[...response.headers].map(([key, val]) => `${key}: ${val}`),
            "",
            await response.text(),
          ].join("\n"),
        };
      }
      const fields = [59, 23, 31, 12, 7];
      const minimum = [0, 0, 1, 1, 0];
      if (
        cron.some(
          (field, i) =>
            !field.split(",").every((part) => {
              const match = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(part);
              if (!match) return false;
              const a = match[1] === "*" ? minimum[i] : +match[1];
              const b = match[2] ? +match[2] : a;
              return (
                !(match[1] === "*" && match[2]) &&
                a >= minimum[i] &&
                b >= a &&
                b <= fields[i] &&
                (!match[3] || (+match[3] >= 1 && +match[3] <= fields[i] + 1))
              );
            }),
        )
      )
        throw new Error(
          t(
            "Check the ranges and step sizes in the cron fields.",
            "Prüfe Wertebereiche und Schrittweiten der Cron-Felder.",
          ),
        );
      return { text: cron.join(" ") };
    });
    if (response?.file) setResults([response.file]);
    if (response?.text !== undefined) setOutput(response.text);
  }
  const qr = tool.id === "qr",
    code = tool.id === "screenshot",
    http = tool.id === "http",
    colors = tool.id === "color";
  const rgb = first
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16));
  const colorOutput = `${first}\nrgb(${rgb.join(", ")})\n${gradient}`;
  if (colors)
    return (
      <>
        <div className="fields">
          <Field label={t("First color", "Erste Farbe")}>
            <input
              type="color"
              value={first}
              onChange={(e) => setFirst(e.target.value)}
            />
          </Field>
          <Field label={t("Second color", "Zweite Farbe")}>
            <input
              type="color"
              value={second}
              onChange={(e) => setSecond(e.target.value)}
            />
          </Field>
          <Field label={`${t("Angle", "Winkel")} · ${angle}°`}>
            <input
              type="range"
              min="0"
              max="360"
              value={angle}
              onChange={(e) => setAngle(+e.target.value)}
            />
          </Field>
        </div>
        <div
          style={{
            background: gradient,
            minHeight: 170,
            border: "1px solid var(--line)",
          }}
        />
        <pre className="result">{colorOutput}</pre>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(gradient);
              setNotice(t("Copied", "Kopiert"));
            } catch {
              setNotice(
                t("Clipboard unavailable", "Zwischenablage nicht verfügbar"),
              );
            }
          }}
        >
          {t("Copy CSS", "CSS kopieren")}
        </button>{" "}
        <span role="status">{notice}</span>
      </>
    );
  return (
    <>
      {qr && (
        <div className="fields">
          <Field label={t("Mode", "Modus")}>
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setOutput("");
                setResults([]);
              }}
            >
              <option value="make">
                {t("Generate QR code", "QR-Code erstellen")}
              </option>
              <option value="scan">{t("Scan image", "Bild scannen")}</option>
            </select>
          </Field>
          {action === "make" && (
            <Field label={t("Format", "Format")}>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
              >
                <option value="png">PNG</option>
                <option value="svg">SVG</option>
              </select>
            </Field>
          )}
        </div>
      )}
      {qr && action === "scan" && (
        <FilePicker
          disabled={job.busy}
          files={files}
          set={setFiles}
          lang={lang}
          accept={tool.accepts}
          multiple={false}
        />
      )}
      {qr && action === "make" && (
        <Field label={t("Text or URL", "Text oder URL")}>
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={4}
          />
        </Field>
      )}
      {code && (
        <>
          <Editor
            value={value}
            set={setValue}
            label={t("Text to render", "Darzustellender Text")}
            language="javascript"
          />
          <div className="fields">
            <Field label={t("Frame color", "Rahmenfarbe")}>
              <input
                type="color"
                value={first}
                onChange={(e) => setFirst(e.target.value)}
              />
            </Field>
          </div>
        </>
      )}
      {http && (
        <>
          <p className="note">
            {t(
              "Send transmits the URL, headers and body to the selected host. The server must allow this origin through CORS. HTTPS pages may block HTTP requests.",
              "Senden überträgt URL, Header und Inhalt an den ausgewählten Host. Der Server muss diesen Ursprung über CORS erlauben. HTTPS-Seiten können HTTP-Anfragen blockieren.",
            )}
          </p>
          <div className="fields">
            <Field label={t("Method", "Methode")}>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                {[
                  "GET",
                  "HEAD",
                  "POST",
                  "PUT",
                  "PATCH",
                  "DELETE",
                  "OPTIONS",
                ].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="URL">
              <input
                type="url"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="https://"
              />
            </Field>
          </div>
          <Field label="Headers">
            <textarea
              value={headers}
              onChange={(e) => setHeaders(e.target.value)}
              rows={3}
            />
          </Field>
          {!["GET", "HEAD"].includes(method) && (
            <Field label={t("Body", "Anfrageinhalt")}>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
              />
            </Field>
          )}
        </>
      )}
      {tool.id === "cron" && (
        <div className="fields">
          {[
            t("Minute", "Minute"),
            t("Hour", "Stunde"),
            t("Day of month", "Tag des Monats"),
            t("Month", "Monat"),
            t("Day of week", "Wochentag"),
          ].map((label, i) => (
            <Field key={label} label={label}>
              <input
                size={6}
                value={cron[i]}
                onChange={(e) =>
                  setCron(
                    cron.map((v, j) => (i === j ? e.target.value.trim() : v)),
                  )
                }
              />
            </Field>
          ))}
        </div>
      )}
      <div className="toolbar">
        <button
          className="primary"
          disabled={
            job.busy ||
            (qr && action === "scan"
              ? !files.length
              : (qr || code || http) && !value.trim())
          }
          onClick={process}
        >
          {http
            ? t("Send request", "Anfrage senden")
            : qr && action === "scan"
              ? t("Scan image", "Bild scannen")
              : t("Generate", "Erzeugen")}
        </button>
      </div>
      <Job job={job} lang={lang} />
      {output && (
        <>
          <pre className="result">{output}</pre>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(output);
                setNotice(t("Copied", "Kopiert"));
              } catch {
                setNotice(
                  t("Clipboard unavailable", "Zwischenablage nicht verfügbar"),
                );
              }
            }}
          >
            {t("Copy", "Kopieren")}
          </button>{" "}
          <span role="status">{notice}</span>
        </>
      )}
      {img && (
        <div className="canvas-area">
          <img
            className="preview-image"
            alt={t("Generated image", "Erzeugtes Bild")}
            src={img}
          />
        </div>
      )}
      <Exports files={results} lang={lang} transfer={transfer} />
    </>
  );
}
