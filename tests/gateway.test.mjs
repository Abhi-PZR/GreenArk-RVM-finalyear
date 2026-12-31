import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import defaults from "../bridge/defaults.json" with { type: "json" };
import { gateway } from "../bridge/gateway.mjs";
const wait = () => new Promise((r) => setImmediate(r));
test("mock controller, camera, web client and database complete one physical confirmation exactly once", async () => {
  const web = new EventEmitter(),
    client = new EventEmitter(),
    ws = new EventEmitter(),
    machine = "machine1",
    prefix = "greenark/machine1/";
  const commands = [],
    seen = [],
    inserts = [];
  const station = {
    settings: { ...defaults, tokens: true },
    revision: 1,
    applied: 1,
    status: "Available",
    bins: [0, 0, 0, 0],
  };
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "abc" } } }) },
    from(name) {
      const q = {
        data: name === "machines" ? station : { role: "user" },
        select() {
          return this;
        },
        eq() {
          return this;
        },
        single() {
          return this;
        },
        update() {
          return this;
        },
        insert(x) {
          inserts.push([name, x]);
          this.data = x;
          return this;
        },
      };
      return q;
    },
  };
  ws.readyState = 1;
  ws.send = (s) => seen.push(JSON.parse(s));
  ws.close = () => {
    ws.readyState = 3;
  };
  client.connected = true;
  client.publish = (t, p, o) => {
    commands.push({ ...JSON.parse(p), topic: t, retained: o.retain });
  };
  const poll = gateway({
    db,
    client,
    web,
    control: true,
    tokens: true,
    machine,
  });
  await poll();
  const emit = async (t, p, retain = false) => {
    client.emit("message", prefix + t, JSON.stringify(p), { retain });
    await wait();
  };
  const send = async (p) => {
    ws.emit("message", JSON.stringify(p));
    await wait();
  };
  await emit("status", { applied: 1, status: "Available" });
  web.emit("connection", ws);
  await send({ machine, token: "test", operation: "join" });
  const join = commands.at(-1);
  assert.equal(join.action, "join");
  await emit("ack", { ...join, event: "ready", safe: true });
  await send({ cmd: "open" });
  const lid = commands.at(-1);
  assert.equal(lid.topic, prefix + "command/lid");
  for (const event of ["open", "detected", "capture"])
    await emit("ack", {
      ...lid,
      event,
      oneItem: true,
      lidClosed: true,
      capture: "frame",
    });
  await emit("image", { ...lid, capture: "frame", jpeg: "/9j/AAAA" });
  assert.equal(seen.at(-1).phase, "classify");
  await send({ cmd: "scores", capture: "frame", scores: [0.97, 0.01, 0.02] });
  const sort = commands.at(-1);
  assert.equal(sort.material, "metal");
  await emit("ack", { ...sort, event: "positioned" });
  const ack = {
    ...sort,
    event: "deposited",
    lidClosed: true,
    trayHome: true,
    dropConfirmed: true,
  };
  await emit("ack", ack, true);
  assert.equal(inserts.length, 1);
  await emit("ack", ack);
  await emit("ack", ack);
  assert.equal(inserts.length, 2);
  assert.equal(inserts[1][1].points, 5);
  await send({ cmd: "end" });
  await send({ cmd: "claim" });
  const reward = commands.at(-1);
  assert.equal(reward.topic, prefix + "command/reward");
  await emit("ack", {
    ...reward,
    event: "claimed",
    dispensed: true,
    safe: true,
  });
  assert.equal(seen.at(-1).phase, "claimed");
  assert.equal(ws.readyState, 3);
  assert.ok(commands.every((c) => c.retained === false));
});
