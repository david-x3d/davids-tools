import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
} from "pdf-lib";

type Token = { start: number; end: number; value: string };
export type TextRun = {
  id: string;
  text: string;
  stream: number;
  start: number;
  end: number;
};
type Stream = { raw: PDFRawStream; source: string; index: number };
const fontNames = new Set<string>(
  Object.values(StandardFonts).filter(
    (name) => name !== "Symbol" && name !== "ZapfDingbats",
  ),
);
const name = (value: string) => PDFName.of(value);
const decoder = new TextDecoder("windows-1252");
const supportedBytes = Array.from({ length: 256 }, (_, i) => i).filter(
  (i) => i >= 32 && i !== 127 && ![129, 141, 143, 144, 157, 173].includes(i),
);
const standardAscii = (code: number) =>
  code < 127 && code !== 39 && code !== 96;
const codes = new Map(
  supportedBytes.map((i) => [decoder.decode(Uint8Array.of(i)), i]),
);

function* tokens(source: string): Generator<Token> {
  const pattern =
    /[\x00\t\n\f\r ]+|%[^\r\n]*|<<|>>|\(|<[\da-fA-F\x00\t\n\f\r ]*>|\[|\]|\/[^\x00\t\n\f\r ()<>\[\]{}\/%]+|[^\x00\t\n\f\r ()<>\[\]{}\/%]+/y;
  while (pattern.lastIndex < source.length) {
    const start = pattern.lastIndex;
    const match = pattern.exec(source);
    if (!match) throw new Error("Unsupported PDF stream syntax.");
    if (/^[\x00\t\n\f\r %]/.test(match[0])) continue;
    if (match[0] === "(") {
      let depth = 1,
        i = pattern.lastIndex;
      while (i < source.length && depth) {
        const ch = source[i++];
        if (ch === "\\") i++;
        else if (ch === "(") depth++;
        else if (ch === ")") depth--;
      }
      if (depth) throw new Error("Unterminated PDF string.");
      pattern.lastIndex = i;
    }
    const end = pattern.lastIndex;
    yield { start, end, value: source.slice(start, end) };
  }
}

function fontEncoding(fonts: PDFDict | undefined, token: string) {
  const resource = token
    .slice(1)
    .replace(/#([\da-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
  const font = fonts?.lookup(name(resource));
  if (
    !(font instanceof PDFDict) ||
    font.has(name("ToUnicode")) ||
    font.has(name("FontDescriptor"))
  )
    return;
  const subtype = font.lookup(name("Subtype"));
  const base = font.lookup(name("BaseFont"));
  const encoding = font.lookup(name("Encoding"));
  if (String(subtype) !== "/Type1" || !fontNames.has(String(base).slice(1)))
    return;
  if (String(encoding) === "/WinAnsiEncoding") return "winansi";
  if (!encoding || String(encoding) === "/StandardEncoding") return "ascii";
}

function stringBytes(value: string) {
  if (value.startsWith("(")) return PDFString.of(value.slice(1, -1)).asBytes();
  if (value.startsWith("<") && !value.startsWith("<<"))
    return PDFHexString.of(
      value.slice(1, -1).replace(/[\x00\t\n\f\r ]/g, ""),
    ).asBytes();
}

function findRuns(stream: Stream, fonts: PDFDict | undefined): TextRun[] {
  const runs: TextRun[] = [];
  let inText = false,
    encoding: string | undefined;
  const operands: Token[] = [];
  let depth = 0;
  for (const token of tokens(stream.source)) {
    const value = token.value;
    // Inline image data is binary and can mimic operators. Skip this stream.
    if (!depth && value === "BI") return [];
    if (value === "[" || value === "<<") {
      depth++;
      operands.push(token);
      continue;
    }
    if (value === "]" || value === ">>") {
      depth--;
      if (depth < 0) return [];
      operands.push(token);
      continue;
    }
    if (
      depth ||
      value[0] === "/" ||
      value[0] === "(" ||
      value[0] === "<" ||
      /^[+\-.\d]/.test(value) ||
      ["true", "false", "null"].includes(value)
    ) {
      operands.push(token);
      continue;
    }
    if (value === "BT") {
      inText = true;
      encoding = undefined;
    }
    if (value === "ET") {
      inText = false;
      encoding = undefined;
    }
    // A graphics-state change may restore an earlier font.
    if (value === "Q" || value === "q" || value === "gs") encoding = undefined;
    if (
      inText &&
      value === "Tf" &&
      operands.length === 2 &&
      operands[0].value[0] === "/"
    )
      encoding = fontEncoding(fonts, operands[0].value);
    const operand =
      value === "Tj" && operands.length === 1
        ? operands[0]
        : value === "TJ" &&
            operands.length === 3 &&
            operands[0].value === "[" &&
            operands[2].value === "]"
          ? operands[1]
          : undefined;
    if (inText && encoding && operand) {
      const bytes = stringBytes(operand.value);
      if (
        bytes?.length &&
        bytes.every(
          (byte) =>
            supportedBytes.includes(byte) &&
            (encoding === "winansi" || standardAscii(byte)),
        )
      ) {
        const text = decoder.decode(bytes);
        if (text.trim())
          runs.push({
            id: `${stream.index}:${operand.start}:${encoding}`,
            text,
            stream: stream.index,
            start: operand.start,
            end: operand.end,
          });
      }
    }
    operands.length = 0;
  }
  return depth === 0 ? runs : [];
}

function pageStreams(doc: PDFDocument, index: number) {
  const page = doc.getPage(index);
  const object = page.node.Contents();
  const original =
    object instanceof PDFArray
      ? object.asArray()
      : page.node.get(name("Contents"))
        ? [page.node.get(name("Contents"))!]
        : [];
  const fonts = page.node.Resources()?.lookup(name("Font"));
  const streams: Stream[] = [];
  const runs: TextRun[] = [];
  for (const [index, entry] of original.entries()) {
    const raw = doc.context.lookup(entry);
    if (!(raw instanceof PDFRawStream)) continue;
    try {
      const bytes = decodePDFRawStream(raw).decode();
      // Keep string offsets byte-for-byte, including bytes in inline images.
      let source = "";
      for (let offset = 0; offset < bytes.length; offset += 8192)
        source += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      const stream = { raw, source, index };
      streams.push(stream);
      runs.push(
        ...findRuns(stream, fonts instanceof PDFDict ? fonts : undefined),
      );
    } catch {
      /* Leave unsupported streams untouched. */
    }
  }
  return { page, original, streams, runs };
}

export async function inspectText(file: Blob, index: number) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), {
    updateMetadata: false,
  });
  return { pages: doc.getPageCount(), runs: pageStreams(doc, index).runs };
}

