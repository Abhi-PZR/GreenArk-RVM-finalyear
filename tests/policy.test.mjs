import test from "node:test";
import assert from "node:assert/strict";
import {
  canClaim,
  classify,
  packet,
  isDrop,
  validSettings,
} from "../bridge/policy.mjs";
test("reject uncertain or malformed scores", () => {
  const cfg = { confidence: 80, margin: 15 };
  for (const p of [
    null,
    [],
    [NaN, 0, 1],
    [0, 0, 2],
    [0.51, 0.49, 0],
    [0, 0, 0],
  ])
    assert.equal(classify(p, cfg), null);
  assert.equal(classify([0.82, 0.1, 0.08], cfg), "metal");
  assert.equal(classify([0.04, 0.94, 0.02], cfg), "other");
  assert.equal(classify([0, 0, 1], cfg), "plastic");
});
test("no points before the matching safe drop", () => {
  const a = {
    id: "s",
    cycle: "a",
    phase: "tip",
    capture: "b",
    commandId: "cmd",
    material: "plastic",
  };
  const drop = {
    session: "s",
    cycle: "a",
    event: "deposited",
    capture: "b",
    commandId: "cmd",
    material: "plastic",
    dropConfirmed: true,
    lidClosed: true,
    trayHome: true,
  };
  assert.ok(isDrop(a, drop));
  for (const k in drop) assert.ok(!isDrop(a, { ...drop, [k]: false }));
  assert.ok(!isDrop({ ...a, phase: "success" }, drop));
});
test("only a completed, eligible session can claim once", () => {
  let ctx = { points: 3, phase: "summary", cfg: { tokens: true } };
  assert.ok(canClaim(ctx));
  assert.ok(!canClaim({ ...ctx, claim: "old" }));
  assert.ok(!canClaim({ ...ctx, points: 0 }));
});
test("commands expire and have unique identifiers", () => {
  assert.notEqual(packet({}).commandId, packet({}).commandId);
  assert.ok(packet({}).expiresAt > Date.now());
  assert.equal(validSettings({ lid: 0 }), false);
});
import defaults from "../bridge/defaults.json" with { type: "json" };
test("timing policy and trigger boundaries", () => {
  assert.ok(validSettings(defaults));
  assert.ok(validSettings({ ...defaults, lid: 3 }));
  for (const changes of [
    { lid: 2 },
    { overflow: 81, warning: 82 },
    { maximum: 6 },
    { tokens: "true" },
    { plastic: -1 },
    { settle: 0 },
  ])
    assert.ok(!validSettings({ ...defaults, ...changes }));
});
