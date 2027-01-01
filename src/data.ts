import { createClient } from "@supabase/supabase-js";
import { createContext, useContext } from "react";
export const db = createClient(
  import.meta.env.VITE_SUPABASE_URL ||
    "https://xxcrnhzfhzzngzplapda.supabase.co",
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    "sb_publishable_iS3K22hMZBEXvxCZcRLkPA_JIUIDceN",
  __OFFLINE_DEMO__
    ? {
        auth: {
          autoRefreshToken: false,
          detectSessionInUrl: false,
          persistSession: false,
        },
      }
    : undefined,
);
export const bridge = import.meta.env.VITE_BRIDGE_URL;
export const directMode = !__OFFLINE_DEMO__ && !bridge;
export const cameraOnline = (m: Machine) =>
  !!m.camera_seen && Date.now() - Date.parse(m.camera_seen) < 45000;
export const labels = {
  plastic: "Plastic bottle",
  metal: "Metal can",
  other: "Other waste",
};
export type Material = keyof typeof labels;
export const types = Object.keys(labels) as Material[];
export const limits: Record<
  string,
  [string, number, number, number, string?, number?]
> = {
  lid: ["Lid open timeout", 6, 3, 20],
  delay: ["Delay after detection", 2, 0.5, 5, "s", 0.5],
  settle: ["Camera stabilization", 1, 0.2, 5, "s", 0.1],
  capture: ["Capture delay", 1, 0, 5, "s", 0.5],
  inference: ["YOLO response timeout", 10, 3, 30],
  retry: ["Recapture delay", 2, 1, 10],
  scanTime: ["Minimum scan animation", 1.5, 0, 5, "s", 0.5],
  resultTime: ["Classification result", 3, 1, 15],
  ledOff: ["Interior light shutdown delay", 3, 0, 30],
  reconnect: ["MQTT reconnection interval", 3, 1, 30],
  position: ["Bin positioning timeout", 5, 2, 15],
  tray: ["Tray hold", 2, 0.5, 5, "s", 0.5],
  returnTime: ["Tray return timeout", 3, 1, 10],
  reward: ["Reward compartment timeout", 5, 3, 15],
  idle: ["Session inactivity", 60, 30, 300],
  openWait: ["Open lid response", 5, 3, 60],
  turnWait: ["Open lid after waiting in queue", 5, 3, 60],
  decision: ["Continue deposit decision", 10, 3, 90],
  claimWait: ["Claim reward response", 15, 5, 120],
  returnHome: ["Reward success screen", 3, 1, 15],
  thankYou: ["No-reward thank you screen", 3, 1, 15],
  mqtt: ["MQTT response timeout", 5, 2, 30],
  reading: ["Bin sensor interval", 5, 1, 60],
  heartbeat: ["Machine heartbeat", 10, 5, 60],
  maximum: ["Deposits per session", 5, 1, 5, "items"],
  plastic: ["Plastic bottle", 3, 0, 50, "pts"],
  metal: ["Metal can", 5, 0, 50, "pts"],
  confidence: ["Minimum confidence", 80, 50, 100, "%"],
  margin: ["Minimum lead", 15, 0, 50, "%"],
  attempts: ["Capture attempts", 2, 1, 4, "tries"],
  warning: ["Cleaning alert", 80, 20, 90, "%"],
  overflow: ["Substitute activation", 85, 30, 95, "%"],
  critical: ["Critical fill level", 90, 40, 100, "%"],
  retries: ["Connection retries", 3, 0, 5, "tries"],
  volume: ["Sound volume", 65, 0, 100, "%"],
};
export const switches: Record<string, string> = {
  hardwareRequired: "Require connected hardware",
  automatic: "Automatic IR detection",
  lab: "YOLO testing mode",
  esp: "ESP32 test capture",
  camera: "Device camera",
  upload: "Upload images",
  showPhoto: "Show captured image",
  showScan: "Scanning animation",
  showReport: "Show YOLO report",
  showConfidence: "Confidence percentage",
  showBars: "All class probabilities",
  showTime: "Inference time",
  showModel: "Model name",
  showBin: "Sorting destination",
  diagnostics: "Live diagnostic logs",
  debug: "Browser debug console",
  tokens: "Physical reward dispensing",
  maintenance: "Maintenance mode",
  sound: "Sound feedback",
  haptics: "Haptic feedback",
  animate: "Interface animations",
  celebrate: "Reward celebrations",
};
export type Settings = Record<string, any>;
export const defaults: Settings = {
  ...Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, v[1]])),
  hardwareRequired: true,
  automatic: true,
  lab: false,
  esp: false,
  camera: false,
  upload: false,
  testAccess: "admin",
  showPhoto: true,
  showScan: true,
  showReport: true,
  showConfidence: true,
  showBars: true,
  showTime: true,
  showModel: true,
  showBin: true,
  diagnostics: true,
  debug: false,
  tokens: false,
  maintenance: false,
  sound: false,
  haptics: true,
  animate: true,
  celebrate: true,
  speed: "Normal",
  model: "11",
};
export type Machine = {
  id: string;
  name: string;
  settings: Settings;
  bins: number[];
  assigned?: string;
  last_seen?: string;
  camera_seen?: string;
  camera_mqtt?: boolean;
  controller_mqtt?: boolean;
  controller_ready?: boolean;
  control_enabled?: boolean;
  revision: number;
  applied: number;
  status: string;
};
export type User = {
  id: string;
  name: string;
  role: string;
  suspended: boolean;
  photo_test_machines?: string[];
};
export type Deposit = {
  id: string;
  machine: string;
  material: Material;
  points: number;
  created_at: string;
  session: string;
  owner: string;
};
export type State = {
  people: User[];
  machines: Machine[];
  deposits: Deposit[];
  claims: any[];
  events: any[];
  sessions: any[];
  board: any[];
};
export const empty: State = {
  people: [],
  machines: [],
  deposits: [],
  claims: [],
  events: [],
  sessions: [],
  board: [],
};
export function store(key: string, data: any) {
  try {
    localStorage.setItem("ga:" + key, JSON.stringify(data));
  } catch {
    /* Restricted previews can still use the in-memory demo. */
  }
}
export function read(k: string, f: any) {
  try {
    return JSON.parse(localStorage.getItem("ga:" + k) ?? "null") ?? f;
  } catch {
    return f;
  }
}
export const now = () => new Date().toISOString();
export const date = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const time = (d: string) =>
  new Date(d).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