export function canEncode(run: TextRun, text: string) {
  return [...text].every((char) => {
    const code = codes.get(char);
    return (
      code !== undefined && (!run.id.endsWith(":ascii") || standardAscii(code))
    );
  });
}

export async function replaceText(
  file: Blob,
  edits: Record<number, Record<string, string>>,
) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), {
    updateMetadata: false,
  });
  for (const [key, replacements] of Object.entries(edits)) {
    if (!Object.keys(replacements).length) continue;
    const { page, original, streams, runs } = pageStreams(doc, Number(key));
    if (
      Object.keys(replacements).some((id) => !runs.some((run) => run.id === id))
    )
      throw new Error(
        "The editable text changed. Reopen the PDF and try again.",
      );
    const updated = doc.context.obj(original);
    for (const stream of streams) {
      const changes = runs
        .filter(
          (run) =>
            run.stream === stream.index && Object.hasOwn(replacements, run.id),
        )
        .reverse();
      if (!changes.length) continue;
      let content = stream.source;
      for (const run of changes) {
        const text = replacements[run.id];
        if (!canEncode(run, text))
          throw new Error(
            "The current font cannot encode the replacement text.",
          );
        const hex = [...text]
          .map((char) => codes.get(char)!.toString(16).padStart(2, "0"))
          .join("");
        // A hexadecimal operand avoids injecting PDF syntax via user text.
        content =
          content.slice(0, run.start) + `<${hex}>` + content.slice(run.end);
      }
      const rewritten = doc.context.flateStream(
        Uint8Array.from(content, (ch) => ch.charCodeAt(0)),
      );
      const excluded = new Set(["/Filter", "/DecodeParms", "/Length"]);
      for (const [key, value] of stream.raw.dict.entries())
        if (!excluded.has(String(key))) rewritten.dict.set(key, value);
      updated.set(stream.index, doc.context.register(rewritten));
    }
    page.node.set(name("Contents"), updated);
  }
  return Uint8Array.from(
    await doc.save({ updateFieldAppearances: false, addDefaultPage: false }),
  ).buffer;
}
