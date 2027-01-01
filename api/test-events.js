import { globalAgent } from "node:https";
// Node-only Vercel function. The browser cannot choose the broker or topic.
// Never forward a user-supplied MQTT payload, photo, JWT or device command.
import mqtt from "mqtt";
import { randomUUID } from "node:crypto";
const url = "wss://i5660668.aka.ap-southeast-1.emqxsl.com:8084/mqtt";
const project = "https://xxcrnhzfhzzngzplapda.supabase.co";
const publishable = "sb_publishable_iS3K22hMZBEXvxCZcRLkPA_JIUIDceN";
const actions = new Set([
  "START_MACHINE",
  "SESSION_START",
  "OPEN_LID",
  "OBJECT_DETECTED",
  "CLOSE_LID",
  "CAPTURE_IMAGE",
  "METAL_DETECTED",
  "PLASTIC_DETECTED",
  "OTHER_DETECTED",
  "RESCAN_REQUIRED",
  "SCAN_FAILED",
  "DEPOSIT_COMPLETE",
  "CONTINUE_DEPOSIT",
  "END_SESSION",
  "CLAIM_REWARD",
  "CANCEL_SESSION",
  "SESSION_TIMEOUT",
  "MACHINE_IDLE",
  "SCAN_QR",
  "CAMERA_SELECTED",
  "UPLOAD_SELECTED",
  "ESP_CAPTURE_REQUESTED",
  "SKIP_REWARD",
  "RETURN_HOME",
]);
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function sanitize(input) {
  if (!actions.has(input?.action) || !uuid.test(input?.id))
    throw Error("event");
  const event = { id: input.id, action: input.action, test: true };
  for (const field of ["points", "count", "confidence"]) {
    const v = input[field];
    if (v !== undefined) {
      if (
        !Number.isFinite(v) ||
        v < 0 ||
        v > { points: 250, count: 5, confidence: 100 }[field]
      )
        throw Error("value");
      event[field] = v;
    }
  }
  return event;
}
async function deliver(mid, events, cfg) {
  const topic = "greenark/" + mid + "/test/events";
  const timeout = 1000 * Math.max(2, Math.min(30, Number(cfg.mqtt) || 5));
  const traces = [];
  const pending = new Map();
  const client = mqtt.connect(url, {
    username: process.env.MQTT_TEST_USERNAME,
    password: process.env.MQTT_TEST_PASSWORD,
    clean: true,
    protocolVersion: 5,
    clientId: "ga-test-" + randomUUID(),
    reconnectPeriod: 0,
    connectTimeout: timeout,
    queueQoSZero: false,
    rejectUnauthorized: true,
    wsOptions: { agent: globalAgent },
    properties: { maximumPacketSize: 4096 },
  });
  let timer, echoTimer;
  const work = async () => {
    await new Promise((resolve, reject) => {
      client.once("connect", resolve);
      client.once("error", reject);
      client.once("close", () => reject(Error("disconnected")));
    });
    client.on("error", () => {});
    const sent = new Map();
    client.on("packetsend", (packet) => {
      if (packet.cmd === "publish") {
        const trace = pending.get(packet.payload.toString());
        if (trace) {
          trace.publishedAt = Date.now();
          sent.set(packet.messageId, trace);
        }
      }
    });
    client.on("packetreceive", (packet) => {
      if (packet.cmd !== "puback" || packet.reasonCode >= 128) return;
      const trace = sent.get(packet.messageId);
      if (trace) {
        trace.ackAt = Date.now();
        trace.reasonCode = packet.reasonCode || 0;
      }
    });
    client.on("message", (t, msg, packet) => {
      if (t !== topic || packet.retain) return;
      // Only log a byte-identical echo of our own publication.
      const trace = pending.get(msg.toString());
      if (trace) trace.receivedAt = Date.now();
    });
    const subscribed = await client.subscribeAsync(topic, { qos: 1 }).then(
      (r) => r[0]?.qos <= 2,
      () => false,
    );
    for (const event of events) {
      const trace = {
        payload: { ...event, at: Date.now() },
        publishedAt: Date.now(),
      };
      const body = JSON.stringify(trace.payload);
      pending.set(body, trace);
      traces.push(trace);
      await client.publishAsync(topic, body, {
        qos: 1,
        retain: false,
        properties: { messageExpiryInterval: 8 },
      });
      if (!trace.ackAt) throw Error("missing acknowledgment");
    }
    if (subscribed && traces.some((r) => !r.receivedAt))
      await new Promise((r) => {
        echoTimer = setTimeout(r, 500);
      });
    return subscribed;
  };
  try {
    const subscribed = await Promise.race([
      work(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("timeout")), timeout);
      }),
    ]);
    return { topic, traces, subscribed };
  } finally {
    clearTimeout(timer);
    clearTimeout(echoTimer);
    client.end(true);
  }
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const fail = (code, reason) => res.status(code).json({ error: reason });
  if (req.method !== "POST") return fail(405, "POST required");
  const authorization = req.headers.authorization || "";
  if (!/^Bearer [A-Za-z0-9._-]+$/.test(authorization))
    return fail(401, "Sign in required");
  if (
    !req.headers["content-type"]?.startsWith("application/json") ||
    Number(req.headers["content-length"]) > 4096
  )
    return fail(400, "Invalid request");
  const { mid, events } = req.body || {};
  if (
    !/^[a-z][a-z0-9-]{1,38}$/.test(mid) ||
    typeof mid !== "string" ||
    !Array.isArray(events) ||
    events.length < 1 ||
    events.length > 6
  )
    return fail(400, "Invalid request");
  let clean;
  try {
    clean = events.map(sanitize);
  } catch {
    return fail(400, "Invalid event");
  }
  let cfg;
  try {
    const check = await fetch(project + "/rest/v1/rpc/test_event_access", {
      method: "POST",
      headers: {
        apikey: publishable,
        authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mid, amount: clean.length }),
      signal: AbortSignal.timeout(5000),
    });
    if (!check.ok) return fail(403, "Test access denied");
    cfg = await check.json();
    if (!cfg?.allowed) return fail(403, "Test access denied");
  } catch {
    return fail(503, "Authorization unavailable");
  }
  if (!process.env.MQTT_TEST_USERNAME || !process.env.MQTT_TEST_PASSWORD)
    return fail(503, "MQTT test login missing");
  try {
    for (const event of clean)
      if (event.action === "MACHINE_IDLE")
        event.ledOffSeconds = cfg.ledOff ?? 3;
    return res.status(200).json(await deliver(mid, clean, cfg));
  } catch (err) {
    console.warn("Test MQTT failure", err.code || "unconfirmed");
    // No automatic replay after an uncertain publish.
    return fail(502, "MQTT delivery unconfirmed");
  }
}
