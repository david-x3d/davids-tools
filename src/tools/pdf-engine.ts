import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
GlobalWorkerOptions.workerSrc = worker;
export function openPdf(data: ArrayBuffer, password?: string) {
  return getDocument({
    data,
    password,
    useSystemFonts: true,
    iccUrl: import.meta.env.BASE_URL + "pdf-iccs/",
    wasmUrl: import.meta.env.BASE_URL + "pdf-wasm/",
    cMapUrl: import.meta.env.BASE_URL + "pdf-cmaps/",
    cMapPacked: true,
    standardFontDataUrl: import.meta.env.BASE_URL + "pdf-fonts/",
  });
}
export async function renderPage(
  doc: PDFDocumentProxy,
  number: number,
  canvas: HTMLCanvasElement,
  scale: number,
) {
  const page = await doc.getPage(number);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const task = page.render({ canvas, viewport });
  await task.promise;
  return { page, viewport };
}
