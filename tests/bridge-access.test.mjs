import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import defaults from "../bridge/defaults.json" with { type: "json" };
import { gateway } from "../bridge/gateway.mjs";
const flush = () => new Promise((resolve) => setImmediate(resolve));
const machine = "machine1",
  prefix = "greenark/" + machine + "/";
async function harness({
  control = false,
  cameraTest = true,
  role = "admin",
  cfg = {},
} = {}) {
  const station = {
    settings: { ...defaults, esp: true, lab: true, tokens: true, ...cfg },
    status: "Available",
    revision: 1,
    applied: 1,
    bins: [0, 0, 0, 0],
  };
  const profile = { role, suspended: false };
  const writes = [],
    packets = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "abc" } } }) },
    from(name) {
      const query = {
        data: name === "machines" ? station : profile,
        eq() {
          return this;
        },
        select() {
          return this;
        },
        single() {
          return this;
        },
        insert(x) {
          writes.push([name, x]);
          this.data = x;
          return this;
        },
        update(x) {
          writes.push([name, x]);
          return this;
        },
      };
      return query;
    },
  };
  const client = new EventEmitter(),
    web = new EventEmitter();
  client.connected = true;
  client.publish = (topic, body) =>
    packets.push({ ...JSON.parse(body), topic });
  const poll = gateway({
    client,
    web,
    machine,
    control,
    tokens: true,
    cameraTest,
    db,
  });
  await poll();
  async function receive(topic, payload, retain = false) {
    client.emit("message", prefix + topic, JSON.stringify(payload), { retain });
    await flush();
  }
  async function open(operation) {
    const socket = new EventEmitter(),
      messages = [];
    socket.readyState = 1;
    socket.send = (text) => messages.push(JSON.parse(text));
    socket.close = () => {
      socket.readyState = 3;
    };
    web.emit("connection", socket);
    async function send(msg) {
      socket.emit("message", JSON.stringify(msg));
      await flush();
    }
    await send({ operation, machine, token: "mock-token" });
    return { socket, messages, send };
  }
  if (control) await receive("status", { status: "Available", applied: 1 });
  return { open, receive, packets, writes, poll, profile, station };
}
test("bench camera works without a controller and never initiates a deposit", async () => {
  const h = await harness();
  const monitor = await h.open("monitor");
  const user = await h.open("test");
  assert.equal(h.packets.length, 1);
  const p = h.packets[0];
  assert.equal(p.topic, prefix + "command/capture");
  assert.equal(p.test, true);
  const frame = { ...p, jpeg: "/9j/AAAA", password: "mock-secret" };
  await h.receive("image", frame, true);
  await h.receive("image", { ...frame, capture: "different" });
  assert.equal(user.messages.length, 0);
  await h.receive("image", frame);
  assert.equal(user.messages[0].image, "data:image/jpeg;base64,/9j/AAAA");
  assert.equal(user.socket.readyState, 3);
  assert.equal(h.writes.length, 0);
  assert.equal(h.packets.length, 1);
  const log = JSON.stringify(monitor.messages);
  assert.ok(log.includes("command/capture") && log.includes("bytes"));
  for (const field of [
    p.session,
    p.capture,
    "/9j/",
    "mock-secret",
    "mock-token",
  ])
    assert.ok(!log.includes(field));
  h.profile.role = "user";
  await h.poll();
  assert.equal(monitor.socket.readyState, 3);
});
test("test capture requires both switches, bridge gate and authorized role", async () => {
  for (const cfg of [
    { role: "user" },
    { role: "staff" },
    { cameraTest: false },
    { cfg: { esp: false } },
    { cfg: { lab: false } },
    { cfg: { maintenance: true } },
  ]) {
    const h = await harness(cfg);
    assert.equal((await h.open("test")).socket.readyState, 3);
    assert.equal(h.packets.length, 0);
  }
  const h = await harness({ role: "staff", cfg: { testAccess: "staff" } });
  assert.equal((await h.open("monitor")).socket.readyState, 3);
  const t = await h.open("test");
  assert.equal(h.packets.length, 1);
  h.station.settings.esp = false;
  await h.receive("image", { ...h.packets[0], jpeg: "/9j/AAAA" });
  assert.ok(!t.messages.some((x) => x.image));
  assert.equal(t.socket.readyState, 3);
});
test("turn timer starts after the queued user gains access, server releases on timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const h = await harness({
    control: true,
    cfg: { turnWait: 5, openWait: 10 },
  });
  const u = await h.open("join"),
    p = h.packets[0];
  await h.receive("ack", { ...p, event: "queued", ahead: 1 });
  t.mock.timers.tick(9000);
  await flush();
  assert.equal(u.socket.readyState, 1);
  await h.receive("ack", { ...p, event: "ready", safe: true });
  assert.equal(u.messages.at(-1).queued, true);
  t.mock.timers.tick(4999);
  await flush();
  assert.equal(u.socket.readyState, 1);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(u.messages.at(-1).exit, true);
  assert.equal(h.packets.at(-1).action, "cancel");
  assert.equal(h.writes.at(-1)[1].state, "ended");
});
test("empty, safely closed lid exits without reward or deposit", async () => {
  const h = await harness({ control: true });
  const u = await h.open("join");
  await h.receive("ack", { ...h.packets.at(-1), event: "ready", safe: true });
  await u.send({ cmd: "open" });
  await h.receive("ack", { ...h.packets.at(-1), event: "open" });
  await h.receive("ack", {
    ...h.packets.at(-1),
    event: "empty",
    lidClosed: true,
  });
  assert.ok(u.messages.at(-1).exit);
  assert.equal(h.packets.at(-1).action, "cancel");
  assert.ok(!u.messages.some((x) => x.phase === "summary"));
  assert.ok(!h.writes.some(([k]) => k === "claims" || k === "deposits"));
});
test("decision and claim deadlines preserve credit without issuing a token", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const h = await harness({ control: true });
  const u = await h.open("join");
  await h.receive("ack", { ...h.packets.at(-1), event: "ready", safe: true });
  await u.send({ cmd: "open" });
  const lid = h.packets.at(-1);
  for (const event of ["open", "detected", "capture"])
    await h.receive("ack", {
      ...lid,
      event,
      lidClosed: true,
      oneItem: true,
      capture: "new",
    });
  await h.receive("image", { ...lid, capture: "new", jpeg: "/9j/AAAA" });
  await u.send({ cmd: "scores", scores: [0.02, 0.03, 0.95], capture: "new" });
  const sort = h.packets.at(-1);
  await h.receive("ack", { ...sort, event: "positioned" });
  await h.receive("ack", {
    ...sort,
    event: "deposited",
    lidClosed: true,
    trayHome: true,
    dropConfirmed: true,
  });
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(u.messages.at(-1).phase, "summary");
  t.mock.timers.tick(15000);
  await flush();
  assert.equal(u.messages.at(-1).exit, true);
  assert.equal(h.writes.filter(([k]) => k === "deposits").length, 1);
  assert.ok(!h.writes.some(([k]) => k === "claims"));
  assert.equal(h.packets.at(-1).action, "cancel");
});
test("a low-confidence rescan rejects old images until the new camera acknowledgement", async () => {
  const h = await harness({ control: true, cfg: { lab: false, esp: false } });
  const u = await h.open("join");
  await h.receive("ack", { ...h.packets.at(-1), event: "ready", safe: true });
  await u.send({ cmd: "open" });
  const lid = h.packets.at(-1);
  for (const event of ["open", "detected", "capture"])
    await h.receive("ack", {
      ...lid,
      event,
      lidClosed: true,
      oneItem: true,
      capture: "old",
    });
  const image = { ...lid, capture: "old", jpeg: "/9j/AAAA" };
  await h.receive("image", image);
  await u.send({ cmd: "scores", scores: [0.3, 0.3, 0.4], capture: "old" });
  const rescan = h.packets.at(-1);
  assert.equal(rescan.action, "rescan");
  await h.receive("image", image);
  await h.receive("ack", {
    ...rescan,
    event: "capture",
    lidClosed: true,
    oneItem: true,
    capture: "old",
  });
  await h.receive("image", image);
  assert.equal(u.messages.filter((m) => m.image).length, 1);
  await h.receive("ack", {
    ...rescan,
    event: "capture",
    lidClosed: true,
    oneItem: true,
    capture: "new",
  });
  await h.receive("image", { ...image, capture: "new" });
  assert.equal(u.messages.filter((m) => m.image).length, 2);
  await u.send({ cmd: "scores", scores: [0, 1, 0], capture: "new" });
  assert.equal(h.packets.at(-1).material, "other");
});
