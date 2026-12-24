// Two-account isolation check against the built server and a real PostgreSQL.
// TEST_DATABASE_URL must point to a disposable database that already has the
// schema (pnpm --filter @workspace/db run push); DATABASE_URL is never used.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : "TEST_DATABASE_URL is not set";
const requireFromDb = createRequire(new URL("../../../lib/db/package.json", import.meta.url));
const port = Number(process.env.TEST_PORT ?? 5599);
const base = `http://127.0.0.1:${port}/api`;
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const run = randomUUID().slice(0, 8);
const A = `user_a_${run}`;
const B = `user_b_${run}`;
let server;
let pool;

function token(userId) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${encode({ alg: "RS256", typ: "JWT", kid: "test" })}.${encode({
    sub: userId, sid: `sess_${userId}`, iss: "https://test.clerk.accounts.dev",
    iat: now - 5, nbf: now - 5, exp: now + 600,
  })}`;
  return `${body}.${createSign("RSA-SHA256").update(body).sign(privateKey, "base64url")}`;
}

async function call(userId, method, path, body, account = userId) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(userId ? { Authorization: `Bearer ${token(userId)}` } : {}),
      ...(account ? { "X-Account-Id": account } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

const snapshot = (tag, extra = {}) => ({
  books: [{
    id: `${tag}-book-${run}`, title: `Book ${tag}`, author: "Author", pages: 100, currentPage: 10,
    genre: "", startDate: "", finishDate: "", status: "currentlyReading", rating: 4,
    description: "", notes: `secret ${tag}`, quotes: [], coverDataUrl: "", coverPath: "",
    customShelves: ["Shelf"], history: [{ date: "2026-01-01", page: 10 }],
  }],
  sessions: [{ id: `${tag}-session-${run}`, date: "2026-01-01", durationSeconds: 60, bookId: `${tag}-book-${run}`, pagesRead: 10 }],
  diary: [{ id: `${tag}-diary-${run}`, date: "2026-01-01", bookId: `${tag}-book-${run}`, pages: 10, timeMinutes: 1, mood: "", note: `note ${tag}`, rating: 0 }],
  goal: 12,
  completedLessons: [`lesson-${tag}`],
  quizResults: [{ id: `${tag}-quiz-${run}`, date: "2026-01-01", score: 1, total: 1, quizId: "q" }],
  artActivityDates: ["2026-01-01"],
  shelves: ["Shelf"],
  ...extra,
});
const blank = {
  books: [], sessions: [], diary: [], goal: 24, completedLessons: [],
  quizResults: [], artActivityDates: [], shelves: [],
};
const dataOf = async (userId) => (await call(userId, "GET", "/me/data")).body.data;

before(async () => {
  if (skip) return;
  const pg = requireFromDb("pg");
  pool = new pg.Pool({ connectionString: databaseUrl });
  server = spawn(process.execPath, [fileURLToPath(new URL("../dist/index.mjs", import.meta.url))], {
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      ...process.env, DATABASE_URL: databaseUrl, PORT: String(port), LOG_LEVEL: "error", NODE_ENV: "production",
      CLERK_JWT_KEY: publicKey, CLERK_SECRET_KEY: "sk_test_isolation",
      CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("test.clerk.accounts.dev$").toString("base64")}`,
    },
  });
  for (let attempt = 0; ; attempt += 1) {
    if (await fetch(`${base}/healthz`).then((r) => r.ok, () => false)) break;
    if (attempt > 60) throw new Error("API server did not start");
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await pool.query("insert into roles (id, label) values ('user', 'User') on conflict do nothing");
  for (const id of [A, B]) {
    await pool.query("insert into users (id, email) values ($1, $2)", [id, `${id}@example.test`]);
  }
});

after(async () => {
  server?.kill();
  if (pool) {
    await pool.query("delete from users where id = any($1)", [[A, B]]);
    await pool.end();
  }
});

test("personal endpoints need a session, public content does not", { skip }, async () => {
  for (const [method, path] of [["GET", "/me"], ["GET", "/me/data"], ["PUT", "/me/data"], ["POST", "/me/import"], ["POST", "/me/import/check"]]) {
    assert.equal((await call(null, method, path, method === "GET" ? undefined : {}, A)).status, 401, path);
  }
  assert.equal((await call(null, "GET", "/content")).status, 200);
  assert.equal((await call(null, "GET", "/content/atlas/availability")).status, 200);
});

