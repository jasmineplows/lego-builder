import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? process.env.BACKUP_DIR ?? path.join(root, "backups"));

const READ = {
  string: (key) => ["GET", key],
  hash: (key) => ["HGETALL", key],
  list: (key) => ["LRANGE", key, 0, -1],
  zset: (key) => ["ZRANGE", key, 0, -1, "WITHSCORES"],
};

async function post(endpoint, body) {
  const res = await fetch(url.replace(/\/+$/, "") + endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Redis request failed (${res.status}): ${json.error ?? "no detail"}`);
  return json;
}

async function scanKeys() {
  const keys = new Set();
  let cursor = "0";
  do {
    const { result, error } = await post("", ["SCAN", cursor, "COUNT", 1000]);
    if (error) throw new Error(`SCAN failed: ${error}`);
    cursor = String(result[0]);
    for (const key of result[1]) keys.add(key);
  } while (cursor !== "0");
  return [...keys];
}

async function scanSet(key) {
  const members = new Set();
  let cursor = "0";
  do {
    const [{ result, error }] = await post("/pipeline", [["SSCAN", key, cursor, "COUNT", 1000]]);
    if (error) return [{ error }];
    cursor = String(result[0]);
    for (const m of result[1]) members.add(m);
  } while (cursor !== "0");
  return [{ result: [...members] }];
}

async function dumpKey(key) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [t, e] = await post("/pipeline", [["TYPE", key], ["PEXPIRETIME", key]]);
    if (t.error || e.error) throw new Error(`Redis command failed: ${t.error ?? e.error}`);
    const type = t.result;
    if (type === "none" || e.result === -2) return null;
    if (!READ[type] && type !== "set") throw new Error(`Unsupported key type "${type}"; backup aborted`);
    const [{ result, error }] = type === "set" ? await scanSet(key) : await post("/pipeline", [READ[type](key)]);
    if (error?.includes("WRONGTYPE")) continue;
    if (error) throw new Error(`Redis command failed: ${error}`);
    if (result === null || (Array.isArray(result) && result.length === 0)) return null;
    return { key, type, value: result, expiresAt: e.result === -1 ? null : e.result };
  }
  throw new Error("A key kept changing type during backup");
}

async function main() {
  if (!url || !token) throw new Error("Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL and KV_REST_API_TOKEN)");
  const entries = [];
  for (const key of await scanKeys()) {
    const entry = await dumpKey(key);
    if (entry) entries.push(entry);
  }
  const now = new Date();
  const json = JSON.stringify({ version: 1, createdAt: now.toISOString(), keys: entries });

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
