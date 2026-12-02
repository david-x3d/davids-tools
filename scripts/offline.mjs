import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const assets = [
  ["pdfjs-dist/cmaps", "pdf-cmaps"],
  ["pdfjs-dist/standard_fonts", "pdf-fonts"],
  ["pdfjs-dist/wasm", "pdf-wasm"],
  ["pdfjs-dist/iccs", "pdf-iccs"],
  ["@ffmpeg/core/dist/esm", "ffmpeg"],
];
for (const [source, dest] of assets)
  await cp("node_modules/" + source, "dist/" + dest, { recursive: true });
await mkdir("dist/licenses", { recursive: true });
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
const packages = Object.entries(lock.packages).filter(
  ([path, data]) => path && !data.dev,
);
const notices = [];
for (const [path, data] of packages) {
  const name = path.split("node_modules/").at(-1);
  const files = await readdir(path).catch(() => []);
  const licenses = files.filter((file) =>
    /^(?:licen[cs]e|copying|notice|third_party_licenses)(?:\..+)?$/i.test(file),
  );
  for (const file of licenses) {
    await cp(
      path + "/" + file,
      "dist/licenses/" +
        path.replaceAll("/", "_").replaceAll("@", "") +
        "-" +
        file,
    ).catch((error) => {
      if (error.code !== "EISDIR" && error.code !== "ERR_FS_EISDIR")
        throw error;
    });
  }
  notices.push(
    `${name}@${data.version} · ${data.license || "See package documentation"}`,
  );
}
await writeFile(
  "dist/licenses/dependencies.txt",
  notices.sort().join("\n") + "\n",
);
const index = await readFile("dist/index.html", "utf8");
const files = [
  ...index.matchAll(/(?:src|href)="\/davids-tools\/([^"]+)"/g),
].map(([, name]) => name);
const version = createHash("sha256")
  .update(index)
  .update((await readdir("dist/assets")).sort().join(","))
  .update(await readFile("package-lock.json"))
  .update(await readFile(import.meta.filename))
  .digest("hex")
  .slice(0, 16);
await writeFile(
  "dist/sw.js",
  `
const prefix = 'davids-tools-';
const cacheName = prefix + '${version}';
const base = new URL(self.registration.scope);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(${JSON.stringify(["index.html", ...files, "icon-192.png", "icon-512.png"].map((file) => "./" + file))})));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || url.search || (event.request.destination === '' && !/^\\/(?:assets|pdf-(?:cmaps|fonts|wasm|iccs)|ffmpeg)\\//.test(url.pathname.slice(base.pathname.length - 1)))) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (event.request.mode === 'navigate') {
      try { return await fetch(event.request); }
      catch { return (await cache.match(new URL('index.html',base))) || Response.error(); }
    }
    const cached = await cache.match(event.request);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok && response.type === 'basic') {
      try { await cache.put(event.request,response.clone()); } catch { /* Storage is optional. */ }
    }
    return response;
  })());
});
`,
);
