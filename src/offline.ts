// Only imported by the standalone offline build. No Supabase writes.
import {
  Machine,
  State,
  Material,
  Deposit,
  defaults,
  empty,
  read,
  now,
} from "./data";
const demoMachine = (): Machine => ({
  id: "machine1",
  name: "Machine 1",
  settings: { ...defaults, upload: true, camera: true, lab: true },
  bins: [64, 42, 28, 0],
  revision: 1,
  applied: 1,
  status: "Available",
});
export function loadDemo(): State {
  const data: State = read("demoV1", null) ?? demo();
  for (const m of data.machines) m.settings = { ...defaults, ...m.settings };
  return data;
}
export function demo(): State {
  const people = [
    "Abhinav",
    "Aisha N.",
    "Devika P.",
    "Arun K.",
    "Lina M.",
    "Sam R.",
  ].map((name, i) => ({
    name,
    id: "demo" + i,
    role: i === 0 ? "admin" : i === 5 ? "staff" : "user",
    suspended: false,
  }));
  const deposits: Deposit[] = [];
  const days = [
    0, 0, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 6, 6, 6, 6, 6,
  ];
  for (let i = 0; i < 176; i++) {
    const material: Material =
      i === 2 || [26, 56, 112, 159].includes(i)
        ? "other"
        : i % 5 === 1 || i % 5 === 3 || i === 4 || i === 7 || i === 9
          ? "metal"
          : "plastic";
    const d = new Date();
    d.setDate(d.getDate() - (days[i] ?? 7 + Math.floor((i - 23) / 3)));
    if (i === 0) d.setMinutes(d.getMinutes() - 4);
    else if (i === 1) d.setMinutes(d.getMinutes() - 18);
    else d.setHours(18 - (i % 7), (i * 17) % 60);
    deposits.push({
      id: "sample" + i,
      owner: "demo0",
      machine: "machine1",
      material,
      points: defaults[material] || 0,
      session: "D" + Math.floor(i / 2),
      created_at: d.toISOString(),
    });
  }
  return {
    ...empty,
    people,
    deposits,
    machines: [demoMachine()],
    events: [
      {
        message: "Machine 1 is available for simulation",
        created_at: now(),
        machine: "machine1",
      },
    ],
  };
}
