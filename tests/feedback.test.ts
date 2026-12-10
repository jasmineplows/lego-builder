import { readFileSync, existsSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Entry = { id: string; createdAt: string; message: string; email: string; page: string; buildId?: string; status: "new" | "shipped"; shippedAt?: string; prUrl?: string; summary?: string };

const db = vi.hoisted(() => new Map<string, Entry>());
const store = vi.hoisted(() => ({
  saveFeedback: vi.fn(async (e: Entry) => void db.set(e.id, structuredClone(e))),
  getFeedback: vi.fn(async (id: string) => structuredClone(db.get(id) ?? null)),
  listFeedback: vi.fn(async () => [...db.values()].map((e) => structuredClone(e))),
}));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn(async () => {}) }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/store", () => store);
vi.mock("@/lib/jobs/email", () => mail);

const TOKEN = "test-admin-token-0123456789";
const APP = "https://brick.example";
const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const auth = { Authorization: `Bearer ${TOKEN}` };

async function submit(body: unknown) {
  const { POST } = await import("../app/api/feedback/route");
  return POST(new Request(`${APP}/api/feedback`, json(body)));
}
async function list(headers: Record<string, string> = auth, status = "new") {
  const { GET } = await import("../app/api/admin/feedback/route");
  return GET(new Request(`${APP}/api/admin/feedback?status=${status}`, { headers }));
}
async function ship(id: string, body: unknown = {}, headers: Record<string, string> = auth) {
  const { POST } = await import("../app/api/admin/feedback/[id]/shipped/route");
  return POST(new Request(`${APP}/api/admin/feedback/${id}/shipped`, json(body, headers)), { params: Promise.resolve({ id }) });
}

beforeEach(() => {
  db.clear();
  mail.sendEmail.mockClear();
  process.env.FEEDBACK_ADMIN_TOKEN = TOKEN;
  process.env.APP_URL = APP;
});

