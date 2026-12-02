# David’s Tools

A browser toolbox for PDFs, images, media, files and code. Search the directory, press Ctrl/⌘ K to find a tool, or drop files to see compatible tools. Pin up to six favorite tools to the homepage and reorder the categories. Those preferences and recent history are stored on your device. The interface supports English, German, and dark, light and system themes.

[Open David’s Tools](https://david-x3d.github.io/davids-tools/)

## Available tools

| Category | Tools |
| --- | --- |
| PDF | PDF Studio with page previews, reorder, rotate, duplicate, delete, blank pages, added text, typed and drawn signatures, lines, shapes, highlights, undo/redo and raster redaction. Replace existing text in compatible standard-font PDFs, or replace visible regions on scanned and unsupported pages. Merge, split, extract pages, render PNG/JPEG/WebP, extract text, build PDFs from images, fill and flatten AcroForms, inspect common metadata, compress PDF streams, and add or remove AES-256 password protection. |
| Images | Image Studio with crop, resize, rotate, flip, adjustments, pixelation, rounded edges, erase and restore brushes, background fill, text/shape/image layers, undo/redo and original preview. Batch PNG/JPEG/WebP conversion, live compression preview, ICO and PNG icon sizes, EXIF inspection, background color removal with transparent PNG export, and Base64. |
| Media | Video and audio preview, trim, waveform, speed, crop, rotate, resize, volume and loudness, media metadata, MP4/WebM/MP3/WAV conversion, GIF and PNG frame export. |
| Documents and files | Markdown preview and browser PDF printing, text cleanup and counts, CSV ↔ JSON, ZIP create/extract, batch rename, size and metadata inspection, SHA-256 generation and verification. |
| Developer | JSON/XML/YAML/TOML validation and conversion, Base64/URL/HTML entities, JWT inspection, regex, diff, code formatting, hashes, UUID/password generation, Unix seconds/milliseconds and ISO timestamps, cron, colors/gradients, QR generation and scan, text screenshots, and a CORS-limited HTTP request builder. |

## Development

Use Node.js 24 and npm.

```sh
npm install
npm run dev
npm run build
npm run preview
```

Open the URL Vite prints under `/davids-tools/`. The production build is in `dist/`.

For integration tests, install Chromium through `npx playwright install chromium` and install the Poppler and FFmpeg command-line tools. Run `npm run build` then `npm test`. Set `CHROMIUM` to an existing Chromium executable or `TEST_URL` to exercise an already deployed build. The test runner saves representative files and desktop/mobile screenshots to `test-results/`.

## GitHub Pages

Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The workflow builds and publishes `dist/` on pushes to `main` and on manual runs. The Vite base, manifest, hash navigation, workers, and service worker target the `/davids-tools/` project path.

## Architecture and privacy

React, TypeScript and Vite serve a static site. The tool registry owns routes, labels, search terms and accepted files. Workspace modules own tool logic and share file picking, processing state, cancellation and exports. Transfer passes in-memory File objects to another workspace. Tool chunks load on demand. PDF.js renders in a worker, qpdf runs in a dedicated cancellable worker, and FFmpeg uses a self-hosted single-thread WebAssembly worker. Web Crypto supplies hashes and random values.

Files, entered text, generated content and passwords stay in memory during processing. Browser storage holds the theme, language, category order, favorites and recent tool IDs. The service worker caches the application shell and fetched static dependencies. It does not cache workspace files. The explicit HTTP request tool sends the entered URL, headers and body to the selected host when you click **Send request**. It accepts no file attachments.

## Technical limitations

- PDF Studio adds marks and organizes pages. Existing-text editing replaces supported text operands in page content streams and retains their font and formatting. Unsupported fonts, scanned pages, and text split across complex drawing operations cannot be edited this way. Text changes do not reflow the document. Visual replacement accepts a user-drawn box with a solid background and exports affected pages as images. Other pages retain their selectable contents. Use secure redaction for confidential data. Imported signatures, certificate signatures, and advanced annotations are outside the current workspace. Use the separate AcroForm tool for form editing. Page-copy operations may discard document-level interactive features and invalidate digital signatures.
- Redaction covers the marked regions during rendering and rebuilds the entire PDF from new page images. The exported PDF has no original text layer, annotations, attachments or embedded source pages. Review the rendered result for any pixels outside your marked regions. PDF metadata cleanup targets the document info dictionary and catalog XMP. It is not a forensic sanitization tool.
- OCR, PDF visual comparison, Office and general HTML conversion, and office previews are not shipped. Markdown-to-PDF uses the browser print dialog.
- Image decode depends on the browser. Output uses PNG, JPEG or WebP and converts animated inputs to one frame. JPEG composites onto a solid background. Re-encoding removes input metadata. PNG Maker removes matching colors throughout the image. Use the Image Studio eraser for more complex backgrounds. Model-based background removal and upscaling are not shipped.
- Codec support differs between native playback and the FFmpeg export engine. Media work uses browser memory for input, decoding, working data and output. Large files can exceed the device’s memory or canvas limits. Some processing can only stop between files or pages.
- ZIP extraction exposes files by basename. It does not write into local directories. JWT inspection decodes claims without authenticating them. The HTTP tool respects browser CORS, mixed-content and forbidden-header rules.
- Installability and offline support depend on the browser. Visit a workspace online before using its cached assets offline. Cache eviction may require fetching a tool again.

## Implementation checklist

- [x] Static application, registry, localized navigation and file transfer
- [x] PDF, image, media, document and developer workspaces
- [x] Local processing, export, progress and cancellation where supported
- [x] GitHub Pages workflow and installable application manifest
- [x] Browser smoke tests and independent export checks
- [ ] Broader PDF text support, advanced annotations, PDF comparison and OCR
- [ ] Broader office and image formats, image ML features, and remaining specialist utilities
- [ ] Cross-browser and assistive-technology test matrix

## Design and engineering references

- [fastsign.dev](https://fastsign.dev/) informed the search-first directory. [cert.fish](https://cert.fish/) informed the charcoal surfaces, compact forms and monospace details. The directory uses an original file-intake illustration and typography.
- [Siteinspire](https://www.siteinspire.com/), [Awwwards](https://www.awwwards.com/), [Godly](https://godly.website/), and [DIA](https://www.dia.studio/) were surveyed for typography and index layouts. [NN/g’s usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) and the [interface pattern discussion](https://www.reddit.com/r/ChatGPT/comments/1u7ghhs/i_scanned_3200000_posts_across_47_ai_and_saas/) informed the use of functional copy and a compact list.
- [iLovePDF](https://www.ilovepdf.com/) informed individual PDF entry points, [Photopea](https://www.photopea.com/) informed focused editing surfaces, and [Squoosh](https://squoosh.app/) informed comparison and file-size previews.
- [Vite’s Pages guidance](https://vite.dev/guide/static-deploy.html) informed base paths. [FFmpeg.wasm’s FAQ](https://ffmpegwasm.netlify.app/docs/faq/) and [WebCodecs documentation](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API) informed the single-thread engine and native preview split. [PDF.js](https://github.com/mozilla/pdf.js), [pdf-lib](https://pdf-lib.js.org/), [MuPDF.js](https://mupdfjs.readthedocs.io/en/latest/faq/index.html) and [Tesseract.js](https://github.com/naptha/tesseract.js) were evaluated for rendering, editing and OCR.
- [terminal-shot](https://github.com/david-x3d/terminal-shot) and [qrawisp](https://github.com/david-x3d/qrawisp) were reviewed for code reuse. Both are MIT licensed. The browser implementations use Canvas and bundled QR libraries without importing the command-line programs.

## Licenses

Application source is [MIT](LICENSE). Dependency notices are emitted to `dist/licenses/` during the build. PDF.js and the qpdf engine are Apache-2.0. PDF-lib and the FFmpeg JavaScript wrapper are MIT. The separate FFmpeg core is GPL-2.0-or-later, with [license text](public/licenses/ffmpeg-gpl-2.0.txt) and [corresponding source and build references](public/licenses/ffmpeg-source.txt). Font licenses are included in the generated notices.
