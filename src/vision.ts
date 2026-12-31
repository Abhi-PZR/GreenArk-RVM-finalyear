import { Material, Settings } from "./data";
declare const ort: any;
const assets = (window as any).assets;
const objectUrl = async (src: string, type: string) => {
  const data = atob(src),
    v = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) v[i] = data.charCodeAt(i);
  const stream = new Blob([v])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return URL.createObjectURL(
    await new Response(stream, { headers: { "Content-Type": type } }).blob(),
  );
};

const sessions = new Map<string, Promise<any>>();
let loaded: Promise<void> | undefined;
async function loadRuntime() {
  const sc = document.createElement("script");
  sc.src = assets
    ? await objectUrl(assets["/ort/ort.wasm.min.js"], "text/javascript")
    : "/ort/ort.wasm.min.js";
  await new Promise<void>((resolve, reject) => {
    sc.onload = () => resolve();
    sc.onerror = () =>
      reject(Error("Unable to load the AI runtime. Check your connection."));
    document.head.append(sc);
  });
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.wasmPaths = assets
    ? Object.fromEntries(
        await Promise.all(
          ["ort-wasm-simd.wasm", "ort-wasm.wasm"].map(async (f) => [
            f,
            await objectUrl(assets["/ort/" + f], "application/wasm"),
          ]),
        ),
      )
    : "/ort/";
}
export async function ready(model: string) {
  await (loaded ??= loadRuntime().catch((e) => {
    loaded = undefined;
    throw e;
  }));
  if (!sessions.has(model)) {
    const path = "/models/" + model + ".onnx";
    const src = assets
      ? objectUrl(assets[path], "application/octet-stream")
      : Promise.resolve(path);
    sessions.set(
      model,
      src
        .then((url) =>
          ort.InferenceSession.create(url, { executionProviders: ["wasm"] }),
        )
        .catch((e) => {
          sessions.delete(model);
          throw e;
        }),
    );
  }
  return sessions.get(model);
}
export const order: Material[] = ["metal", "other", "plastic"];
export type Result = {
  material: Material;
  scores: number[];
  hold: boolean;
  ms: number;
  model: string;
};
export async function predict(
  url: string,
  cfg: Settings,
  model = cfg.model,
): Promise<Result> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 320;
  const c = canvas.getContext("2d")!,
    scale = 320 / Math.max(img.width, img.height),
    w = Math.round(img.width * scale),
    h = Math.round(img.height * scale),
    x = Math.round((320 - w) / 2),
    y = Math.round((320 - h) / 2);
  c.fillStyle = "#727272";
  c.fillRect(0, 0, 320, 320);
  c.imageSmoothingQuality = "high";
  c.drawImage(img, x, y, w, h);
  const pixels = c.getImageData(0, 0, 320, 320).data,
    n = 320 * 320,
    v = new Float32Array(3 * n);
  let sum = 0,
    sq = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) v[i + n * j] = pixels[4 * i + j] / 255;
    if (
      i % 320 >= x &&
      i % 320 < x + w &&
      Math.floor(i / 320) >= y &&
      Math.floor(i / 320) < y + h
    ) {
      const b =
        pixels[4 * i] * 0.299 +
        pixels[4 * i + 1] * 0.587 +
        pixels[4 * i + 2] * 0.114;
      sum += b;
      sq += b * b;
    }
  }
  if (!w || !h || sq / (w * h) - (sum / (w * h)) ** 2 < 25)
    throw Error("Low contrast. Try a clearer image.");
  const s = await ready(model),
    start = performance.now();
  const scores = Array.from<number>(
    (
      await s.run({
        [s.inputNames[0]]: new ort.Tensor("float32", v, [1, 3, 320, 320]),
      })
    )[s.outputNames[0]].data,
  );
  if (scores.length !== 3 || !scores.every(Number.isFinite))
    throw Error("Unexpected model output");
  const [a, b] = [...scores].sort((a, b) => b - a);
  return {
    material: order[scores.indexOf(a)],
    scores,
    model,
    hold: a < cfg.confidence / 100 || a - b < cfg.margin / 100,
    ms: Math.round(performance.now() - start),
  };
}
