import { useState } from "react";
import type { ToolProps } from "../registry";
import {
  canvasBlob,
  decodeImage,
  Exports,
  Field,
  FilePicker,
  Job,
  stem,
  tr,
  useFiles,
  useJob,
  useUrl,
} from "../shared";

function removeColor(
  pixels: ImageData,
  color: string,
  tolerance: number,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
) {
  return new Promise<ImageData>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./png.worker.ts", import.meta.url), {
      type: "module",
    });
    function cleanup() {
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    }
    function cancel() {
      cleanup();
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({
      data,
    }: MessageEvent<{ pixels: ImageData } | { progress: number }>) => {
      if ("progress" in data) {
        onProgress(data.progress);
      } else {
        cleanup();
        resolve(data.pixels);
      }
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message));
    };
    try {
      worker.postMessage({ pixels, color, tolerance }, [pixels.data.buffer]);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

function sampleColor(image: HTMLImageElement, x: number, y: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(image, x, y, 1, 1, 0, 0, 1, 1);
  const [red, green, blue, alpha] = ctx.getImageData(0, 0, 1, 1).data;
  if (!alpha) return;
  return (
    "#" +
    [red, green, blue]
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")
  );
}

export default function PngMaker({
  tool,
  files: incoming,
  lang,
  transfer,
}: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [color, setColor] = useState("#ffffff");
  const [tolerance, setTolerance] = useState(12);
  const [output, setOutput] = useState<File>();
  const file = files[0];
  const before = useUrl(file);
  const after = useUrl(output);
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);

  function chooseColor(image: HTMLImageElement, x: number, y: number) {
    const picked = sampleColor(image, x, y);
    if (picked) {
      setColor(picked);
      setOutput(undefined);
    }
  }

  async function process() {
    if (!file) return;
    const result = await job.run(async (signal, report) => {
      report(t("Reading image…", "Bild wird gelesen…"));
      const bitmap = await decodeImage(file);
      const canvas = document.createElement("canvas");
      try {
        signal.throwIfAborted();
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx)
          throw new Error(
            t(
              "Could not open the image canvas.",
              "Die Bildfläche konnte nicht geöffnet werden.",
            ),
          );
        ctx.drawImage(bitmap, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const masked = await removeColor(
          pixels,
          color,
          tolerance,
          signal,
          (progress) =>
            report(t("Removing color…", "Farbe wird entfernt…"), progress),
        );
        signal.throwIfAborted();
        report(t("Encoding PNG…", "PNG wird kodiert…"));
        ctx.putImageData(masked, 0, 0);
        const blob = await canvasBlob(canvas);
        return new File([blob], `${stem(file.name)}-transparent.png`, {
          type: blob.type,
        });
      } finally {
        bitmap.close();
        canvas.width = 0;
      }
    });
    if (result) setOutput(result);
  }

  return (
    <>
      <FilePicker
        accept={tool.accepts}
        files={file ? [file] : []}
        set={(next) => {
          setFiles(next);
          setColor("#ffffff");
          setOutput(undefined);
        }}
        lang={lang}
        multiple={false}
        disabled={job.busy}
      />
      {file && (
        <>
          <div className="fields">
            <Field label={t("Background color", "Hintergrundfarbe")}>
              <input
                type="color"
                value={color}
                disabled={job.busy}
                onChange={(event) => {
                  setColor(event.target.value);
                  setOutput(undefined);
                }}
              />
            </Field>
            <Field label={`${t("Tolerance", "Toleranz")} · ${tolerance}%`}>
              <input
                type="range"
                min="0"
                max="100"
                value={tolerance}
                disabled={job.busy}
                onChange={(event) => {
                  setTolerance(Number(event.target.value));
                  setOutput(undefined);
                }}
              />
            </Field>
            <button
              type="button"
              className="primary"
              disabled={job.busy}
              onClick={process}
            >
              {t("Make transparent PNG", "Transparentes PNG erstellen")}
            </button>
          </div>
          <div className="two png-previews">
            {before && (
              <figure>
                <figcaption>
                  {t(
                    "Original · click to sample a color",
                    "Original · Farbe per Klick wählen",
                  )}
                </figcaption>
                <img
                  className="preview-image checker png-sample"
                  src={before}
                  alt={t("Original image", "Originalbild")}
                  onLoad={(event) => {
                    if (!job.busy) chooseColor(event.currentTarget, 0, 0);
                  }}
                  onClick={(event) => {
                    if (job.busy) return;
                    const image = event.currentTarget;
                    const bounds = image.getBoundingClientRect();
                    chooseColor(
                      image,
                      Math.floor(
                        ((event.clientX - bounds.left) * image.naturalWidth) /
                          bounds.width,
                      ),
                      Math.floor(
                        ((event.clientY - bounds.top) * image.naturalHeight) /
                          bounds.height,
                      ),
                    );
                  }}
                />
              </figure>
            )}
            {after && (
              <figure>
                <figcaption>
                  {t("Transparent PNG", "Transparentes PNG")}
                </figcaption>
                <img
                  className="preview-image checker"
                  src={after}
                  alt={t(
                    "PNG with matching colors made transparent",
                    "PNG mit transparenten Bereichen",
                  )}
                />
              </figure>
            )}
          </div>
          <p className="note">
            {t(
              "Matching colors become transparent throughout the image. For detailed backgrounds, use the eraser in Image Studio.",
              "Passende Farben werden im gesamten Bild transparent. Nutze bei detailreichen Hintergründen den Radierer im Bild-Studio.",
            )}
          </p>
        </>
      )}
      <Job job={job} lang={lang} />
      <Exports files={output ? [output] : []} lang={lang} transfer={transfer} />
    </>
  );
}
