import { LockOpen } from "lucide-react";
import { useEffect, useState } from "react";
export function Countdown({
  end,
  seconds,
  label,
  action,
}: {
  end: number;
  seconds: number;
  label: string;
  action?: () => void;
}) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  const left = Math.min(seconds, Math.max(0, (end - now) / 1000)),
    fraction = left / seconds;
  return (
    <div
      className={"countdown" + (action ? " clockAction" : "")}
      data-color={
        Math.ceil(left) <= Math.max(1, Math.round(seconds * 0.2))
          ? "red"
          : Math.ceil(left) <= Math.round(seconds * 0.6)
            ? "amber"
            : "green"
      }
    >
      <div
        className="timerCircle"
        role="timer"
        aria-label={Math.ceil(left) + " seconds remaining"}
      >
        <svg viewBox="0 0 44 44" aria-hidden>
          <circle cx="22" cy="22" r="19" stroke="currentColor" opacity=".15" />
          <circle
            cx="22"
            cy="22"
            r="19"
            stroke="currentColor"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 - 100 * fraction}
            strokeLinecap="round"
          />
        </svg>
        {action ? (
          <button className="lidAction" onClick={action}>
            <LockOpen /> Open lid
          </button>
        ) : (
          <b>{Math.ceil(left)}</b>
        )}
      </div>
      <span>
        {label} {Math.ceil(left)}s
      </span>
    </div>
  );
}
