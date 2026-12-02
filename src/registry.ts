import { lazy } from "react";
import {
  FileText,
  Image,
  AudioLines,
  FolderArchive,
  CodeXml,
} from "lucide-react";

export const categories = {
  pdf: { title: ["PDF", "PDF"], icon: FileText, color: "#ffa68b" },
  image: { title: ["Images", "Bilder"], icon: Image, color: "#d8ed96" },
  media: {
    title: ["Video & audio", "Video & Audio"],
    icon: AudioLines,
    color: "#cab8ff",
  },
  files: {
    title: ["Documents & files", "Dokumente & Dateien"],
    icon: FolderArchive,
    color: "#ffda8c",
  },
  dev: { title: ["Developer", "Entwicklung"], icon: CodeXml, color: "#a5d9fa" },
} as const;
export type Category = keyof typeof categories;
export type Lang = 0 | 1;
export type Tool = {
  id: string;
  category: Category;
  title: string[];
  detail: string[];
  accepts?: string;
};
export type ToolProps = {
  tool: Tool;
  files: File[];
  lang: Lang;
  transfer: (files: File[]) => void;
  openTool: (id: string, files?: File[]) => void;
};
function group(
  category: Category,
  rows: [string, string, string, string, string, string?][],
): Tool[] {
  return rows.map(([id, en, de, detail, detailDe, accepts]) => ({
    id,
    category,
    title: [en, de],
    detail: [detail, detailDe],
    accepts,
  }));
}
export const tools = [
  ...group("pdf", [
    [
      "pdf-studio",
      "PDF Studio",
      "PDF-Studio",
      "Annotate, sign & organize pages",
      "Kommentieren, signieren und Seiten sortieren",
      ".pdf",
    ],
    [
      "pdf-edit-text",
      "Edit PDF text",
      "PDF-Text bearbeiten",
      "Replace existing text in compatible PDFs",
      "Vorhandenen Text in kompatiblen PDFs ersetzen",
      ".pdf",
    ],
    [
      "pdf-replace-region",
      "Replace text on the page",
      "Text auf der Seite ersetzen",
      "Replace visible text, including on scans",
      "Sichtbaren Text ersetzen, auch auf Scans",
      ".pdf",
    ],
    [
      "pdf-merge",
      "Merge PDFs",
      "PDFs zusammenführen",
      "Join documents in order",
      "Dokumente der Reihe nach verbinden",
      ".pdf",
    ],
    [
      "pdf-extract",
      "Extract or split PDF",
      "PDF teilen oder extrahieren",
      "Save selected pages or split into separate files",
      "Seiten auswählen oder einzeln speichern",
      ".pdf",
    ],
    [
      "pdf-render",
      "PDF to image",
      "PDF zu Bild",
      "Export pages as PNG, JPEG or WebP",
      "Seiten als PNG, JPEG oder WebP exportieren",
      ".pdf",
    ],
    [
      "pdf-text",
      "PDF to text",
      "PDF zu Text",
      "Extract selectable text",
      "Auswählbaren Text extrahieren",
      ".pdf",
    ],
    [
      "images-pdf",
      "Images to PDF",
      "Bilder zu PDF",
      "Combine images into a document",
      "Bilder zu einem Dokument verbinden",
      "image/*",
    ],
    [
      "pdf-form",
      "Fill PDF forms",
      "PDF-Formulare ausfüllen",
      "Fill and optionally flatten AcroForm fields",
      "AcroForm-Felder ausfüllen und optional fixieren",
      ".pdf",
    ],
    [
      "pdf-compress",
      "Compress PDF",
      "PDF komprimieren",
      "Optimize PDF streams without losing image resolution",
      "PDF-Datenströme ohne Verlust der Bildauflösung optimieren",
      ".pdf",
    ],
    [
      "pdf-password",
      "Protect or unlock PDF",
      "PDF schützen oder entsperren",
      "Add AES-256 protection or remove it with a password",
      "AES-256-Schutz hinzufügen oder mit Passwort entfernen",
      ".pdf",
    ],
    [
      "pdf-metadata",
      "PDF metadata",
      "PDF-Metadaten",
      "Inspect or clear common document properties",
      "Dokumenteigenschaften ansehen oder entfernen",
      ".pdf",
    ],
  ]),
  ...group("image", [
    [
      "image-studio",
      "Image Studio",
      "Bild-Studio",
      "Transform, adjust & compose images",
      "Bilder bearbeiten und gestalten",
      "image/*",
    ],
    [
      "image-convert",
      "Convert & compress",
      "Konvertieren & komprimieren",
      "Batch export PNG, JPEG or WebP",
      "PNG, JPEG oder WebP im Stapel exportieren",
      "image/*",
    ],
    [
      "image-icons",
      "Favicon & app icons",
      "Favicons & App-Symbole",
      "Generate icon sizes and an ICO file",
      "Symbolgrößen und ICO-Datei erstellen",
      "image/*",
    ],
    [
      "image-exif",
      "EXIF inspector",
      "EXIF-Inspektor",
      "Read camera, orientation and location metadata",
      "Kamera-, Ausrichtungs- und Standortmetadaten lesen",
      "image/*",
    ],
    [
      "png-maker",
      "PNG maker",
      "PNG-Ersteller",
      "Remove a background color and save a transparent PNG",
      "Hintergrundfarbe entfernen und transparentes PNG speichern",
      "image/*",
    ],
    [
      "image-data",
      "Image to Base64",
      "Bild zu Base64",
      "Encode images as data URLs",
      "Bilder als Daten-URLs kodieren",
      "image/*",
    ],
  ]),
  ...group("media", [
    [
      "media-studio",
      "Media Studio",
      "Medien-Studio",
      "Trim, convert, resize & extract audio",
      "Schneiden, konvertieren und Audio extrahieren",
      "video/*,audio/*,.mkv,.flac,.m4a,.mov,.avi",
    ],
  ]),
  ...group("files", [
    [
      "markdown",
      "Markdown editor",
      "Markdown-Editor",
      "Write with live preview and print to PDF",
      "Schreiben mit Live-Vorschau und PDF-Druck",
      ".md,.txt",
    ],
    [
      "csv",
      "CSV & JSON",
      "CSV & JSON",
      "Edit data and convert between formats",
      "Daten bearbeiten und Formate wechseln",
      ".csv,.json",
    ],
    [
      "zip",
      "ZIP archive",
      "ZIP-Archiv",
      "Create or inspect and extract ZIP archives",
      "ZIP-Archive erstellen, ansehen und entpacken",
      "*",
    ],
    [
      "file-inspect",
      "File inspector",
      "Datei-Inspektor",
      "Inspect sizes, types and SHA-256 checksums",
      "Größe, Typ und SHA-256-Prüfsummen ansehen",
      "*",
    ],
    [
      "file-rename",
      "Batch rename",
      "Dateien umbenennen",
      "Rename a batch and export as ZIP",
      "Dateien gesammelt umbenennen und als ZIP exportieren",
      "*",
    ],
    [
      "text",
      "Text utilities",
      "Textwerkzeuge",
      "Clean, count & change case",
      "Bereinigen, zählen und Schreibweise ändern",
      ".txt",
    ],
  ]),
  ...group("dev", [
    [
      "structured",
      "JSON, XML, YAML & TOML",
      "JSON, XML, YAML & TOML",
      "Format, validate & convert structured data",
      "Strukturdaten formatieren, prüfen und umwandeln",
      ".json,.xml,.yaml,.yml,.toml",
    ],
    [
      "encoding",
      "Encoding",
      "Kodierung",
      "Base64, URL and HTML entities",
      "Base64, URL und HTML-Entitäten",
    ],
    [
      "regex",
      "Regex playground",
      "Regex-Testfeld",
      "Test expressions against sample text",
      "Ausdrücke mit Beispieltext testen",
    ],
    [
      "diff",
      "Text diff",
      "Textvergleich",
      "Compare two texts line by line",
      "Zwei Texte zeilenweise vergleichen",
    ],
    [
      "format",
      "Code formatter",
      "Code-Formatierung",
      "Format JavaScript, TypeScript, CSS or HTML",
      "JavaScript, TypeScript, CSS oder HTML formatieren",
    ],
    [
      "jwt",
      "JWT inspector",
      "JWT-Inspektor",
      "Decode token headers and claims",
      "Token-Header und Claims dekodieren",
    ],
    [
      "hash",
      "Hash generator",
      "Hash-Generator",
      "SHA-1, SHA-256, SHA-384 & SHA-512",
      "SHA-1, SHA-256, SHA-384 & SHA-512",
    ],
    [
      "random",
      "Passwords & UUIDs",
      "Passwörter & UUIDs",
      "Generate values using browser cryptography",
      "Werte mit Browser-Kryptografie erzeugen",
    ],
    [
      "time",
      "Unix timestamp converter",
      "Unix-Zeitstempel umrechnen",
      "Convert ISO dates and Unix time",
      "ISO-Daten und Unix-Zeit umrechnen",
    ],
    [
      "cron",
      "Cron builder",
      "Cron-Editor",
      "Build a five-field cron expression",
      "Cron-Ausdruck mit fünf Feldern erstellen",
    ],
    [
      "color",
      "Colors & gradients",
      "Farben & Verläufe",
      "Convert colors and compose CSS gradients",
      "Farben umrechnen und CSS-Verläufe erstellen",
    ],
    [
      "qr",
      "QR code maker & scanner",
      "QR-Code erstellen & scannen",
      "Export QR codes or decode an image",
      "QR-Codes exportieren oder Bilder dekodieren",
      "image/*",
    ],
    [
      "screenshot",
      "Text screenshot",
      "Text-Screenshot",
      "Render code or terminal text to PNG",
      "Code oder Terminaltext als PNG speichern",
    ],
    [
      "http",
      "HTTP request builder",
      "HTTP-Anfragen",
      "Send a request and inspect the response",
      "Anfrage senden und Antwort prüfen",
    ],
  ]),
];
export const studios = {
  pdf: lazy(() => import("./tools/Pdf")),
  image: lazy(() => import("./tools/Image")),
  media: lazy(() => import("./tools/Media")),
  files: lazy(() => import("./tools/Files")),
  dev: lazy(() => import("./tools/Developer")),
};

export function accepts(tool: Tool, file: File) {
  return tool.accepts
    ?.split(",")
    .some(
      (rule) =>
        rule === "*" ||
        (rule.startsWith(".")
          ? file.name.toLowerCase().endsWith(rule)
          : file.type.startsWith(rule.slice(0, -1)) ||
            (rule === "image/*" &&
              /\.(png|jpe?g|gif|webp|avif|bmp|svg|tiff?|heic)$/i.test(
                file.name,
              ))),
    );
}
