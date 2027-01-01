import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/test-events.js";
import { randomUUID } from "node:crypto";
const act = { action: "OPEN_LID", id: randomUUID() };
const request = {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: "Bearer local",
  },
  body: { mid: "machine1", events: [act] },
};
const run = async (req) => {
  const res = {
    setHeader() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(data) {
      this.data = data;
    },
  };
  await handler(req, res);
  return res;
};
test("Test event function rejects unsigned requests and arbitrary commands before network access", async () => {
  assert.equal((await run({ ...request, headers: {} })).code, 401);
  assert.equal((await run({ ...request, method: "GET" })).code, 405);
  for (const body of [
    { mid: "machine1/#", events: [act] },
    { mid: "machine1", events: [{ action: "FREEFORM", id: randomUUID() }] },
    { mid: "machine1", events: [{ ...act, points: -1 }] },
    { mid: "machine1", events: Array(7).fill(act) },
  ]) {
    assert.equal((await run({ ...request, body })).code, 400);
  }
});
test("Test event permissions are checked in Supabase before MQTT", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ allowed: false }),
  );
  const res = await run(request);
  assert.equal(res.code, 403);
  assert.equal(fetch.mock.calls.length, 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.match(url, /\/rpc\/test_event_access$/);
  assert.deepEqual(JSON.parse(init.body), { mid: "machine1", amount: 1 });
  assert.equal(JSON.stringify(res.data).includes("Bearer"), false);
});
