import { Timing, timedKeys } from "./Timing";

import { MonitorPanel } from "./MonitorPanel";
import { useState, useEffect } from "react";
import {
  SlidersHorizontal,
  Users,
  Monitor,
  LayoutGrid,
  Radio,
  Trash2,
  FlaskConical,
  PlayCircle,
  History,
  Save,
  RotateCcw,
  QrCode,
  Plus,
  Clock3,
  Settings2,
  ChevronRight,
  Gift,
} from "lucide-react";
import { Heading, Modal, Empty } from "./ui";
import {
  Settings,
  useApp,
  check,
  db,
  defaults,
  limits,
  switches,
  now,
  online,
  shortDate,
  Machine,
  directMode,
  cameraOnline,
  labels,
} from "./data";
import { Lab } from "./Lab";
import { MachinePage } from "./Machine";
import QRCode from "qrcode";
const tabs = [
  ["overview", "Overview", LayoutGrid],
  ["machines", "Machines", Monitor],
  ["settings", "Machine settings", Settings2],
  ["timing", "Timing & automation", Clock3],
  ["bins", "Bins & cleaning", Trash2],
  ["sessions", "Sessions & queue", Users],
  ["members", "Members", Users],
  ["rewards", "Rewards", Gift],
  ["lab", "YOLO testing lab", FlaskConical],
  ...(__OFFLINE_DEMO__
    ? [["simulator", "Simulator", PlayCircle] as const]
    : []),
  ["mqtt", "MQTT", Radio],
  ["log", "Activity log", History],
] as const;
function useManage() {
  const { s, machine: m, set, notify, refresh } = useApp();
  return async (op: string, target: string, payload: any) => {
    try {
      if (__OFFLINE_DEMO__) {
        let machines = s.machines,
          people = s.people,
          message = "";
        if (op === "save") {
          machines = machines.map((v) =>
            v.id === target
              ? {
                  ...v,
                  ...payload,
                  revision: v.revision + 1,
                  applied: v.revision + 1,
                }
              : v,
          );
          message = "Configuration saved";
        }
        if (op === "register") {
          if (machines.some((x) => x.id === target))
            throw Error("Machine name already exists");
          machines = [
            ...machines,
            {
              ...m,
              id: target,
              name: payload.name,
              bins: [0, 0, 0, 0],
              assigned: undefined,
              revision: 1,
              applied: 1,
            },
          ];
          message = "Machine registered";
        }
        if (op === "member") {
          people = people.map((u) =>
            u.id === target ? { ...u, ...payload } : u,
          );
          message = "Member access updated";
        }
        if (op === "clean" || op === "fill") {
          const bin = ["Plastic", "Metal", "Other", "Substitute"].indexOf(
            payload.bin,
          );
          machines = machines.map((v) =>
            v.id === target
              ? {
                  ...v,
                  bins: v.bins.map((n, i) => (bin === i ? payload.fill : n)),
                  assigned:
                    bin === 3 && payload.fill === 0 ? undefined : v.assigned,
                }
              : v,
          );
          message =
            payload.bin + (op === "clean" ? " bin emptied" : " fill adjusted");
        }
        set({
          machines,
          people,
          events: [
            {
              message,
              machine: op === "member" ? null : target,
              created_at: now(),
              details: payload,
            },
            ...s.events,
          ],
        });
      } else {
        await check(db.rpc("manage", { op, target, payload }));
        await refresh();
      }
      notify(
        op === "save" &&
          !__OFFLINE_DEMO__ &&
          payload.settings?.hardwareRequired !== false
          ? "Saved · device sync pending"
          : "Saved successfully",
      );
      return true;
    } catch (e: any) {
      notify(e.message);
      return false;
    }
  };
}
function Controls({ timing }: { timing: boolean }) {
  const { cfg, machine: m } = useApp(),
    manage = useManage();
  const [draft, change] = useState<Settings>(cfg),
    [revision, rev] = useState(m.revision),
    [busy, wait] = useState(false);
  const update = (k: string, v: any) => change({ ...draft, [k]: v });
  const keys = timing
    ? timedKeys
    : Object.keys(limits).filter((k) => !timedKeys.includes(k));
  const invalid = Object.entries(limits).some(
    ([k, [, , lo, hi]]) =>
      typeof draft[k] !== "number" || draft[k] < lo || draft[k] > hi,
  );
  const warning = invalid
    ? "Check the allowed range for each value."
    : !(draft.warning < draft.overflow && draft.overflow < draft.critical)
      ? "Fill levels must increase from alert to substitute to critical."
      : m.revision !== revision
        ? "A newer revision exists. Reload before editing."
        : "";
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (warning) return;
        wait(true);
        if (
          await manage("save", m.id, {
            name: m.name,
            settings: draft,
            revision,
          })
        )
          rev(revision + 1);
        wait(false);
      }}
    >
      <section className="card stack">
        <div className="line wrap">
          <h2>{timing ? "Timing & automation" : "Machine settings"}</h2>
          <span className="tag">
            v{m.revision} ·{" "}
            {__OFFLINE_DEMO__
              ? "Simulated"
              : directMode && !cfg.hardwareRequired
                ? "Software test"
                : m.applied === m.revision
                  ? "Applied"
                  : "Awaiting device"}
          </span>
        </div>
        <p>
          {timing
            ? "Times are in seconds. Save to apply changes to new sessions. Motor and sensor settings require a compatible controller."
            : "Software tests use a separate MQTT topic and temporary points. Enable hardware requirements for physical deposits. Only authorized testers see enabled photo inputs."}
        </p>
        {!timing && (
          <>
            {Object.entries({
              "Manual testing": ["lab", "esp", "camera", "upload"],
              "AI detection & display": [
                "showPhoto",
                "showScan",
                "showReport",
                "showConfidence",
                "showBars",
                "showTime",
                "showModel",
                "showBin",
              ],
              "Machine operation": [
                ...(directMode ? ["hardwareRequired"] : []),
                "automatic",
                "tokens",
                "maintenance",
              ],
              "Feedback & diagnostics": [
                "sound",
                "haptics",
                "animate",
                "celebrate",
                "diagnostics",
                "debug",
              ],
            }).map(([title, group]) => (
              <div className="stack configGroup" key={title}>
                <h3>{title}</h3>
                <div className="options">
                  {group.map((k) => (
                    <label key={k} className="line">
                      {switches[k]}
                      <input
                        type="checkbox"
                        role="switch"
                        checked={!!draft[k]}
                        onChange={(e) => update(k, e.target.checked)}
                      />
                    </label>
                  ))}
                </div>
                {title === "Manual testing" && (
                  <label>
                    Testing access
                    <select
                      value={draft.testAccess}
                      onChange={(e) => update("testAccess", e.target.value)}
                    >
                      <option value="admin">Administrators only</option>
                      <option value="photo">
                        Administrators and selected photo testers
                      </option>
                      <option value="staff">
                        Administrators and cleaning staff
                      </option>
                    </select>
                  </label>
                )}
              </div>
            ))}
            <div className="two">
              <label>
                Default classifier
                <select
                  value={draft.model}
                  onChange={(e) => update("model", e.target.value)}
                >
                  <option value="11">YOLO11n</option>
                  <option value="26">YOLO26n</option>
                </select>
              </label>
              <label>
                Animation speed
                <select
                  value={draft.speed}
                  onChange={(e) => update("speed", e.target.value)}
                >
                  {["Slow", "Normal", "Fast"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}
        {timing ? (
          <Timing draft={draft} update={update} />
        ) : (
          <div>
            {keys.map((k) => {
              const [title, , min, max, unit = "s", step = 1] = limits[k];
              return (
                <div key={k} className="row range">
                  <label htmlFor={k}>
                    {title}
                    <small>
                      {min} – {max} {unit}
                    </small>
                  </label>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    aria-label={title + " slider"}
                    value={draft[k]}
                    onChange={(e) => update(k, +e.target.value)}
                  />
                  <input
                    type="number"
                    id={k}
                    required
                    min={min}
                    max={max}
                    step={step}
                    value={draft[k]}
                    onChange={(e) =>
                      update(k, e.target.value === "" ? "" : +e.target.value)
                    }
                  />
                  <span>{unit}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
      <div className="card savebar">
        {warning && <p className="error">{warning}</p>}
        <div className="line wrap">
          <button
            type="button"
            className="link"
            onClick={() => {
              if (revision !== m.revision) {
                change(cfg);
                rev(m.revision);
              } else
                change({
                  ...draft,
                  ...Object.fromEntries(
                    (timing
                      ? keys
                      : Object.keys(defaults).filter(
                          (k) => !timedKeys.includes(k),
                        )
                    ).map((k) => [k, defaults[k]]),
                  ),
                });
            }}
          >
            <RotateCcw />
            {revision !== m.revision ? "Reload" : "Reset defaults"}
          </button>
          <button className="primary" disabled={!!warning || busy}>
            <Save />
            Save & apply
          </button>
        </div>
      </div>
    </form>
  );
}
function Fleet() {
  const { s, select, machine } = useApp(),
    manage = useManage(),
    [id, change] = useState(""),
    [name, set] = useState(""),
    [qr, show] = useState(""),
    [edit, rename] = useState(machine.name);
  return (
    <section className="card stack">
      <h2>Machines</h2>
      {s.machines.map((m) => (
        <div key={m.id} className="row">
          <button className="grow line" onClick={() => select(m.id)}>
            <span>
              {m.name}
              <small>{m.id}</small>
            </span>
            <span className="tag">
              {m.settings.maintenance
                ? "Maintenance"
                : __OFFLINE_DEMO__
                  ? "Simulation"
                  : online(m)
                    ? m.status
                    : "Offline"}
            </span>
          </button>
          <button
            className="icon"
            aria-label={"Show QR " + m.id}
            onClick={async () =>
              show(
                await QRCode.toDataURL(location.origin + "/?machine=" + m.id, {
                  width: 320,
                }),
              )
            }
          >
            <QrCode />
          </button>
        </div>
      ))}
      {qr && (
        <Modal title="Machine QR" close={() => show("")}>
          <img width="100%" src={qr} />
          <a className="link" download="greenark-qr.png" href={qr}>
            Download QR for this website address
          </a>
        </Modal>
      )}
      <h3>Display name · {machine.id}</h3>
      <form
        className="flex wrap"
        onSubmit={(e) => {
          e.preventDefault();
          manage("save", machine.id, {
            settings: machine.settings,
            revision: machine.revision,
            name: edit.trim(),
          });
        }}
      >
        <input
          required
          maxLength={60}
          aria-label="Machine display name"
          value={edit}
          onChange={(e) => rename(e.target.value)}
        />
        <button className="secondary">Rename</button>
      </form>
      <h3>Register machine</h3>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await manage("register", id, { name: name.trim() })) {
            select(id);
            change("");
            set("");
          }
        }}
      >
        <label>
          Permanent ID
          <input
            required
            pattern="[a-z][a-z0-9\-]{1,38}"
            placeholder="machine2"
            value={id}
            onChange={(e) => change(e.target.value.toLowerCase())}
          />
        </label>
        <label>
          Display name
          <input
            required
            maxLength={60}
            value={name}
            placeholder="Machine 2"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button className="primary">
          <Plus />
          Register machine
        </button>
      </form>
    </section>
  );
}
function Bins() {
  const { cfg, machine: m } = useApp(),
    manage = useManage();
  return (
    <section className="card stack">
      <h2>Bin monitoring</h2>
      <p>
        Cleaning alert at {cfg.warning}%. Switch to the substitute at{" "}
        {cfg.overflow}%. Critical at {cfg.critical}%.
      </p>
      {!__OFFLINE_DEMO__ && !online(m) && (
        <p className="error">
          Machine offline. Fill readings are unavailable or stale.
        </p>
      )}
      {(__OFFLINE_DEMO__ || online(m)) &&
        m.bins.map((v, i) => {
          const bin = ["Plastic", "Metal", "Other", "Substitute"][i];
          return (
            <div key={bin} className="result stack">
              <div className="line wrap">
                <b>
                  {bin} {i === 3 && m.assigned ? "· " + m.assigned : ""} · {v}%
                </b>
                <span className="tag">
                  {v >= cfg.critical
                    ? "Critical"
                    : v >= cfg.overflow
                      ? "At capacity"
                      : v >= cfg.warning
                        ? "Cleaning needed"
                        : "Below threshold"}
                </span>
              </div>
              <progress
                max={100}
                value={v}
                style={{
                  accentColor: v >= cfg.warning ? "#e68c17" : "var(--main)",
                }}
              />
              <div className="line wrap">
                {__OFFLINE_DEMO__ && (
                  <input
                    type="range"
                    aria-label={bin + " simulation fill"}
                    value={v}
                    onChange={(e) =>
                      manage("fill", m.id, { bin, fill: +e.target.value })
                    }
                  />
                )}
                <button
                  className="link"
                  onClick={() => {
                    if (
                      confirm(
                        "Confirm that the " +
                          bin.toLowerCase() +
                          " bin has been emptied?",
                      )
                    )
                      manage("clean", m.id, { bin, fill: 0 });
                  }}
                >
                  Mark serviced
                </button>
              </div>
            </div>
          );
        })}
    </section>
  );
}
function Members() {
  const { s } = useApp(),
    manage = useManage(),
    [q, search] = useState("");
  return (
    <section className="card stack">
      <h2>Member directory</h2>
      <input
        placeholder="Search members"
        aria-label="Search members"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {s.people
        .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
        .map((p) => (
          <div key={p.id} className="row wrap">
            <b className="grow">{p.name}</b>
            {p.role === "admin" ? (
              "Admin"
            ) : (
              <>
                <select
                  aria-label={p.name + " role"}
                  value={p.role}
                  onChange={(e) =>
                    manage("member", p.id, {
                      role: e.target.value,
                      suspended: p.suspended,
                    })
                  }
                >
                  <option value="user">User</option>
                  <option value="staff">Cleaning staff</option>
                </select>
                <button
                  className="link"
                  onClick={() => {
                    if (confirm("Change access for " + p.name + "?"))
                      manage("member", p.id, {
                        role: p.role,
                        suspended: !p.suspended,
                      });
                  }}
                >
                  {p.suspended ? "Restore" : "Suspend"}
                </button>
              </>
            )}
          </div>
        ))}
    </section>
  );
}
function Details({ tab }: { tab: string }) {
  const { s, machine: m, cfg, go } = useApp();
  if (tab === "mqtt")
    return (
      <section className="card stack">
        <MonitorPanel />
        <h3>EMQX Cloud</h3>
        <b>
          {__OFFLINE_DEMO__
            ? "Simulation · broker disconnected"
            : directMode && !m.settings.hardwareRequired
              ? "Software test · EMQX"
              : directMode
                ? "Direct MQTT · " +
                  (online(m) ? "Controller online" : "Controller offline")
                : online(m)
                  ? "Machine reporting"
                  : "No fresh heartbeat"}
        </b>
        {Object.entries({
          ...(directMode
            ? {
                "ESP32 camera": cameraOnline(m) ? "Online" : "Offline",
                "Machine control": m.control_enabled ? "Enabled" : "Disabled",
              }
            : {}),
          Broker: "i5660668.aka.ap-southeast-1.emqxsl.com",
          "TLS port": "8883",
          "Secure WebSocket": "8084 /mqtt",
          "Topic prefix": "greenark/" + m.id + "/",
          "Last seen": m.last_seen ? shortDate(m.last_seen) : "No live events",
          Configuration: "v" + m.revision + " / acknowledged v" + m.applied,
        }).map(([k, v]) => (
          <div className="line wrap" key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
        <p>
          {directMode
            ? "MQTT sends a notification. Each board verifies its request with Supabase before acting."
            : "Broker credentials are managed on the server and devices."}
        </p>
      </section>
    );
  const rows =
    tab === "sessions" ? s.sessions : tab === "rewards" ? s.claims : s.events;
  return (
    <section className="card stack">
      <div className="line wrap">
        <h2>
          {tab === "sessions"
            ? "Active sessions & queue"
            : tab === "rewards"
              ? "Reward claims"
              : "Activity log"}
        </h2>
        {tab === "rewards" && (
          <button className="link" onClick={() => go("admin/settings")}>
            Edit point values
          </button>
        )}
      </div>
      {tab === "rewards" && (
        <p>
          Plastic +{cfg.plastic} · Metal +{cfg.metal} · Other +0
        </p>
      )}
      {rows.length === 0 && <Empty>No records yet.</Empty>}
      {rows.map((v, i) => (
        <div key={i} className="row wrap">
          <div className="grow">
            <b>{v.message || v.state}</b>
            <small>
              {v.machine} · {shortDate(v.created_at)}
            </small>
            {v.owner && (
              <small>{s.people.find((p) => p.id === v.owner)?.name}</small>
            )}
          </div>
          {v.details?.settings && (
            <details>
              <summary>Settings</summary>
              {Object.entries(v.details.settings).map(([k, val]) => (
                <small key={k}>
                  {limits[k]?.[0] || switches[k] || k} · {String(val)}
                </small>
              ))}
            </details>
          )}
        </div>
      ))}
    </section>
  );
}
export function Admin() {
  const { page, go, s, machine: m, select, user, cfg } = useApp(),
    staff = user.role === "staff",
    menu = tabs.filter((t) => !staff || t[0] === "bins" || t[0] === "log");
  const tab = menu.find((t) => t[0] === page.split("/")[1])?.[0] || menu[0][0];
  const deposits = s.deposits.filter((d) => d.machine === m.id);
  return (
    <div className="stack">
      <Heading
        title={staff ? "Cleaning station" : "Admin dashboard"}
        sub={
          __OFFLINE_DEMO__
            ? "Local workspace for testing machine behavior."
            : "Campus recycling operations"
        }
      >
        <select
          aria-label="Selected machine"
          value={m.id}
          onChange={(e) => select(e.target.value)}
        >
          {s.machines.map((x) => (
            <option value={x.id} key={x.id}>
              {x.name} · {x.id}
            </option>
          ))}
        </select>
      </Heading>
      <div className="admin">
        <aside className="card">
          {menu.map(([id, name, I]) => (
            <button
              key={id}
              className={tab === id ? "selected" : ""}
              onClick={() => go("admin/" + id)}
            >
              <I />
              {name}
            </button>
          ))}
        </aside>
        <select
          className="mobileMenu"
          aria-label="Admin section"
          value={tab}
          onChange={(e) => go("admin/" + e.target.value)}
        >
          {menu.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <div className="stack enter" key={m.id + tab}>
          {tab === "overview" ? (
            <>
              <section className="card stack">
                <div className="line">
                  <h2>{m.name}</h2>
                  <span className="tag">
                    {cfg.maintenance
                      ? "Maintenance"
                      : __OFFLINE_DEMO__
                        ? "Simulated"
                        : online(m)
                          ? m.status
                          : "Offline"}
                  </span>
                </div>
                <div className="metrics">
                  {[
                    ["Members", s.people.length],
                    ["Deposits", deposits.length],
                    ["Points", deposits.reduce((n, d) => n + d.points, 0)],
                    ["Machines", s.machines.length],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <small>{k}</small>
                      <strong>{v}</strong>
                    </div>
                  ))}
                </div>
                <div className="flex wrap">
                  {__OFFLINE_DEMO__ && (
                    <button
                      className="primary"
                      onClick={() => go("admin/simulator")}
                    >
                      <PlayCircle />
                      Run simulator
                    </button>
                  )}
                  <button className="secondary" onClick={() => go("admin/lab")}>
                    <FlaskConical />
                    Test YOLO
                  </button>
                </div>
              </section>
              <Bins />
            </>
          ) : tab === "settings" || tab === "timing" ? (
            <Controls timing={tab === "timing"} />
          ) : tab === "machines" ? (
            <Fleet />
          ) : tab === "members" ? (
            <Members />
          ) : tab === "bins" ? (
            <Bins />
          ) : tab === "lab" ? (
            <Lab />
          ) : __OFFLINE_DEMO__ && tab === "simulator" ? (
            <MachinePage sandbox />
          ) : (
            <Details tab={tab} />
          )}
        </div>
      </div>
    </div>
  );
}
