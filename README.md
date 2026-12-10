# Brick Buddy 🧱

A website where a kid says what he wants to build ("a dragon!") and gets:

- a 3D model built only from bricks he owns. It spins on its own, and you can drag to turn it.
- step-by-step building instructions, on screen or printed.

## How it stays accurate

Claude never writes the instructions as text. It returns an exact list of parts with grid positions:
`{part, color, x, y, z, rot}` (x/z in studs, y in plate heights). The app's own code then checks the list:

1. Every part and color is in his inventory, in a high enough quantity ("Use my bricks" mode).
2. No two parts overlap.
3. Every part really clicks onto studs of another part. Tiles are smooth, and slopes only have studs on their top row.
4. The whole model is one connected piece.

If anything fails, the exact errors go back to Claude to fix (up to 3 rounds). An invalid model is never shown.
The building steps are then worked out by code: each part is placed only once it can actually be pressed on.

The checker lives in `lib/geometry/validate.ts` and the step planner in `lib/geometry/steps.ts`. Tests are in `tests/`.

## What the builder can use

Regular bricks, plates, tiles, slopes (45°, 33°, 65°, inverted, curved, cheese), round bricks, plates and tiles,
cones, baseplates, and 1×1 tooth plates. Printed tiles (such as eye tiles) count as their plain shape and get drawn with an eye.
The full list is in `lib/catalog/parts.ts`.

Special pieces (animals, dragon heads, wings, claws with clips, hinges) show up in the inventory as
"can't use yet": the app can't check how they attach, so it never puts them in a build.

## Inventory file

Upload on the **Grown-ups** page: `.xlsx`, `.csv` or tab-separated, with a header row like
`Category, Piece, Color, Part No., Element ID, Quantity`. Only **Part No.** and **Quantity** are required, and **Color** is needed for building.
The parser handles leading apostrophes in part numbers (`'80017pr0003`) and rows where Piece and Color got merged into one cell.
After uploading, check the numbers in the table, fix any that are wrong, then press **Save**.

## Run it on your computer

```bash
npm install
cp .env.example .env.local     # then add your ANTHROPIC_API_KEY
npm run dev                    # http://localhost:3000
npx tsx scripts/seed-demo.ts   # optional: a demo inventory and a demo robot build, no API key needed
npm test                       # unit tests
```

Without Redis settings, data is kept in a local `.data/` folder.
Leave `FAMILY_PASSCODE` empty to skip the passcode while trying it out.

## Put it on the web (Vercel, free plan)

1. Put this folder in a GitHub repository.
2. On vercel.com: **Add New → Project**, import the repository, and press Deploy.
3. In the project, go to **Storage → Marketplace → Upstash (Redis)**, create a free database and connect it to the project.
   This adds the Redis settings for you.
4. In **Settings → Environment Variables**, add:
   - `ANTHROPIC_API_KEY`: a Claude API key from console.anthropic.com
   - `FAMILY_PASSCODE`: the passcode the family types once per device (use a few words, not 4 digits)
   - `SESSION_SECRET`: any long random string
   - `DAILY_BUILD_LIMIT` (optional, default 20): the most new designs per day, to protect your API credits
   - the QStash, Gmail and `APP_URL` settings from **Background builds** below
5. Redeploy, then open the site, type the passcode, go to **Grown-ups** and upload the inventory.

## Background builds

A build runs in the background, so nobody has to keep the page open, and you get an email with the link when it's ready.
Claude designs through the Message Batches API. Upstash QStash calls `/api/jobs/tick` about once a minute to check on the batch,
send fix rounds and save the finished build. Each call is short, so it fits Vercel's free plan.
Once a design passes the checker, the server draws it from three sides and Claude gets one "look again" round to fix anything
that looks off (up to 2 fix rounds after that). If that doesn't work out, the earlier valid build is delivered.
Without a valid build a job gives up after 60 minutes; once the look-again has started, the valid build is delivered by 90 minutes.

- **QStash** (console.upstash.com → QStash, free tier: 1,000 messages a day): copy `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`.
  `/api/jobs/tick` skips the family passcode and checks the QStash signature instead.
- **Gmail**: `GMAIL_USER` is the Gmail address that sends the emails (e.g. `jasmineplows@gmail.com`).
  `GMAIL_APP_PASSWORD` is a Google App Password (the Google account needs 2-Step Verification; create one at myaccount.google.com/apppasswords).
  Gmail limits how many emails a day a personal account can send. Without both settings, no email is sent, but the status page still works.
- **`APP_URL`**: the site's public address, e.g. `https://brick-buddy.vercel.app`. Email links and QStash calls use it.
  Set it in production. QStash can't reach preview deployments behind Vercel's Deployment Protection, and it can't reach `localhost`.
  So background builds don't run with `npm run dev` unless `APP_URL` points at a public tunnel.
- `npx tsx scripts/e2e-batch.ts "a dragon" L mine out/dragon` runs one real build through the same code with a local loop instead of QStash.
  It writes `before.json`/`after.json` (around the look-again round) and their pictures to the folder.
  It uses your `ANTHROPIC_API_KEY` and costs real money.

## Tester feedback

The 💬 Feedback button on every page sends a note (what happened, an optional build link and a grown-up's email).
Notes are stored in the same database as builds (Upstash Redis, or `.data/` locally) under `bb:feedback:<id>`, with an id list at `bb:feedback`.

- `POST /api/feedback` (family passcode): `{ message, email, page, buildId? }` → `{ id }`, or `400 { error }`.
- `GET /api/admin/feedback?status=new|shipped` (no status = all) → `{ feedback: FeedbackEntry[] }`, oldest first.
- `POST /api/admin/feedback/<id>/shipped`: `{ prUrl?, summary? }` → `{ id, status: "shipped", emailed }`.
  Marks the note shipped and emails the tester once; calling it again sends nothing. `404` for an unknown id.

The two admin endpoints skip the family passcode and need `Authorization: Bearer <FEEDBACK_ADMIN_TOKEN>`.
`FEEDBACK_ADMIN_TOKEN` is a long random string you set in the Vercel environment variables; without it they always answer `401`.

## Cost

Each design uses Claude Opus 5.5 ($4 per million input tokens, $20 per million output tokens at the time of writing; batches are billed at half that).
Most of the cost is output: the model's thinking plus the part list, more for bigger builds and when fix rounds are needed.
Set a monthly spend limit in the Anthropic Console as a backstop.

## Project map

| Path | What it is |
|---|---|
| `app/page.tsx` | "What do you want to build?", size, and "my bricks / dream big" |
| `app/build/[id]/page.tsx` | spinning model, shopping list, step-by-step mode |
| `app/print/[id]/page.tsx` | printable guide |
| `app/builds/page.tsx` | My Builds gallery |
| `app/parent/page.tsx` | inventory upload and review |
| `app/api/design/route.ts` | saves a build job and starts it in the background |
| `app/job/[id]/page.tsx` | build status while it runs; opens the build when done |
| `app/api/jobs/` | job status, and the QStash tick that moves a job along |
| `lib/jobs/` | the job state machine (design → check → fix), queue and email |
| `lib/claude/` | prompt, JSON schema, batch request, reading a reply |
| `lib/geometry/` | build types, checker, step planner |
| `lib/catalog/` | part shapes and colors |
| `lib/render/` | three.js brick geometry, still pictures for icons, print and thumbnails |
| `proxy.ts`, `lib/auth.ts` | family passcode |
| `lib/store/` | Upstash Redis, or local files in development |
