import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Undo2, Redo2 } from "lucide-react";
import type { ToolProps } from "../registry";
import {
  decodeImage,
  canvasBlob,
  Exports,
  Field,
  FilePicker,
  Job,
  size,
  stem,
  tr,
  useFiles,
  useJob,
  useUrl,
} from "../shared";

type Layer = {
  kind: "text" | "rectangle" | "image";
  text: string;
  color: string;
  x: number;
  y: number;
  size: number;
  image?: ImageBitmap;
};
type Settings = {
  width: number;
  height: number;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  rotate: number;
  flipX: boolean;
  flipY: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
  pixel: number;
  radius: number;
  background: string;
  transparent: boolean;
  layers: Layer[];
  marks: { x: number; y: number; r: number; restore: boolean }[];
};
const initial: Settings = {
  width: 0,
  height: 0,
  cropX: 0,
  cropY: 0,
  cropW: 0,
  cropH: 0,
  rotate: 0,
  flipX: false,
  flipY: false,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  pixel: 1,
  radius: 0,
  background: "#ffffff",
  transparent: true,
  layers: [],
  marks: [],
};
const formatExt = (format: string) => (format === "jpeg" ? "jpg" : format);
function render(canvas: HTMLCanvasElement, image: ImageBitmap, s: Settings) {
  const cw = Math.min(s.cropW || image.width, image.width - s.cropX),
    ch = Math.min(s.cropH || image.height, image.height - s.cropY);
  if (cw <= 0 || ch <= 0) throw new Error("The crop is outside the image.");
  const w = s.width || cw,
    h = s.height || ch;
  const sideways = s.rotate % 180 !== 0;
  canvas.width = sideways ? h : w;
  canvas.height = sideways ? w : h;
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height)
    throw new Error("Canvas dimensions exceed this browser’s limits.");
  if (!s.transparent) {
    ctx.fillStyle = s.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const subject = document.createElement("canvas");
  subject.width = canvas.width;
  subject.height = canvas.height;
  const draw = subject.getContext("2d")!;
  draw.save();
  draw.translate(subject.width / 2, subject.height / 2);
  draw.rotate((s.rotate * Math.PI) / 180);
  draw.scale(s.flipX ? -1 : 1, s.flipY ? -1 : 1);
  if (s.radius) {
    draw.beginPath();
    draw.roundRect(-w / 2, -h / 2, w, h, Math.min(w / 2, h / 2, s.radius));
    draw.clip();
  }
  draw.filter = `brightness(${s.brightness}%) contrast(${s.contrast}%) saturate(${s.saturation}%) blur(${s.blur}px)`;
  if (s.pixel > 1) {
    const tiny = document.createElement("canvas");
    tiny.width = Math.max(1, Math.round(w / s.pixel));
    tiny.height = Math.max(1, Math.round(h / s.pixel));
    tiny
      .getContext("2d")!
      .drawImage(
        image,
        s.cropX,
        s.cropY,
        cw,
        ch,
        0,
        0,
        tiny.width,
        tiny.height,
      );
    draw.imageSmoothingEnabled = false;
    draw.drawImage(tiny, -w / 2, -h / 2, w, h);
    tiny.width = 0;
  } else draw.drawImage(image, s.cropX, s.cropY, cw, ch, -w / 2, -h / 2, w, h);
  draw.restore();
  if (s.marks.length) {
    const mask = document.createElement("canvas");
    mask.width = subject.width;
    mask.height = subject.height;
    const m = mask.getContext("2d")!;
    m.fillRect(0, 0, mask.width, mask.height);
    for (const mark of s.marks) {
      m.globalCompositeOperation = mark.restore
        ? "source-over"
        : "destination-out";
      m.beginPath();
      m.arc(mark.x * mask.width, mark.y * mask.height, mark.r, 0, 2 * Math.PI);
      m.fill();
    }
    draw.globalCompositeOperation = "destination-in";
    draw.drawImage(mask, 0, 0);
    mask.width = 0;
  }
  ctx.drawImage(subject, 0, 0);
  subject.width = 0;
  for (const layer of s.layers) {
    ctx.fillStyle = layer.color;
    const x = (layer.x / 100) * canvas.width,
      y = (layer.y / 100) * canvas.height;
    if (layer.kind === "text") {
      ctx.font = `700 ${layer.size}px sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(layer.text, x, y);
    } else if (layer.kind === "rectangle")
      ctx.fillRect(x, y, layer.size, layer.size);
    else if (layer.image)
      ctx.drawImage(
        layer.image,
        x,
        y,
        layer.size,
        (layer.size * layer.image.height) / layer.image.width,
      );
  }
  // An oversized canvas can have a context but silently discard drawing.
  ctx.getImageData(0, 0, 1, 1);
}
async function dataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export default function ImageTool(props: ToolProps) {
  if (["image-exif", "png-maker"].includes(props.tool.id))
    return <ImageExtras {...props} />;
  return props.tool.id === "image-studio" ? (
    <Studio {...props} />
  ) : (
    <Utility {...props} />
  );
}
function Utility({ tool, files: incoming, lang, transfer }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [outputs, setOutputs] = useState<File[]>([]);
  const [format, setFormat] = useState("webp");
  const [quality, setQuality] = useState(0.82);
  const [preview, setPreview] = useState<File>();
  const [previewError, setPreviewError] = useState("");
  const before = useUrl(files[0]),
    after = useUrl(preview);
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  useEffect(() => {
    const file = files[0];
    setPreview(undefined);
    setPreviewError("");
    if (!file || tool.id !== "image-convert") return;
    let valid = true;
    const timer = setTimeout(() => {
      void (async () => {
        const img = await decodeImage(file);
        const canvas = document.createElement("canvas");
        try {
          if (!valid) return;
          render(canvas, img, { ...initial, transparent: format !== "jpeg" });
          const blob = await canvasBlob(canvas, `image/${format}`, quality);
          if (valid)
            setPreview(
              new File([blob], `${stem(file.name)}.${formatExt(format)}`, {
                type: blob.type,
              }),
            );
        } finally {
          img.close();
          canvas.width = 0;
        }
      })().catch((error) => {
        if (valid) setPreviewError(String(error.message ?? error));
      });
    }, 180);
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [files, format, quality, tool.id]);
  async function process() {
    setOutputs([]);
    const result = await job.run(async (signal, report) => {
      const result: File[] = [];
      for (const [index, file] of files.entries()) {
        signal.throwIfAborted();
        report(file.name, index / files.length);
        if (tool.id === "image-data") {
          result.push(
            new File([await dataUrl(file)], `${stem(file.name)}-data-url.txt`, {
              type: "text/plain",
            }),
          );
          continue;
        }
        const img = await decodeImage(file);
        const canvas = document.createElement("canvas");
        try {
          if (tool.id === "image-icons") {
            const ico: Uint8Array<ArrayBuffer>[] = [];
            for (const resolution of [16, 32, 48, 128, 180, 192, 256, 512]) {
              signal.throwIfAborted();
              canvas.width = resolution;
              canvas.height = resolution;
              const scale = resolution / Math.max(img.width, img.height),
                w = img.width * scale,
                h = img.height * scale;
              canvas
                .getContext("2d")!
                .drawImage(
                  img,
                  (resolution - w) / 2,
                  (resolution - h) / 2,
                  w,
                  h,
                );
              const png = await canvasBlob(canvas);
              result.push(
                new File([png], `${stem(file.name)}-${resolution}.png`, {
                  type: png.type,
                }),
              );
              if (resolution <= 256)
                ico.push(new Uint8Array(await png.arrayBuffer()));
            }
            const dims = [16, 32, 48, 128, 180, 192, 256];
            const header = new ArrayBuffer(6 + 16 * ico.length),
              view = new DataView(header);
            view.setUint16(2, 1, true);
            view.setUint16(4, ico.length, true);
            let start = header.byteLength;
            ico.forEach((bytes, i) => {
              const offset = 6 + 16 * i;
              view.setUint8(offset, dims[i] % 256);
              view.setUint8(offset + 1, dims[i] % 256);
              view.setUint16(offset + 4, 1, true);
              view.setUint16(offset + 6, 32, true);
              view.setUint32(offset + 8, bytes.length, true);
              view.setUint32(offset + 12, start, true);
              start += bytes.length;
            });
            result.push(
              new File([header, ...ico], `${stem(file.name)}.ico`, {
                type: "image/x-icon",
              }),
            );
          } else {
            render(canvas, img, { ...initial, transparent: format !== "jpeg" });
            const blob = await canvasBlob(canvas, `image/${format}`, quality);
            result.push(
              new File([blob], `${stem(file.name)}.${formatExt(format)}`, {
                type: blob.type,
              }),
            );
          }
        } finally {
          img.close();
          canvas.width = 0;
        }
      }
      return result;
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
        }}
        accept={tool.accepts}
        lang={lang}
      />
      {tool.id === "image-convert" && (
        <>
          <div className="fields">
            <Format
              format={format}
              setFormat={setFormat}
              quality={quality}
              setQuality={setQuality}
              lang={lang}
            />
          </div>
          {before && after && (
            <div className="two">
              <figure>
                <figcaption>
                  {t("Original", "Original")} · {size(files[0].size)}
                </figcaption>
                <img
                  className="preview-image checker"
                  src={before}
                  alt={t("Original image", "Originalbild")}
                />
              </figure>
              <figure>
                <figcaption>
                  {t("Encoded", "Kodiert")} · {size(preview!.size)}
                </figcaption>
                <img
                  className="preview-image checker"
                  src={after}
                  alt={t("Encoded image", "Kodiertes Bild")}
                />
              </figure>
            </div>
          )}
          {previewError && <p className="error">{previewError}</p>}
          <p className="note">
            {t(
              "Decoding depends on browser support. Export strips source metadata and saves one frame. JPEG uses a white background.",
              "Die Dekodierung hängt vom Browser ab. Der Export entfernt Quellmetadaten und speichert ein Einzelbild. JPEG verwendet einen weißen Hintergrund.",
            )}
          </p>
        </>
      )}
      <button
        className="primary"
        disabled={!files.length || job.busy}
        onClick={process}
      >
        {t("Process files", "Dateien verarbeiten")}
      </button>
      <Job job={job} lang={lang} />
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}
function Format({
  format,
  setFormat,
  quality,
  setQuality,
  lang,
}: {
  format: string;
  setFormat: (v: string) => void;
  quality: number;
  setQuality: (v: number) => void;
  lang: ToolProps["lang"];
}) {
  return (
    <>
      <Field label={tr(lang, "Format", "Format")}>
        <select value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="png">PNG</option>
          <option value="jpeg">JPEG</option>
          <option value="webp">WebP</option>
        </select>
      </Field>
      {format !== "png" && (
        <Field
          label={`${tr(lang, "Quality", "Qualität")} · ${Math.round(quality * 100)}%`}
        >
          <input
            type="range"
            min=".05"
            max="1"
            step=".01"
            value={quality}
            onChange={(e) => setQuality(+e.target.value)}
          />
        </Field>
      )}
    </>
  );
}
function Studio({ tool, files: incoming, lang, transfer }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [image, setImage] = useState<ImageBitmap>();
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Settings[]>([initial]);
  const [cursor, setCursor] = useState(0);
  const [format, setFormat] = useState("png");
  const [quality, setQuality] = useState(0.9);
  const [original, setOriginal] = useState(false);
  const [mode, setMode] = useState("view");
  const [brush, setBrush] = useState(20);
  const [panel, setPanel] = useState("transform");
  const [outputs, setOutputs] = useState<File[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bitmaps = useRef<ImageBitmap[]>([]);
  const layerSession = useRef(0);
  const stroke = useRef<Settings["marks"]>([]);
  const job = useJob();
  const s = history[cursor];
  const file = files[0];
  const t = (en: string, de: string) => tr(lang, en, de);
  function patch(change: Partial<Settings>) {
    setHistory([...history.slice(0, cursor + 1), { ...s, ...change }]);
    setCursor(cursor + 1);
    setOutputs([]);
  }
  useEffect(() => {
    let valid = true;
    let image: ImageBitmap | undefined;
    layerSession.current++;
    setImage(undefined);
    setError("");
    setHistory([initial]);
    setCursor(0);
    setOutputs([]);
    if (file)
      void decodeImage(file)
        .then((bitmap) => {
          if (!valid) {
            bitmap.close();
            return;
          }
          image = bitmap;
          setImage(bitmap);
        })
        .catch(() => {
          if (valid)
            setError(
              t(
                "The browser could not decode this image.",
                "Der Browser konnte dieses Bild nicht dekodieren.",
              ),
            );
        });
    return () => {
      valid = false;
      image?.close();
      bitmaps.current.forEach((bitmap) => bitmap.close());
      bitmaps.current = [];
    };
  }, [file]);
  useEffect(() => {
    if (!canvas.current || !image) return;
    try {
      render(canvas.current, image, original ? initial : s);
      setError("");
    } catch (reason) {
      setError(String(reason instanceof Error ? reason.message : reason));
    }
  }, [image, s, original]);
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
        setCursor((i) =>
          Math.max(0, Math.min(history.length - 1, i + (e.shiftKey ? 1 : -1))),
        );
        setOutputs([]);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [history.length]);
  function paint(e: PointerEvent<HTMLCanvasElement>, first = false) {
    if (
      original ||
      mode === "view" ||
      !image ||
      (!first && !stroke.current.length)
    )
      return;
    if (first) e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const p = {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
      r: brush,
      restore: mode === "restore",
    };
    const last = stroke.current.at(-1);
    if (last) {
      const count = Math.ceil(
        Math.hypot(
          (p.x - last.x) * e.currentTarget.width,
          (p.y - last.y) * e.currentTarget.height,
        ) / Math.max(1, brush / 2),
      );
      for (let i = 1; i < count; i++)
        stroke.current.push({
          ...p,
          x: last.x + ((p.x - last.x) * i) / count,
          y: last.y + ((p.y - last.y) * i) / count,
        });
    }
    stroke.current.push(p);
    render(e.currentTarget, image, {
      ...s,
      marks: [...s.marks, ...stroke.current],
    });
  }
  async function save() {
    const output = await job.run(async () => {
      const out = document.createElement("canvas");
      try {
        render(out, image!, {
          ...s,
          transparent: format === "jpeg" ? false : s.transparent,
        });
        const blob = await canvasBlob(out, `image/${format}`, quality);
        return new File(
          [blob],
          `${stem(file.name)}-edited.${formatExt(format)}`,
          { type: blob.type },
        );
      } finally {
        out.width = 0;
      }
    });
    if (output) setOutputs([output]);
  }
  const numbers = (
    key: keyof Settings,
    label: string,
    placeholder?: number,
  ) => (
    <Field label={label}>
      <input
        type="number"
        min="0"
        placeholder={String(placeholder ?? 0)}
        value={Number(s[key]) || ""}
        onChange={(e) =>
          patch({ [key]: Math.max(0, Math.trunc(+e.target.value)) })
        }
      />
    </Field>
  );
  const slider = (
    key: keyof Settings,
    label: string,
    min: number,
    max: number,
  ) => (
    <Field label={`${label} · ${s[key]}`}>
      <input
        type="range"
        min={min}
        max={max}
        value={Number(s[key])}
        onChange={(e) => patch({ [key]: +e.target.value })}
      />
    </Field>
  );
  const layerPatch = (index: number, data: Partial<Layer>) =>
    patch({
      layers: s.layers.map((item, i) =>
        index === i ? { ...item, ...data } : item,
      ),
    });
  const addLayer = (kind: Layer["kind"], bitmap?: ImageBitmap) =>
    patch({
      layers: [
        ...s.layers,
        {
          kind,
          text: t("Text", "Text"),
          x: 10,
          y: 10,
          size: kind === "text" ? 40 : 100,
          color: "#ffffff",
          image: bitmap,
        },
      ],
    });
  return (
    <>
      <FilePicker
        disabled={job.busy}
        files={files}
        set={setFiles}
        accept={tool.accepts}
        lang={lang}
        multiple={false}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {image && (
        <>
          <div className="toolbar">
            <button
              aria-label={t("Undo", "Rückgängig")}
              disabled={!cursor}
              onClick={() => {
                setCursor(cursor - 1);
                setOutputs([]);
              }}
            >
              <Undo2 size={17} />
            </button>
            <button
              aria-label={t("Redo", "Wiederholen")}
              disabled={cursor === history.length - 1}
              onClick={() => {
                setCursor(cursor + 1);
                setOutputs([]);
              }}
            >
              <Redo2 size={17} />
            </button>
            <button
              aria-pressed={original}
              onClick={() => setOriginal(!original)}
            >
              {original
                ? t("Show edits", "Bearbeitung zeigen")
                : t("Show original", "Original zeigen")}
            </button>
            {[
              ["transform", "Transform", "Transformieren"],
              ["adjust", "Adjust", "Anpassen"],
              ["mask", "Mask", "Maske"],
              ["layers", "Layers", "Ebenen"],
            ].map(([id, en, de]) => (
              <button
                key={id}
                aria-pressed={panel === id}
                onClick={() => {
                  setPanel(id);
                  setMode("view");
                }}
              >
                {t(en, de)}
              </button>
            ))}
          </div>
          <div className="canvas-area checker">
            <canvas
              ref={canvas}
              className="preview-image"
              style={{
                touchAction: mode === "view" ? "auto" : "none",
                cursor: mode === "view" ? "default" : "crosshair",
              }}
              onPointerDown={(e) => paint(e, true)}
              onPointerMove={(e) => paint(e)}
              onPointerUp={() => {
                if (stroke.current.length) {
                  patch({ marks: [...s.marks, ...stroke.current] });
                  stroke.current = [];
                }
              }}
              onPointerCancel={() => {
                stroke.current = [];
                if (canvas.current) render(canvas.current, image, s);
              }}
            />
          </div>
          <div className="fields">
            {panel === "transform" && (
              <>
                {numbers("width", t("Width", "Breite"), image.width)}
                {numbers("height", t("Height", "Höhe"), image.height)}
                {numbers("cropX", t("Crop left", "Zuschnitt links"))}
                {numbers("cropY", t("Crop top", "Zuschnitt oben"))}
                {numbers(
                  "cropW",
                  t("Crop width", "Zuschnittbreite"),
                  image.width,
                )}
                {numbers(
                  "cropH",
                  t("Crop height", "Zuschnitthöhe"),
                  image.height,
                )}
                <button
                  onClick={() => patch({ rotate: (s.rotate + 90) % 360 })}
                >
                  {t("Rotate 90°", "90° drehen")}
                </button>
                <button
                  aria-pressed={s.flipX}
                  onClick={() => patch({ flipX: !s.flipX })}
                >
                  {t("Flip horizontal", "Horizontal spiegeln")}
                </button>
                <button
                  aria-pressed={s.flipY}
                  onClick={() => patch({ flipY: !s.flipY })}
                >
                  {t("Flip vertical", "Vertikal spiegeln")}
                </button>
              </>
            )}
            {panel === "adjust" && (
              <>
                {slider("brightness", t("Brightness", "Helligkeit"), 0, 200)}
                {slider("contrast", t("Contrast", "Kontrast"), 0, 200)}
                {slider("saturation", t("Saturation", "Sättigung"), 0, 250)}
                {slider("blur", t("Blur", "Unschärfe"), 0, 25)}
                {slider("pixel", t("Pixel size", "Pixelgröße"), 1, 80)}
                {numbers("radius", t("Corner radius", "Eckenradius"))}
              </>
            )}
            {panel === "mask" && (
              <>
                <button
                  aria-pressed={mode === "erase"}
                  onClick={() => {
                    setOriginal(false);
                    setMode("erase");
                  }}
                >
                  {t("Erase brush", "Radierer")}
                </button>
                <button
                  aria-pressed={mode === "restore"}
                  onClick={() => {
                    setOriginal(false);
                    setMode("restore");
                  }}
                >
                  {t("Restore brush", "Wiederherstellen")}
                </button>
                <Field
                  label={`${t("Brush radius", "Pinselradius")} · ${brush}`}
                >
                  <input
                    type="range"
                    min="1"
                    max="200"
                    value={brush}
                    onChange={(e) => setBrush(+e.target.value)}
                  />
                </Field>
                <label>
                  <input
                    type="checkbox"
                    checked={s.transparent}
                    onChange={(e) => patch({ transparent: e.target.checked })}
                  />{" "}
                  {t("Transparent background", "Transparenter Hintergrund")}
                </label>
                {!s.transparent && (
                  <Field label={t("Background color", "Hintergrundfarbe")}>
                    <input
                      type="color"
                      value={s.background}
                      onChange={(e) => patch({ background: e.target.value })}
                    />
                  </Field>
                )}
              </>
            )}
            {panel === "layers" && (
              <>
                <button onClick={() => addLayer("text")}>
                  {t("Add text", "Text hinzufügen")}
                </button>
                <button onClick={() => addLayer("rectangle")}>
                  {t("Add rectangle", "Rechteck hinzufügen")}
                </button>
                <Field label={t("Add image layer", "Bildebene hinzufügen")}>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const input = e.target.files?.[0];
                      e.target.value = "";
                      if (!input) return;
                      const session = layerSession.current;
                      const bitmap = await job.run(() => decodeImage(input));
                      if (bitmap && session === layerSession.current) {
                        bitmaps.current.push(bitmap);
                        addLayer("image", bitmap);
                      } else bitmap?.close();
                    }}
                  />
                </Field>
              </>
            )}
          </div>
          {panel === "layers" &&
            s.layers.map((layer, i) => (
              <fieldset key={i}>
                <legend>
                  {t("Layer", "Ebene")} {i + 1}
                </legend>
                <div className="fields">
                  {layer.kind === "text" && (
                    <Field label={t("Text", "Text")}>
                      <input
                        value={layer.text}
                        onChange={(e) =>
                          layerPatch(i, { text: e.target.value })
                        }
                      />
                    </Field>
                  )}
                  {layer.kind !== "image" && (
                    <Field label={t("Color", "Farbe")}>
                      <input
                        type="color"
                        value={layer.color}
                        onChange={(e) =>
                          layerPatch(i, { color: e.target.value })
                        }
                      />
                    </Field>
                  )}
                  {(["x", "y", "size"] as const).map((key) => (
                    <Field
                      key={key}
                      label={
                        key === "size"
                          ? t("Size", "Größe")
                          : `${key.toUpperCase()} (%)`
                      }
                    >
                      <input
                        type="number"
                        value={layer[key]}
                        onChange={(e) =>
                          layerPatch(i, { [key]: +e.target.value })
                        }
                      />
                    </Field>
                  ))}
                  <button
                    onClick={() =>
                      patch({
                        layers: s.layers.filter((_, index) => index !== i),
                      })
                    }
                  >
                    {t("Remove layer", "Ebene entfernen")}
                  </button>
                </div>
              </fieldset>
            ))}
          <div className="fields">
            <Format {...{ format, setFormat, quality, setQuality, lang }} />
            <button
              className="primary"
              disabled={job.busy || !!error}
              onClick={save}
            >
              {t("Export image", "Bild exportieren")}
            </button>
          </div>
        </>
      )}
      <Job job={job} lang={lang} />
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}

function ImageExtras({ tool, files: incoming, lang, transfer }: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [outputs, setOutputs] = useState<File[]>([]);
  const [metadata, setMetadata] = useState("");
  const [width, setWidth] = useState(512);
  const [height, setHeight] = useState(512);
  const [color, setColor] = useState("#ffffff");
  const [transparent, setTransparent] = useState(true);
  const url = useUrl(outputs[0]);
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  const inspect = tool.id === "image-exif";
  async function process() {
    const result = await job.run(async (signal, report) => {
      if (inspect) {
        const { parse } = await import("exifr");
        const result = [];
        for (const [index, file] of files.entries()) {
          signal.throwIfAborted();
          report(file.name, index / files.length);
          const data = await parse(file, {
            gps: true,
            tiff: true,
            exif: true,
            iptc: true,
            xmp: true,
          });
          result.push(
            [
              file.name,
              data
                ? JSON.stringify(data, null, 2)
                : t(
                    "No supported metadata found.",
                    "Keine unterstützten Metadaten gefunden.",
                  ),
            ].join("\n"),
          );
        }
        return { metadata: result.join("\n\n") };
      }
      if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1
      )
        throw new Error(
          t(
            "Use positive whole pixel dimensions.",
            "Verwende positive, ganzzahlige Pixelmaße.",
          ),
        );
      const canvas = document.createElement("canvas");
      try {
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d")!;
        if (!transparent) {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, width, height);
        }
        return {
          file: new File([await canvasBlob(canvas)], "canvas.png", {
            type: "image/png",
          }),
        };
      } finally {
        canvas.width = 0;
      }
    });
    if (result?.metadata !== undefined) setMetadata(result.metadata);
    if (result?.file) setOutputs([result.file]);
  }
  return (
    <>
      {inspect ? (
        <FilePicker
          files={files}
          set={(next) => {
            setFiles(next);
            setMetadata("");
          }}
          lang={lang}
          disabled={job.busy}
          accept={tool.accepts}
        />
      ) : (
        <div className="fields">
          <Field label={t("Width (px)", "Breite (px)")}>
            <input
              type="number"
              min="1"
              value={width}
              onChange={(event) => setWidth(+event.target.value)}
            />
          </Field>
          <Field label={t("Height (px)", "Höhe (px)")}>
            <input
              type="number"
              min="1"
              value={height}
              onChange={(event) => setHeight(+event.target.value)}
            />
          </Field>
          <label>
            <input
              type="checkbox"
              checked={transparent}
              onChange={(event) => setTransparent(event.target.checked)}
            />{" "}
            {t("Transparent", "Transparent")}
          </label>
          {!transparent && (
            <Field label={t("Background color", "Hintergrundfarbe")}>
              <input
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
              />
            </Field>
          )}
        </div>
      )}
      <button
        className="primary"
        onClick={process}
        disabled={job.busy || (inspect && !files.length)}
      >
        {inspect
          ? t("Inspect EXIF", "EXIF ansehen")
          : t("Create PNG", "PNG erstellen")}
      </button>
      <Job job={job} lang={lang} />
      {metadata && <pre className="result">{metadata}</pre>}
      {url && (
        <div className="canvas-area checker">
          <img
            src={url}
            alt={t("PNG preview", "PNG-Vorschau")}
            className="preview-image"
          />
        </div>
      )}
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}