export const shortDate = (d: string) => {
  const day = (n: number) => new Date(Date.now() - n * 86400000).toDateString();
  const dt = new Date(d).toDateString();
  return (
    (day(0) === dt ? "Today" : day(1) === dt ? "Yesterday" : date(d)) +
    " · " +
    time(d)
  );
};
export function rankData(s: State, period = 0) {
  const rows = __OFFLINE_DEMO__
    ? s.people.map((p, i) => ({
        alias: p.name,
        me: i === 0,
        points: i
          ? [0, 576, 489, 411, 358, 210][i] *
            (!period ? 1 : period === 7 ? 0.1 : 0.4)
          : s.deposits
              .filter(
                (d) =>
                  d.owner === p.id &&
                  (!period ||
                    Date.parse(d.created_at) > Date.now() - period * 86400000),
              )
              .reduce((a, b) => a + b.points, 0),
      }))
    : s.board.filter((r) => r.period === period);
  return rows
    .map((r) => ({ ...r, points: Math.round(r.points) }))
    .sort((a, b) => b.points - a.points);
}
export const online = (m: Machine) =>
  !!m.last_seen &&
  ["Available", "Busy"].includes(m.status) &&
  Date.now() - Date.parse(m.last_seen) < (m.settings.heartbeat || 10) * 3000;
export const uid = () => crypto.randomUUID();
export function download(name: string, rows: any[][]) {
  const url = URL.createObjectURL(
    new Blob(
      [
        rows
          .map((r) =>
            r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(","),
          )
          .join("\r\n"),
      ],
      { type: "text/csv" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export type Context = {
  s: State;
  set: (patch: Partial<State>) => void;
  user: User;
  machine: Machine;
  select: (id: string) => void;
  cfg: Settings;
  go: (p: string) => void;
  notify: (msg: string) => void;
  refresh: () => Promise<void>;
  page: string;
  auth: (mode: string) => void;
};
export const AppContext = createContext<Context>(null!);
export const useApp = () => useContext(AppContext);
export async function live(id: string): Promise<State> {
  async function get(q: any) {
    const { data, error } = await q;
    if (error) throw error;
    return data;
  }
  const self = await get(db.from("profiles").select().eq("id", id).single());
  if (self.suspended)
    throw Error(
      "This account is suspended. Contact your campus administrator.",
    );
  const staff = self.role !== "user";
  const [people, machines, deposits, claims, events, sessions, board] =
    await Promise.all([
      self.role === "admin"
        ? get(db.from("profiles").select().order("name"))
        : [self],
      get(db.from("machines").select().order("id")),
      get(
        db
          .from("deposits")
          .select()
          .order("created_at", { ascending: false })
          .limit(1000),
      ),
      get(db.from("claims").select().order("created_at", { ascending: false })),
      staff
        ? get(
            db
              .from("events")
              .select()
              .order("created_at", { ascending: false })
              .limit(100),
          )
        : [],
      get(
        db
          .from("sessions")
          .select()
          .in("state", ["waiting", "active", "claim"])
          .order("created_at"),
      ),
      get(db.rpc("rankings")),
    ]);
  return {
    people,
    machines: machines.map((m: Machine) => ({
      ...m,
      settings: { ...defaults, ...m.settings },
    })),
    deposits,
    claims,
    events,
    sessions,
    board,
  };
}
export async function check(q: any) {
  const { data, error } = await q;
  if (error) throw Error(error.message);
  return data;
}
