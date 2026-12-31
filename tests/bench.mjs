// Loopback-only controller, broker and database doubles for connected.py.
// The web socket, gateway, MQTT.js client and browser classifier are real.
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import mqtt from "mqtt";
import mqttPacket from "mqtt-packet";
import { gateway } from "../bridge/gateway.mjs";
import defaults from "../bridge/defaults.json" with { type: "json" };

const jpeg = readFileSync(process.argv[2]).toString("base64");
if (!jpeg.startsWith("/9j/") || jpeg.length > 360000)
  throw Error("Supply a small JPEG");
const machine = "machine1",
  prefix = "greenark/" + machine + "/";
const device = {
  id: machine,
  name: "Machine 1",
  settings: { ...defaults, lab: false, esp: false, tokens: true },
  revision: 1,
  applied: 1,
  status: "Available",
  bins: [64, 40, 20, 0],
};
const db = {
  auth: {
    getUser: async (token) => ({
      data: { user: token === "local-test" ? { id: "test-user" } : null },
    }),
  },
  from(name) {
    return {
      data: name === "machines" ? device : { role: "user" },
      eq() {
        return this;
      },
      select() {
        return this;
      },
      single() {
        return this;
      },
      update() {
        return this;
      },
      insert(x) {
        this.data = x;
        return this;
      },
    };
  },
};
const broker = createServer((socket) => {
  const parser = mqttPacket.parser({ protocolVersion: 5 });
  const write = (p) =>
    socket.write(mqttPacket.generate(p, { protocolVersion: 5 }));
  const send = (topic, payload) =>
    write({
      cmd: "publish",
      qos: 0,
      topic: prefix + topic,
      payload: JSON.stringify(payload),
    });
  const heartbeat = () => send("status", { applied: 1, status: "Available" });
  const ticker = setInterval(heartbeat, 3000);
  socket.on("close", () => clearInterval(ticker));
  socket.on("data", (b) => parser.parse(b));
  parser.on("packet", (p) => {
    if (p.cmd === "connect")
      write({ cmd: "connack", reasonCode: 0, sessionPresent: false });
    if (p.cmd === "pingreq") write({ cmd: "pingresp" });
    if (p.cmd === "subscribe") {
      write({
        cmd: "suback",
        granted: p.subscriptions.map(() => 1),
        messageId: p.messageId,
      });
      heartbeat();
    }
    if (p.cmd !== "publish") return;
    if (p.qos === 1)
      write({ cmd: "puback", messageId: p.messageId, reasonCode: 0 });
    const msg = JSON.parse(p.payload),
      ack = (event, details = {}) => send("ack", { ...msg, event, ...details });
    console.log(p.topic, msg.material || msg.action || "");
    if (msg.action === "join") ack("ready", { safe: true });
    if (msg.action === "open") {
      const capture = randomUUID();
      ack("open");
      setTimeout(() => ack("detected"), 450);
      setTimeout(() => {
        ack("capture", { capture, lidClosed: true, oneItem: true });
        send("image", { session: msg.session, capture, jpeg });
      }, 1000);
    }
    if (p.topic === prefix + "command/sort") {
      ack("positioned");
      setTimeout(
        () =>
          ack("deposited", {
            lidClosed: true,
            trayHome: true,
            dropConfirmed: true,
          }),
        350,
      );
    }
    if (p.topic === prefix + "command/reward")
      ack("claimed", { dispensed: true, safe: true });
  });
});
broker.listen(0, "127.0.0.1");
await once(broker, "listening");
const web = new WebSocketServer({
  host: "127.0.0.1",
  port: 4181,
  path: "/bridge",
  maxPayload: 8192,
  verifyClient: ({ origin }) => origin === "http://127.0.0.1:4180",
});
const client = mqtt.connect({
  protocol: "mqtt",
  host: "127.0.0.1",
  port: broker.address().port,
  protocolVersion: 5,
  reconnectPeriod: 0,
});
const poll = gateway({ db, web, client, machine, control: true, tokens: true });
await poll();
await once(client, "message");
console.log("local bench ready");
