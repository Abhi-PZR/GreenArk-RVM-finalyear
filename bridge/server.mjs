// Run a single instance alongside the broker clients, behind a TLS reverse proxy.
// No inbound WebSocket message can choose a broker topic or award points.
import { readFileSync } from "node:fs";
import { gateway } from "./gateway.mjs";
import { createClient } from "@supabase/supabase-js";
import { WebSocketServer } from "ws";
import mqtt from "mqtt";
const env = process.env;
for (const key of [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "MQTT_PASSWORD",
  "WEB_ORIGIN",
  "MQTT_HOST",
])
  if (!env[key]) throw Error("Missing " + key);
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const control = env.ENABLE_HARDWARE === "true",
  tokens = env.ENABLE_REWARDS === "true";
const machine = env.MACHINE_ID || "machine1";
if (!/^[a-z][a-z0-9-]{1,38}$/.test(machine)) throw Error("Invalid machine");
const client = mqtt.connect({
  host: env.MQTT_HOST,
  port: 8883,
  servername: env.MQTT_HOST,
  protocol: "mqtts",
  protocolVersion: 5,
  username: env.MQTT_USERNAME || "Greenark",
  password: env.MQTT_PASSWORD,
  ca: readFileSync(new URL("emqxsl-ca.pem", import.meta.url)),
  rejectUnauthorized: true,
  clean: true,
  queueQoSZero: false,
  reconnectPeriod: 5000,
  clientId: "greenark-bridge-" + machine,
});
const web = new WebSocketServer({
  host: "127.0.0.1",
  port: Number(env.PORT || 8787),
  maxPayload: 8192,
  verifyClient: ({ origin }) => origin === env.WEB_ORIGIN,
});
const poll = gateway({
  db,
  client,
  web,
  control,
  tokens,
  machine,
  cameraTest: env.ENABLE_CAMERA_TESTS === "true",
});
poll();
setInterval(poll, 4000);
