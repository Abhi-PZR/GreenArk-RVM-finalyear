import { loadDemo, demo as samples } from "./offline";
import { Landscape } from "./Art";
import { useEffect, useState, useRef, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutGrid,
  History as Clock,
  Trophy,
  Gift,
  Bell,
  ChevronDown,
  ShieldCheck,
  UserRound,
  LogOut,
  Sun,
  Moon,
  LogIn,
  ArrowRight,
  RefreshCcw,
  Eye,
  EyeOff,
  MonitorCog,
  Leaf,
  LockKeyhole,
} from "lucide-react";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/inter";
import "./style.css";
import {
  AppContext,
  db,
  read,
  store,
  live,
  State,
  useApp,
  empty,
  check,
  shortDate,
} from "./data";
import { Modal, Heading, Empty } from "./ui";
import { History, Home, Rewards, Leaderboard } from "./Home";
import { lazy, Suspense } from "react";
const Admin = lazy(() => import("./Admin").then((m) => ({ default: m.Admin })));
import { testEvent } from "./testEvents";
import { MachinePage } from "./Machine";
import type { Session } from "@supabase/supabase-js";
function Brand() {
  return (
    <a href="#home" className="brand">
      <img src="/leaf.svg" alt="" />
      GreenArk
    </a>
  );
}
function Auth({
  mode,
  change,
  inline = false,
}: {
  mode: string;
  change: (v: string) => void;
  inline?: boolean;
}) {
  const [email, set] = useState(""),
    [password, pass] = useState(""),
    [name, rename] = useState(""),
    [problem, fail] = useState(""),
    [busy, wait] = useState(false),
    [show, toggle] = useState(false),
    [sent, done] = useState(false);
  const signup = mode === "Create account",
    reset = mode === "Forgot password",
    update = mode === "Update password";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    fail("");
    wait(true);
    const redirect =
      location.origin +
      location.pathname +
      (qrMachine ? "?machine=" + encodeURIComponent(qrMachine) : "");
    try {
      if (reset) {
        await check(
          db.auth.resetPasswordForEmail(email, { redirectTo: redirect }),
        );
        done(true);
      } else if (update) {
        await check(db.auth.updateUser({ password }));
        change("");
      } else if (signup) {
        if (!name.trim()) throw Error("Enter your name.");
        if (new FormData(e.currentTarget).get("confirm") !== password)
          throw Error("Passwords don’t match.");
        const response = await check(
          db.auth.signUp({
            email,
            password,
            options: { data: { name: name.trim() }, emailRedirectTo: redirect },
          }),
        );
        if (!response.session) done(true);
      } else await check(db.auth.signInWithPassword({ email, password }));
    } catch (e: any) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  if (__OFFLINE_DEMO__)
    return (
      <Modal title="Offline demo" close={() => change("")}>
        <p>
          Sign-in requires the hosted website. The simulator and YOLO tests are
          available here without an account.
        </p>
        <button className="primary" onClick={() => change("")}>
          Continue exploring
        </button>
      </Modal>
    );
  const title = sent ? "Check your email" : mode;
  const body = (
    <>
      {sent ? (
        <>
          <p>
            Look for a link to{" "}
            {reset ? "reset your password" : "verify your account"} at {email}.
            Check your spam folder too.
          </p>
          <button className="primary" onClick={() => change("Sign in")}>
            Back to sign in
          </button>
        </>
      ) : (
        <form onSubmit={submit} className="stack">
          {signup && (
            <label>
              Full name
              <input
                required
                maxLength={48}
                value={name}
                onChange={(e) => rename(e.target.value)}
                autoComplete="name"
              />
            </label>
          )}
          {!update && (
            <label>
              Email address
              <input
                required
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={(e) => set(e.target.value)}
              />
            </label>
          )}
          {!reset && (
            <label>
              Password
              <div className="field">
                <input
                  required
                  placeholder={
                    signup ? "At least 8 characters" : "Your password"
                  }
                  type={show ? "text" : "password"}
                  minLength={signup || update ? 8 : 1}
                  value={password}
                  autoComplete={
                    signup || update ? "new-password" : "current-password"
                  }
                  onChange={(e) => pass(e.target.value)}
                />
                <button
                  aria-label="Show or hide password"
                  type="button"
                  onClick={() => toggle(!show)}
                >
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </label>
          )}
          {signup && (
            <>
              <label>
                Confirm password
                <input
                  type="password"
                  required
                  name="confirm"
                  autoComplete="new-password"
                />
              </label>
              <p className="hint">
                GreenArk stores your profile and recycling history. A generated
                alias and your points appear on the campus leaderboard. Test
                photos are processed on this device.
              </p>
              <label className="flex">
                <input type="checkbox" required />I agree to these terms and
                data use.
              </label>
            </>
          )}
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
          <button disabled={busy} className="primary">
            {busy ? "Please wait…" : reset ? "Send reset link" : mode}{" "}
            <ArrowRight />
          </button>
          {!signup && !update && !reset && (
            <button
              type="button"
              className="link"
              onClick={() => change("Forgot password")}
            >
              Forgot password?
            </button>
          )}
          {!update && (
            <button
              type="button"
              className={signup || reset ? "link" : "secondary"}
              onClick={() =>
                change(reset || signup ? "Sign in" : "Create account")
              }
            >
              {signup || reset ? "Back to sign in" : "Create account"}
            </button>
          )}
        </form>
      )}
    </>
  );
  if (inline)
    return (
      <div className="authForm stack enter">
        <div>
          <h1>{mode === "Sign in" && !sent ? "Welcome back" : title}</h1>
          {!sent && (
            <p>
              {signup
                ? "Join GreenArk with your email."
                : reset
                  ? "Enter your email to receive a reset link."
                  : "Sign in to start recycling."}
            </p>
          )}
        </div>
        {body}
      </div>
    );
  return (
    <Modal title={title} close={() => change("")}>
      {body}
    </Modal>
  );
}
function SignInPage() {
  const [mode, change] = useState("Sign in");
  return (
    <main className="authPage">
      <div className="authShell">
        <section className="authStory">
          <Brand />
          <div>
            <h2>
              Recycle on campus.
              <br />
              <span>Earn rewards.</span>
            </h2>
            <p>
              Return plastic bottles and metal cans at a GreenArk machine and
              track your points.
            </p>
          </div>
          <Landscape />
        </section>
        <section className="authPanel">
          <Auth mode={mode} key={mode} change={change} inline />
        </section>
      </div>
    </main>
  );
}
function Profile({
  session,
  out,
}: {
  session: Session | null;
  out: () => void;
}) {
  const demo = __OFFLINE_DEMO__;
  const { user, s, set, refresh, notify, auth, go } = useApp(),
    [name, rename] = useState(user.name);
  async function save() {
    if (!name.trim()) return;
    try {
      if (demo)
        set({
          people: s.people.map((p) =>
            p.id === user.id ? { ...p, name: name.trim() } : p,
          ),
        });
      else {
        await check(db.rpc("rename_self", { new_name: name.trim() }));
        await refresh();
      }
      notify("Name updated");
    } catch (e: any) {
      notify(e.message);
    }
  }
  return (
    <div className="narrow stack">
      <Heading
        title="Your profile"
        sub={
          demo
            ? "Sample account · changes stay on this device"
            : session?.user.email
        }
      />
      <section className="card stack">
        <label>
          Display name
          <input
            value={name}
            maxLength={48}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <button className="primary" onClick={save}>
          Save changes
        </button>
        {!demo && (
          <button className="secondary" onClick={() => auth("Update password")}>
            <LockKeyhole />
            Change password
          </button>
        )}
        {demo && (
          <button
            className="secondary"
            onClick={() => {
              if (confirm("Reset all simulated activity and preferences?")) {
                set(samples());
                go("home");
              }
            }}
          >
            <RefreshCcw />
            Reset simulation
          </button>
        )}
        <button className="secondary" onClick={out}>
          {demo ? "Sign in to GreenArk" : "Sign out"}
        </button>
      </section>
    </div>
  );
}
const nav = [
  ["home", "Home", LayoutGrid],
  ["history", "History", Clock],
  ["rewards", "Rewards", Gift],
  ["leaderboard", "Leaderboard", Trophy],
  ["admin", "Admin", ShieldCheck],
] as const;
const current = () => location.hash.slice(1).split("?")[0] || "home";
const qrMachine = new URLSearchParams(location.search).get("machine");
function App() {
  const [page, route] = useState(current),
    [session, login] = useState<Session | null | undefined>(),
    [data, save] = useState<State>(() =>
      __OFFLINE_DEMO__ ? loadDemo() : empty,
    ),
    [selected, select] = useState(qrMachine || "machine1"),
    [modal, show] = useState(""),
    [theme, dark] = useState<boolean>(read("dark", false)),
    [toast, notify] = useState(""),
    [error, fail] = useState(""),
    [loaded, mark] = useState(""),
    [seen, see] = useState(read("seen", ""));
  const key = session?.user.id || (__OFFLINE_DEMO__ ? "demo0" : ""),
    sim = __OFFLINE_DEMO__,
    ref = useRef(key);
  ref.current = key;
  const go = (p: string) => {
    show("");
    if (p === "machine" && machine) testEvent(machine, "START_MACHINE");
    location.hash = p;
  };
  function set(patch: Partial<State>) {
    save((s) => ({ ...s, ...patch }));
  }
  async function refresh() {
    if (!session) return;
    try {
      const state = await live(key);
      if (ref.current === key) {
        save(state);
        mark(key);
        fail("");
      }
    } catch (e: any) {
      if (ref.current === key) fail(e.message);
    }
  }
  useEffect(() => {
    const move = () => {
      route(current());
      show("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", move);
    if (__OFFLINE_DEMO__) {
      login(null);
      return;
    }
    const { data: listener } = db.auth.onAuthStateChange((event, next) => {
      login(next);
      if (
        next &&
        !ref.current &&
        (event === "SIGNED_IN" ||
          (event === "INITIAL_SESSION" &&
            (qrMachine || current() === "machine")))
      ) {
        history.replaceState(
          null,
          "",
          location.pathname + location.search + "#home",
        );
        route("home");
      }
      if (event === "PASSWORD_RECOVERY")
        setTimeout(() => show("Update password"), 100);
      else if (event === "SIGNED_IN")
        show((m) => (["Sign in", "Create account"].includes(m) ? "" : m));
    });
    return () => {
      listener.subscription.unsubscribe();
      window.removeEventListener("hashchange", move);
    };
  }, []);
  useEffect(() => {
    if (session === undefined) return;
    if (!session) {
      save(__OFFLINE_DEMO__ ? loadDemo() : empty);
      mark(key);
      fail("");
      show("");
      return;
    }
    refresh();
    const timer = setInterval(refresh, 15000);
    const channel = db
      .channel("dashboard:" + key)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "machines" },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "deposits" },
        refresh,
      )
      .subscribe();
    return () => {
      clearInterval(timer);
      db.removeChannel(channel);
    };
  }, [session === undefined, key]);
  useEffect(() => {
    if (sim && loaded === key) store("demoV1", data);
  }, [data, loaded, key]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme ? "dark" : "light";
    store("dark", theme);
  }, [theme]);
  useEffect(() => {
    const t = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const user = data.people.find((p) => p.id === key),
    machine = data.machines.find((m) => m.id === selected) || data.machines[0];
  const cfg = machine?.settings;
  useEffect(() => {
    document.body.dataset.motion = !cfg?.animate ? "Off" : cfg.speed;
  }, [cfg]);
  async function out() {
    show("");
    if (sim) show("Sign in");
    else {
      await db.auth.signOut({ scope: "local" });
      go("home");
    }
  }
  if (!__OFFLINE_DEMO__ && session === null) return <SignInPage />;
  if (session === undefined || error || !user || loaded !== key || !machine)
    return (
      <div className="loading stack">
        <Brand />
        {session !== undefined && (error || loaded === key) ? (
          <>
            <p>{error || "No registered machine found."}</p>
            <button className="primary" onClick={refresh}>
              Retry
            </button>
            <button className="link" onClick={out}>
              Sign out
            </button>
          </>
        ) : (
          <span className="spinner" />
        )}
      </div>
    );
  const path = page.split("/")[0],
    admin = user.role !== "user",
    list = nav.filter(([k]) => k !== "admin" || admin),
    updates = [
      ...data.events,
      ...data.deposits
        .filter((d) => d.owner === key)
        .slice(0, 3)
        .map((d) => ({
          ...d,
          message: d.points
            ? "Deposit confirmed · +" + d.points + " points"
            : "Deposit confirmed",
        })),
    ]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 12);
  return (
    <AppContext.Provider
      value={{
        s: data,
        set,
        user,
        machine,
        select,
        cfg,
        go,
        notify,
        refresh,
        page,
        auth: show,
      }}
    >
      <header>
        <div className="shell line">
          <Brand />
          <nav>
            {list.map(([p, t, I]) => (
              <a key={p} href={"#" + p} className={path === p ? "active" : ""}>
                <I />
                {p === "admin" && user.role === "staff" ? "Staff" : t}
              </a>
            ))}
          </nav>
          <div className="flex tools">
            <button
              className="bell icon"
              onClick={() => {
                show("Notifications");
                see(nowTime());
                store("seen", nowTime());
              }}
              aria-label="Notifications"
            >
              <Bell />
              {updates[0]?.created_at > seen && <i />}
            </button>
            <button
              className="flex profile"
              aria-label="Profile menu"
              onClick={() => show("Account")}
            >
              <span className="avatar">
                {user.name
                  .split(/\s+/)
                  .map((v) => v[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </span>
              <ChevronDown size={16} />
            </button>
          </div>
        </div>
      </header>
      <main className="shell" key={key}>
        <div key={path} className="enter">
          {sim && path !== "home" && (
            <div className="demoNote">
              <span>Demo mode · simulated data</span>
              <button className="link" onClick={() => show("Sign in")}>
                Sign in <ArrowRight size={15} />
              </button>
            </div>
          )}
          {path === "admin" && admin ? (
            <Suspense fallback={<div className="spinner" />}>
              <Admin />
            </Suspense>
          ) : path === "machine" ? (
            <MachinePage />
          ) : path === "profile" ? (
            <Profile session={session!} out={out} />
          ) : path === "history" ? (
            <History />
          ) : path === "rewards" ? (
            <Rewards />
          ) : path === "leaderboard" ? (
            <Leaderboard />
          ) : (
            <Home />
          )}
        </div>
        <footer>
          <Leaf size={16} /> GreenArk <span>·</span> Campus recycling
        </footer>
      </main>
      {modal === "Account" ? (
        <Modal title={user.name} close={() => show("")}>
          <button className="row" onClick={() => go("profile")}>
            <UserRound />
            My profile
          </button>
          <button className="row" onClick={() => dark(!theme)}>
            {theme ? <Sun /> : <Moon />}Switch to {theme ? "light" : "dark"}{" "}
            mode
          </button>
          {admin && (
            <button className="row" onClick={() => go("admin")}>
              <MonitorCog />
              Management dashboard
            </button>
          )}
          <button className="primary" onClick={out}>
            {sim ? <LogIn /> : <LogOut />}
            {sim ? "Sign in" : "Sign out"}
          </button>
          {sim && (
            <button className="link" onClick={() => show("Create account")}>
              Create account
            </button>
          )}
        </Modal>
      ) : modal === "Notifications" ? (
        <Modal title="Notifications" close={() => show("")}>
          {updates.length ? (
            updates.map((n, i) => (
              <div key={i}>
                <b>{n.message}</b>
                <small>{shortDate(n.created_at)}</small>
              </div>
            ))
          ) : (
            <Empty>You're all caught up.</Empty>
          )}
        </Modal>
      ) : (
        modal && <Auth key={modal} mode={modal} change={show} />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </AppContext.Provider>
  );
}
const nowTime = () => new Date().toISOString();
createRoot(document.getElementById("root")!).render(<App />);
