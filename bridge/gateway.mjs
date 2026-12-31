import defaults from "./defaults.json" with { type: "json" };
import { randomUUID } from "node:crypto";
import {
  classify,
  validSettings,
  isDrop,
  canClaim,
  packet,
  validImage,
} from "./policy.mjs";
export function gateway({
  db,
  client,
  web,
  control,
  tokens,
  machine,
  cameraTest = false,
}) {
  const prefix = "greenark/" + machine + "/";
  const sessions = new Map();
  let device,
    heartbeat = 0,
    configSent = 0;
  const now = () => new Date().toISOString();
  async function query(q) {
    const { data, error } = await q;
    if (error) throw Error(error.code || "Database unavailable");
    return data;
  }
  const persist = (patch) =>
    query(db.from("machines").update(patch).eq("id", machine));
  const record = (message) =>
    query(db.from("events").insert({ machine, message }));
  const update = (s, state) =>
    query(
      db.from("sessions").update({ state, updated_at: now() }).eq("id", s.id),
    );
  const monitors = new Set(),
    history = [];
  const fields = [
    "event",
    "action",
    "status",
    "material",
    "safe",
    "lidClosed",
    "trayHome",
    "dropConfirmed",
    "test",
    "revision",
    "applied",
    "ahead",
    "dispensed",
    "confidence",
    "points",
    "bytes",
    "bin",
  ];
  function trace(direction, topic, payload = {}) {
    if (!device?.settings.diagnostics) return;
    const details = {};
    for (const key of fields) {
      const value = payload[key];
      if (
        typeof value === "boolean" ||
        Number.isFinite(value) ||
        (typeof value === "string" && /^[a-z0-9 _-]{1,40}$/i.test(value))
      )
        details[key] = value;
    }
    if (topic === "image")
      details.bytes = Math.floor((payload.jpeg?.length || 0) * 0.75);
    if (
      topic === "bins" &&
      Array.isArray(payload.bins) &&
      payload.bins.length === 4 &&
      payload.bins.every(Number.isFinite)
    )
      details.bins = payload.bins;
    const row = {
      direction,
      topic: prefix + topic,
      details: JSON.stringify(details),
      at: Date.now(),
    };
    history.unshift(row);
    if (history.length > 150) history.pop();
    for (const m of monitors) send(m, { row });
  }
  async function readMachine() {
    const row = await query(
      db.from("machines").select().eq("id", machine).single(),
    );
    // Older installations predate the additional UI and decision timers.
    const settings = { ...row.settings };
    for (const key of [
      "openWait",
      "turnWait",
      "decision",
      "claimWait",
      "returnHome",
      "thankYou",
      "testAccess",
      "diagnostics",
    ]) {
      if (!(key in settings)) settings[key] = defaults[key];
    }
    return { ...row, settings };
  }
  function allowTest(cfg, member) {
    return (
      cameraTest &&
      client.connected &&
      !cfg.maintenance &&
      cfg.lab === true &&
      cfg.esp === true &&
      !member.suspended &&
      (member.role === "admin" ||
        (cfg.testAccess === "staff" && member.role === "staff"))
    );
  }
  function publish(topic, payload) {
    const test = topic === "command/capture" && payload.test === true;
    if (!client.connected || !(test ? cameraTest : control))
      throw Error("Offline");
    const msg = packet(payload);
    client.publish(prefix + topic, JSON.stringify(msg), {
      qos: 1,
      retain: false,
      properties: { messageExpiryInterval: 5 },
    });
    trace("TX", topic, msg);
    return msg.commandId;
  }
  function cmd(s, topic, extra = {}) {
    s.commandId = publish("command/" + topic, {
      session: s.id,
      revision: s.revision,
      cycle: s.cycle,
      ...extra,
    });
  }
  function send(s, obj) {
    if (s.ws.readyState === 1) s.ws.send(JSON.stringify(obj));
  }
  function phase(s, next, extra = {}) {
    s.phase = next;
    s.changed = Date.now();
    clearTimeout(s.deadline);
    const seconds =
      next === "ready"
        ? s.queued
          ? s.cfg.turnWait
          : s.cfg.openWait
        : next === "success" && s.count < s.cfg.maximum
          ? s.cfg.decision
          : next === "summary" && extra.rewardEnabled && s.points
            ? s.cfg.claimWait
            : 0;
    s.expires = seconds ? s.changed + seconds * 1000 : 0;
    send(s, { session: s.id, phase: next, ...extra });
    if (seconds) {
      const expires = s.expires;
      s.deadline = setTimeout(
        () =>
          enqueue(s, () => {
            if (s.expires === expires && s.phase === next) return expire(s);
          }),
        seconds * 1000,
      );
      s.deadline.unref?.();
    }
  }
  async function leave(s, notice) {
    send(s, { exit: true, notice });
    return stop(s);
  }
  async function expire(s) {
    if (s.phase === "success") return summary(s);
    return leave(
      s,
      s.phase === "summary"
        ? "Claim window closed. Your points are saved."
        : "Session expired due to inactivity.",
    );
  }
  async function stop(s, reason) {
    if (s.closed) return;
    s.closed = true;
    clearTimeout(s.deadline);
    monitors.delete(s);
    clearTimeout(s.authWait);
    sessions.delete(s.id);
    if (reason) send(s, { error: reason });
    s.ws.close();
    if (s.registered) {
      // A controller must confirm a safe release before another active session.
      if (
        (["waiting", "ended", "summary", "ready", "success"].includes(
          s.phase,
        ) &&
          !s.claim) ||
        s.phase === "ended"
      )
        await update(s, "ended");
      else {
        await update(s, "fault");
        await record("Session interrupted · controller clearance required");
      }
      if (s.phase !== "ended" && !s.releasing && control && client.connected)
        cmd(s, "session", { action: "cancel" });
    }
  }
  function enqueue(s, fn) {
    s.tasks = s.tasks
      .then(() => {
        if (!s.closed) return fn();
      })
      .catch(() => stop(s, "Session stopped. Check machine status."))
      .catch(() => console.warn("Session cleanup requires review"));
  }
  const fresh = (revision = device?.revision) =>
    control &&
    client.connected &&
    device &&
    validSettings(device.settings) &&
    revision === device.applied &&
    Date.now() - heartbeat < device.settings.heartbeat * 3000;
  async function userFor(id) {
    return query(db.from("profiles").select().eq("id", id).single());
  }
  async function init(s, p) {
    if (
      p.machine !== machine ||
      !["monitor", "test", "join"].includes(p.operation) ||
      typeof p.token !== "string"
    )
      return stop(s, "Live operation unavailable");
    const {
      data: { user },
    } = await db.auth.getUser(p.token);
    if (!user) return stop(s, "Sign in again");
    const member = await userFor(user.id);
    if (member.suspended || s.ws.readyState !== 1)
      return stop(s, "Access unavailable");
    const station = await readMachine();
    if (s.ws.readyState !== 1) return stop(s);
    clearTimeout(s.authWait);
    s.owner = user.id;
    s.cfg = station.settings;
    s.revision = station.revision;
    if (p.operation === "monitor") {
      if (member.role !== "admin" || !s.cfg.diagnostics)
        return stop(s, "Diagnostics unavailable");
      monitors.add(s);
      send(s, { history, online: client.connected });
      return;
    }
    if (p.operation === "test") {
      if (
        !allowTest(s.cfg, member) ||
        sessions.size ||
        (control && (!fresh(s.revision) || station.status !== "Available"))
      )
        return stop(
          s,
          "Camera test unavailable. Check access, bridge settings and machine activity.",
        );
      sessions.set(s.id, s);
      s.deadline = setTimeout(
        () => enqueue(s, () => stop(s, "Camera did not respond in time.")),
        15000,
      );
      s.deadline.unref?.();
      s.phase = "test";
      s.capture = randomUUID();
      publish("command/capture", {
        test: true,
        session: s.id,
        capture: s.capture,
      });
      return;
    }
    if (!validSettings(s.cfg) || !fresh(s.revision)) return stop(s, "Offline");
    sessions.set(s.id, s);
    if (!s.cfg.automatic || s.cfg.maintenance)
      return stop(s, "Machine unavailable");
    // A real deposit takes priority over a bench capture.
    for (const other of sessions.values()) {
      if (other.phase === "test")
        await stop(other, "Machine requested for a deposit.");
    }
    await query(
      db
        .from("sessions")
        .insert({ id: s.id, machine, owner: s.owner, state: "waiting" }),
    );
    s.registered = true;
    phase(s, "waiting");
    cmd(s, "session", { action: "join" });
  }
  async function input(s, p) {
    if (!s.owner) return init(s, p);
    if (!s.registered) return stop(s, "Capture only");
    if (
      !fresh(s.revision) ||
      device.settings.maintenance ||
      (await userFor(s.owner)).suspended
    )
      return stop(s, "Machine or account unavailable");
    if (s.expires && Date.now() >= s.expires) return expire(s);
    if (["ready", "success"].includes(s.phase)) {
      if (p.cmd === "open" && s.count < s.cfg.maximum) {
        s.cycle = randomUUID();
        s.capture = null;
        s.seenCaptures = new Set();
        s.material = null;
        s.attempts = 0;
        phase(s, "pending");
        cmd(s, "lid", { action: "open" });
        return;
      }
      if (p.cmd === "end") {
        if (!s.count) return leave(s);
        await summary(s);
        return;
      }
    }
    if (
      p.cmd === "scores" &&
      s.phase === "classify" &&
      p.capture === s.capture
    ) {
      const prediction = classify(p.scores, s.cfg);
      trace("AI", "classification", {
        material: prediction || "rescan",
        confidence: prediction
          ? Math.round(Math.max(...p.scores) * 1000) / 10
          : undefined,
      });
      if (!prediction) {
        if (s.attempts >= s.cfg.attempts)
          return stop(s, "Uncertain item. Staff assistance required.");
        const previous = s.capture;
        s.capture = null;
        phase(s, "capture");
        cmd(s, "session", { action: "rescan", capture: previous });
        return;
      }
      s.material = prediction;
      phase(s, "position");
      cmd(s, "sort", { material: s.material, capture: s.capture });
      return;
    }
    if (p.cmd === "claim" && tokens && canClaim(s)) {
      s.claim = randomUUID();
      await query(
        db.from("claims").insert({
          id: s.claim,
          session: s.id,
          owner: s.owner,
          machine,
          state: "requested",
        }),
      );
      phase(s, "pending");
      cmd(s, "reward", { claim: s.claim });
      return;
    }
    return stop(s, "Command not available");
  }
  async function summary(s) {
    await update(s, "claim");
    phase(s, "summary", { rewardEnabled: tokens && s.cfg.tokens });
    if (!tokens || !s.cfg.tokens || !s.points) {
      s.releasing = true;
      cmd(s, "session", { action: "release" });
    }
  }
  async function event(s, topic, p) {
    if (topic === "image") {
      if (
        !["test", "capture"].includes(s.phase) ||
        p.capture !== s.capture ||
        !s.capture ||
        !validImage(p.jpeg)
      )
        return;
      if (s.phase === "test") {
        const [station, member] = await Promise.all([
          readMachine(),
          userFor(s.owner),
        ]);
        if (!allowTest(station.settings, member))
          return stop(s, "Camera test disabled");
        send(s, { image: "data:image/jpeg;base64," + p.jpeg });
        return stop(s);
      }
      phase(s, "classify", {
        image: "data:image/jpeg;base64," + p.jpeg,
        capture: s.capture,
      });
      return;
    }
    if (
      topic === "camera/error" &&
      p.capture === s.capture &&
      s.phase === "test"
    )
      return stop(s, "Camera capture failed. Check the camera and JPEG size.");
    if (
      topic === "error" ||
      (topic === "camera/error" &&
        s.phase === "capture" &&
        s.capture &&
        s.capture === p.capture)
    ) {
      return stop(s, "Machine fault. Contact staff.");
    }
    if (topic !== "ack" || !s.registered) return;
    if (
      s.releasing &&
      p.event === "released" &&
      p.safe === true &&
      s.phase === "summary" &&
      p.commandId === s.commandId
    ) {
      s.phase = "ended";
      return stop(s);
    }
    if (
      p.event === "queued" &&
      s.phase === "waiting" &&
      p.commandId === s.commandId
    ) {
      if (p.ahead > 0) s.queued = true;
      phase(s, "waiting", { position: p.ahead });
      return;
    }
    if (
      p.event === "ready" &&
      s.phase === "waiting" &&
      p.safe === true &&
      p.commandId === s.commandId
    ) {
      await update(s, "active");
      phase(s, "ready", { queued: !!s.queued });
      return;
    }
    if (
      p.event === "claimed" &&
      s.claim &&
      s.phase === "pending" &&
      p.claim === s.claim &&
      p.commandId === s.commandId &&
      p.dispensed === true &&
      p.safe === true
    ) {
      await query(
        db.from("claims").update({ state: "dispensed" }).eq("id", s.claim),
      );
      phase(s, "claimed");
      s.phase = "ended";
      return stop(s);
    }
    if (!s.cycle || s.cycle !== p.cycle || p.commandId !== s.commandId) return;
    if (p.event === "open" && s.phase === "pending" && !s.claim)
      phase(s, "open");
    if (p.event === "empty" && s.phase === "open" && p.lidClosed === true) {
      if (s.count) return summary(s);
      s.phase = "ready";
      return leave(s, "Lid closed. No item detected.");
    }
    if (p.event === "detected" && s.phase === "open") phase(s, "detected");
    if (
      p.event === "capture" &&
      ["detected", "capture"].includes(s.phase) &&
      p.lidClosed === true &&
      p.oneItem === true &&
      typeof p.capture === "string" &&
      p.capture.length > 0 &&
      p.capture.length <= 100 &&
      !s.capture &&
      !s.seenCaptures.has(p.capture)
    ) {
      s.seenCaptures.add(p.capture);
      s.attempts++;
      s.capture = p.capture;
      phase(s, "capture");
    }
    if (
      p.event === "positioned" &&
      s.phase === "position" &&
      p.capture === s.capture
    )
      phase(s, "tip");
    if (isDrop(s, p)) {
      // Only confirmed drops reach this insert. A cycle UUID can be credited once.
      const deposit = {
        id: s.cycle,
        machine,
        owner: s.owner,
        material: s.material,
        session: s.id,
        points: s.material === "other" ? 0 : s.cfg[s.material],
      };
      const row = await query(
        db.from("deposits").insert(deposit).select().single(),
      );
      trace("DB", "deposit", { material: row.material, points: row.points });
      s.count++;
      s.points += row.points;
      phase(s, "success", { deposit: row });
      if (s.count >= s.cfg.maximum) await summary(s);
    }
  }
  web.on("connection", (ws) => {
    const s = {
      ws,
      id: randomUUID(),
      tasks: Promise.resolve(),
      count: 0,
      points: 0,
      changed: Date.now(),
      since: Date.now(),
    };
    s.authWait = setTimeout(() => ws.close(), 10000);
    ws.on("message", (data) => {
      enqueue(s, () => input(s, JSON.parse(data)));
    });
    ws.on("error", () => ws.close());
    ws.on("close", () => enqueue(s, () => stop(s)));
  });
  client.on("connect", () => {
    client.subscribe(
      [
        "ack",
        "status",
        "bins",
        "image",
        "error",
        "camera/status",
        "camera/error",
        "sensors",
      ].map((t) => prefix + t),
      { qos: 1 },
    );
  });
  client.on("error", (err) => console.warn("MQTT unavailable", err.code));
  client.on("offline", () => {
    heartbeat = 0;
    for (const s of sessions.values())
      enqueue(s, () => stop(s, "Machine disconnected"));
  });
  client.on("message", (topic, data, meta) => {
    if (meta.retain || data.length > 370000 || !topic.startsWith(prefix))
      return;
    const type = topic.slice(prefix.length);
    let p;
    try {
      p = JSON.parse(data);
    } catch {
      return;
    }
    if (!p || typeof p !== "object") return;
    trace("RX", type, p);
    if (
      type === "status" &&
      device &&
      ["Available", "Busy", "Fault", "Offline"].includes(p.status)
    ) {
      heartbeat =
        p.status === "Fault" || p.status === "Offline" ? 0 : Date.now();
      persist({
        status: p.status,
        last_seen: heartbeat ? now() : null,
        ...(p.applied === device.revision ? { applied: p.applied } : {}),
      }).catch(() => {
        heartbeat = 0;
      });
      if (!heartbeat)
        for (const s of sessions.values())
          if (s.phase !== "test") enqueue(s, () => stop(s, "Machine offline"));
    }
    if (
      type === "bins" &&
      device &&
      Array.isArray(p.bins) &&
      p.bins.length === 4 &&
      p.bins.every((x) => Number.isInteger(x) && x >= 0 && x <= 100)
    ) {
      const levels = [
        device.settings.warning ?? 80,
        device.settings.overflow ?? 85,
        device.settings.critical ?? 90,
      ];
      p.bins.forEach((n, i) => {
        if (levels.some((l) => device.bins[i] < l && n >= l))
          record(
            "Cleaning alert · " +
              ["Plastic", "Metal", "Other", "Substitute"][i] +
              " " +
              n +
              "%",
          ).catch(() => {});
      });
      device.bins = p.bins;
      persist({
        bins: p.bins,
        assigned: ["metal", "plastic", "other"].includes(p.assigned)
          ? p.assigned
          : null,
      }).catch(() => {});
    }
    const s = sessions.get(p.session);
    if (s) enqueue(s, () => event(s, type, p));
  });
  let polling = false;
  async function poll() {
    if (polling) return;
    polling = true;
    try {
      device = await readMachine();
      if (!device.settings.diagnostics) history.length = 0;
      for (const m of monitors) {
        const member = await userFor(m.owner);
        if (
          !device.settings.diagnostics ||
          member.role !== "admin" ||
          member.suspended ||
          Date.now() - m.since > 3600000
        )
          await stop(m, "Diagnostics access ended");
        else send(m, { online: client.connected });
      }
      if (
        control &&
        sessions.size === 0 &&
        client.connected &&
        validSettings(device.settings) &&
        device.revision !== device.applied &&
        Date.now() - configSent > 15000
      ) {
        publish("config/set", {
          revision: device.revision,
          settings: device.settings,
        });
        configSent = Date.now();
      }
      for (const s of sessions.values()) {
        if (s.phase === "test") {
          if (!allowTest(device.settings, await userFor(s.owner)))
            enqueue(s, () => stop(s, "Camera test disabled"));
          continue;
        }
        const limit =
          s.phase === "waiting"
            ? 3600
            : s.phase === "classify"
              ? s.cfg.inference
              : ["ready", "success"].includes(s.phase)
                ? Math.max(
                    s.cfg.idle,
                    s.cfg.openWait,
                    s.cfg.turnWait,
                    s.cfg.decision,
                  ) + 5
                : s.phase === "summary"
                  ? s.cfg.claimWait + 5
                  : Math.max(
                      15,
                      s.cfg.mqtt +
                        s.cfg.lid +
                        s.cfg.delay +
                        s.cfg.capture +
                        s.cfg.settle +
                        s.cfg.tray +
                        s.cfg.position +
                        s.cfg.returnTime +
                        s.cfg.reward,
                    );
        if (
          !fresh(s.revision) ||
          device.settings.maintenance ||
          Date.now() - s.changed > limit * 1000 ||
          Date.now() - s.since > 3600000
        )
          enqueue(s, () => stop(s, "Session timed out"));
      }
    } catch {
      device = null;
      for (const m of monitors) await stop(m, "Diagnostics unavailable");
    } finally {
      polling = false;
    }
  }
  return poll;
}
