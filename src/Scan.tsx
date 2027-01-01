import { useState, useEffect, useRef } from "react";
import {
  Camera,
  ScanLine,
  Upload,
  FlaskConical,
  RotateCcw,
} from "lucide-react";
import {
  cameraOnline,
  bridge,
  labels,
  Machine,
  Settings,
  User,
  types,
  online,
} from "./data";
import { Result, order, predict } from "./vision";
import { Capture } from "./ui";
import { testCapture } from "./link";

export type ScanData = {
  image: string;
  result?: Result;
  error?: string;
  source: string;
};
export function Report({
  scan,
  cfg,
  bins,
  assigned,
  manual = false,
  confirmed = false,
  stage,
}: {
  scan: ScanData;
  cfg: Settings;
  bins: number[];
  assigned?: string;
  manual?: boolean;
  confirmed?: boolean;
  stage?: string;
}) {
  const r = scan.result,
    running = !r && !scan.error;
  const id = r ? types.indexOf(r.material) : 0;
  const dest =
    !r || r.hold
      ? "Hold for rescan"
      : !bins.length
        ? "No sensor data"
        : bins[id] < cfg.overflow
          ? ["Plastic bin", "Metal bin", "Other waste bin"][id]
          : bins[3] < cfg.overflow && (!assigned || assigned === r.material)
            ? "Substitute bin"
            : "No suitable bin";
  const showBin = cfg.showBin && (!manual || bins.length > 0);
  const pts =
    r && !r.hold && dest !== "No suitable bin" ? cfg[r.material] || 0 : 0;
  return (
    <section className="scanReport stack enter">
      <div className="line">
        <b>{scan.source}</b>
        <span className="tag">{manual ? "Test only" : "Live capture"}</span>
      </div>
      {cfg.showPhoto && (
        <div className="photo">
          <img src={scan.image} alt={scan.source + " photograph"} />
          {running && cfg.showScan && <i />}
        </div>
      )}
      {scan.error ? (
        <p role="alert" className="error">
          {scan.error}
        </p>
      ) : running ? (
        <div role="status" className="flex">
          <span className="spinner" />
          {stage || "Scanning with YOLO…"}
        </div>
      ) : r && cfg.showReport ? (
        <div className="scanResult stack enter">
          <div className="line">
            <h2>{r.hold ? "Rescan needed" : labels[r.material]}</h2>
            {cfg.showConfidence && (
              <b className="points">
                {(100 * Math.max(...r.scores)).toFixed(1)}%
              </b>
            )}
          </div>
          {r.hold && (
            <p>
              Uncertain classification. Try another photo with the entire item
              in view.
            </p>
          )}
          {cfg.showBars && (
            <div className="confidence">
              {types.map((k) => {
                const p = 100 * r.scores[order.indexOf(k)];
                return (
                  <div key={k} className={k}>
                    <span>{labels[k]}</span>
                    <div>
                      <i style={{ width: p + "%" }} />
                    </div>
                    {cfg.showConfidence && <b>{p.toFixed(1)}%</b>}
                  </div>
                );
              })}
            </div>
          )}
          {(cfg.showModel ||
            cfg.showTime ||
            showBin ||
            (!!pts && !confirmed && (!manual || __OFFLINE_DEMO__))) && (
            <div className="scanDetails">
              {cfg.showModel && (
                <div>
                  <small>Model</small>
                  <b>YOLO{r.model}n</b>
                </div>
              )}
              {cfg.showTime && (
                <div>
                  <small>Inference</small>
                  <b>{r.ms} ms</b>
                </div>
              )}
              {showBin && (
                <div>
                  <small>{manual ? "Suggested bin" : "Expected bin"}</small>
                  <b>{dest}</b>
                </div>
              )}
              {!!pts && !confirmed && (!manual || __OFFLINE_DEMO__) && (
                <div>
                  <small>Potential reward</small>
                  <b>+{pts} points</b>
                </div>
              )}
            </div>
          )}
          {__OFFLINE_DEMO__ &&
            manual &&
            !r.hold &&
            cfg.showBin &&
            dest !== "No suitable bin" && (
              <div className="mockSort" aria-label="Simulated sorting">
                <span /> Simulation complete
              </div>
            )}
        </div>
      ) : (
        <p>Scan complete. The result display is disabled.</p>
      )}
    </section>
  );
}

