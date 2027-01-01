import { SoftwareSession } from "./SoftwareSession";
import { software, testEvent } from "./testEvents";
import { recordSimulation } from "./MonitorPanel";
import { useState, useEffect, useRef } from "react";
import {
  ScanLine,
  ArrowRight,
  LockOpen,
  Gift,
  CheckCircle,
  AlertTriangle,
  Clock,
  WifiOff,
  ChevronLeft,
  Monitor,
} from "lucide-react";
import {
  useApp,
  labels,
  Material,
  types,
  Deposit,
  now,
  uid,
  online,
  Machine,
  directMode,
  cameraOnline,
  Settings,
} from "./data";
import { Item } from "./Art";
import { Capture, MaterialPicker } from "./ui";
import { connect, Link } from "./link";
import { ManualTest, Report, ScanData, testTarget } from "./Scan";
import { Countdown } from "./Countdown";
import { ready, predict } from "./vision";
type Phase =
  | "connect"
  | "loading"
  | "waiting"
  | "ready"
  | "open"
  | "detected"
  | "close"
  | "capture"
  | "classify"
  | "position"
  | "tip"
  | "success"
  | "summary"
  | "claimed"
  | "fault"
  | "pending";
const titles: Record<Phase, string> = {
  connect: "Connect to machine",
  loading: "Preparing your session…",
  waiting: "Waiting for your turn",
  ready: "Ready for your item",
  open: "Insert one item",
  detected: "Object detected",
  close: "Closing lid safely…",
  capture: "Capturing image…",
  classify: "Identifying item…",
  position: "Positioning bin…",
  tip: "Sorting item…",
  success: "Deposit successful",
  summary: "Session complete",
  claimed: "Reward collected",
  fault: "Session paused",
  pending: "Waiting for confirmation…",
};
const fmt = (t: number) =>
  [Math.floor(t / 60), t % 60].map((n) => String(n).padStart(2, "0")).join(":");
