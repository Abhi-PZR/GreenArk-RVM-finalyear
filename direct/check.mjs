// Owner-run connectivity test on an idle bench. No database or motion requests.
import mqtt from "mqtt";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
const host = "i5660668.aka.ap-southeast-1.emqxsl.com";
const passwords = new Map(
  readFileSync(new URL("private/emqx.csv", import.meta.url), "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(",")),
);
const clients = [];
async function login(role) {
  const username = "machine1-" + role;
  const password = passwords.get(username);
  if (!password) throw Error("Missing account " + username);
  const client = await mqtt.connectAsync(
    role === "web-wake"
      ? "wss://" + host + ":8084/mqtt"
      : "mqtts://" + host + ":8883",
    {
      username,
      password,
      clientId: "ga-preflight-" + randomUUID(),
      protocolVersion: 5,
      clean: true,
      connectTimeout: 8000,
      reconnectPeriod: 0,
      rejectUnauthorized: true,
    },
  );
  clients.push(client);
  return client;
}
try {
  const web = await login("web-wake");
  for (const role of ["camera", "controller"]) {
    const device = await login(role);
    const topic = "greenark/machine1/wake/" + role;
    const grant = await device.subscribeAsync(topic, { qos: 1 });
    if (grant[0]?.qos > 2) throw Error("Subscription denied for " + role);
    let resolve;
    const delivery = new Promise((r) => (resolve = r));
    device.on("message", (name, data, packet) => {
      if (name === topic && !packet.retain && data.toString() === "check")
        resolve();
    });
    let timer;
    try {
      await Promise.race([
        Promise.all([
          web.publishAsync(topic, "check", {
            qos: 1,
            retain: false,
            properties: { messageExpiryInterval: 3 },
          }),
          delivery,
        ]),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(Error("Delivery timed out for " + role)),
            6000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    console.log("PASS WSS to TLS delivery on " + topic);
  }
} catch (e) {
  console.error(
    "Check EMQX logins, network and topic permissions.",
    e.code || e.message,
  );
  process.exitCode = 1;
} finally {
  await Promise.all(clients.map((c) => c.endAsync(true)));
}
