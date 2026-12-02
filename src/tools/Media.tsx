import { useEffect, useRef, useState } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import type { ToolProps } from "../registry";
import {
  binary,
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

const outputTypes: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  gif: "image/gif",
  png: "image/png",
};
export default function Media({
  tool,
  files: incoming,
  lang,
  transfer,
}: ToolProps) {
  const [files, setFiles] = useFiles(incoming);
  const [format, setFormat] = useState("mp4");
  const [quality, setQuality] = useState(25);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [width, setWidth] = useState("");
  const [crop, setCrop] = useState("");
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(100);
  const [normalize, setNormalize] = useState(false);
  const [rotate, setRotate] = useState("0");
  const [duration, setDuration] = useState(0);
  const [wave, setWave] = useState<number[]>([]);
  const [outputs, setOutputs] = useState<File[]>([]);
  const [metadata, setMetadata] = useState("");
  const media = useRef<HTMLMediaElement | null>(null);
  const file = files[0];
  const url = useUrl(file),
    outUrl = useUrl(outputs[0]);
  const audio =
    file?.type.startsWith("audio/") ||
    /\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i.test(file?.name ?? "");
  const job = useJob();
  const t = (en: string, de: string) => tr(lang, en, de);
  useEffect(() => {
    setStart("");
    setEnd("");
    setDuration(0);
    setOutputs([]);
    setMetadata("");
    setWave([]);
    if (file) setFormat(audio ? "mp3" : "mp4");
  }, [file, audio]);
  async function waveform() {
    const data = await job.run(async (signal, report) => {
      report(t("Decoding audio…", "Audio wird dekodiert…"));
      const context = new AudioContext();
      try {
        const buffer = await context.decodeAudioData(await file.arrayBuffer());
        signal.throwIfAborted();
        const channel = buffer.getChannelData(0);
        return Array.from({ length: 450 }, (_, i) => {
          const from = Math.floor((i * channel.length) / 450),
            to = Math.floor(((i + 1) * channel.length) / 450);
          let peak = 0;
          for (let index = from; index < to; index++)
            peak = Math.max(peak, Math.abs(channel[index]));
          return peak;
        });
      } finally {
        await context.close();
      }
    });
    if (data) setWave(data);
  }
  async function process(inspect = false) {
    setOutputs([]);
    setMetadata("");
    const output = await job.run(async (signal, report) => {
      const from = Number(start || 0),
        to = end ? Number(end) : undefined;
      if (
        !inspect &&
        (!Number.isFinite(from) ||
          from < 0 ||
          (to !== undefined && (!Number.isFinite(to) || to <= from)))
      )
        throw new Error(
          t(
            "Choose an end time after the start.",
            "Die Endzeit muss nach der Startzeit liegen.",
          ),
        );
      const engine = new FFmpeg();
      const terminate = () => engine.terminate();
      signal.addEventListener("abort", terminate, { once: true });
      const ext = /\.[a-z0-9]{1,10}$/i.exec(file.name)?.[0] ?? "";
      const source = "input" + ext,
        target = "output." + format;
      const isVideo = ["mp4", "webm"].includes(format);
      const isAudio = ["mp3", "wav"].includes(format);
      const log: string[] = [];
      engine.on("log", ({ message }) => {
        log.push(message);
        if (log.length > 250) log.shift();
      });
      const estimated = (to ?? duration) - from;
      const expected = estimated / speed;
      engine.on("progress", ({ time }) => {
        if (!inspect && expected > 0 && format !== "png" && time >= 0)
          report(
            `${t("Encoded", "Kodiert")} ${(time / 1e6).toFixed(1)} s`,
            Math.min(time / 1e6 / expected, 0.999),
          );
      });
      try {
        signal.throwIfAborted();
        report(t("Loading media engine…", "Medien-Engine wird geladen…"));
        const path = new URL(
          import.meta.env.BASE_URL + "ffmpeg/",
          location.origin,
        );
        await engine.load(
          {
            coreURL: new URL("ffmpeg-core.js", path).href,
            wasmURL: new URL("ffmpeg-core.wasm", path).href,
          },
          { signal },
        );
        signal.throwIfAborted();
        report(t("Reading file…", "Datei wird gelesen…"));
        await engine.writeFile(
          source,
          new Uint8Array(await file.arrayBuffer()),
          { signal },
        );
        if (inspect) {
          await engine.ffprobe(
            [
              "-v",
              "error",
              "-show_format",
              "-show_streams",
              "-of",
              "json",
              "-o",
              "metadata.json",
              source,
            ],
            -1,
            { signal },
          );
          try {
            const metadata = JSON.parse(
              String(
                await engine.readFile("metadata.json", "utf8", { signal }),
              ),
            );
            if (!Array.isArray(metadata.streams) || !metadata.streams.length)
              throw new Error("No media streams found.");
            return { metadata: JSON.stringify(metadata, null, 2) };
          } catch {
            throw new Error(
              log.slice(-12).join("\n") ||
                t(
                  "Could not inspect file.",
                  "Datei konnte nicht untersucht werden.",
                ),
            );
          }
        }
        const args = [
          "-hide_banner",
          "-ss",
          String(from),
          "-i",
          source,
          "-map_metadata",
          "-1",
          "-map_chapters",
          "-1",
        ];
        if (to !== undefined && format !== "png")
          args.push("-t", String((to - from) / speed));
        const vf: string[] = [];
        if (crop.trim()) {
          if (!/^\d+:\d+:\d+:\d+$/.test(crop))
            throw new Error(
              t(
                "Use crop width:height:x:y in pixels.",
                "Verwende Breite:Höhe:X:Y in Pixeln.",
              ),
            );
          vf.push("crop=" + crop);
        }
        if (rotate === "90") vf.push("transpose=clock");
        if (rotate === "180") vf.push("hflip", "vflip");
        if (rotate === "270") vf.push("transpose=cclock");
        if (width) {
          const n = Number(width);
          if (!Number.isInteger(n) || n < 2)
            throw new Error(
              t(
                "Width must be a whole number of at least two pixels.",
                "Die Breite muss mindestens zwei ganze Pixel betragen.",
              ),
            );
          vf.push(`scale=${isVideo ? n - (n % 2) : n}:-2`);
        }
        if (isVideo) vf.push("pad=ceil(iw/2)*2:ceil(ih/2)*2");
        if (speed !== 1) vf.push(`setpts=PTS/${speed}`);
        if (format === "gif")
          vf.push(
            "fps=12",
            "split[s][p];[p]palettegen[pal];[s][pal]paletteuse",
          );
        if (vf.length && !isAudio) args.push("-vf", vf.join(","));
        const af = [];
        if (speed !== 1) af.push(`atempo=${speed}`);
        if (normalize) af.push("loudnorm=I=-16:TP=-1.5:LRA=11");
        if (volume !== 100) af.push(`volume=${volume / 100}`);
        if (af.length && (isVideo || isAudio)) args.push("-af", af.join(","));
        if (isAudio)
          args.push(
            "-vn",
            "-c:a",
            format === "mp3" ? "libmp3lame" : "pcm_s16le",
            ...(format === "mp3" ? ["-q:a", "2"] : []),
          );
        else if (format === "mp4")
          args.push(
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            String(quality),
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
          );
        else if (format === "webm")
          args.push(
            "-c:v",
            "libvpx",
            "-deadline",
            "good",
            "-cpu-used",
            "4",
            "-b:v",
            "0",
            "-crf",
            String(quality),
            "-c:a",
            "libopus",
          );
        else if (format === "png")
          args.push("-an", "-frames:v", "1", "-update", "1");
        else args.push("-an");
        report(t("Encoding…", "Kodierung…"));
        const exit = await engine.exec([...args, target], -1, { signal });
        if (exit !== 0)
          throw new Error(
            log.slice(-12).join("\n") ||
              t(
                "Media conversion failed.",
                "Medienkonvertierung fehlgeschlagen.",
              ),
          );
        report(t("Reading export…", "Export wird gelesen…"), 1);
        const data = await engine.readFile(target, "binary", { signal });
        if (typeof data === "string" || !data.length)
          throw new Error(
            t(
              "The selected time range produced no output.",
              "Der gewählte Zeitraum ergab keine Ausgabe.",
            ),
          );
        return {
          file: new File([binary(data)], stem(file.name) + "." + format, {
            type: outputTypes[format],
          }),
        };
      } finally {
        signal.removeEventListener("abort", terminate);
        engine.terminate();
      }
    });
    if (output?.file) setOutputs([output.file]);
    if (output?.metadata) setMetadata(output.metadata);
  }
  const timeControl = (
    value: string,
    set: (next: string) => void,
    label: string,
  ) => (
    <Field label={label}>
      <input
        type="number"
        step=".01"
        min="0"
        max={duration || undefined}
        placeholder={
          label.startsWith("End") ? (duration ? duration.toFixed(2) : "") : "0"
        }
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </Field>
  );
  const previewProps = {
    src: url,
    controls: true,
    preload: "metadata" as const,
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => {
      const d = e.currentTarget.duration;
      if (Number.isFinite(d)) setDuration(d);
    },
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
      {url &&
        (audio ? (
          <audio
            {...previewProps}
            ref={(el) => {
              media.current = el;
            }}
          />
        ) : (
          <video
            {...previewProps}
            ref={(el) => {
              media.current = el;
            }}
          />
        ))}
      {wave.length > 0 && (
        <svg
          viewBox="0 0 450 80"
          preserveAspectRatio="none"
          className="waveform"
          role="img"
          aria-label={t("Audio waveform", "Audiowellenform")}
        >
          <path
            stroke="currentColor"
            d={wave
              .map((peak, i) => `M${i} ${40 - peak * 39}v${peak * 78}`)
              .join("")}
          />
        </svg>
      )}
      <fieldset disabled={job.busy} className="editor-chrome">
        {duration > 0 && (
          <div className="fields">
            <Field label={t("Timeline start", "Zeitleiste: Anfang")}>
              <input
                type="range"
                min="0"
                max={duration}
                step=".01"
                value={start || 0}
                onChange={(e) => {
                  setStart(e.target.value);
                  if (media.current)
                    media.current.currentTime = +e.target.value;
                }}
              />
            </Field>
            {format !== "png" && (
              <Field label={t("Timeline end", "Zeitleiste: Ende")}>
                <input
                  type="range"
                  min="0"
                  max={duration}
                  step=".01"
                  value={end || duration}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    if (media.current)
                      media.current.currentTime = +e.target.value;
                  }}
                />
              </Field>
            )}
          </div>
        )}
        <div className="fields">
          <Field label={t("Export format", "Exportformat")}>
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              {Object.keys(outputTypes)
                .filter((f) => !audio || ["mp3", "wav"].includes(f))
                .map((f) => (
                  <option key={f} value={f}>
                    {f.toUpperCase()}
                  </option>
                ))}
            </select>
          </Field>
          {timeControl(start, setStart, t("Start (s)", "Start (s)"))}
          {format !== "png" &&
            timeControl(end, setEnd, t("End (s)", "Ende (s)"))}
          {["mp4", "webm"].includes(format) && (
            <Field label={`${t("Compression", "Kompression")} · ${quality}`}>
              <input
                type="range"
                min="10"
                max={format === "webm" ? 63 : 51}
                value={Math.min(quality, format === "webm" ? 63 : 51)}
                onChange={(e) => setQuality(+e.target.value)}
              />
            </Field>
          )}
          {!["mp3", "wav"].includes(format) && (
            <>
              <Field label={t("Width (px)", "Breite (px)")}>
                <input
                  type="number"
                  min="2"
                  value={width}
                  onChange={(e) => setWidth(e.target.value)}
                />
              </Field>
              <Field
                label={t("Crop width:height:x:y", "Zuschnitt Breite:Höhe:X:Y")}
              >
                <input
                  value={crop}
                  onChange={(e) => setCrop(e.target.value)}
                  placeholder="640:480:0:0"
                />
              </Field>
              <Field label={t("Rotation", "Drehung")}>
                <select
                  value={rotate}
                  onChange={(e) => setRotate(e.target.value)}
                >
                  {["0", "90", "180", "270"].map((v) => (
                    <option key={v} value={v}>
                      {v}°
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          {format !== "png" && (
            <Field label={`${t("Speed", "Tempo")} · ${speed}×`}>
              <input
                type="range"
                min=".5"
                max="2"
                step=".05"
                value={speed}
                onChange={(e) => setSpeed(+e.target.value)}
              />
            </Field>
          )}
          {!["gif", "png"].includes(format) && (
            <>
              <Field label={`${t("Volume", "Lautstärke")} · ${volume}%`}>
                <input
                  type="range"
                  min="0"
                  max="200"
                  value={volume}
                  onChange={(e) => setVolume(+e.target.value)}
                />
              </Field>
              <label>
                <input
                  type="checkbox"
                  checked={normalize}
                  onChange={(e) => setNormalize(e.target.checked)}
                />{" "}
                {t("Normalize audio", "Audio normalisieren")}
              </label>
            </>
          )}
        </div>
        <div className="toolbar">
          <button
            className="primary"
            disabled={!file}
            onClick={() => process()}
          >
            {t("Export media", "Medien exportieren")}
          </button>
          <button disabled={!file} onClick={() => process(true)}>
            {t("Inspect metadata", "Metadaten ansehen")}
          </button>
          <button disabled={!file} onClick={waveform}>
            {t("Show waveform", "Wellenform zeigen")}
          </button>
        </div>
      </fieldset>
      <p className="note">
        {t(
          "Browser playback and waveform decoding depend on codec support. Export loads a single-threaded engine and uses browser memory for both input and output.",
          "Wiedergabe und Wellenform hängen von unterstützten Codecs ab. Der Export lädt eine Single-Thread-Engine und hält Eingabe und Ausgabe im Browserspeicher.",
        )}
      </p>
      <Job job={job} lang={lang} />
      {metadata && <pre className="result">{metadata}</pre>}
      {outUrl && (
        <div>
          {t("Export preview", "Exportvorschau")} · {size(outputs[0].size)}
          {outputs[0].type.startsWith("video/") ? (
            <video src={outUrl} controls />
          ) : outputs[0].type.startsWith("audio/") ? (
            <audio src={outUrl} controls />
          ) : (
            <img
              className="preview-image"
              alt={t("Export preview", "Exportvorschau")}
              src={outUrl}
            />
          )}
        </div>
      )}
      <Exports files={outputs} lang={lang} transfer={transfer} />
    </>
  );
}
