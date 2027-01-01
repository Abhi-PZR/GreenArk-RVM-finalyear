import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  CheckCircle,
  ChevronLeft,
  Gift,
  LockOpen,
  ScanLine,
  Upload,
} from "lucide-react";
import { Countdown } from "./Countdown";
import { db, labels, Machine, Material, uid, useApp } from "./data";
import { Report, ScanData, testTarget } from "./Scan";
import { Capture } from "./ui";
import { predict, ready } from "./vision";
import { testCapture } from "./link";
import { software, testEvent } from "./testEvents";

type Step =
  | "joining"
  | "waiting"
  | "ready"
  | "opening"
  | "scan"
  | "detect"
  | "capture"
  | "classify"
  | "review"
  | "decision"
  | "summary"
  | "claimed"
  | "retry"
  | "error";
type Method = "camera" | "upload" | "esp";
type Item = { material: Material; points: number };
type Clock = { phase: Step; seconds: number; end: number; label: string };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function within<T>(promise: Promise<T>, seconds: number) {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(Error("Scan timed out. Please try another photo.")),
          1000 * seconds,
        );
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function SoftwareSession({ initial: m }: { initial: Machine }) {
  const { s, user, go, notify } = useApp();
  const current = s.machines.find((a) => a.id === m.id);
  const target = current && testTarget(current, user);
  const cfg = m.settings,
    controls = target?.settings;
  const [phase, setPhase] = useState<Step>("joining"),
    [ahead, position] = useState(0),
    [clock, setClock] = useState<Clock>(),
    [items, record] = useState<Item[]>([]),
    [photo, display] = useState<ScanData>(),
    [camera, showCamera] = useState(false),
    [problem, report] = useState(""),
    [model, setModel] = useState<string>(cfg.model);
  const state = useRef<Step>("joining"),
    sid = useRef(uid()),
    done = useRef(false),
    released = useRef(false),
    seen = useRef(false),
    ticket = useRef(false),
    generation = useRef(0),
    attempts = useRef(0),
    input = useRef<HTMLInputElement>(null),
    abort = useRef<AbortController | undefined>(undefined),
    method = useRef<Method | undefined>(undefined);
  const total = items.reduce((sum, item) => sum + item.points, 0);
  const limit = Math.min(cfg.maximum, 5);
  const emit = (
    action: string,
    data?: { count?: number; points?: number; confidence?: number },
  ) => testEvent(m, action, data);
  const turn = async (op: string) => {
    const { data, error } = await db
      .rpc("software_turn", { mid: m.id, sid: sid.current, op })
      .abortSignal(AbortSignal.timeout(8000));
    if (error || !data) throw Error("Turn unavailable");
    return data;
  };
  function move(next: Step, seconds = 0, label = "") {
    if (done.current) return;
    state.current = next;
    setPhase(next);
    setClock(
      seconds
        ? { phase: next, seconds, end: Date.now() + seconds * 1000, label }
        : undefined,
    );
  }
  function release() {
    if (released.current) return;
    released.current = true;
    generation.current++;
    abort.current?.abort();
    if (ticket.current) void turn("release").catch(() => {});
    if (seen.current) emit("MACHINE_IDLE");
  }
  function leave(event = "CANCEL_SESSION", notice = "") {
    if (done.current) return;
    done.current = true;
    if (event && (!released.current || event === "RETURN_HOME"))
      emit(event, { count: items.length });
    release();
    if (notice) notify(notice);
    go("home");
  }
  function fail() {
    if (done.current || released.current) return;
    release();
    report("Could not keep your place. Check your connection and start again.");
    move("error");
  }
  useEffect(() => {
    let poll: number;
    const join = async (first: boolean) => {
      try {
        const res = await turn(first ? "join" : "sync");
        if (done.current || released.current) {
          if (first && ["ready", "waiting"].includes(res.phase))
            void turn("release").catch(() => {});
          return;
        }
        if (res.phase === "busy") {
          report(
            "You already have a turn on this machine. Finish it or wait for it to expire.",
          );
          move("error");
          return;
        }
        if (res.phase === "ended") {
          fail();
          return;
        }
        ticket.current = true;
        if (first) emit("SESSION_START");
        if (res.phase === "waiting") {
          position(res.ahead);
          move("waiting");
          poll = window.setTimeout(() => join(false), 1000);
        } else if (res.phase === "ready") {
          seen.current = true;
          move("ready", res.seconds, "Open the lid within");
        }
      } catch {
        fail();
      }
    };
    void join(true);
    void ready(cfg.model).catch(() => {});
    return () => {
      if (!released.current && !done.current && ticket.current)
        emit("CANCEL_SESSION");
      done.current = true;
      clearTimeout(poll);
      release();
    };
  }, []);
  useEffect(() => {
    if (!current || !software(current) || current.settings.maintenance) {
      leave("CANCEL_SESSION", "Machine settings changed. Please start again.");
    } else if (
      method.current &&
      !controls?.[method.current] &&
      ["detect", "capture", "classify", "scan", "retry"].includes(state.current)
    ) {
      leave("CANCEL_SESSION", "Photo access has changed.");
    }
  }, [current, controls?.esp, controls?.camera, controls?.upload]);
  useEffect(() => {
    const handle = window.setInterval(async () => {
      if (
        released.current ||
        done.current ||
        ![
          "scan",
          "capture",
          "detect",
          "classify",
          "retry",
          "review",
          "decision",
          "summary",
        ].includes(state.current)
      )
        return;
      try {
        const r = await turn("sync");
        if (r.phase !== "scanning") fail();
      } catch {
        fail();
      }
    }, 8000);
    return () => clearInterval(handle);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [phase]);
  useEffect(
    () => () => {
      if (photo?.image.startsWith("blob:")) URL.revokeObjectURL(photo.image);
    },
    [photo?.image],
  );
  function expired() {
    return !!clock && clock.phase === state.current && clock.end <= Date.now();
  }
  function end() {
    if (!items.length) {
      leave();
      return;
    }
    emit("END_SESSION", { points: total, count: items.length });
    display(undefined);
    move(
      "summary",
      total ? cfg.claimWait : cfg.thankYou,
      total ? "Claim within" : "Returning home in",
    );
  }
  function expire(step: Step) {
    if (done.current || step !== state.current) return;
    if (step === "claimed" || (step === "summary" && !total)) leave("");
    else if (step === "review") {
      if (items.length >= limit) end();
      else move("decision", cfg.decision, "Choose within");
    } else if (step === "decision") end();
    else if (step === "retry") scan();
    else leave("SESSION_TIMEOUT", "Test session expired.");
  }
  useEffect(() => {
    if (!clock) return;
    const timeout = window.setTimeout(
      () => expire(clock.phase),
      Math.max(0, clock.end - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [clock]);
  function scan() {
    abort.current?.abort();
    method.current = undefined;
    display(undefined);
    move("scan", cfg.idle, "Time to add a photo");
  }
  async function open() {
    const first = phase === "ready";
    if (
      phase !== state.current ||
      (!first && phase !== "decision") ||
      items.length >= limit
    )
      return;
    if (expired()) {
      expire(phase);
      return;
    }
    move("opening");
    try {
      if (first && (await turn("open")).phase !== "scanning") {
        leave("SESSION_TIMEOUT", "Your turn has expired.");
        return;
      }
      if (done.current || released.current) return;
      if (!first) emit("CONTINUE_DEPOSIT");
      emit("OPEN_LID", { count: items.length });
      attempts.current = 0;
      report("");
      scan();
    } catch {
      fail();
    }
  }
  async function analyze(source: Method, image?: string) {
    if (state.current !== "scan" || !controls?.[source] || expired()) {
      if (image?.startsWith("blob:")) URL.revokeObjectURL(image);
      return;
    }
    const run = ++generation.current;
    const valid = () =>
      run === generation.current && !done.current && !released.current;
    method.current = source;
    showCamera(false);
    report("");
    attempts.current++;
    const name =
      source === "camera"
        ? "Device camera"
        : source === "upload"
          ? "Uploaded image"
          : "ESP32-CAM";
    try {
      if (image) display({ image, source: name });
      if (source !== "esp") {
        emit("OBJECT_DETECTED");
        move("detect");
        await sleep(cfg.delay * 1000);
        if (!valid()) return;
        emit("CLOSE_LID");
        move("capture");
        await sleep((cfg.settle + cfg.capture) * 1000);
        if (!valid()) return;
      } else move("capture");
      emit("CAPTURE_IMAGE");
      if (!image) {
        abort.current = new AbortController();
        image = await testCapture(m.id, abort.current.signal, cfg);
        if (!valid()) return;
        display({ image, source: name });
      }
      move("classify");
      if (cfg.debug) console.info("[YOLO] SCANNING", m.id, model);
      await sleep(50);
      if (!valid()) return;
      const [result] = await Promise.all([
        within(predict(image, cfg, model), cfg.inference),
        sleep(1000 * cfg.scanTime),
      ]);
      if (!valid()) return;
      const confidence = Number((100 * Math.max(...result.scores)).toFixed(2));
      if (cfg.debug)
        console.info(
          "[YOLO] RESULT",
          m.id,
          result.material,
          confidence,
          result.ms,
        );
      display({ image, source: name, result });
      if (result.hold) {
        emit("RESCAN_REQUIRED", { confidence });
        retry("Confidence is too low. Try a clearer photo.");
        return;
      }
      const material = result.material;
      const points = material === "other" ? 0 : cfg[material];
      emit(material.toUpperCase() + "_DETECTED", { confidence });
      record((prev) => [...prev, { material, points }]);
      emit("DEPOSIT_COMPLETE", { points, count: items.length + 1 });
      move("review", cfg.resultTime, "Result");
    } catch (e) {
      if (!valid()) return;
      emit("SCAN_FAILED");
      display(undefined);
      retry(e instanceof Error ? e.message : "Unable to scan this photo.");
    }
  }
  function retry(message: string) {
    if (attempts.current >= cfg.attempts) {
      report(message + " No more attempts for this item.");
      if (items.length) end();
      else {
        emit("END_SESSION", { count: 0 });
        release();
        move("error");
      }
    } else {
      report(message);
      move("retry", cfg.retry, "Try again in");
    }
  }
  function claim() {
    if (!total || state.current !== "summary" || released.current) return;
    if (expired()) {
      expire("summary");
      return;
    }
    emit("CLAIM_REWARD", { points: total, count: items.length });
    release();
    move("claimed", cfg.returnHome, "Returning home in");
  }
  const summary = phase === "summary" || phase === "claimed";
  const scanning = [
    "detect",
    "capture",
    "classify",
    "review",
    "retry",
  ].includes(phase);
  const title: Record<Step, string> = {
    joining: "Joining the queue…",
    waiting: "Waiting for your turn",
    ready: "Ready for your item?",
    opening: "Starting scan…",
    scan: "Scan your item",
    detect: "Item detected",
    capture: "Preparing capture…",
    classify: "Identifying item…",
    review: "Scan complete",
    decision: "Deposit another item?",
    summary: "Session complete",
    claimed: "Test reward claimed",
    retry: "Try another photo",
    error: "Session stopped",
  };
  return (
    <div className="stack narrow session testFlow">
      <button
        className="link"
        onClick={() => leave(summary ? "RETURN_HOME" : "CANCEL_SESSION")}
      >
        <ChevronLeft />
        Back to home
      </button>
      <section className="card stack">
        <div className="line wrap">
          <b>{m.name}</b>
          <span className="tag">Software test</span>
        </div>
        <div
          className="testProgress"
          aria-label={items.length + " completed deposits"}
        >
          {Array.from({ length: limit }, (_, i) => (
            <i key={i} className={i < items.length ? "counted" : ""} />
          ))}
        </div>
        <div className="line">
          <small>
            {limit - items.length} of {limit} deposits left
          </small>
          <b className="points">{total} test points</b>
        </div>
        <div key={phase} className="stack enter flowStep">
          {summary && (
            <span className="testBadge">
              {phase === "claimed" ? <CheckCircle /> : <Gift />}
            </span>
          )}
          <h2>{title[phase]}</h2>
          {phase === "waiting" && (
            <p>{ahead} ahead of you. Your timer starts when it's your turn.</p>
          )}
          {["joining", "opening", "waiting"].includes(phase) && (
            <span className="spinner" />
          )}
          {phase === "ready" && clock && (
            <>
              <p>Open the lid to start scanning one item.</p>
              <Countdown {...clock} action={open} />
              <small>Test only · No motors will move.</small>
            </>
          )}
          {phase === "scan" && (
            <>
              <p>
                Use one clear photo of a bottle, can or other item. Keep the
                whole item in view.
              </p>
              {controls ? (
                <div className="stack scanChoices">
                  {(controls.camera || controls.upload) && (
                    <label>
                      Photo model
                      <select
                        aria-label="Photo model"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                      >
                        <option value="11">YOLO11n</option>
                        <option value="26">YOLO26n</option>
                      </select>
                    </label>
                  )}
                  {controls.camera && (
                    <button
                      className="primary"
                      onClick={() => {
                        method.current = "camera";
                        emit("CAMERA_SELECTED");
                        showCamera(true);
                      }}
                    >
                      <Camera />
                      Camera
                    </button>
                  )}
                  {controls.upload && (
                    <>
                      <input
                        ref={input}
                        type="file"
                        hidden
                        accept="image/jpeg,image/png,image/webp"
                        aria-label="Choose test photo"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void analyze("upload", URL.createObjectURL(f));
                          e.target.value = "";
                        }}
                      />
                      <button
                        className={controls.camera ? "secondary" : "primary"}
                        onClick={() => {
                          method.current = "upload";
                          emit("UPLOAD_SELECTED");
                          input.current?.click();
                        }}
                      >
                        <Upload />
                        Upload image
                      </button>
                    </>
                  )}
                  {controls.esp && (
                    <button
                      className="secondary"
                      disabled={
                        !current?.camera_seen ||
                        Date.now() - Date.parse(current.camera_seen) > 45000
                      }
                      onClick={() => {
                        emit("ESP_CAPTURE_REQUESTED");
                        void analyze("esp");
                      }}
                    >
                      <ScanLine />
                      ESP32 capture
                    </button>
                  )}
                  <small>Phone and upload photos stay on this device.</small>
                </div>
              ) : (
                <p role="status">
                  Photo scanning is limited to authorized testers. Ask your
                  administrator for access.
                </p>
              )}
            </>
          )}
          {scanning && photo && (
            <Report
              scan={photo}
              cfg={{
                ...current?.settings,
                showScan: current?.settings.showScan && phase === "classify",
              }}
              bins={[]}
              manual
              stage={
                phase === "detect"
                  ? "Item detected. Waiting to close the lid…"
                  : phase === "capture"
                    ? "Waiting for the camera…"
                    : undefined
              }
            />
          )}
          {phase === "capture" && !photo && <span className="spinner" />}
          {phase === "decision" && (
            <>
              <span className="testBadge">
                <CheckCircle />
              </span>
              <b>
                {labels[items.at(-1)!.material]} · +{items.at(-1)!.points} test
                points
              </b>
              <button className="primary" onClick={open}>
                Continue deposit <ArrowRight />
              </button>
              <button className="secondary" onClick={end}>
                End session
              </button>
            </>
          )}
          {summary && (
            <>
              <strong className="testTotal">{total} test points</strong>
              <p>
                {items.length} {items.length === 1 ? "item" : "items"} scanned.
                Test points stay separate from your balance and leaderboard.
              </p>
              {phase === "summary" && total > 0 && (
                <button className="primary" onClick={claim}>
                  <Gift />
                  Claim reward
                </button>
              )}
            </>
          )}
          {problem && (
            <p role="alert" className="error">
              {problem}
            </p>
          )}
          {clock && phase !== "ready" && <Countdown {...clock} />}
          {!summary && phase !== "error" && (
            <button className="link" onClick={() => leave()}>
              {phase === "waiting" ? "Leave queue" : "Cancel session"}
            </button>
          )}
          {(summary || phase === "error") && (
            <button
              className="secondary"
              onClick={() =>
                leave(
                  phase === "summary" && total ? "SKIP_REWARD" : "RETURN_HOME",
                )
              }
            >
              Return home
            </button>
          )}
        </div>
      </section>
      {camera && phase === "scan" && controls?.camera && (
        <Capture
          close={() => showCamera(false)}
          finish={(image) => void analyze("camera", image)}
        />
      )}
    </div>
  );
}
