import { useEffect, useState } from "react";
import { Download, Pause, Play, Trash2 } from "lucide-react";
import { directMode, download, useApp, Machine } from "./data";
import { connect, Link } from "./link";

type Row = { at: number; direction: string; topic: string; details: string };
const simulated = new Map<string, Row[]>();
export function recordSimulation(m: Machine, phase: string, material?: string) {
  if (!m.settings.diagnostics) return;
  const row = {
    at: Date.now(),
    direction: "SIM",
    topic: "simulator/" + m.id + "/" + phase,
    details: JSON.stringify({ phase, material }),
  };
  simulated.set(m.id, [row, ...(simulated.get(m.id) || [])].slice(0, 150));
  if (m.settings.debug) console.debug("GreenArk simulator", row);
}

export function MonitorPanel() {
  const { machine: m, cfg } = useApp();
  const [rows, update] = useState<Row[]>(
    __OFFLINE_DEMO__ ? simulated.get(m.id) || [] : [],
  );
  const [status, report] = useState("Connecting…"),
    [filter, find] = useState(""),
    [kind, select] = useState(""),
    [snapshot, freeze] = useState<Row[]>();
  useEffect(() => {
    if (!cfg.diagnostics || __OFFLINE_DEMO__) return;
    let alive = true,
      socket: Link | undefined;
    connect(
      m.id,
      "monitor",
      (ev) => {
        if (!alive) return;
        if (ev.error) report(ev.error);
        if (ev.direct) report("Direct MQTT · this browser");
        if ("online" in ev)
          report(ev.online ? "Broker connected" : "Broker offline");
        if (ev.history) update(ev.history);
        if (ev.row) {
          update((old) => [ev.row, ...old].slice(0, 150));
          if (cfg.debug) console.debug("GreenArk MQTT", ev.row);
        }
      },
      () => {
        if (alive)
          report((old) => (old.includes("access") ? old : "Disconnected"));
      },
    )
      .then((s) => {
        if (!alive) s.close();
        else socket = s;
      })
      .catch((e) => {
        if (alive) report(e.message);
      });
    return () => {
      alive = false;
      socket?.close();
    };
  }, [m.id, cfg.diagnostics, cfg.debug, __OFFLINE_DEMO__]);
  if (!cfg.diagnostics)
    return <p>Diagnostic logs are off. Enable them in Machine settings.</p>;
  const visible = (snapshot || rows).filter(
    (r) =>
      (!kind || r.direction === kind) &&
      (r.topic + " " + r.details)
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="stack monitorPanel">
      <div className="line wrap">
        <h2>MQTT monitor</h2>
        <span className="tag">
          {__OFFLINE_DEMO__ ? "Simulation only" : status}
        </span>
      </div>
      <p>
        {__OFFLINE_DEMO__
          ? "Run a simulated deposit to see its steps here. No messages are sent to the broker."
          : directMode
            ? "This view shows local notifications. The machine activity log records controller events."
            : "The last 150 events are held in memory. Photos and credentials are excluded."}
      </p>
      <div className="monitorFilters">
        <input
          type="search"
          aria-label="Filter messages"
          placeholder="Filter topics or messages"
          value={filter}
          onChange={(e) => find(e.target.value)}
        />
        <select
          value={kind}
          onChange={(e) => select(e.target.value)}
          aria-label="Message type"
        >
          <option value="">All events</option>
          {(__OFFLINE_DEMO__ ? ["SIM"] : ["TX", "RX", "AI", "DB"]).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <div className="flex wrap">
        <button
          className="link"
          onClick={() => freeze(snapshot ? undefined : rows)}
        >
          {snapshot ? (
            <>
              <Play />
              Resume
            </>
          ) : (
            <>
              <Pause />
              Pause
            </>
          )}
        </button>
        <button
          className="link"
          onClick={() => {
            update([]);
            freeze(undefined);
            if (__OFFLINE_DEMO__) simulated.delete(m.id);
            else if (directMode)
              void import("./direct").then(({ clearTrace }) =>
                clearTrace(m.id),
              );
          }}
        >
          <Trash2 />
          Clear view
        </button>
        <button
          className="link"
          disabled={!visible.length}
          onClick={() =>
            download(m.id + "-events", [
              ["UTC", "Direction", "Topic", "Details"],
              ...visible.map((r) => [
                new Date(r.at).toISOString(),
                r.direction,
                r.topic,
                r.details,
              ]),
            ])
          }
        >
          <Download />
          Export CSV
        </button>
      </div>
      <div className="monitorLog">
        {!visible.length ? (
          <p>No matching events yet.</p>
        ) : (
          visible.map((r, i) => (
            <div key={r.at + "-" + i}>
              <small>{new Date(r.at).toISOString().slice(11, 23)} UTC</small>{" "}
              <strong>{r.direction}</strong> {r.topic}
              <div>{r.details}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
