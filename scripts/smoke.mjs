import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { preview } from "vite";
import { PDFDocument } from "pdf-lib";

const server = process.env.TEST_URL
  ? undefined
  : await preview({ preview: { host: "127.0.0.1", port: 0 } });
const base =
  process.env.TEST_URL ||
  `http://127.0.0.1:${server.httpServer.address().port}/davids-tools/`;
const dir = "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
});
const context = await browser.newContext({
  colorScheme: "dark",
  viewport: { width: 1440, height: 950 },
  locale: "en-US",
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
const external = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("request", (request) => {
  if (request.url().startsWith("http") && !request.url().startsWith(base))
    external.push(request.url());
});
const go = async (route) => {
  await page.goto(base + "#/" + route);
};
const button = (name) => page.getByRole("button", { name, exact: true });
async function save(name, path) {
  const downloaded = page.waitForEvent("download");
  await button("Download " + name).click({ timeout: 60000 });
  await (await downloaded).saveAs(path);
}
const input = (name, mimeType, buffer) =>
  page
    .locator("main input[type=file]")
    .first()
    .setInputFiles({ name, mimeType, buffer });
const fixture = await PDFDocument.create();
fixture
  .addPage([300, 200])
  .drawText("PRIVATE-REDACTION-FIXTURE", { x: 35, y: 110, size: 13 });
fixture
  .addPage([200, 150])
  .drawText("Second page", { x: 25, y: 100, size: 12 });
const pdf = Buffer.from(await fixture.save());
const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect x="8" y="8" width="16" height="16" fill="red"/></svg>',
);
try {
  await go("");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: dir + "/desktop.png" });
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByRole("textbox").fill("json xml");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "JSON, XML, YAML & TOML" }).waitFor();
  await page.getByRole("textbox", { name: "Input text" }).fill('{"a":1}');
  await button("Run").click();
  await page.locator(".result").getByText('"a": 1', { exact: false }).waitFor();
  await page.getByRole("textbox", { name: "Input text" }).fill("{broken");
  await button("Run").click();
  await page.getByRole("alert").waitFor();
  await button("Toggle favorite").click();
  await go("");
  await page.getByRole("button", { name: /Favorites/ }).click();
  await page.getByRole("link", { name: /JSON, XML/ }).waitFor();
  await button("DE").click();
  await page.getByRole("button", { name: /Favoriten/ }).waitFor();
  await button("EN").click();

  await go("time");
  await page.getByLabel("ISO date or Unix timestamp").fill("1700000000");
  await button("Run").click();
  assert.match(
    await page.locator(".result").innerText(),
    /2023-11-14T22:13:20\.000Z/,
  );
  await page.getByLabel("Numeric input unit").selectOption("ms");
  await page.getByLabel("ISO date or Unix timestamp").fill("1700000000000");
  await button("Run").click();
  assert.match(
    await page.locator(".result").innerText(),
    /2023-11-14T22:13:20\.000Z/,
  );
  await button("Use current time").click();
  assert(
    Math.abs(
      JSON.parse(await page.locator(".result").innerText()).milliseconds -
        Date.now(),
    ) < 10000,
  );

  await go("pdf-extract");
  await input("sample.pdf", "application/pdf", pdf);
  await page.getByLabel("Pages · blank for all").fill("2");
  await button("Process files").click();
  await save("sample-pages.pdf", dir + "/extracted.pdf");
  assert.match(
    execFileSync("pdfinfo", [dir + "/extracted.pdf"], { encoding: "utf8" }),
    /Pages:\s+1/,
  );
  assert.match(
    execFileSync("pdftotext", [dir + "/extracted.pdf", "-"], {
      encoding: "utf8",
    }),
    /Second page/,
  );
  await input("empty.pdf", "application/pdf", Buffer.alloc(0));
  await button("Process files").click();
  await page.getByRole("alert").waitFor();

  await go("pdf-password");
  await input("sample.pdf", "application/pdf", pdf);
  await page.getByLabel("New document password").fill("local-test-password");
  await button("Process files").click();
  await save("sample-protected.pdf", dir + "/protected.pdf");
  assert.match(
    execFileSync(
      "pdfinfo",
      ["-upw", "local-test-password", dir + "/protected.pdf"],
      { encoding: "utf8" },
    ),
    /Encrypted:\s+yes/,
  );
  await input(
    "protected.pdf",
    "application/pdf",
    await readFile(dir + "/protected.pdf"),
  );
  await page.getByLabel("Operation").selectOption("decrypt");
  await page.getByLabel("Current document password").fill("invalid-password");
  await button("Process files").click();
  await page.getByRole("alert").waitFor();
  await page
    .getByLabel("Current document password")
    .fill("local-test-password");
  await button("Process files").click();
  await save("protected-unlocked.pdf", dir + "/unlocked.pdf");
  assert.match(
    execFileSync("pdftotext", [dir + "/unlocked.pdf", "-"], {
      encoding: "utf8",
    }),
    /PRIVATE-REDACTION-FIXTURE/,
  );

  await go("pdf-studio");
  await input("sample.pdf", "application/pdf", pdf);
  await page.locator(".pdf-surface canvas").waitFor();
  const box = await page.locator(".pdf-surface").boundingBox();
  await page.getByLabel("Annotation tool").selectOption("redact");
  await page.mouse.move(box.x + box.width * 0.08, box.y + box.height * 0.34);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.88, box.y + box.height * 0.51, {
    steps: 6,
  });
  await page.mouse.up();
  await button("Export PDF").click();
  await save("sample-redacted.pdf", dir + "/redacted.pdf");
  assert.match(
    execFileSync("pdfinfo", [dir + "/redacted.pdf"], { encoding: "utf8" }),
    /Pages:\s+2/,
  );
  assert.equal(
    execFileSync("pdftotext", [dir + "/redacted.pdf", "-"], {
      encoding: "utf8",
    }).trim(),
    "",
  );
  assert(
    !Buffer.from(await readFile(dir + "/redacted.pdf")).includes(
      "PRIVATE-REDACTION-FIXTURE",
    ),
  );

  await go("image-convert");
  await input("transparent.svg", "image/svg+xml", svg);
  await page.getByLabel("Format").selectOption("png");
  await page.getByAltText("Encoded image").waitFor();
  await button("Process files").click();
  await save("transparent.png", dir + "/transparent.png");
  const png = await readFile(dir + "/transparent.png");
  const colors = await page.evaluate(
    async (data) => {
      const blob = new Blob([Uint8Array.from(data)], { type: "image/png" });
      const img = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      return [
        [...ctx.getImageData(0, 0, 1, 1).data],
        [...ctx.getImageData(12, 12, 1, 1).data],
      ];
    },
    [...png],
  );
  assert.deepEqual(colors, [
    [0, 0, 0, 0],
    [255, 0, 0, 255],
  ]);
  await button("Send to another tool").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Images to PDF" })
    .click();
  await button("Process files").click();
  await save("images.pdf", dir + "/images.pdf");
  assert.match(
    execFileSync("pdfinfo", [dir + "/images.pdf"], { encoding: "utf8" }),
    /Pages:\s+1/,
  );

  await go("qr");
  await page.getByLabel("Text or URL").fill("https://example.com/");
  await button("Generate").click();
  await save("qr.png", dir + "/qr.png");
  await page.getByLabel("Mode").selectOption("scan");
  await input("qr.png", "image/png", await readFile(dir + "/qr.png"));
  await button("Scan image").click();
  await page.locator(".result").getByText("https://example.com/").waitFor();

  await go("media-studio");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    dir + "/sample.wav",
  ]);
  await input("sample.wav", "audio/wav", await readFile(dir + "/sample.wav"));
  await button("Inspect metadata").click();
  await page
    .locator(".result")
    .getByText(/pcm_s16le/)
    .waitFor({ timeout: 60000 });
  await page.getByLabel("End (s)", { exact: true }).fill("0.5");
  await button("Export media").click();
  await save("sample.mp3", dir + "/sample.mp3");
  const duration = +execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "csv=p=0",
      dir + "/sample.mp3",
    ],
    { encoding: "utf8" },
  );
  assert(duration >= 0.49 && duration < 0.6);
  await page
    .locator("audio")
    .last()
    .evaluate((audio) => audio.play());
  await page.waitForFunction(
    () => [...document.querySelectorAll("audio")].at(-1).currentTime > 0.08,
  );

  await go("media-studio");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=red:s=64x48:r=12:d=1",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    dir + "/sample-video.mp4",
  ]);
  await input(
    "sample-video.mp4",
    "video/mp4",
    await readFile(dir + "/sample-video.mp4"),
  );
  await page.getByLabel("Width (px)").fill("32");
  await button("Export media").click();
  await save("sample-video.mp4", dir + "/exported-video.mp4");
  assert.equal(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width",
        "-of",
        "csv=p=0",
        dir + "/exported-video.mp4",
      ],
      { encoding: "utf8" },
    ).trim(),
    "32",
  );
  await page
    .locator("video")
    .last()
    .evaluate((video) => video.play());
  await page.waitForFunction(
    () => [...document.querySelectorAll("video")].at(-1).currentTime > 0.08,
  );

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "en-US",
    colorScheme: "dark",
  });
  await mobile.goto(base);
  await mobile.evaluate(() => document.fonts.ready);
  await mobile.screenshot({ path: dir + "/mobile.png" });
  assert(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth === innerWidth,
    ),
  );
  await mobile.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("Browser smoke tests passed.");
} finally {
  await browser.close();
  await server?.close();
}
