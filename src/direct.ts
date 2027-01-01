import type { MqttClient } from "mqtt";
import { db, Settings } from "./data";
import type { Link } from "./link";

// EMQX Serverless cannot authenticate Supabase JWTs. This dedicated
// notification-only identity must be unable to read or operate any device.
// A wake is just a hint to check for a one-use command over authenticated TLS.
const broker = "wss://i5660668.aka.ap-southeast-1.emqxsl.com:8084/mqtt";
type Handler = (event: any) => void;
const monitors = new EventTarget();
type Row = { at: number; direction: string; topic: string; details: string };
// Short in-memory log for navigating from a deposit to the monitor in this tab.
// Store only fixed event descriptions. Never include payloads, keys or photos.
const history = new Map<string, Row[]>();
export function clearTrace(machine: string) {
  history.delete(machine);
}
function trace(
  machine: string,
  direction: string,
  topic: string,
  event: string,
) {
  const row = { at: Date.now(), direction, topic, details: event };
  history.set(machine, [row, ...(history.get(machine) || [])].slice(0, 150));
  monitors.dispatchEvent(
    new CustomEvent(machine, {
      detail: row,
    }),
  );
}
function notifyDevice(machine: string, password: string, cfg: Settings) {
  let client: MqttClient | undefined,
    done = false,
    pending = "";
  const send = () => {
    if (!client?.connected || !pending || done) return;
    const topic = "greenark/" + machine + "/wake/" + pending;
    pending = "";
    client.publish(
      topic,
      "check",
      { qos: 1, retain: false, properties: { messageExpiryInterval: 3 } },
      (err) =>
        trace(
          machine,
          "TX",
          topic,
          err ? "Notification failed" : "Broker acknowledged notification",
        ),
    );
  };
  import("mqtt")
    .then(({ connect }) => {
      if (done) return;
      client = connect(broker, {
        username: machine + "-web-wake",
        password,
        protocolVersion: 5,
        clean: true,
        clientId: "ga-" + crypto.randomUUID(),
        connectTimeout: 1000 * cfg.mqtt,
        queueQoSZero: false,
        reconnectPeriod: cfg.retries ? 1000 * cfg.reconnect : 0,
      });
      let retries = 0;
      client.on("reconnect", () => {
        if (++retries > cfg.retries) client?.end(true);
      });
      client.on("connect", () => {
        retries = 0;
        send();
      });
      client.on("packetsend", (p) => {
        if (cfg.debug && p.cmd === "publish")
          console.info(
            "[MQTT] PUBLISH",
            new Date().toISOString(),
            machine,
            p.topic,
            "check",
            p.messageId,
          );
      });
      client.on("packetreceive", (p) => {
        if (cfg.debug && p.cmd === "puback")
          console.info(
            "[MQTT] PUBACK",
            new Date().toISOString(),
            machine,
            p.messageId,
            p.reasonCode || 0,
          );
      });
      client.on("error", () =>
        trace(
          machine,
          "TX",
          "MQTT",
          "Notifications unavailable. Using device polling.",
        ),
      );
    })
    .catch(() => trace(machine, "TX", "MQTT", "Unable to load notifications."));
  return {
    wake(target: string) {
      if (target === "camera" || target === "controller") {
        pending = target;
        send();
      }
    },
    close() {
      done = true;
      client?.end(true);
    },
  };
}

