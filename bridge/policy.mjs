import { randomUUID } from "node:crypto";
const materials = ["metal", "other", "plastic"];
export function classify(scores, cfg) {
  if (
    !Array.isArray(scores) ||
    scores.length !== 3 ||
    scores.some((x) => !Number.isFinite(x) || x < 0 || x > 1) ||
    Math.abs(scores.reduce((a, b) => a + b, 0) - 1) > 0.001
  )
    return null;
  const [best, next] = [...scores].sort((a, b) => b - a);
  return best >= cfg.confidence / 100 && best - next >= cfg.margin / 100
    ? materials[scores.indexOf(best)]
    : null;
}
export function validSettings(c) {
  if (!c || typeof c !== "object") return false;
  const bounds = {
    lid: [3, 20],
    delay: [0.5, 5],
    settle: [0.2, 5],
    capture: [0, 5],
    inference: [3, 30],
    retry: [1, 10],
    position: [2, 15],
    tray: [0.5, 5],
    returnTime: [1, 10],
    reward: [3, 15],
    idle: [30, 300],
    openWait: [3, 60],
    turnWait: [3, 60],
    decision: [3, 90],
    claimWait: [5, 120],
    returnHome: [1, 15],
    thankYou: [1, 15],
    mqtt: [2, 30],
    reading: [1, 60],
    heartbeat: [5, 60],
    maximum: [1, 5],
    plastic: [0, 50],
    metal: [0, 50],
    confidence: [50, 100],
    margin: [0, 50],
    attempts: [1, 4],
    warning: [20, 90],
    overflow: [30, 95],
    critical: [40, 100],
    retries: [0, 5],
  };
  return (
    Object.entries(bounds).every(
      ([k, [min, max]]) =>
        Number.isFinite(c[k]) &&
        c[k] >= min &&
        c[k] <= max &&
        (["delay", "settle", "capture", "tray"].includes(k) ||
          Number.isInteger(c[k])),
    ) &&
    c.warning < c.overflow &&
    c.overflow < c.critical &&
    ["11", "26"].includes(c.model) &&
    ["tokens", "automatic", "maintenance", "lab", "esp"].every(
      (k) => typeof c[k] === "boolean",
    )
  );
}
export function packet(payload, ttl = 5000) {
  return { ...payload, commandId: randomUUID(), expiresAt: Date.now() + ttl };
}
export function isDrop(ctx, p) {
  return (
    ctx.phase === "tip" &&
    ctx.id === p.session &&
    ctx.capture === p.capture &&
    p.cycle === ctx.cycle &&
    ctx.material === p.material &&
    p.dropConfirmed === true &&
    p.trayHome === true &&
    p.lidClosed === true &&
    p.commandId === ctx.commandId &&
    p.event === "deposited"
  );
}
export function canClaim(ctx) {
  return (
    ctx.phase === "summary" &&
    ctx.points > 0 &&
    ctx.cfg.tokens === true &&
    !ctx.claim
  );
}
export function validImage(s) {
  return (
    typeof s === "string" &&
    s.length <= 360000 &&
    s.startsWith("/9j/") &&
    /^[a-zA-Z0-9+/]+={0,2}$/.test(s)
  );
}
