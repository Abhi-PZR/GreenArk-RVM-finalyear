// Produce a file://-compatible, single-file demonstration of the website and both local classifiers.
import { gzipSync } from "node:zlib";
import { build } from "vite";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const { output } = await build({
  configFile: false,
  publicDir: false,
  define: {
    "import.meta.env.VITE_OFFLINE_DEMO": "true",
    "import.meta.env.VITE_BRIDGE_URL": "undefined",
  },
  build: {
    write: false,
    assetsInlineLimit: 200000,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const code = output.find((x) => x.type === "chunk").code;
const css = output.find((x) => x.fileName.endsWith("css")).source;
const url = (file, type) =>
  "data:" + type + ";base64," + readFileSync(file).toString("base64");
const leaf = url("public/leaf.svg", "image/svg+xml");
const files = Object.fromEntries(
  [
    "models/11.onnx",
    "models/26.onnx",
    "ort/ort-wasm-simd.wasm",
    "ort/ort-wasm.wasm",
    "ort/ort.wasm.min.js",
  ].map((f) => [
    "/" + f,
    gzipSync(readFileSync("public/" + f), { level: 6 }).toString("base64"),
  ]),
);
function render(lite) {
  const init = lite
    ? "window.greenarkLite=true;"
    : "window.assets=" + JSON.stringify(files) + ";";
  const html = readFileSync("index.html", "utf8")
    .replace(/<link rel="manifest"[^>]+>/, "")
    .replace(
      '<script type="module" src="/src/main.tsx"></script>',
      () =>
        "<style>" +
        css +
        "</style><script>" +
        init +
        '</script><script type="module">' +
        code.replace(/<\/script/gi, "<\\/script") +
        "</script>",
    )
    .replaceAll("/leaf.svg", leaf);
  const size = Buffer.byteLength(html);
  if (size >= (lite ? 10 : 40) * 1024 * 1024)
    throw Error("Exceeded file limit");
  writeFileSync(
    "dist-demo/GreenArk-" + (lite ? "Preview" : "Demo") + ".html",
    html,
  );
}
mkdirSync("dist-demo", { recursive: true });
render(true);
render(false);
