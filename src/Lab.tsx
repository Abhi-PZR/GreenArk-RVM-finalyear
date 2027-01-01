import { useState, useRef, useEffect } from "react";
import {
  Camera,
  Upload,
  ScanLine,
  Download,
  FlaskConical,
  Trash2,
} from "lucide-react";
import {
  useApp,
  read,
  store,
  Material,
  labels,
  download,
  now,
  bridge,
  cameraOnline,
} from "./data";
import { order, Result, predict } from "./vision";
import { Capture, MaterialPicker } from "./ui";
import { testCapture } from "./link";
type RecordItem = Result & { truth: Material; date: string };
export function Lab() {
  const { cfg, machine, user, notify, go } = useApp(),
    [model, choose] = useState("both"),
    [camera, open] = useState(false),
    [url, preview] = useState(""),
    [results, set] = useState<Result[]>([]),
    [running, busy] = useState(false),
    [error, fail] = useState(""),
    key = "reports:" + machine.id + ":" + user.id,
    [records, log] = useState<RecordItem[]>(() => read(key, [])),
    [labelled, mark] = useState(false),
    file = useRef<HTMLInputElement>(null),
    request = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!cfg.lab || !cfg.esp) request.current?.abort();
    return () => request.current?.abort();
  }, [cfg.lab, cfg.esp]);
  useEffect(
    () => () => {
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    },
    [url],
  );
  if (__OFFLINE_DEMO__ && (window as any).greenarkLite)
    return (
      <section className="card stack">
        <FlaskConical />
        <h2>YOLO testing lab</h2>
        <p>
          The small preview includes the dashboard and simulator. Open
          GreenArk-Demo.html from the full demo ZIP to classify photos with both
          models.
        </p>
        <button className="primary" onClick={() => go("admin/simulator")}>
          Try the simulator
        </button>
      </section>
    );
  if (!cfg.lab)
    return (
      <section className="card stack">
        <FlaskConical />
        <h2>Testing mode is off</h2>
        <p>
          Enable YOLO testing mode and your preferred image sources in Machine
          settings.
        </p>
        <button className="primary" onClick={() => go("admin/settings")}>
          Machine settings
        </button>
      </section>
    );
  async function run(path: string) {
    open(false);
    busy(true);
    fail("");
    set([]);
    mark(false);
    try {
      request.current = new AbortController();
      const src =
        path === "esp"
          ? await testCapture(machine.id, request.current.signal, cfg)
          : path;
      preview(src);
      const items: Result[] = [];
      for (const v of model === "both" ? ["11", "26"] : [model])
        items.push(await predict(src, cfg, v));
      set(items);
    } catch (e: any) {
      fail(e.message);
    } finally {
      busy(false);
    }
  }
  function save(rows: RecordItem[]) {
    log(rows);
    store(key, rows);
  }
  return (
    <div className="stack">
      <section className="card stack">
        <div className="line wrap">
          <h2>YOLO testing lab</h2>
          <select
            aria-label="AI model"
            value={model}
            disabled={running}
            onChange={(e) => {
              choose(e.target.value);
              set([]);
            }}
          >
            <option value="both">Compare both models</option>
            <option value="11">YOLO11n</option>
            <option value="26">YOLO26n</option>
          </select>
        </div>
        <p>
          Test one item at a time. Inference runs on your device. Tests never
          move the machine or earn points.
        </p>
        <div className="flex wrap">
          {cfg.upload && (
            <>
              <button
                disabled={running}
                className="primary"
                onClick={() => file.current?.click()}
              >
                <Upload /> Upload image
              </button>
              <input
                ref={file}
                hidden
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) run(URL.createObjectURL(f));
                  e.target.value = "";
                }}
              />
            </>
          )}
          {cfg.camera && (
            <button
              disabled={running}
              className="secondary"
              onClick={() => open(true)}
            >
              <Camera /> Camera
            </button>
          )}
          {cfg.esp && (
            <button
              className="secondary"
              disabled={
                running ||
                __OFFLINE_DEMO__ ||
                (!bridge && !cameraOnline(machine))
              }
              onClick={() => run("esp")}
            >
              <ScanLine /> ESP32 capture{" "}
              {__OFFLINE_DEMO__ || (!bridge && !cameraOnline(machine))
                ? "· offline"
                : ""}
            </button>
          )}
          {url && (
            <button
              className="link"
              disabled={running}
              onClick={() => run(url)}
            >
              Scan again
            </button>
          )}
          {!cfg.upload && !cfg.camera && !cfg.esp && (
            <button className="link" onClick={() => go("admin/settings")}>
              Enable image sources
            </button>
          )}
        </div>
        {camera && cfg.camera && (
          <Capture finish={run} close={() => open(false)} />
        )}
        {url && (
          <div className="photo">
            <img src={url} alt="Selected test item" />
            {running && <i />}
          </div>
        )}
        {running && (
          <div role="status" className="flex">
            <span className="spinner" /> Processing image…
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {!!results.length && (
          <>
            <div className="two">
              {results.map((r) => (
                <div key={r.model} className="stack result">
                  <div className="line">
                    <b>YOLO{r.model}n</b>
                    <small>{r.ms} ms</small>
                  </div>
                  <h3>
                    {labels[r.material]}
                    {r.hold ? " · Hold for rescan" : ""}
                  </h3>
                  {r.scores.map((v, i) => (
                    <div key={i}>
                      <div className="line">
                        {labels[order[i]]}
                        <b>{(v * 100).toFixed(1)}%</b>
                      </div>
                      <progress max="1" value={v} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
            {labelled ? (
              <b className="points">Label saved on this device</b>
            ) : (
              <>
                <b>What is the actual item?</b>
                <MaterialPicker
                  onPick={(truth) => {
                    save([
                      ...results.map((r) => ({ ...r, truth, date: now() })),
                      ...records,
                    ]);
                    mark(true);
                    notify("Test saved");
                  }}
                />
              </>
            )}
          </>
        )}
      </section>
      {records.length > 0 && (
        <section className="card stack">
          <div className="line wrap">
            <h2>Labelled tests</h2>
            <button
              className="link"
              onClick={() =>
                download("GreenArk-tests", [
                  [
                    "date",
                    "model",
                    "truth",
                    "prediction",
                    "held",
                    "metal",
                    "other",
                    "plastic",
                    "ms",
                  ],
                  ...records.map((r) => [
                    r.date,
                    r.model,
                    r.truth,
                    r.material,
                    r.hold,
                    ...r.scores,
                    r.ms,
                  ]),
                ])
              }
            >
              <Download /> CSV
            </button>
          </div>
          {["11", "26"].map((v) => {
            const set = records.filter((r) => r.model === v);
            return set.length ? (
              <div key={v}>
                <b>
                  YOLO{v}n · {set.length} tests ·{" "}
                  {(
                    (100 * set.filter((r) => r.material === r.truth).length) /
                    set.length
                  ).toFixed(1)}
                  % top-1 accuracy
                </b>
                <table>
                  <thead>
                    <tr>
                      <th>Actual ↓ / Predicted →</th>
                      {order.map((m) => (
                        <th key={m}>{m}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {order.map((m) => (
                      <tr key={m}>
                        <td>{labels[m]}</td>
                        {order.map((p) => (
                          <td key={p}>
                            {
                              set.filter(
                                (r) => r.material === p && r.truth === m,
                              ).length
                            }
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null;
          })}
          <button
            className="link"
            onClick={() => {
              if (confirm("Clear local test results?")) save([]);
            }}
          >
            <Trash2 />
            Clear local results
          </button>
        </section>
      )}
    </div>
  );
}
