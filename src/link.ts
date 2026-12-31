import { db, bridge } from "./data";
export async function connect(
  machine: string,
  operation: string,
  onEvent: (data: any) => void,
  lost: () => void,
) {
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
export function testCapture(machine: string, signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    let socket: WebSocket | undefined,
      finished = false;
    const timer = setTimeout(
      () => finish(undefined, "No test image received in 15 seconds."),
      15000,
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
      (m) => finish(m.image, m.error),
      () => finish(undefined, "Camera disconnected"),
    )
      .then((s) => {
        if (finished) s.close();
        else socket = s;
      })
      .catch((err) => finish(undefined, err.message));
  });
}