describe("feedback button and form", () => {
  const button = existsSync(new URL("../components/FeedbackButton.tsx", import.meta.url)) ? readFileSync(new URL("../components/FeedbackButton.tsx", import.meta.url), "utf8") : "";
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");

  it("is on every page through the layout", () => {
    expect(layout).toMatch(/<FeedbackButton\b/);
  });

  it("opens a form with what happened, an optional build link filled from the build page, and a required email", () => {
    expect(button).toMatch(/Feedback/);
    expect(button).toMatch(/<textarea/);
    expect(button).toMatch(/type="email"[^>]*required|required[^>]*type="email"/);
    expect(button).toMatch(/\/build\//);
    expect(button).toContain("/api/feedback");
  });
});

describe("POST /api/feedback", () => {
  it("stores an entry with id, timestamp, message, email, page and build id, status new", async () => {
    const r = await submit({ message: "The dragon's wing fell off", email: "tester@example.com", page: "/build/b123", buildId: "b123" });
    expect(r.status).toBe(200);
    const { id } = await r.json();
    expect(typeof id).toBe("string");
    const e = db.get(id)!;
    expect(e).toMatchObject({ id, message: "The dragon's wing fell off", email: "tester@example.com", page: "/build/b123", buildId: "b123", status: "new" });
    expect(Number.isNaN(Date.parse(e.createdAt))).toBe(false);
  });

  it("rejects an empty message or a bad email", async () => {
    for (const body of [{ message: " ", email: "t@example.com", page: "/" }, { message: "hi", email: "nope", page: "/" }, { message: "hi", page: "/" }]) {
      expect((await submit(body)).status).toBe(400);
    }
    expect(db.size).toBe(0);
  });
});

describe("admin feedback endpoints", () => {
  it("both return 401 without the token, with a wrong one, or when FEEDBACK_ADMIN_TOKEN is not set", async () => {
    await submit({ message: "m", email: "t@example.com", page: "/" });
    const id = [...db.keys()][0];
    for (const h of [{} as Record<string, string>, { Authorization: "Bearer wrong" }, { Authorization: TOKEN }, { Authorization: `Bearer ${TOKEN}x` }]) {
      expect((await list(h)).status).toBe(401);
      expect((await ship(id, {}, h)).status).toBe(401);
    }
    delete process.env.FEEDBACK_ADMIN_TOKEN;
    expect((await list({ Authorization: "Bearer " })).status).toBe(401);
    expect((await ship(id, {}, { Authorization: "Bearer " })).status).toBe(401);
    expect(db.get(id)!.status).toBe("new");
    expect(mail.sendEmail).not.toHaveBeenCalled();
  });

  it("compares the secret in constant time", () => {
    const src = ["../app/api/admin/feedback/route.ts", "../lib/feedback.ts", "../lib/admin-auth.ts"]
      .map((p) => new URL(p, import.meta.url))
      .filter((u) => existsSync(u))
      .map((u) => readFileSync(u, "utf8"))
      .join("\n");
    expect(src).toMatch(/timingSafeEqual/);
  });

  it("GET ?status=new lists only new entries", async () => {
    await submit({ message: "one", email: "a@example.com", page: "/" });
    await submit({ message: "two", email: "b@example.com", page: "/" });
    const shippedId = [...db.keys()][1];
    await ship(shippedId);
    const r = await list();
    expect(r.status).toBe(200);
    const { feedback } = await r.json();
    expect(feedback.map((e: Entry) => e.message)).toEqual(["one"]);
    const all = await (await list(auth, "shipped")).json();
    expect(all.feedback.map((e: Entry) => e.message)).toEqual(["two"]);
  });

  it("shipped marks the entry and emails the tester exactly once, linking to the app; repeat calls don't email again", async () => {
    await submit({ message: "wing fell off", email: "tester@example.com", page: "/build/b1", buildId: "b1" });
    const id = [...db.keys()][0];
    const r1 = await ship(id, { prUrl: "https://github.com/jasmineplows/lego-builder/pull/99", summary: "Wings stay on now" });
    expect(r1.status).toBe(200);
    expect(await r1.json()).toMatchObject({ id, status: "shipped", emailed: true });
    expect(db.get(id)).toMatchObject({ status: "shipped", prUrl: "https://github.com/jasmineplows/lego-builder/pull/99", summary: "Wings stay on now" });
    expect(mail.sendEmail).toHaveBeenCalledTimes(1);
    const msg = (mail.sendEmail.mock.calls[0] as unknown as [{ to: string; subject: string; text: string; html: string }])[0];
    expect(msg.to).toBe("tester@example.com");
    expect(msg.text).toContain(APP);
    expect(msg.text).toMatch(/fixed/i);
    expect(msg.text).toMatch(/live/i);

    for (let i = 0; i < 2; i++) {
      const again = await ship(id, { prUrl: "x" });
      expect(again.status).toBe(200);
      expect(await again.json()).toMatchObject({ id, status: "shipped", emailed: false });
    }
    expect(mail.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("shipped returns 404 for an unknown id", async () => {
    expect((await ship("nope")).status).toBe(404);
    expect(mail.sendEmail).not.toHaveBeenCalled();
  });

  it("the admin endpoints skip the family passcode (they use the bearer token); the feedback form API does not", async () => {
    const { config } = await import("../proxy");
    const gated = (p: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(p));
    expect(gated("/api/admin/feedback")).toBe(false);
    expect(gated("/api/admin/feedback/abc/shipped")).toBe(false);
    expect(gated("/api/feedback")).toBe(true);
  });
});

describe("docs", () => {
  it("README and .env.example name FEEDBACK_ADMIN_TOKEN with no value", () => {
    expect(readFileSync(new URL("../README.md", import.meta.url), "utf8")).toContain("FEEDBACK_ADMIN_TOKEN");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toMatch(/^FEEDBACK_ADMIN_TOKEN=$/m);
  });
});