type Method = "camera" | "upload" | "esp";
// A photo grant never authorizes remote capture. The gateway separately
// authenticates every ESP32 operation against its own role checks.
export function testTarget(machine: Machine, user: User): Machine | undefined {
  const cfg = machine.settings;
  if (!cfg.lab || user.suspended) return;
  if (
    user.role === "admin" ||
    (cfg.testAccess === "staff" && user.role === "staff")
  )
    return cfg.camera || cfg.upload || cfg.esp ? machine : undefined;
  if (
    cfg.testAccess === "photo" &&
    user.photo_test_machines?.includes(machine.id) &&
    (cfg.camera || cfg.upload)
  ) {
    return { ...machine, settings: { ...cfg, esp: false } };
  }
}
export function ManualTest({
  target,
  begin,
  done,
  active,
}: {
  target: Machine;
  begin: () => void;
  done: () => void;
  active: boolean;
}) {
  const cfg = target.settings;
  const [localModel, chooseModel] = useState<string>(),
    [method, setMethod] = useState<Method>(),
    [camera, setCamera] = useState(false),
    [scan, setScan] = useState<ScanData>(),
    [problem, fail] = useState(""),
    [busy, wait] = useState(false);
  const request = useRef<AbortController | null>(null),
    file = useRef<HTMLInputElement>(null),
    version = useRef(0);
  function reset() {
    version.current++;
    request.current?.abort();
    setScan(undefined);
    setCamera(false);
    wait(false);
    fail("");
    setMethod(undefined);
    done();
  }
  useEffect(
    () => () => {
      version.current++;
      request.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (method && !cfg[method]) reset();
  }, [method, cfg.camera, cfg.upload, cfg.esp]);
  useEffect(() => {
    const elem = file.current;
    elem?.addEventListener("cancel", reset);
    return () => elem?.removeEventListener("cancel", reset);
  });
  useEffect(
    () => () => {
      if (scan?.image.startsWith("blob:")) URL.revokeObjectURL(scan.image);
    },
    [scan?.image],
  );
  async function run(k: Method, path?: string) {
    const current = ++version.current;
    setCamera(false);
    setScan(undefined);
    wait(true);
    fail("");
    try {
      request.current = new AbortController();
      const image =
        path || (await testCapture(target.id, request.current.signal, cfg));
      if (version.current !== current) return;
      const data = {
        image,
        source: {
          upload: "Uploaded image",
          camera: "Device camera",
          esp: "ESP32-CAM",
        }[k],
      };
      setScan(data);
      await new Promise((resolve) => setTimeout(resolve, 55));
      if (version.current !== current) return;
      const result = await predict(
        image,
        cfg,
        k === "esp" ? cfg.model : (localModel ?? cfg.model),
      );
      if (version.current === current) setScan({ ...data, result });
    } catch (e: any) {
      if (version.current === current) {
        setScan(undefined);
        fail(e.message);
      }
    } finally {
      if (version.current === current) wait(false);
    }
  }
  function choose(k: Method) {
    if (!cfg[k] || busy) return;
    begin();
    setMethod(k);
    setScan(undefined);
    fail("");
    if (__OFFLINE_DEMO__ && (window as any).greenarkLite) {
      fail("Open GreenArk-Demo.html from the full ZIP for real YOLO scans.");
      return;
    }
    if (k === "upload") file.current?.click();
    if (k === "camera") setCamera(true);
    if (k === "esp") run("esp");
  }
  return (
    <section className="card stack testPanel">
      <div className="line wrap">
        <h3 className="flex">
          <FlaskConical size={19} />
          {__OFFLINE_DEMO__ ? "Manual testing" : "Test a photo"}
        </h3>
        {!__OFFLINE_DEMO__ && (cfg.upload || cfg.camera) && !active ? (
          <select
            className="photoModel"
            aria-label="Photo model"
            value={localModel ?? cfg.model}
            onChange={(e) => chooseModel(e.target.value)}
          >
            <option value="11">YOLO11n</option>
            <option value="26">YOLO26n</option>
          </select>
        ) : (
          !active && <small>Test only</small>
        )}
      </div>
      <p className="hint">
        {__OFFLINE_DEMO__
          ? "Scan one item. Test scans never move motors or earn points."
          : "Photograph one item at a time. YOLO runs on this device. Tests don’t move the machine or earn points."}
      </p>
      {cfg.upload && (
        <input
          type="file"
          ref={file}
          aria-label="Choose test photo"
          hidden
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) run("upload", URL.createObjectURL(f));
            else reset();
            e.target.value = "";
          }}
        />
      )}
      {camera && cfg.camera && (
        <Capture close={reset} finish={(image) => run("camera", image)} />
      )}
      {scan && method && cfg[method] && (
        <Report
          scan={scan}
          cfg={cfg}
          bins={__OFFLINE_DEMO__ || online(target) ? target.bins : []}
          assigned={target.assigned}
          manual
        />
      )}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {busy && !scan && (
        <p role="status">
          {method === "esp" ? "Waiting for the camera…" : "Preparing photo…"}
        </p>
      )}
      {!busy && (
        <div className="testActions">
          {cfg.esp && (
            <button
              className="secondary"
              disabled={__OFFLINE_DEMO__ || (!bridge && !cameraOnline(target))}
              onClick={() => choose("esp")}
            >
              <ScanLine />
              ESP32 capture
            </button>
          )}
          {cfg.camera && (
            <button
              className={__OFFLINE_DEMO__ ? "secondary" : "primary"}
              onClick={() => choose("camera")}
            >
              <Camera />
              Camera
            </button>
          )}
          {cfg.upload && (
            <button className="secondary" onClick={() => choose("upload")}>
              <Upload />
              Upload image
            </button>
          )}
        </div>
      )}
      {cfg.esp && (__OFFLINE_DEMO__ || (!bridge && !cameraOnline(target))) && (
        <small>Waiting for the ESP32 camera to come online.</small>
      )}
      {active && (
        <div className="line wrap">
          {scan && method && !busy && (
            <button className="link" onClick={() => choose(method)}>
              <RotateCcw />
              Scan again
            </button>
          )}
          <button className="primary" onClick={reset}>
            {busy ? "Cancel test" : "Done testing"}
          </button>
        </div>
      )}
    </section>
  );
}