export function directLink(
  machine: string,
  operation: string,
  onEvent: Handler,
  lost: () => void,
  cfg: Settings,
): Link {
  if (!/^[a-z][a-z0-9-]{1,38}$/.test(machine))
    throw Error("Invalid machine ID");
  let closed = false,
    sid: string | null = null,
    seen = "",
    lastCommand = "",
    state = "",
    issued = false;
  let timer: number | undefined,
    notify: ReturnType<typeof notifyDevice> | undefined;
  let channel: ReturnType<typeof db.channel> | undefined;
  let jobs = Promise.resolve(),
    syncing = false;
  const credited = new Set<string>();
  const observe = (event: Event) =>
    onEvent({ row: (event as CustomEvent).detail });
  const call = async (op: string, payload: Record<string, unknown> = {}) => {
    const { data, error } = await db
      .rpc("greenark_action", { mid: machine, op, sid, payload })
      .abortSignal(AbortSignal.timeout(10000));
    if (error || !data)
      throw Error("Machine request failed. Refresh and check the device.");
    return data;
  };
  function stop(cancel: boolean) {
    if (closed) return;
    closed = true;
    window.clearTimeout(timer);
    notify?.close();
    monitors.removeEventListener(machine, observe);
    if (channel) void db.removeChannel(channel);
    if (cancel && sid) void call("cancel").catch(() => {});
  }
  async function run(op: string, payload: Record<string, unknown>) {
    if (closed) return;
    const res = await call(op, payload);
    if (!sid && res.session) {
      sid = res.session;
      if (closed) {
        void call("cancel").catch(() => {});
        return;
      }
      channel = db
        .channel("turn:" + sid)
        .on(
          "postgres_changes",
          {
            schema: "public",
            event: "UPDATE",
            table: "sessions",
            filter: "id=eq." + sid,
          },
          sync,
        )
        .subscribe();
      if (res.wakePassword)
        notify = notifyDevice(machine, res.wakePassword, cfg);
    }
    if (closed) return;
    if (res.exit || res.error) {
      stop(false);
      onEvent({ exit: res.exit, error: res.error, notice: res.notice });
      return;
    }
    if (res.wake && res.command !== lastCommand) {
      lastCommand = res.command;
      notify?.wake(res.wake);
    }
    const phase = ["opening", "paying"].includes(res.phase)
      ? "pending"
      : res.phase;
    if (res.image) seen = res.capture;
    const key = [
      phase,
      res.position,
      res.capture,
      res.command,
      res.deposits?.length,
    ].join(":");
    if (state !== key || res.image) {
      state = key;
      trace(machine, "DB", "session", phase);
      for (const d of res.deposits || [])
        if (!credited.has(d.id)) {
          credited.add(d.id);
          onEvent({ deposit: d });
        }
      if (phase === "claimed" || (operation === "test" && res.image))
        stop(false);
      onEvent({
        session: sid,
        phase,
        position: res.position,
        queued: res.queued,
        image: res.image,
        capture: res.capture,
        rewardEnabled: res.rewardEnabled,
        remainingMs: res.remainingMs,
      });
    }
    if (closed) return;
    window.clearTimeout(timer);
    // Realtime is the fast path. Poll for missed updates and DB deadlines.
    const delay =
      phase === "waiting"
        ? 1500
        : ["ready", "success", "summary"].includes(phase)
          ? 1800
          : 900;
    timer = window.setTimeout(
      sync,
      Math.max(150, Math.min(delay, Number(res.remainingMs) || delay)),
    );
  }
  function enqueue(op: string, payload: Record<string, unknown> = {}) {
    jobs = jobs
      .then(() => run(op, payload))
      .catch((err) => {
        if (closed) return;
        stop(true);
        onEvent({
          error:
            err?.name === "TimeoutError"
              ? "Machine request timed out. Check the chamber."
              : "Machine unavailable. Check device status and try again.",
        });
      })
      .finally(() => {
        if (op === "sync") syncing = false;
      });
  }
  function sync() {
    if (!closed && !syncing) {
      syncing = true;
      enqueue("sync", { seen });
    }
  }
  const link: Link = {
    get readyState() {
      return closed ? 3 : 1;
    },
    onclose: lost,
    close() {
      stop(true);
    },
    send(message: string) {
      if (closed || !sid || operation !== "join") return;
      const { cmd, ...rest } = JSON.parse(message);
      if (["open", "end", "scores", "claim"].includes(cmd)) enqueue(cmd, rest);
    },
  };
  // Defer until the consumer holds the new link.
  window.setTimeout(() => {
    if (closed || issued) return;
    issued = true;
    if (operation === "monitor") {
      monitors.addEventListener(machine, observe);
      onEvent({ direct: true, history: history.get(machine) || [] });
    } else enqueue(operation);
  }, 0);
  return link;
}
