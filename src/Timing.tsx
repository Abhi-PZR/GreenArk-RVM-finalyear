import { Minus, Plus, RotateCcw } from "lucide-react";
import { limits, Settings } from "./data";

const groups: Record<string, Record<string, string>> = {
  "Session & queue": {
    openWait: "Time to press Open lid after getting access.",
    turnWait: "Time to press Open lid when a waiting user gets a turn.",
    idle: "Time available to provide a photo during software tests.",
    decision: "Time to continue after each result.",
    maximum: "Maximum number of accepted items in one turn.",
  },
  "Lid, lighting & sorting": {
    lid: "Maximum opening time before the controller checks for safe closure.",
    delay: "Wait after item detection before requesting lid closure.",
    settle: "Time for the item to stop moving before capture.",
    capture: "Extra delay before taking a photo.",
    ledOff: "Delay sent with the idle event for the interior lights.",
    position: "Time allowed to confirm bin alignment.",
    tray: "Time to hold the tray in the tipping position.",
    returnTime: "Time allowed for the tray to return home.",
  },
  "YOLO & photos": {
    inference: "Maximum wait for classification.",
    scanTime: "Minimum time to show the scan in a software test.",
    resultTime: "Time to read a software test result before the next step.",
    retry: "Delay before requesting another image.",
    attempts: "Maximum photos per item including the first attempt.",
  },
  "Rewards & return home": {
    claimWait: "Window for claiming a reward.",
    reward: "Maximum time for the physical reward compartment.",
    returnHome: "Time to show a successful claim.",
    thankYou: "Time before returning home when no points were earned.",
  },
  "MQTT & connectivity": {
    mqtt: "Time to wait for the broker to acknowledge a request.",
    reconnect: "Delay before trying to reconnect after a network failure.",
    retries: "Maximum reconnection attempts before giving up.",
    heartbeat: "How often a controller should report its status.",
    reading: "How often the controller should sample the bin sensors.",
  },
};
export const timedKeys = Object.values(groups).flatMap((g) => Object.keys(g));
export function Timing({
  draft,
  update,
}: {
  draft: Settings;
  update: (key: string, value: any) => void;
}) {
  return (
    <div className="stack timingGroups">
      {Object.entries(groups).map(([heading, rows]) => (
        <section key={heading} className="configGroup">
          <h3>{heading}</h3>
          {Object.entries(rows).map(([key, help]) => {
            const [name, base, min, max, unit = "s", step = 1] = limits[key];
            const value = draft[key];
            const shift = (amount: number) =>
              update(
                key,
                Math.max(
                  min,
                  Math.min(max, Number((Number(value) + amount).toFixed(2))),
                ),
              );
            return (
              <div key={key} className="timeControl">
                <div className="line">
                  <label htmlFor={key}>{name}</label>
                  <button
                    type="button"
                    className="icon"
                    title={"Reset to " + base + " " + unit}
                    aria-label={"Reset " + name}
                    onClick={() => update(key, base)}
                  >
                    <RotateCcw size={16} />
                  </button>
                </div>
                <small id={key + "Hint"}>{help}</small>
                <div className="timeInputs">
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value === "" ? min : value}
                    aria-label={name + " slider"}
                    onChange={(e) => update(key, +e.target.value)}
                  />
                  <div className="numberControls">
                    <button
                      type="button"
                      disabled={value <= min}
                      aria-label={"Decrease " + name}
                      onClick={() => shift(-step)}
                    >
                      <Minus size={16} />
                    </button>
                    <input
                      id={key}
                      aria-describedby={key + "Hint"}
                      required
                      type="number"
                      inputMode="decimal"
                      min={min}
                      max={max}
                      step={step}
                      value={value}
                      onChange={(e) =>
                        update(
                          key,
                          e.target.value === "" ? "" : +e.target.value,
                        )
                      }
                    />
                    <button
                      type="button"
                      disabled={value >= max}
                      aria-label={"Increase " + name}
                      onClick={() => shift(step)}
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                  <small>{unit}</small>
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
