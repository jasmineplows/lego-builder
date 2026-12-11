import "server-only";
import { Redis } from "@upstash/redis";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Inventory } from "../inventory/parse";
import type { Build } from "../geometry/model";
import type { Job } from "../jobs/tick";

// Storage: Upstash Redis in production (Vercel Marketplace sets the env vars),
// a local JSON folder for development when no Redis is configured.

export type BuildSummary = Pick<Build, "id" | "title" | "request" | "size" | "mode" | "createdAt" | "thumbnail"> & {
  partCount: number;
};

export type FeedbackEntry = {
  id: string;
  createdAt: string;
  message: string;
  email: string;
  page: string;
  buildId?: string;
  status: "new" | "shipped";
  shippedAt?: string;
  prUrl?: string;
  summary?: string;
};

interface Store {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string, ttlSeconds: number): Promise<number>;
}

function redisStore(url: string, token: string): Store {
  const redis = new Redis({ url, token });
  return {
    get: async <T,>(key: string) => (await redis.get<T>(key)) ?? null,
    set: async (key, value) => {
      await redis.set(key, value);
    },
    del: async (key) => {
      await redis.del(key);
    },
    incr: async (key, ttl) => {
      const n = await redis.incr(key);
      if (n === 1) await redis.expire(key, ttl);
      return n;
    },
  };
}

function fileStore(dir: string): Store {
  const file = (key: string) => path.join(dir, encodeURIComponent(key) + ".json");
  return {
    get: async <T,>(key: string) => {
      try {
        return JSON.parse(await fs.readFile(file(key), "utf8")) as T;
      } catch {
        return null;
      }
    },
    set: async (key, value) => {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(file(key), JSON.stringify(value));
    },
    del: async (key) => {
      await fs.rm(file(key), { force: true });
    },
    incr: async (key) => {
      const cur = ((await fileStore(dir).get<number>(key)) ?? 0) + 1;
      await fileStore(dir).set(key, cur);
      return cur;
    },
  };
}

let store: Store | null = null;
function getStore(): Store {
  if (store) return store;
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (url && token) store = redisStore(url, token);
  else if (process.env.VERCEL) throw new Error("No database configured: add Upstash Redis from the Vercel Marketplace.");
  else store = fileStore(path.join(process.cwd(), ".data"));
  return store;
}

const K = {
  inventory: "bb:inventory",
  buildIndex: "bb:builds",
  build: (id: string) => `bb:build:${id}`,
  daily: (day: string) => `bb:daily:${day}`,
  job: (id: string) => `bb:job:${id}`,
  creditAlert: "bb:credit-alert",
  feedbackIndex: "bb:feedback",
  feedback: (id: string) => `bb:feedback:${id}`,
};

export async function getInventory(): Promise<Inventory | null> {
  return getStore().get<Inventory>(K.inventory);
}

export async function saveInventory(inv: Inventory): Promise<void> {
  await getStore().set(K.inventory, inv);
}

export async function listBuilds(): Promise<BuildSummary[]> {
  return (await getStore().get<BuildSummary[]>(K.buildIndex)) ?? [];
}

export async function getBuild(id: string): Promise<Build | null> {
  return getStore().get<Build>(K.build(id));
}

export async function saveBuild(build: Build): Promise<void> {
  const s = getStore();
  await s.set(K.build(build.id), build);
  const index = await listBuilds();
  const { id, title, request, size, mode, createdAt, thumbnail } = build;
  const summary: BuildSummary = { id, title, request, size, mode, createdAt, thumbnail, partCount: build.parts.length };
  const at = index.findIndex((b) => b.id === id);
  if (at >= 0) index[at] = summary;
  else index.unshift(summary);
  await s.set(K.buildIndex, index);
}

export async function deleteBuild(id: string): Promise<void> {
  const s = getStore();
  await s.del(K.build(id));
  await s.set(K.buildIndex, (await listBuilds()).filter((b) => b.id !== id));
}

/** Counts a design request against today's cap. Returns the count including this one. */
export async function countDesignToday(): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  return getStore().incr(K.daily(day), 60 * 60 * 36);
}

/** True only for the first out-of-credit alert in each 6-hour window. */
export async function claimCreditAlert(): Promise<boolean> {
  return (await getStore().incr(K.creditAlert, 60 * 60 * 6)) === 1;
}

export async function getJob(id: string): Promise<Job | null> {
  return getStore().get<Job>(K.job(id));
}

export async function saveJob(job: Job): Promise<void> {
  await getStore().set(K.job(job.id), job);
}

export async function getFeedback(id: string): Promise<FeedbackEntry | null> {
  return getStore().get<FeedbackEntry>(K.feedback(id));
}

export async function saveFeedback(entry: FeedbackEntry): Promise<void> {
  const s = getStore();
  await s.set(K.feedback(entry.id), entry);
  const ids = (await s.get<string[]>(K.feedbackIndex)) ?? [];
  if (!ids.includes(entry.id)) await s.set(K.feedbackIndex, [...ids, entry.id]);
}

/** Oldest first. */
export async function listFeedback(): Promise<FeedbackEntry[]> {
  const s = getStore();
  const ids = (await s.get<string[]>(K.feedbackIndex)) ?? [];
  const entries = await Promise.all(ids.map((id) => s.get<FeedbackEntry>(K.feedback(id))));
  return entries.filter((e): e is FeedbackEntry => e !== null);
}
