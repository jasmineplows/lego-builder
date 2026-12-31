import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_READONLY_TOKEN;
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? process.env.BACKUP_DIR ?? path.join(root, "backups"));

const READ = {
  string: (key) => ["GET", key],
  hash: (key) => ["HGETALL", key],
  list: (key) => ["LRANGE", key, 0, -1],
  set: (key) => ["SMEMBERS", key],
  zset: (key) => ["ZRANGE", key, 0, -1, "WITHSCORES"],
};

async function post(endpoint, body) {
  const res = await fetch(url.replace(/\/+$/, "") + endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Redis request failed (${res.status}): ${json.error ?? "no detail"}`);
    err.denied = (res.status === 400 || res.status === 403) && isDenied(json.error);
    throw err;
  }
  return json;
}

function isDenied(message) {
  return /NOPERM|no permissions?|not allowed|permission/i.test(String(message ?? ""));
}

async function scanKeys() {
  const keys = new Set();
  let cursor = "0";
  do {
    const started = cursor !== "0";
    try {
      const [{ result, error }] = await post("/pipeline", [["SCAN", cursor, "COUNT", 1000]]);
      if (error) throw Object.assign(new Error(`SCAN failed: ${error}`), { denied: isDenied(error) });
      cursor = String(result[0]);
      for (const key of result[1]) keys.add(key);
    } catch (e) {
      if (started) e.denied = false;
      throw e;
    }
  } while (cursor !== "0");
  return [...keys];
}

async function readIndex(key) {
  const [{ result, error }] = await post("/pipeline", [["GET", key]]);
  if (error) throw new Error(`Redis command failed: ${error}`);
  if (result === null) return [];
  let list;
  try {
    list = JSON.parse(result);
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) throw new Error(`Index ${key} is malformed; backup aborted`);
  return list;
}

async function knownKeys() {
  const keys = new Set(["bb:inventory", "bb:builds", "bb:feedback", "bb:credit-alert"]);
  for (const build of await readIndex("bb:builds")) {
    if (typeof build?.id !== "string") throw new Error("Index bb:builds is malformed; backup aborted");
    keys.add(`bb:build:${build.id}`);
  }
  for (const id of await readIndex("bb:feedback")) {
    if (typeof id !== "string") throw new Error("Index bb:feedback is malformed; backup aborted");
    keys.add(`bb:feedback:${id}`);
  }
  for (let days = 0; days < 3; days++) {
    keys.add(`bb:daily:${new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)}`);
  }
  return [...keys];
}

async function listKeys() {
  try {
    return { keys: await scanKeys(), coverage: "scan" };
  } catch (e) {
    if (!e.denied) throw e;
    console.warn("Warning: SCAN is not permitted for this token. Backing up known app keys only; unindexed bb:job:* keys are NOT included. See docs/BACKUP.md.");
    return { keys: await knownKeys(), coverage: "known-keys" };
  }
}

async function dumpKey(key) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [t, e] = await post("/pipeline", [["TYPE", key], ["PEXPIRETIME", key]]);
    if (t.error || e.error) throw new Error(`Redis command failed: ${t.error ?? e.error}`);
    const type = t.result;
    if (type === "none" || e.result === -2) return null;
    if (!READ[type]) throw new Error(`Unsupported key type "${type}"; backup aborted`);
    const [{ result, error }] = await post("/pipeline", [READ[type](key)]);
    if (error?.includes("WRONGTYPE")) continue;
    if (error) throw new Error(`Redis command failed: ${error}`);
    if (result === null || (Array.isArray(result) && result.length === 0)) return null;
    return { key, type, value: result, expiresAt: e.result === -1 ? null : e.result };
  }
  throw new Error("A key kept changing type during backup");
}

async function main() {
  if (!url || !token) throw new Error("Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_READONLY_TOKEN");
  const entries = [];
  const { keys, coverage } = await listKeys();
  for (const key of keys) {
    const entry = await dumpKey(key);
    if (entry) entries.push(entry);
  }
  const now = new Date();
  const json = JSON.stringify({ version: 1, createdAt: now.toISOString(), coverage, keys: entries });

  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(".", "");
  for (let n = 0; ; n++) {
    const file = path.join(outDir, `redis-backup-${stamp}${n ? `-${n}` : ""}.json`);
    try {
      writeFileSync(file, json, { flag: "wx", mode: 0o600 });
    } catch (e) {
      if (e.code === "EEXIST") continue;
      throw e;
    }
    console.log(`Backup written: ${file}`);
    console.log(`Keys: ${entries.length}`);
    return;
  }
}

main().catch((e) => {
  console.error(`Backup failed: ${e.message}`);
  process.exit(1);
});
