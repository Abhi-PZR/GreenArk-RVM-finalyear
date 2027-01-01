import { db, bridge, directMode, Settings, defaults } from "./data";
export type Link = Pick<WebSocket, "readyState" | "onclose" | "close" | "send">;
export async function connect(
  machine: string,
  operation: string,
  onEvent: (data: any) => void,
  lost: () => void,
  cfg: Settings = defaults,
): Promise<Link> {
  if (directMode)
    return (await import("./direct")).directLink(
      machine,
      operation,
      onEvent,
      lost,
      cfg,
    );
  if (!bridge)
    throw Error("The secure machine bridge has not been configured.");
  const { data } = await db.auth.getSession();
  if (!data.session) throw Error("Sign in to connect.");
  if (!bridge.startsWith("wss://") && !bridge.startsWith("ws://localhost:"))
    throw Error("Secure WebSocket required");
  const sock = new WebSocket(bridge);
  sock.onopen = () =>
    sock.send(
      JSON.stringify({ machine, operation, token: data.session!.access_token }),
    );
  sock.onmessage = (e) => onEvent(JSON.parse(e.data));
  sock.onclose = lost;
  return sock;
}
export function testCapture(
  machine: string,
  signal?: AbortSignal,
  cfg: Settings = defaults,
) {
  return new Promise<string>((resolve, reject) => {
    let socket: Link | undefined,
      finished = false;
    const timer = setTimeout(
      () => finish(undefined, "No test image received in 20 seconds."),
      20000,
    );
    const abort = () => finish(undefined, "Camera test canceled.");
    function finish(image?: string, error?: string) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      if (image) resolve(image);
      else reject(Error(error || "No image"));
    }
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    connect(
      machine,
      "test",
      (m) => {
        if (m.image || m.error || m.exit) finish(m.image, m.error || m.notice);
      },
      () => finish(undefined, "Camera disconnected"),
      cfg,
    )
      .then((s) => {
        if (finished) s.close();
        else socket = s;
      })
      .catch((err) => finish(undefined, err.message));
  });
}
