// Run on the owner's computer. No network access and no secrets on stdout.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const path = (name) => fileURLToPath(new URL(name, import.meta.url));
const random = () => randomBytes(32).toString("hex");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const device = { camera: random(), controller: random() };
const mqtt = { camera: random(), controller: random(), "web-wake": random() };
const files = {
  "private/emqx.csv":
    "username,password\n" +
    Object.entries(mqtt)
      .map(([kind, value]) => "machine1-" + kind + "," + value)
      .join("\n") +
    "\n",
  "private/pair.sql": `-- Owner only. Pairing keeps all actuator permissions disabled.
begin;
insert into greenark_iot.provision(machine,controller_hash,camera_hash,wake_password)
values ('machine1',decode('${hash(device.controller)}','hex'),decode('${hash(device.camera)}','hex'),'${mqtt["web-wake"]}');
commit;
`,
};
for (const kind of Object.keys(device)) {
  files["include/" + kind + "_secrets.h"] = `#pragma once
#define MACHINE_ID "machine1"
#define WIFI_SSID ""
#define WIFI_PASSWORD ""
#define DEVICE_SECRET "${device[kind]}"
#define MQTT_PASSWORD "${mqtt[kind]}"
#define ALLOW_AUTOMATIC_CAPTURE false
`;
}
for (const name of Object.keys(files)) {
  if (existsSync(path(name)))
    throw Error("Existing pairing file. Refusing to overwrite " + name);
}
mkdirSync(path("private"), { recursive: true, mode: 0o700 });
for (const [name, data] of Object.entries(files)) {
  writeFileSync(path(name), data, { flag: "wx", mode: 0o600 });
}
console.log(
  "Created two device headers, private/emqx.csv and private/pair.sql. Keep them private. Follow direct/README.md.",
);