test("each account reads back only its own records", { skip }, async () => {
  const saved = snapshot("a");
  assert.equal((await call(A, "PUT", "/me/data", saved)).status, 200);
  assert.deepEqual(await dataOf(B), blank);
  assert.equal((await call(B, "PUT", "/me/data", snapshot("b"))).status, 200);
  assert.deepEqual(await dataOf(A), saved);
  assert.deepEqual(await dataOf(B), snapshot("b"));
  const { headers } = await call(A, "GET", "/me/data");
  assert.match(headers.get("cache-control"), /no-store/);
});

test("ids and userId of another account cannot be used to change its records", { skip }, async () => {
  for (const part of ["books", "sessions", "diary", "quizResults"]) {
    const stolen = { ...snapshot("b"), [part]: snapshot("a")[part].map((item) => ({ ...item, userId: A })) };
    assert.equal((await call(B, "PUT", "/me/data", stolen)).status, 409, part);
  }
  const forged = snapshot("b");
  forged.books[0].userId = A;
  assert.equal((await call(B, "PUT", "/me/data", { ...forged, userId: A })).status, 200);
  assert.deepEqual(await dataOf(A), snapshot("a"));
  assert.deepEqual(await dataOf(B), snapshot("b"));
});

test("a page opened for A cannot write once the session belongs to B", { skip }, async () => {
  assert.equal((await call(B, "PUT", "/me/data", blank, A)).status, 409);
  assert.equal((await call(B, "PUT", "/me/data", blank, null)).status, 409);
  assert.equal((await call(B, "GET", "/me/data", undefined, A)).status, 409);
  assert.deepEqual(await dataOf(B), snapshot("b"));
});

test("a client cannot attach a stored file it was never given", { skip }, async () => {
  const data = snapshot("b");
  data.books[0].coverPath = "/objects/uploads/private";
  assert.equal((await call(B, "PUT", "/me/data", data)).status, 200);
  assert.equal((await dataOf(B)).books[0].coverPath, "");
  await pool.query("update books set cover_path = '/objects/own' where user_id = $1", [B]);
  data.books[0].coverPath = "/objects/own";
  await call(B, "PUT", "/me/data", data);
  assert.equal((await dataOf(B)).books[0].coverPath, "/objects/own");
});

test("clearing one account leaves the other intact", { skip }, async () => {
  assert.equal((await call(B, "PUT", "/me/data", blank)).status, 200);
  assert.deepEqual(await dataOf(B), blank);
  assert.deepEqual(await dataOf(A), snapshot("a"));
});

test("browser records of A are not importable by B, unowned ones are", { skip }, async () => {
  const check = async (recordIds) => (await call(B, "POST", "/me/import/check", { recordIds })).body.claimable;
  assert.equal(await check([`a-book-${run}`, `free-${run}`]), false);
  assert.equal(await check(["b1", "d1"]), false);
  assert.equal(await check([`free-${run}`]), true);
  const importId = randomUUID();
  assert.equal((await call(B, "POST", "/me/import", { importId, data: snapshot("a") })).status, 409);
  const demo = snapshot("free");
  demo.books[0].id = "b1";
  demo.diary[0].bookId = "b1";
  const imported = await call(B, "POST", "/me/import", { importId, data: demo });
  assert.equal(imported.status, 201);
  assert.notEqual(imported.body.data.books[0].id, "b1");
  assert.equal(imported.body.data.diary[0].bookId, imported.body.data.books[0].id);
});

test("repeated and parallel saves neither duplicate records nor move lesson dates", { skip }, async () => {
  const completedAt = () => pool.query("select completed_at from lesson_completions where user_id = $1", [A]);
  const { rows: [first] } = await completedAt();
  const results = await Promise.all(Array.from({ length: 5 }, () => call(A, "PUT", "/me/data", snapshot("a"))));
  assert.deepEqual(results.map(({ status }) => status), [200, 200, 200, 200, 200]);
  assert.deepEqual(await dataOf(A), snapshot("a"));
  assert.deepEqual((await completedAt()).rows, [first]);
});
