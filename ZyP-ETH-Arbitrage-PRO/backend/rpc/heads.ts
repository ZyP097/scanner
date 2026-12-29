import WebSocket from "ws";
import { errorText } from "../shared/util.js";

/**
 * Anunta fiecare bloc nou prin WebSocket (eth_subscribe newHeads), ca scanarea sa porneasca imediat, nu la urmatorul ceas.
 * Este un ajutor, nu o dependenta: daca se intrerupe, scanarea continua la intervalul ei, iar conexiunea se reia singura.
 */
export class HeadStream {
  connected = false; blocks = 0; lastBlockAt = 0; lastError: string | null = null;
  private ws: WebSocket | null = null; private stopped = false; private wait: number; private timer?: NodeJS.Timeout; private watchdog?: NodeJS.Timeout;

  constructor(private readonly url: string, private readonly onBlock: (block: number) => void, private readonly firstWait = 1_000, private readonly silence = 30_000) { this.wait = firstWait; }

  start() {
    if (this.stopped) return;
    const ws = (this.ws = new WebSocket(this.url, { handshakeTimeout: 10_000 }));
    const alive = () => { clearTimeout(this.watchdog); this.watchdog = setTimeout(() => ws.terminate(), this.silence); }; // o conexiune care tace este considerata moarta
    ws.on("open", () => { alive(); ws.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_subscribe", params: ["newHeads"] })); });
    ws.on("message", (raw) => {
      let m: any; try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.id === 1) { if (m.error) { this.lastError = String(m.error.message); ws.close(); } else { this.connected = true; this.lastError = null; this.wait = this.firstWait; } return; }
      const n = m.params?.result?.number; if (typeof n !== "string") return;
      alive(); this.blocks++; this.lastBlockAt = Date.now(); this.onBlock(Number(n));
    });
    ws.on("error", (e) => { this.lastError = errorText(e); });
    ws.on("close", () => {
      this.connected = false; clearTimeout(this.watchdog); if (this.stopped) return;
      this.timer = setTimeout(() => this.start(), this.wait); this.wait = Math.min(60_000, this.wait * 2);
    });
  }
  stop() { this.stopped = true; clearTimeout(this.timer); clearTimeout(this.watchdog); this.connected = false; this.ws?.removeAllListeners("close"); this.ws?.on("error", () => {}); this.ws?.terminate(); }
}
