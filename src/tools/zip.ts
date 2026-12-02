import { zip, unzip } from "fflate";
import { binary } from "../shared";

export async function zipFiles(
  files: File[],
  name: string,
  signal: AbortSignal,
) {
  const entries: Record<string, Uint8Array> = Object.create(null);
  for (const file of files) {
    signal.throwIfAborted();
    const base = file.name.replace(/[\\/\0]/g, "_");
    let key = base;
    let suffix = 2;
    while (Object.hasOwn(entries, key)) key = `${suffix++}-${base}`;
    entries[key] = new Uint8Array(await file.arrayBuffer());
  }
  return new File(
    [
      await new Promise<ArrayBuffer>((resolve, reject) => {
        signal.throwIfAborted();
        const stop = zip(entries, (error, result) => {
          signal.removeEventListener("abort", cancel);
          if (error) reject(error);
          else resolve(binary(result));
        });
        function cancel() {
          stop();
          reject(signal.reason);
        }
        signal.addEventListener("abort", cancel, { once: true });
      }),
    ],
    name,
    { type: "application/zip" },
  );
}
export async function unzipFiles(file: File, signal: AbortSignal) {
  const input = new Uint8Array(await file.arrayBuffer());
  return new Promise<File[]>((resolve, reject) => {
    signal.throwIfAborted();
    const stop = unzip(input, (error, result) => {
      signal.removeEventListener("abort", cancel);
      if (error) {
        reject(error);
        return;
      }
      resolve(
        Object.entries(result).flatMap(([name, bytes]) => {
          const leaf = name.replaceAll("\\", "/").split("/").at(-1);
          return leaf && leaf !== "." && leaf !== ".."
            ? [new File([binary(bytes)], leaf)]
            : [];
        }),
      );
    });
    function cancel() {
      stop();
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}