function feedback(c: Settings) {
  if (c.haptics) navigator.vibrate?.(60);
  if (c.sound) {
    try {
      const a = new AudioContext(),
        g = a.createGain(),
        o = a.createOscillator();
      o.frequency.value = 880;
      g.gain.value = c.volume / 800;
      g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.26);
      o.connect(g).connect(a.destination);
      o.start();
      o.stop(a.currentTime + 0.28);
      o.onended = () => a.close();
    } catch {}
  }
}
function Visual({
  phase,
  material,
  showItem,
}: {
  phase: Phase;
  material: Material;
  showItem: boolean;
}) {
  return (
    <div className={"visual " + phase}>
      <div className="device">
        <div className="lid" />
        <div className="slot">
          {[
            "detected",
            "capture",
            "close",
            "classify",
            "position",
            "tip",
          ].includes(phase) &&
            showItem && <Item kind={material} size={44} />}
        </div>
        <img src="/leaf.svg" alt="" />
        <div className="bins">
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
    </div>
  );
}
export function MachinePage({
  sandbox: requestedSandbox = false,
}: {
  sandbox?: boolean;
}) {
  const sandbox = __OFFLINE_DEMO__ && requestedSandbox;
  const { s, user, machine, select, go, set, refresh, notify } = useApp(),
    sim = __OFFLINE_DEMO__;
  const [m, pick] = useState<Machine>(machine),
    [testMachine, setTestMachine] = useState<Machine>(),
    [input, type] = useState(
      new URLSearchParams(location.search).get("machine") || machine.id,
    ),
    [phase, move] = useState<Phase>("connect"),
    [material, kind] = useState<Material>("plastic"),
    [qr, scan] = useState(false),
    [message, say] = useState(""),
    [items, add] = useState<Deposit[]>([]),
    [elapsed, tick] = useState(0),
    [countdown, timer] = useState<{
      end: number;
      seconds: number;
      label: string;
    }>(),
    [queued, wasQueued] = useState(false),
    [scanData, photo] = useState<ScanData>(),
    [testing, testingMode] = useState(false),
    [waiters, count] = useState(0),
    [sid, start] = useState(""),
    [testBins, fill] = useState(m.bins),
    [assigned, assign] = useState(m.assigned);
  const [rewardEnabled, permit] = useState(false);
  const socket = useRef<Link | null>(null),
    alive = useRef(true),
    stage = useRef(phase),
    close = () => {
      if (socket.current) {
        socket.current.onclose = null;
        socket.current.close();
        socket.current = null;
      }
    };
  stage.current = phase;
  useEffect(() => {
    if (["summary", "claimed", "ready"].includes(phase) && !sandbox)
      window.scrollTo(0, 0);
    if (__OFFLINE_DEMO__ && phase !== "connect")
      recordSimulation(
        m,
        phase,
        ["classify", "success"].includes(phase) ? material : undefined,
      );
  }, [phase]);
  const selectedMachine = s.machines.find(
    (v) =>
      v.id === input.trim().toLowerCase() ||
      v.name.toLowerCase() === input.trim().toLowerCase(),
  );
  const target =
    phase === "connect"
      ? selectedMachine
      : s.machines.find((v) => v.id === m.id);
  const display = target?.settings || m.settings;
  const permitted = target && testTarget(target, user);
  const testsAllowed =
    sim && !!permitted && ["connect", "ready"].includes(phase);
  const softwareMode = software(selectedMachine);
  const unavailable =
    directMode &&
    !softwareMode &&
    (!selectedMachine ||
      !online(selectedMachine) ||
      !selectedMachine.control_enabled ||
      !cameraOnline(selectedMachine) ||
      selectedMachine.applied !== selectedMachine.revision);
  const testsFirst = directMode;
  const heartbeat =
    !!selectedMachine?.last_seen &&
    Date.now() - Date.parse(selectedMachine.last_seen) <
      (selectedMachine.settings.heartbeat || 10) * 3000;
  const deviceStatus = (recent: boolean, mqtt?: boolean) =>
    !recent
      ? "No heartbeat"
      : mqtt === true
        ? "MQTT connected"
        : mqtt === false
          ? "MQTT disconnected"
          : "Heartbeat received";
  const deadline = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!testsAllowed) testingMode(false);
  }, [testsAllowed]);
  const cfg = m.settings,
    total = items.reduce((a, d) => a + d.points, 0),
    end = phase === "summary" || phase === "claimed";
  useEffect(() => {
    return () => {
      alive.current = false;
      close();
    };
  }, []);
  useEffect(() => {
    if (!sid || end) return;
    if (testing) return;
    const timer = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [sid, end, testing]);
  const send = (cmd: string, data: any = {}) => {
    if (socket.current?.readyState === 1) {
      socket.current.send(JSON.stringify({ cmd, ...data }));
      move("pending");
    } else {
      move("fault");
      say("Disconnected. Check the machine before starting again.");
    }
  };
  async function join() {
    const target = s.machines.find(
      (v) =>
        v.id === input.trim().toLowerCase() ||
        v.name.toLowerCase() === input.trim().toLowerCase(),
    );
    if (!target) {
      say("Machine not found. Check the name printed on its label.");
      return;
    }
    if (software(target) && !target.settings.maintenance) {
      select(target.id);
      setTestMachine(target);
      return;
    }
    if (target.settings.maintenance || !target.settings.automatic) {
      say("Unavailable while maintenance is active or detection is disabled.");
      return;
    }
    if (!sim && (!online(target) || target.applied !== target.revision)) {
      say("Waiting for a fresh device heartbeat and settings confirmation.");
      return;
    }
    if (!sandbox) select(target.id);
    pick(target);
    fill(target.bins);
    assign(target.assigned);
    say("");
    start(uid());
    wasQueued(waiters > 0);
    photo(undefined);
    permit(false);
    tick(0);
    add([]);
    if (sim) {
      move(waiters ? "waiting" : "ready");
      return;
    }
    move("loading");
    try {
      await ready(target.settings.model);
      if (!alive.current) return;
      const sock = await connect(
        target.id,
        "join",
        async (ev) => {
          if (!alive.current || socket.current !== sock) return;
          if (display.debug && user.role === "admin")
            console.debug(
              "GreenArk",
              ev.phase || "event",
              ev.image ? "photo received" : "",
            );
          if (ev.exit) {
            if (ev.notice) notify(ev.notice);
            exit();
            return;
          }
          if (ev.error) {
            stage.current = "fault";
            say(ev.error);
            move("fault");
            return;
          }
          if (ev.phase === "summary") permit(ev.rewardEnabled === true);
          if (Number.isInteger(ev.position)) {
            count(ev.position);
            if (ev.position > 0) wasQueued(true);
          }
          if (ev.phase === "ready") wasQueued(!!ev.queued);
          if (ev.phase === "capture") photo(undefined);
          if (ev.session) start(ev.session);
          if (ev.deposit) {
            const d = ev.deposit;
            kind(d.material);
            add((old) => (old.some((a) => a.id === d.id) ? old : [...old, d]));
            feedback(target.settings);
            refresh();
          }
          if (ev.phase && Object.hasOwn(titles, ev.phase)) {
            deadline.current =
              ev.remainingMs > 0 ? Date.now() + ev.remainingMs : undefined;
            if (ev.phase === "fault")
              say("Session paused. Ask staff to inspect the machine.");
            stage.current = ev.phase;
            move(ev.phase);
          }
          if (ev.image) {
            const data = { image: ev.image, source: "ESP32-CAM" };
            photo(data);
            move("classify");
            try {
              await new Promise((resolve) => setTimeout(resolve, 50));
              const r = await predict(ev.image, target.settings);
              if (alive.current && socket.current === sock) {
                photo({ ...data, result: r });
                kind(r.material);
                send("scores", { scores: r.scores, capture: ev.capture });
              }
            } catch {
              if (socket.current === sock) {
                photo({
                  ...data,
                  error: "Image unclear. Requesting another capture…",
                });
                send("scores", { scores: [], capture: ev.capture });
              }
            }
          }
          if (ev.phase === "claimed") refresh();
        },
        () => {
          if (
            alive.current &&
            !["claimed", "summary", "connect", "fault"].includes(stage.current)
          ) {
            say("Machine connection lost. Contact staff if an item is inside.");
            move("fault");
          }
        },
        target.settings,
      );
      if (!alive.current) {
        sock.close();
        return;
      }
      socket.current = sock;
    } catch (e: any) {
      move("fault");
      say(e.message);
    }
  }
  function finish() {
    if (!items.length) {
      exit();
      return;
    }
    say("");
    if (sim) move("summary");
    else send("end");
  }
  function open() {
    if (testing) return;
    window.scrollTo(0, 0);
    photo(undefined);
    say("");
    if (sim) move("open");
    else send("open");
  }
  function claim() {
    window.scrollTo(0, 0);
    if (!sim) {
      send("claim");
      return;
    }
    if (!sandbox && !s.claims.some((c) => c.session === sid))
      set({
        claims: [
          {
            id: uid(),
            machine: m.id,
            session: sid,
            owner: user.id,
            state: "Simulated",
            created_at: now(),
          },
          ...s.claims,
        ],
      });
    feedback(cfg);
    move("claimed");
  }
  function destination() {
    const n = types.indexOf(material);
    return testBins[n] < cfg.overflow
      ? n
      : testBins[3] < cfg.overflow && (!assigned || assigned === material)
        ? 3
        : -1;
  }
  function confirmDeposit() {
    const dest = destination();
    if (dest < 0) {
      say("No suitable bin available. Please contact cleaning staff.");
      move("fault");
      return;
    }
    const bins = testBins.map((v, i) =>
        i === dest ? Math.min(100, v + 3) : v,
      ),
      sub = dest === 3 ? material : assigned;
    const d: Deposit = {
      machine: m.id,
      id: uid(),
      created_at: now(),
      owner: user.id,
      session: sid,
      material,
      points: cfg[material] || 0,
    };
    fill(bins);
    assign(sub);
    add([...items, d]);
    if (!sandbox)
      set({
        deposits: [d, ...s.deposits],
        machines: s.machines.map((a) =>
          a.id === m.id ? { ...a, bins, assigned: sub } : a,
        ),
        events:
          bins[dest] >= cfg.warning
            ? [
                {
                  message:
                    "Cleaning needed · " +
                    (dest === 3 ? "Substitute" : material),
                  machine: m.id,
                  created_at: now(),
                },
                ...s.events,
              ]
            : s.events,
      });
    say(dest === 3 ? "Sorted into the substitute bin." : "");
    feedback(cfg);
    move("success");
  }
  const claimable = total > 0 && (sim || rewardEnabled);
  useEffect(() => {
    timer(undefined);
    if (testing) return;
    const timeout = (msg: string) => {
      notify(msg);
      exit();
    };
    const timed: Partial<Record<Phase, [number, string, () => void]>> = {
      ready: [
        queued ? cfg.turnWait : cfg.openWait,
        "Open the lid within",
        () => timeout("Session expired due to inactivity."),
      ],
      open: [
        cfg.lid,
        "Lid closes in",
        () => {
          if (sim) {
            if (items.length) finish();
            else timeout("Lid closed. No item detected.");
          }
        },
      ],
      success:
        items.length >= cfg.maximum
          ? [
              1.6,
              "",
              () => {
                if (sim) finish();
              },
            ]
          : [
              cfg.decision,
              "Choose within",
              () => {
                if (sim) finish();
              },
            ],
      summary: claimable
        ? [
            cfg.claimWait,
            "Claim within",
            () => timeout("Claim window closed. Your points are saved."),
          ]
        : [cfg.thankYou, "Returning home in", exit],
      claimed: [cfg.returnHome, "Returning home in", exit],
    };
    const row = timed[phase];
    if (row) {
      const [seconds, label, done] = row;
      if (label)
        timer({
          end:
            (directMode &&
              ["ready", "success", "summary"].includes(phase) &&
              (phase !== "summary" || claimable) &&
              deadline.current) ||
            Date.now() + seconds * 1000,
          seconds,
          label,
        });
      // A live lid closes only after sensor clearance. The server owns decision timeouts.
      if (!sim && (phase === "open" || phase === "success")) return;
      const t = setTimeout(done, seconds * 1000);
      return () => clearTimeout(t);
    }
    if (!sim) return;
    const plan: Partial<Record<Phase, [number, () => void]>> = {
      waiting: [
        3,
        () => {
          if (waiters > 1) count(waiters - 1);
          else {
            count(0);
            move("ready");
          }
        },
      ],
      detected: [cfg.delay, () => move("close")],
      close: [cfg.settle, () => move("capture")],
      capture: [cfg.capture, () => move("classify")],
      classify: [
        0.8,
        () => {
          if (destination() < 0) {
            say("No suitable bin is available. Please contact cleaning staff.");
            move("fault");
          } else move("position");
        },
      ],
      position: [Math.min(1, cfg.position), () => move("tip")],
      tip: [cfg.tray, confirmDeposit],
    };
    const pair = plan[phase];
    if (pair) {
      const t = setTimeout(pair[1], pair[0] * 1000);
      return () => clearTimeout(t);
    }
  }, [phase, waiters, testing, queued, claimable, items.length]);
  function beginTest() {
    window.scrollTo(0, 0);
    if (!sim && phase === "ready") {
      close();
      start("");
      move("connect");
      say("Machine released for the next user. Reconnect to deposit.");
    }
    testingMode(true);
  }
  function back() {
    if (phase === "success" && items.length) finish();
    else exit();
  }
  function exit() {
    close();
    window.scrollTo(0, 0);
    stage.current = "connect";
    photo(undefined);
    testingMode(false);
    permit(false);
    if (sandbox) {
      add([]);
      move("connect");
      start("");
      count(0);
      say("");
    } else go("home");
  }
  if (testMachine) return <SoftwareSession initial={testMachine} />;
  const panel = permitted && testsAllowed && (
    <ManualTest
      key={permitted.id}
      target={permitted}
      active={testing}
      begin={beginTest}
      done={() => testingMode(false)}
    />
  );
  return (
    <div className="stack narrow session">
      {!sandbox && (
        <button className="link" style={{ alignSelf: "start" }} onClick={back}>
          <ChevronLeft />
          Back to home
        </button>
      )}
      {testsFirst && panel}
      {!testing &&
        (phase === "connect" ? (
          <section className="card stack">
            <div className="line">
              <h2>
                {sandbox
                  ? "Machine simulator"
                  : unavailable
                    ? "Machine deposits"
                    : titles.connect}
              </h2>
              {unavailable ? (
                <span className="tag offlineStatus">
                  <WifiOff size={14} />{" "}
                  {selectedMachine && online(selectedMachine)
                    ? "Not ready"
                    : "Offline"}
                </span>
              ) : (
                <Monitor />
              )}
            </div>
            <p>
              {sim
                ? "Simulation only. No hardware will move or issue rewards."
                : softwareMode
                  ? "Confirm the machine name or scan its QR code to start a software test."
                  : unavailable
                    ? selectedMachine && heartbeat
                      ? !selectedMachine.control_enabled
                        ? "Controller connected for bench testing. Deposits are disabled."
                        : !online(selectedMachine)
                          ? "Waiting for the controller to be ready."
                          : !cameraOnline(selectedMachine)
                            ? "Waiting for the ESP32 camera."
                            : "Waiting for the controller to confirm settings."
                      : "Deposits are unavailable until the machine is connected."
                    : "Use the name or QR code on your GreenArk machine."}
            </p>
            {directMode &&
              !softwareMode &&
              selectedMachine &&
              (permitted || user.role === "admin") && (
                <div className="deviceStatus" aria-label="Device connections">
                  <div className="line">
                    <b>ESP32 controller</b>
                    <span>
                      {deviceStatus(heartbeat, selectedMachine.controller_mqtt)}
                    </span>
                  </div>
                  <div className="line">
                    <b>ESP32-CAM</b>
                    <span>
                      {deviceStatus(
                        cameraOnline(selectedMachine),
                        selectedMachine.camera_mqtt,
                      )}
                    </span>
                  </div>
                </div>
              )}
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (!unavailable) join();
              }}
            >
              <label>
                Machine name
                <input
                  value={input}
                  onChange={(e) => {
                    type(e.target.value);
                    say("");
                  }}
                  required
                  placeholder="machine1"
                />
              </label>
              {sim && (
                <label>
                  Simulated users ahead
                  <select
                    value={waiters}
                    onChange={(e) => count(+e.target.value)}
                  >
                    {[0, 1, 2, 3].map((n) => (
                      <option value={n} key={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {message && (
                <p className="error" role="alert">
                  {message}
                </p>
              )}
              {unavailable && input.trim() && !selectedMachine && (
                <p role="status" className="hint">
                  Check the machine name printed on its label.
                </p>
              )}
              {!unavailable && (
                <button className="primary">
                  Connect & start <ArrowRight />
                </button>
              )}
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  if (selectedMachine) testEvent(selectedMachine, "SCAN_QR");
                  scan(true);
                }}
              >
                <ScanLine />
                Scan machine QR
              </button>
            </form>
            {qr && (
              <Capture
                qr
                finish={(v) => {
                  scan(false);
                  try {
                    type(new URL(v).searchParams.get("machine") || "");
                  } catch {
                    type(v);
                  }
                }}
                close={() => scan(false)}
              />
            )}
            <p className="hint">
              One item at a time · Up to {display.maximum} deposits per session
            </p>
          </section>
        ) : (
          <>
            <div className="line">
              <h2>{m.name}</h2>
              <span className="tag">
                {sim ? "Simulator" : "Online session"} · {m.id}
              </span>
            </div>
            <section className="card stack">
              <div className="metrics">
                <div>
                  <strong>
                    {items.length}/{cfg.maximum}
                  </strong>
                  <small>Deposits</small>
                </div>
                <div>
                  <strong>{total}</strong>
                  <small>Points</small>
                </div>
                <div>
                  <strong>{fmt(elapsed)}</strong>
                  <small>Duration</small>
                </div>
              </div>
              <progress max={cfg.maximum} value={items.length} />
              <div className="center stack" aria-live="polite">
                {scanData &&
                phase !== "fault" &&
                !end &&
                (display.showPhoto || display.showReport) ? (
                  <Report
                    scan={scanData}
                    cfg={{
                      ...display,
                      plastic: cfg.plastic,
                      metal: cfg.metal,
                      overflow: cfg.overflow,
                    }}
                    bins={testBins}
                    assigned={assigned}
                    confirmed={phase === "success"}
                  />
                ) : phase === "fault" ? (
                  <AlertTriangle size={56} />
                ) : phase === "waiting" ? (
                  <Clock size={56} />
                ) : end ? (
                  total ? (
                    <Item kind="rank" size={95} />
                  ) : (
                    <CheckCircle className="points" size={65} />
                  )
                ) : phase === "success" && (sim || display.showReport) ? (
                  <Item kind={material} size={95} />
                ) : (
                  <Visual phase={phase} material={material} showItem={sim} />
                )}
                <h2>
                  {end && !total ? "Thank you for recycling!" : titles[phase]}
                </h2>
                {end && !total && <p>Your waste was sorted successfully.</p>}
                {phase === "waiting" && (
                  <p>{waiters} ahead · Please stay on this screen.</p>
                )}
                {phase === "open" && !sim && (
                  <p>
                    Place one item on the tray and keep your hands clear. The
                    camera will capture it automatically.
                  </p>
                )}
                {phase === "open" && sim && (
                  <>
                    <p>Simulate inserting one item.</p>
                    <MaterialPicker
                      onPick={(v) => {
                        kind(v);
                        move("detected");
                      }}
                    />
                  </>
                )}
                {phase === "success" && (
                  <h3 className={cfg.celebrate ? "celebrate points" : "points"}>
                    {sim || display.showReport ? labels[material] : "Sorted"}
                    {!!items.at(-1)?.points &&
                      " · +" + items.at(-1)?.points + " points"}
                  </h3>
                )}
                {message && <p role="status">{message}</p>}
                {end && (
                  <div className="stack">
                    {types.map((t) => (
                      <div className="line" key={t}>
                        <span>{labels[t]}</span>
                        <b>{items.filter((i) => i.material === t).length}</b>
                      </div>
                    ))}
                    {total > 0 && (
                      <b>
                        {sim ? "Simulated" : "Confirmed"} · +{total} points
                      </b>
                    )}
                  </div>
                )}
              </div>
              {countdown && <Countdown {...countdown} />}
              {phase === "ready" && (
                <button className="primary" onClick={open}>
                  <LockOpen /> Open lid
                </button>
              )}
              {phase === "success" && items.length < cfg.maximum && (
                <button className="primary" onClick={open}>
                  Continue deposit <ArrowRight />
                </button>
              )}
              {["ready", "success"].includes(phase) && (
                <button className="secondary" onClick={finish}>
                  {items.length ? "End session" : "Cancel session"}
                </button>
              )}
              {end &&
                phase === "summary" &&
                total > 0 &&
                (sim || rewardEnabled) && (
                  <button className="primary" onClick={claim}>
                    <Gift />
                    {sim ? "Claim simulated reward" : "Claim reward"}
                  </button>
                )}
              {["waiting", "fault", "loading"].includes(phase) || end ? (
                <button className="secondary" onClick={exit}>
                  {phase === "waiting"
                    ? "Leave queue"
                    : sandbox
                      ? "Return to simulator"
                      : "Return home"}
                </button>
              ) : null}
              {sim &&
                [
                  "open",
                  "detected",
                  "close",
                  "position",
                  "tip",
                  "capture",
                  "classify",
                ].includes(phase) && (
                  <button
                    className="link"
                    onClick={() => {
                      say(
                        "Simulated connection loss. Cycle stopped without credit.",
                      );
                      move("fault");
                    }}
                  >
                    <WifiOff />
                    Simulate disconnect
                  </button>
                )}
            </section>
          </>
        ))}
      {!testsFirst && panel}
    </div>
  );
}
