// Whose work it is, in a way nobody can write down for somebody else: each MnM signs what it hands in with a key that never leaves its computer.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readText } from "../basics/files.mjs";

const file = () => path.join(home(), "sign.pem");
const read = () => { try { return crypto.createPrivateKey(readText(file())); } catch { return null; } };
/** Made at first use. Two programs at once end up with the same one: a link never replaces a file. */
function own() {
  const there = read();
  if (there) return there;
  const { privateKey } = crypto.generateKeyPairSync("ed25519"), tmp = `${file()}.${process.pid}.${crypto.randomBytes(3).toString("hex")}`;
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(tmp, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  try { fs.linkSync(tmp, file()); } catch { if (!read()) fs.copyFileSync(tmp, file()); }
  fs.rmSync(tmp, { force: true });
  return read() ?? privateKey;
}
/** The words in front keep a signature for this from ever counting for anything else. */
const text = ({ id, n, commit }) => Buffer.from(`MnM hands in, version 1\n${JSON.stringify([id, n, commit])}`);

const publicOf = (k) => crypto.createPublicKey(k).export({ format: "jwk" }).x;
export const myKey = () => publicOf(own());
/** A key as a person can compare it with another one: long enough that nobody can make a second key with the same code. */
export const codeOf = (key) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 20).match(/.{4}/g).join("-");

/** { key, sig } for this commit as the work of claim `n` on task `id`. */
export function sign(what) {
  const k = own();
  return { key: publicOf(k), sig: crypto.sign(null, text(what), k).toString("base64url") };
}
/** The key that surely signed this result, or "". */
export function signedBy(t) {
  const r = t.result;
  if (!r?.key || !r.sig) return "";
  try {
    const key = crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: r.key }, format: "jwk" });
    return crypto.verify(null, text({ id: t.id, n: r.n, commit: r.commit }), key, Buffer.from(r.sig, "base64url")) ? r.key : "";
  } catch { return ""; }
}
