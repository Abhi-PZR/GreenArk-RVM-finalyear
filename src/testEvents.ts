import { db, directMode, Machine } from "./data";

export function software(m?: Machine) {
  return directMode && m?.settings.hardwareRequired === false;
}
type TestDetails = { points?: number; count?: number; confidence?: number };
type EventData = { action: string; id: string } & TestDetails;
const pipes = new Map<string, { pending: EventData[]; running: boolean }>();
export function testEvent(
  m: Machine,
  action: string,
  details: TestDetails = {},
) {
  if (!software(m)) return;
  let pipe = pipes.get(m.id);
  if (!pipe) {
    pipe = { pending: [], running: false };
    pipes.set(m.id, pipe);
  }
  const event = { action, id: crypto.randomUUID(), ...details };
  if (m.settings.debug)
    console.info(
      "[MQTT] QUEUED",
      new Date().toISOString(),
      m.id,
      action,
      event.id,
    );
  pipe.pending.push(event);
  if (!pipe.running) {
    pipe.running = true;
    const queue = pipe;
    queueMicrotask(async () => {
      try {
        while (queue.pending.length) {
          const batch = queue.pending.splice(0, 6);
          await publish(m, batch);
        }
      } finally {
        queue.running = false;
      }
    });
  }
}
async function publish(m: Machine, events: EventData[]) {
  const cfg = m.settings,
    debug = cfg.debug;
  const stamp = (t: number) => new Date(t).toISOString();
  try {
    const {
      data: { session },
    } = await db.auth.getSession();
    if (!session) throw Error("Session ended");
    const response = await fetch("/api/test-events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + session.access_token,
      },
      body: JSON.stringify({ mid: m.id, events }),
      keepalive: true,
      signal: AbortSignal.timeout((cfg.mqtt + 10) * 1000),
    });
    if (!response.ok)
      throw Error("Delivery unconfirmed (HTTP " + response.status + ")");
    const result = await response.json();
    if (!debug) return;
    for (const t of result.traces) {
      const detail = [m.id, result.topic, JSON.stringify(t.payload)];
      console.info("[MQTT] PUBLISH", stamp(t.publishedAt), ...detail);
      if (t.ackAt)
        console.info(
          "[MQTT] PUBACK",
          stamp(t.ackAt),
          ...detail,
          "reason",
          t.reasonCode,
        );
      if (t.receivedAt)
        console.info(
          "[MQTT] RECEIVED · broker echo",
          stamp(t.receivedAt),
          ...detail,
        );
      else
        console.warn(
          "[MQTT] No matching echo",
          m.id,
          result.topic,
          t.payload.id,
        );
    }
  } catch (err) {
    if (debug)
      console.error(
        "[MQTT] FAILED",
        stamp(Date.now()),
        m.id,
        events.map((e) => e.action).join(", "),
        err instanceof Error ? err.message : "Unconfirmed",
      );
  }
}
