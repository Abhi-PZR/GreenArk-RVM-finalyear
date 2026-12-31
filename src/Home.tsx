import { useEffect, useState } from "react";
import {
  ArrowRight,
  ScanLine,
  ChevronDown,
  Download,
  Gift,
  ChevronRight,
  CheckCircle2,
  Medal,
  Recycle,
} from "lucide-react";
import { Item, Landscape } from "./Art";
import {
  date,
  download,
  labels,
  Material,
  rankData,
  types,
  useApp,
} from "./data";
import { DepositList, Empty, Heading } from "./ui";
function useMine() {
  const { s, user, demo } = useApp(),
    rows = s.deposits.filter((d) => d.owner === user.id),
    board = rankData(s, demo);
  return {
    rows,
    balance: board.find((p) => p.me)?.points ?? 0,
    rank: board.findIndex((r) => r.me) + 1,
  };
}
function Count({ n }: { n: number }) {
  const [v, set] = useState(n);
  useEffect(() => {
    if (
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.body.dataset.motion === "Off"
    ) {
      set(n);
      return;
    }
    let id: number;
    const start = performance.now();
    function animate(t: number) {
      const progress = Math.min(1, (t - start) / 650);
      set(Math.round(n * (1 - (1 - progress) ** 3)));
      if (progress < 1) id = requestAnimationFrame(animate);
    }
    id = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(id);
  }, [n]);
  return <>{v.toLocaleString()}</>;
}
function Chart() {
  const { rows } = useMine(),
    [period, set] = useState(7),
    [focus, show] = useState(-1);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i) - (period === 14 ? 7 : 0));
    const data = rows.filter(
      (r) => new Date(r.created_at).toDateString() === d.toDateString(),
    );
    return {
      name: d.toLocaleDateString("en", { weekday: "short" }),
      values: types.map((m) => data.filter((z) => z.material === m).length),
      count: data.length,
      date: date(d.toISOString()),
    };
  });
  const step = Math.max(
    1,
    Math.ceil(Math.max(...days.map((d) => d.count)) / 4),
  );
  return (
    <section className="card chart">
      <div className="line">
        <h2>Recycling activity</h2>
        <label className="select">
          <select
            aria-label="Chart period"
            value={period}
            onChange={(e) => {
              set(+e.target.value);
              show(-1);
            }}
          >
            <option value="7">Last 7 days</option>
            <option value="14">Previous 7</option>
          </select>
          <ChevronDown size={14} />
        </label>
      </div>
      <div className="legend">
        {types.map((m) => (
          <span key={m}>
            <i className={m} />
            {m[0].toUpperCase() + m.slice(1)}
          </span>
        ))}
      </div>
      <div className="plot">
        {[4, 3, 2, 1, 0].map((n) => (
          <div className="guide" style={{ bottom: n * 25 + "%" }} key={n}>
            {step * n}
          </div>
        ))}
        <div className="bars">
          {days.map((d, i) => (
            <button
              aria-label={d.date + " " + d.count + " deposits"}
              className="bar"
              key={i}
              onMouseEnter={() => show(i)}
              onMouseLeave={() => show(-1)}
              onFocus={() => show(i)}
              onBlur={() => show(-1)}
              onClick={() => show(i)}
            >
              {focus === i && <span className="tooltip">{d.count} items</span>}
              <span
                className="barInner"
                style={{ height: (100 * d.count) / (4 * step) + "%" }}
              >
                {d.values.map((v, j) => (
                  <i key={j} className={types[j]} style={{ flex: v }} />
                ))}
              </span>
              <small>{d.name}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Home() {
  const { user, go, demo, auth, cfg } = useApp(),
    { rows, balance, rank } = useMine();
  const h = new Date().getHours();
  return (
    <div className="stack home">
      <div className="line greet">
        <div>
          <h1>
            Good {h < 12 ? "morning" : h < 17 ? "afternoon" : "evening"},{" "}
            {user.name.split(" ")[0]} <span className="wave">👋</span>
          </h1>
          <p>Here's your recycling overview.</p>
        </div>
        {demo && (
          <div className="demoTag">
            <span>Demo mode</span>
            <button onClick={() => auth("Sign in")}>
              Sign in <ArrowRight size={15} />
            </button>
          </div>
        )}
      </div>
      <section className="hero">
        <Landscape />
        <div className="heroCopy">
          <div className="flex">
            <Item kind="coin" size={26} /> Reward balance
          </div>
          <div className="amount">
            {cfg.animate ? <Count n={balance} /> : balance}{" "}
            <small>points</small>
          </div>
          <button className="start" onClick={() => go("machine")}>
            <ScanLine />
            Start Machine <ArrowRight size={20} />
          </button>
        </div>
      </section>
      <div className="stats">
        {([...types, "rank"] as const).map((m, i) => (
          <button
            className="card stat"
            onClick={() => go(i === 3 ? "leaderboard" : "history/" + m)}
            key={m}
          >
            <span className={"tile " + m}>
              <Item kind={m} size={54} />
            </span>
            <div>
              <small>
                {
                  ["Plastic bottles", "Metal cans", "Other waste", "Your rank"][
                    i
                  ]
                }
              </small>
              <strong>
                {m === "rank"
                  ? rank
                    ? "#" + rank
                    : "—"
                  : rows.filter((d) => d.material === m).length}
              </strong>
            </div>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      <div className="two">
        <section className="card recent">
          <div className="line">
            <h2>Recent deposits</h2>
            <button className="link" onClick={() => go("history")}>
              View all <ArrowRight size={16} />
            </button>
          </div>
          <DepositList rows={rows.slice(0, 4)} />
        </section>
        <Chart />
      </div>
    </div>
  );
}
export function History() {
  const { rows } = useMine(),
    { page, go } = useApp(),
    filter = page.split("/")[1] || "all";
  const [since, set] = useState(""),
    [limit, more] = useState(15);
  const list = rows.filter(
    (d) =>
      (filter === "all" || filter === d.material) &&
      (!since ||
        Date.parse(d.created_at) >= new Date(since + "T00:00:00").getTime()),
  );
  return (
    <div className="stack">
      <Heading
        title="Deposit history"
        sub={
          list.length +
          " deposits · " +
          list.reduce((n, d) => n + d.points, 0) +
          " points"
        }
      >
        <button
          className="secondary"
          onClick={() =>
            download("GreenArk-history", [
              ["Time", "Machine", "Material", "Points"],
              ...list.map((r) => [
                r.created_at,
                r.machine,
                r.material,
                r.points,
              ]),
            ])
          }
        >
          <Download /> Export CSV
        </button>
      </Heading>
      <section className="card">
        <div className="line wrap">
          <div className="tabs">
            {["all", ...types].map((m) => (
              <button
                key={m}
                className={filter === m ? "selected" : ""}
                onClick={() => go("history/" + m)}
              >
                {m}
              </button>
            ))}
          </div>
          <label className="flex">
            From{" "}
            <input
              type="date"
              value={since}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        </div>
        <DepositList rows={list.slice(0, limit)} />
        {limit < list.length && (
          <button className="link" onClick={() => more(limit + 15)}>
            Show more
          </button>
        )}
      </section>
    </div>
  );
}
export function Leaderboard() {
  const { s, demo } = useApp(),
    [period, set] = useState(0),
    rows = rankData(s, demo, period),
    pos = rows.findIndex((r) => r.me);
  return (
    <div className="stack narrow">
      <Heading
        title="Leaderboard"
        sub={
          pos < 0
            ? "Earn points to appear here."
            : "You’re ranked #" +
              (pos + 1) +
              " with " +
              rows[pos].points +
              " points."
        }
      />
      <div className="tabs">
        {[7, 30, 0].map((n, i) => (
          <button
            className={period === n ? "selected" : ""}
            key={n}
            onClick={() => set(n)}
          >
            {["Last 7 days", "Last 30 days", "All time"][i]}
          </button>
        ))}
      </div>
      {rows.length >= 3 && (
        <section className="podium">
          {[1, 0, 2].map((i) => (
            <div key={i}>
              <Item kind={i === 0 ? "rank" : "coin"} size={i === 0 ? 73 : 40} />
              <b>{rows[i].alias}</b>
              <span>{rows[i].points} pts</span>
              <strong>{i + 1}</strong>
            </div>
          ))}
        </section>
      )}
      <section className="card">
        <h2>Campus rankings</h2>
        {rows.map((p, i) => (
          <div key={i} className={"row " + (p.me ? "highlight" : "")}>
            <b>#{i + 1}</b>
            <span className="avatar">{p.alias[0]}</span>
            <b className="grow">
              {p.alias} {p.me ? "(you)" : ""}
            </b>
            <b className="points">{p.points} pts</b>
          </div>
        ))}
        {!rows.length && <Empty>No ranked members yet.</Empty>}
      </section>
    </div>
  );
}
export function Rewards() {
  const { cfg, s, user, go, demo } = useApp(),
    { balance } = useMine(),
    claims = s.claims.filter((c) => c.owner === user.id);
  return (
    <div className="stack narrow">
      <Heading
        title="Rewards"
        sub="Earn points for each confirmed bottle or can."
      />
      <section className="card rewardHead">
        <Item kind="coin" size={78} />
        <h1>{balance} points</h1>
        <p>Lifetime recycling points</p>
        <button className="primary" onClick={() => go("machine")}>
          <ScanLine />
          Start Machine
        </button>
      </section>
      <section className="card">
        <h2>Points per deposit</h2>
        {types.map((m) => (
          <div className="row" key={m}>
            <Item kind={m} size={42} />
            <b className="grow">{labels[m]}</b>+{cfg[m] || 0} pts
          </div>
        ))}
        <p>
          <Gift size={18} />{" "}
          {demo
            ? "Try a simulated claim at the end of a session."
            : cfg.tokens
              ? "Collect your tokens at the machine when your session ends."
              : "Physical tokens are currently disabled. Your points are saved automatically."}
        </p>
      </section>
      <section className="card">
        <h2>Reward claims</h2>
        {claims.map((d) => (
          <div className="row" key={d.id}>
            <CheckCircle2 />
            <b className="grow">
              {date(d.created_at)} · {d.machine}
            </b>
            {d.state}
          </div>
        ))}
        {!claims.length && <Empty>No claims yet.</Empty>}
      </section>
    </div>
  );
}
