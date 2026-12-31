import { readFileSync } from "node:fs";
import net from "node:net";
import tls from "node:tls";

const TYPES = ["string", "hash", "list", "set", "zset"];
const CHUNK = 500;
const args = process.argv.slice(2);
const force = args.includes("--force");
const file = args.find((a) => !a.startsWith("--"));
const target = process.env.RESTORE_REDIS_URL;

function validate(backup) {
  const bad = (msg) => {
    throw new Error(`Invalid backup: ${msg}`);
  };
  if (!backup || backup.version !== 1 || !Array.isArray(backup.keys)) bad("expected version 1 with a keys array");
  const seen = new Set();
  for (const e of backup.keys) {
    if (!e || typeof e.key !== "string" || seen.has(e.key)) bad("missing or duplicate key");
    seen.add(e.key);
    if (!TYPES.includes(e.type)) bad(`unsupported type "${e.type}"`);
    if (e.expiresAt !== null && !Number.isInteger(e.expiresAt)) bad("expiresAt must be null or milliseconds");
    const strings = Array.isArray(e.value) && e.value.every((v) => typeof v === "string");
    if (e.type === "string" ? typeof e.value !== "string" : !strings || e.value.length === 0) bad(`bad value for ${e.type}`);
    if ((e.type === "hash" || e.type === "zset") && e.value.length % 2) bad(`bad value for ${e.type}`);
  }
}

function swapPairs(flat) {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(flat[i + 1], flat[i]);
  return out;
}

function writeCommands({ key, type, value, expiresAt }) {
  const cmds = [["DEL", key]];
  if (type === "string") cmds.push(["SET", key, value]);
  else {
    const verb = { hash: "HSET", list: "RPUSH", set: "SADD", zset: "ZADD" }[type];
    const step = type === "hash" || type === "zset" ? CHUNK * 2 : CHUNK;
    for (let i = 0; i < value.length; i += step) {
      const part = value.slice(i, i + step);
      cmds.push([verb, key, ...(type === "zset" ? swapPairs(part) : part)]);
    }
  }
  if (expiresAt !== null) cmds.push(["PEXPIREAT", key, expiresAt]);
  return cmds;
}

function restClient(url, token) {
  return {
    async run(commands) {
      const res = await fetch(url.replace(/\/+$/, "") + "/pipeline", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(commands),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Redis request failed (${res.status}): ${json.error ?? "no detail"}`);
      return json.map((r) => {
        if (r.error) throw new Error(`Redis command failed: ${r.error}`);
        return r.result;
      });
    },
    close() {},
  };
}

function encode(cmd) {
  const parts = cmd.map((a) => Buffer.from(String(a)));
  return Buffer.concat([
    Buffer.from(`*${parts.length}\r\n`),
    ...parts.flatMap((p) => [Buffer.from(`$${p.length}\r\n`), p, Buffer.from("\r\n")]),
  ]);
}

function parse(buf, i) {
  const end = buf.indexOf("\r\n", i);
  if (end < 0) return null;
  const type = String.fromCharCode(buf[i]);
  const line = buf.toString("utf8", i + 1, end);
  const next = end + 2;
  if (type === "+") return [line, next];
  if (type === "-") return [new Error(line), next];
  if (type === ":") return [Number(line), next];
  if (type === "$") {
    const len = Number(line);
    if (len < 0) return [null, next];
    if (buf.length < next + len + 2) return null;
    return [buf.toString("utf8", next, next + len), next + len + 2];
  }
  if (type === "*") {
    const items = [];
    let pos = next;
    for (let n = Number(line); n > 0; n--) {
      const item = parse(buf, pos);
      if (!item) return null;
      items.push(item[0]);
      pos = item[1];
    }
    return [items, pos];
  }
  throw new Error("Unexpected reply from Redis");
}

async function tcpClient(u) {
  const secure = u.protocol === "rediss:";
  const port = Number(u.port) || 6379;
  const socket = await new Promise((resolve, reject) => {
    const s = secure ? tls.connect({ host: u.hostname, port, servername: u.hostname }) : net.connect({ host: u.hostname, port });
    s.once(secure ? "secureConnect" : "connect", () => resolve(s));
    s.once("error", reject);
  });
  let buf = Buffer.alloc(0);
  let pending = null;
  socket.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    if (!pending) return;
    let pos = 0;
    while (pending.replies.length < pending.count) {
      const item = parse(buf, pos);
      if (!item) break;
      pending.replies.push(item[0]);
      pos = item[1];
    }
    buf = buf.subarray(pos);
    if (pending.replies.length === pending.count) {
      const { resolve, replies } = pending;
      pending = null;
      resolve(replies);
    }
  });
  socket.on("error", (e) => pending?.reject(e));
  socket.on("close", () => pending?.reject(new Error("Connection closed")));
  const client = {
    async run(commands) {
      const replies = await new Promise((resolve, reject) => {
        pending = { count: commands.length, replies: [], resolve, reject };
        socket.write(Buffer.concat(commands.map(encode)));
      });
      const failed = replies.find((r) => r instanceof Error);
      if (failed) throw new Error(`Redis command failed: ${failed.message}`);
      return replies;
    },
    close: () => socket.end(),
  };
  if (u.password) await client.run([["AUTH", ...(u.username ? [decodeURIComponent(u.username)] : []), decodeURIComponent(u.password)]]);
  const db = u.pathname.replace(/^\//, "");
  if (db) await client.run([["SELECT", db]]);
  return client;
}

async function main() {
  if (!file) throw new Error("Usage: node scripts/restore-redis.mjs <backup-file> [--force]");
  if (!target) throw new Error("Set RESTORE_REDIS_URL to the database to restore into");
  let backup;
  try {
    backup = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`Cannot read backup: ${e.message}`);
  }
  validate(backup);

  const u = new URL(target);
  let client;
  if (u.protocol === "http:" || u.protocol === "https:") {
    if (!process.env.RESTORE_REDIS_TOKEN) throw new Error("Set RESTORE_REDIS_TOKEN for an http(s) RESTORE_REDIS_URL");
    client = restClient(target, process.env.RESTORE_REDIS_TOKEN);
  } else if (u.protocol === "redis:" || u.protocol === "rediss:") {
    client = await tcpClient(u);
  } else throw new Error("RESTORE_REDIS_URL must start with https://, http://, redis:// or rediss://");

  try {
    const [size] = await client.run([["DBSIZE"]]);
    if (size > 0 && !force) throw new Error(`Target is not empty (${size} keys); use --force to overwrite keys present in the backup`);
    const now = Date.now();
    let restored = 0;
    for (const entry of backup.keys) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) continue;
      await client.run(writeCommands(entry));
      restored++;
    }
    console.log(`Restored keys: ${restored}`);
    console.log(`Skipped expired keys: ${backup.keys.length - restored}`);
  } finally {
    client.close();
  }
}

main().catch((e) => {
  console.error(`Restore failed: ${e.message}`);
  process.exit(1);
});
