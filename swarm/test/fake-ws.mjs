// A small WebSocket server for the tests, on node:http and nothing else: text, masks, pieces, ping and pong, close codes, and lines that just die.
import crypto from "node:crypto";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11", MOST = 1 << 24;
const frame = (op, body = Buffer.alloc(0), last = true) => {
  const n = body.length, head = n < 126 ? Buffer.from([0, n]) : n < 65536 ? Buffer.from([0, 126, n >> 8, n & 255]) : Buffer.alloc(10);
  if (n >= 65536) { head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  head[0] = (last ? 128 : 0) | op;
  return Buffer.concat([head, body]);
};

/** Our end of one line. Events: "message" (text), "close" (code, reason), "ping", "pong". */
class Socket extends EventEmitter {
  constructor(tcp, req) { super(); Object.assign(this, { tcp, req, open: true, deaf: false }); }
  /** Text as it is, anything else as JSON. `pieces`: in how many frames. */
  send(data, { pieces = 1 } = {}) {
    if (!this.open) return;
    const body = Buffer.from(typeof data === "string" ? data : JSON.stringify(data)), size = Math.ceil(body.length / pieces) || 1;
    for (let i = 0; i < pieces; i++) this.tcp.write(frame(i ? 0 : 1, body.subarray(i * size, (i + 1) * size), i === pieces - 1));
  }
  ping(text = "") { this.tcp.write(frame(9, Buffer.from(text))); }
  close(code = 1000, reason = "") {
    if (!this.open) return;
    const b = Buffer.alloc(2); b.writeUInt16BE(code);
    this.tcp.end(frame(8, Buffer.concat([b, Buffer.from(reason)])));
    this.over(code, reason);
  }
  /** The line is cut without a word. */
  drop() { this.tcp.destroy(); this.over(1006, ""); }
  over(code, reason) { if (this.open) { this.open = false; this.emit("close", code, reason); } }
}

/**
 * Answers every upgrade on this node:http server. onSocket(socket, req) comes before any message of it. `accept(req)`: a status, such as 401, refuses.
 * Gives { sockets: Set of the open ones, close() }: http's own close() would wait for them.
 */
export function wsServer(server, onSocket, { accept } = {}) {
  const sockets = new Set();
  server.on("upgrade", (req, tcp, head) => {
    tcp.on("error", () => {});
    const no = accept?.(req), key = req.headers["sec-websocket-key"];
    if (typeof no === "number" || !key) return tcp.end(`HTTP/1.1 ${typeof no === "number" ? no : 400} No\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
    tcp.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${crypto.createHash("sha1").update(key + GUID).digest("base64")}\r\n\r\n`);
    const s = new Socket(tcp, req);
    let left = Buffer.alloc(0), parts = null;
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
    const take = (chunk) => {
      left = Buffer.concat([left, chunk]);
      while (s.open && left.length >= 2) {
        const last = left[0] & 128, op = left[0] & 15, short = left[1] & 127, at = short === 126 ? 4 : short === 127 ? 10 : 2;
        if (!(left[1] & 128)) return s.close(1002, "a client masks what it sends");
        if (left.length < at + 4) return;
        const n = short === 126 ? left.readUInt16BE(2) : short === 127 ? Number(left.readBigUInt64BE(2)) : short;
        if (n > MOST) return s.close(1009, "too big");
        if (left.length < at + 4 + n) return;
        const mask = left.subarray(at, at + 4), body = Buffer.from(left.subarray(at + 4, at + 4 + n), 0).map((b, i) => b ^ mask[i & 3]);
        left = left.subarray(at + 4 + n);
        if (op === 8) { const code = n >= 2 ? body.readUInt16BE(0) : 1005; if (!s.deaf) tcp.end(frame(8, body.subarray(0, 2))); return s.over(code, body.subarray(2).toString()); }
        if (s.deaf) continue; // takes everything and answers nothing: a dead line that still looks open
        if (op === 9) { tcp.write(frame(10, body)); s.emit("ping", body.toString()); } else if (op === 10) s.emit("pong", body.toString());
        else if (op === 1 || op === 0) {
          if ((op === 0) !== !!parts) return s.close(1002, "a piece out of order");
          (parts ??= []).push(body);
          if (last) { const text = Buffer.concat(parts).toString(); parts = null; s.emit("message", text); }
        } else return s.close(1003, "text only");
      }
    };
    tcp.on("close", () => s.over(1006, ""));
    onSocket(s, req);
    tcp.on("data", take);
    if (head.length) take(head);
  });
  return { sockets, close() { for (const s of [...sockets]) s.drop(); } };
}
