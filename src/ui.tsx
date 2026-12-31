import { ReactNode, useEffect, useRef, useState } from "react";
import { ChevronRight, X, Camera, AlertCircle } from "lucide-react";
import { labels, Material, useApp, Deposit, shortDate } from "./data";
import { Item } from "./Art";
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="stack">
        <div className="line">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Heading({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="line heading">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function DepositList({ rows }: { rows: Deposit[] }) {
  const [detail, setDetail] = useState<Deposit>();
  const { demo } = useApp();
  return (
    <div>
      {!rows.length && <Empty>No deposits to show.</Empty>}
      {rows.map((d) => (
        <button key={d.id} className="row deposit" onClick={() => setDetail(d)}>
          <span className={"tile " + d.material}>
            <Item kind={d.material} size={33} />
          </span>
          <span className="grow">
            <b>{labels[d.material]}</b>
            <small>{shortDate(d.created_at)}</small>
          </span>
          <span className="machineLabel">{d.machine}</span>
          <b className="points">+{d.points} pts</b>
          <ChevronRight size={15} />
        </button>
      ))}
      {detail && (
        <Modal title="Deposit details" close={() => setDetail(undefined)}>
          <center>
            <Item kind={detail.material} />
            <h2>{labels[detail.material]}</h2>
            <p>{shortDate(detail.created_at)}</p>
          </center>
          {[
            ["Source", demo ? "Simulation" : "Machine confirmed"],
            ["Machine", detail.machine],
            ["Points earned", "+" + detail.points],
            ["Session", detail.session],
          ].map(([k, v]) => (
            <div className="line" key={k}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}
export function Capture({
  qr = false,
  finish,
  close,
}: {
  qr?: boolean;
  finish: (v: string) => void;
  close: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    [problem, set] = useState("");
  function grab() {
    const v = video.current!,
      c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    if (!c.width) return;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(v, 0, 0);
    return c;
  }
  useEffect(() => {
    let off = false,
      stream: MediaStream,
      t: number;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
        });
        if (off) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.current!.srcObject = stream;
        if (qr) {
          const scan = (await import("jsqr")).default;
          if (off) return;
          t = window.setInterval(() => {
            const c = grab();
            if (!c) return;
            const found = scan(
              c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data,
              c.width,
              c.height,
            );
            if (found) {
              clearInterval(t);
              finish(found.data);
            }
          }, 350);
        }
      } catch {
        set(
          "Camera unavailable. Use HTTPS and allow camera access, or close and use manual input.",
        );
      }
    })();
    return () => {
      off = true;
      clearInterval(t);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <Modal title={qr ? "Scan machine QR" : "Device camera"} close={close}>
      {problem ? (
        <p>
          <AlertCircle /> {problem}
        </p>
      ) : (
        <>
          <video autoPlay playsInline muted ref={video} />
          {!qr && (
            <button
              className="primary"
              onClick={() => {
                const c = grab();
                if (c) finish(c.toDataURL("image/jpeg", 0.92));
              }}
            >
              <Camera /> Capture photo
            </button>
          )}
        </>
      )}
    </Modal>
  );
}
export function MaterialPicker({ onPick }: { onPick: (m: Material) => void }) {
  return (
    <div className="choices">
      {(["plastic", "metal", "other"] as Material[]).map((m) => (
        <button key={m} className="secondary" onClick={() => onPick(m)}>
          <Item kind={m} size={44} />
          {labels[m]}
        </button>
      ))}
    </div>
  );
}
