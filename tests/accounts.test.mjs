import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { OAuth2Client } from "google-auth-library";
import { mountAccounts } from "../accounts.mjs";
import { iconSize } from "../profile.mjs";

const clientId = "1234-testing.apps.googleusercontent.com";
const androidClientId = "1234-android-testing.apps.googleusercontent.com";
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicKey = keys.publicKey.export({ type: "spki", format: "pem" });
const json = value => Buffer.from(JSON.stringify(value)).toString("base64url");

function googleToken(claims) {
  const now = Math.floor(Date.now() / 1000);
  const value = `${json({ alg: "RS256", kid: "test-key" })}.${json({
    iss: "https://accounts.google.com", aud: clientId, iat: now, exp: now + 3600, ...claims,
  })}`;
  return `${value}.${sign("RSA-SHA256", Buffer.from(value), keys.privateKey).toString("base64url")}`;
}

async function appFor(context, enabled = true) {
  const app = express();
  app.use("/api", express.json({ limit: "2kb" }));
  const server = app.listen(0, "127.0.0.1");
  context.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  const secondary = `http://localhost:${port}`;
  const oauth = new OAuth2Client(clientId, "example-secret", `${origin}/auth/google/callback`);
  const claimsByCode = new Map();
  oauth.getToken = async ({ code, codeVerifier, redirect_uri }) => {
    const { challenge, redirectUri, ...claims } = claimsByCode.get(code);
    assert.equal(createHash("sha256").update(codeVerifier).digest("base64url"), challenge);
    assert.equal(redirect_uri, redirectUri);
    return { tokens: { id_token: googleToken(claims) } };
  };
  oauth.getFederatedSignonCertsAsync = async () => ({ certs: { "test-key": publicKey } });
  const { participantAttributes } = mountAccounts(app, {
    origin, clientId: enabled ? clientId : "", clientSecret: "example-secret", databaseFile: ":memory:", oauthClient: oauth,
    androidClientId,
    originFor: request => request.get("Host") === `localhost:${port}` ? secondary : origin,
  });
  app.post("/api/test-attributes", (request, response) => response.json(participantAttributes(request) ?? null));
  function request(path, { method = "GET", cookie, body, contentType, site = origin, from = site, fetchSite } = {}) {
    const headers = { Origin: from };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = contentType || "application/json";
    if (fetchSite) headers["Sec-Fetch-Site"] = fetchSite;
    return fetch(`${site}${path}`, {
      method, headers, body: contentType || body === undefined ? body : JSON.stringify(body), redirect: "manual",
    });
  }
  async function start(query = "", site = origin, path = "/auth/google", cookie) {
    const result = await request(`${path}${query}`, { site, cookie, fetchSite: "none" });
    assert.equal(result.status, 302);
    const google = new URL(result.headers.get("Location"));
    assert.equal(google.origin, "https://accounts.google.com");
    assert.equal(google.searchParams.get("code_challenge_method"), "S256");
    assert.equal(google.searchParams.get("scope"), "openid profile");
    assert.equal(google.searchParams.get("redirect_uri"), `${site}/auth/google/callback`);
    return { site, cookie: result.headers.getSetCookie()[0].split(";")[0], params: google.searchParams };
  }
  async function callback(attempt, { subject = "demo-123", code = subject, ...claims } = {}, cookie = attempt.cookie) {
    claimsByCode.set(code, {
      sub: subject, name: "Perfil de teste", nonce: attempt.params.get("nonce"),
      challenge: attempt.params.get("code_challenge"), redirectUri: attempt.params.get("redirect_uri"), ...claims,
    });
    return request(`/auth/google/callback?${new URLSearchParams({ code, state: attempt.params.get("state") })}`, { cookie, site: attempt.site });
  }
  return { request, start, callback, origin, secondary };
}

function getSession(response) {
  const header = response.headers.getSetCookie().find(value => value.startsWith("sofa_session="));
  assert.match(header, /;\s*HttpOnly/i);
  assert.match(header, /;\s*SameSite=Lax/i);
  return header.split(";")[0];
}

test("Google disabled leaves visitor admissions available without opening a database", async context => {
  const { request } = await appFor(context, false);
  assert.deepEqual(await (await request("/api/account")).json(), { googleEnabled: false, profile: null });
  assert.equal(await (await request("/api/test-attributes", { method: "POST" })).json(), null);
});

test("OAuth requires the originating cookie, single-use state, a verified audience and the matching nonce", async context => {
  const { request, start, callback } = await appFor(context);
  const attempt = await start("?sala=4321");
  assert.equal((await callback(attempt, {}, "")).headers.get("Location"), "/?login=erro");
  const accepted = await callback(attempt);
  assert.equal(accepted.headers.get("Location"), "/?sala=4321");
  const cookie = getSession(accepted);
  const replay = await callback(attempt);
  assert.equal(replay.headers.get("Location"), "/?login=erro");
  assert.ok(!replay.headers.getSetCookie().some(value => value.startsWith("sofa_session=")));
  assert.deepEqual((await (await request("/api/account", { cookie })).json()).profile,
    { displayName: "Perfil de teste", color: "", figureColor: "", iconId: null });
  assert.equal((await callback(await start(), { nonce: "wrong" })).headers.get("Location"), "/?login=erro");
  assert.equal((await callback(await start(), { aud: "wrong" })).headers.get("Location"), "/?login=erro");
  const untrusted = await start("?sala=https://other.invalid");
  assert.equal((await callback(untrusted)).headers.get("Location"), "/");
});

test("Windows Google sign-in connects the existing profile once, using the Windows verifier", async context => {
  const { request, start, callback, origin, secondary } = await appFor(context);
  const browser = getSession(await callback(await start()));
  await request("/api/account/figure-color", { method: "PUT", cookie: browser, body: { color: "verde" } });
  const { room } = await (await request("/api/account/room", {
    method: "PUT", cookie: browser, body: { name: "Sala no sofá", password: "senha-da-sala" },
  })).json();

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const attempt = await start(`?port=50123&challenge=${challenge}`, secondary, "/auth/google/windows");
  const otherTab = await start("?sala=5678", secondary, "/auth/google", attempt.cookie);
  assert.notEqual(attempt.cookie.split("=")[0], otherTab.cookie.split("=")[0]);
  assert.equal((await callback({ ...attempt, site: origin })).headers.get("Location"), "/?login=erro");
  const accepted = await callback(attempt);
  assert.equal(accepted.status, 303);
  assert.ok(!accepted.headers.getSetCookie().some(value => value.startsWith("sofa_session=")));
  const handoff = new URL(accepted.headers.get("Location"));
  assert.equal(handoff.origin, "http://127.0.0.1:50123");
  assert.equal(handoff.pathname, `/sofa-on/google/${challenge}`);
  const ticket = handoff.searchParams.get("ticket");
  assert.match(ticket, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await callback(attempt)).headers.get("Location"), "/?login=erro");
  assert.equal((await callback(otherTab, { subject: "other-tab" })).headers.get("Location"), "/?sala=5678");

  const path = "/api/account/windows/google";
  const claim = { method: "POST", site: secondary, body: { ticket, verifier } };
  assert.equal((await request(path, { ...claim, from: "https://other.invalid" })).status, 403);
  const wrongVerifier = await request(path, { ...claim, body: { ticket, verifier: challenge } });
  assert.equal(wrongVerifier.status, 401);
  assert.deepEqual(wrongVerifier.headers.getSetCookie(), []);
  assert.equal((await request(path, { method: "POST", body: claim.body })).status, 401);
  const claims = await Promise.all([request(path, claim), request(path, claim)]);
  assert.deepEqual(claims.map(result => result.status).sort(), [200, 401]);
  const signedIn = claims.find(result => result.ok);
  const cookie = getSession(signedIn);
  assert.equal((await signedIn.json()).profile.figureColor, "verde");
  assert.deepEqual(await (await request("/api/account/room", { cookie, site: secondary })).json(), { room });
  assert.equal((await (await request("/api/account", { cookie: browser })).json()).profile.figureColor, "verde");
});

test("Windows Google sign-in rejects invalid redirects and expired tickets and reports cancellation", async context => {
  const { request, start, callback } = await appFor(context);
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const path = "/auth/google/windows";
  const query = `?port=50123&challenge=${challenge}`;
  for (const port of ["0", "65536", "50123&port=50124", "50123%2F%2Fother.invalid"]) {
    assert.equal((await request(`${path}?port=${port}&challenge=${challenge}`)).status, 400);
  }
  assert.equal((await request(path + query, { fetchSite: "cross-site" })).status, 400);

  const cancelled = await start(query, undefined, path);
  const denied = await request(`/auth/google/callback?error=access_denied&state=${cancelled.params.get("state")}`,
    { cookie: cancelled.cookie, site: cancelled.site });
  assert.equal(denied.headers.get("Location"), `http://127.0.0.1:50123/sofa-on/google/${challenge}?erro=1`);

  let now = Date.now();
  context.mock.method(Date, "now", () => now);
  const accepted = await callback(await start(query, undefined, path));
  const ticket = new URL(accepted.headers.get("Location")).searchParams.get("ticket");
  now += 6 * 60_000;
  const expired = await request("/api/account/windows/google", { method: "POST", body: { ticket, verifier } });
  assert.equal(expired.status, 401);
  assert.deepEqual(expired.headers.getSetCookie(), []);
});

test("Android Google sign-in opens the existing profile and room and consumes its challenge only once", async context => {
  const { request, start, callback, secondary } = await appFor(context);
  const browserCookie = getSession(await callback(await start()));
  assert.equal((await request("/api/account/figure-color", {
    method: "PUT", cookie: browserCookie, body: { color: "verde" },
  })).status, 200);
  const saved = await request("/api/account/room", {
    method: "PUT", cookie: browserCookie, body: { name: "Sala no sofá", password: "senha-da-sala" },
  });
  assert.equal(saved.status, 200);
  const { room } = await saved.json();
  assert.equal((await (await request("/api/account")).json()).androidGoogleEnabled, true);
  const issued = await request("/api/account/android/challenge", { method: "POST", site: secondary });
  assert.equal(issued.status, 200);
  const challenge = await issued.json();
  assert.equal(challenge.clientId, clientId);
  assert.notEqual(challenge.attempt, challenge.nonce);
  const idToken = googleToken({ sub: "demo-123", azp: androidClientId, nonce: challenge.nonce });
  const login = { method: "POST", site: secondary, body: { attempt: challenge.attempt, idToken } };
  assert.equal((await request("/api/account/android/google", { ...login, from: "https://other.invalid" })).status, 403);
  const attempts = await Promise.all([request("/api/account/android/google", login), request("/api/account/android/google", login)]);
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 401]);
  const accepted = attempts.find(result => result.ok);
  const androidCookie = getSession(accepted);
  assert.deepEqual((await accepted.json()).profile, { displayName: "Perfil de teste", color: "", figureColor: "verde", iconId: null });
  const android = { cookie: androidCookie, site: secondary };
  assert.deepEqual(await (await request("/api/account/room", android)).json(), { room });
  assert.equal((await (await request("/api/account", android)).json()).profile.figureColor, "verde");
  assert.equal((await request("/api/account/session", { ...android, method: "DELETE" })).status, 204);
  assert.equal((await (await request("/api/account", android)).json()).profile, null);
  assert.equal((await (await request("/api/account", { cookie: browserCookie })).json()).profile.figureColor, "verde");
});

test("Android Google sign-in rejects mismatched claims and expired challenges", async context => {
  const { request } = await appFor(context);
  let now = Date.now();
  context.mock.method(Date, "now", () => now);
  const start = async () => {
    const result = await request("/api/account/android/challenge", { method: "POST" });
    assert.equal(result.status, 200);
    return result.json();
  };
  const complete = (challenge, claims = {}) => {
    const idToken = googleToken({
      sub: "android-demo", name: "Perfil Android", azp: androidClientId, nonce: challenge.nonce, ...claims,
    });
    return request("/api/account/android/google", { method: "POST", body: { attempt: challenge.attempt, idToken } });
  };
  for (const claims of [{ nonce: "wrong" }, { azp: "other" }, { azp: null }, { aud: "other" }, { iss: "https://other.invalid" }]) {
    const rejected = await complete(await start(), claims);
    assert.equal(rejected.status, 401);
    assert.deepEqual(rejected.headers.getSetCookie(), []);
  }
  const challenge = await start();
  now += 11 * 60_000;
  assert.equal((await complete(challenge)).status, 401);
});

test("profile updates are authorized and the Windows link is private and single-use", async context => {
  const { request, start, callback } = await appFor(context);
  const cookie = getSession(await callback(await start()));
  const bogusColor = { method: "PUT", body: { color: "pink" }, cookie };
  assert.equal((await request("/api/account/color", { ...bogusColor, cookie: "" })).status, 401);
  assert.equal((await request("/api/account/color", { ...bogusColor, from: "https://other.invalid" })).status, 403);
  assert.equal((await request("/api/account/color", bogusColor)).status, 400);
  assert.equal((await request("/api/account/color", { ...bogusColor, body: { color: "roxo" } })).status, 200);
  assert.equal((await request("/api/account/icon", {
    method: "PUT", cookie, body: Buffer.alloc(15), contentType: "application/octet-stream",
  })).status, 400);
  const result = await request("/api/account/icon", {
    method: "PUT", cookie, body: Buffer.alloc(iconSize * iconSize * 4, 255), contentType: "application/octet-stream",
  });
  assert.equal(result.status, 200);
  const { profile } = await result.json();
  const icon = await request(`/api/icons/${profile.iconId}`);
  assert.equal(icon.headers.get("Content-Type"), "image/png");
  assert.equal(Buffer.from(await icon.arrayBuffer()).readUInt32BE(16), iconSize);
  assert.deepEqual(await (await request("/api/test-attributes", { method: "POST", cookie })).json(),
    { "sofa.color": "roxo", "sofa.icon": profile.iconId });
  assert.equal(await (await request("/api/test-attributes", { method: "POST", cookie, body: { guest: true } })).json(), null);
  assert.equal(await (await request("/api/test-attributes", {
    method: "POST", body: { attributes: { "sofa.color": "roxo" } },
  })).json(), null);

  const { code } = await (await request("/api/account/link", { method: "POST", cookie })).json();
  const attempts = await Promise.all([
    request("/api/account/link/claim", { method: "POST", body: { code } }),
    request("/api/account/link/claim", { method: "POST", body: { code } }),
  ]);
  assert.deepEqual(attempts.map(item => item.status).sort(), [200, 400]);
  const appCookie = getSession(attempts.find(item => item.ok));
  assert.deepEqual((await (await request("/api/account", { cookie: appCookie })).json()).profile, profile);
  const otherCookie = getSession(await callback(await start(), { subject: "other-account" }));
  assert.equal((await (await request("/api/account", { cookie: otherCookie })).json()).profile.iconId, null);
  assert.equal((await request("/api/account/session", { method: "DELETE", cookie: appCookie })).status, 204);
  assert.equal((await (await request("/api/account", { cookie: appCookie })).json()).profile, null);
  const secondSession = getSession(await callback(await start()));
  assert.equal((await request("/api/account", { method: "DELETE", cookie })).status, 204);
  assert.equal((await (await request("/api/account", { cookie: secondSession })).json()).profile, null);
  assert.ok((await (await request("/api/account", { cookie: otherCookie })).json()).profile);
  assert.equal((await request(`/api/icons/${profile.iconId}`)).status, 404);
});

test("the figure has a saved color independent of the name and hidden for guests", async context => {
  const { request, start, callback } = await appFor(context);
  const cookie = getSession(await callback(await start()));
  const figure = (color, session = cookie) => request("/api/account/figure-color", {
    method: "PUT", cookie: session, body: { color },
  });
  assert.equal((await figure("verde", "")).status, 401);
  assert.equal((await figure("#00ff00")).status, 400);
  assert.equal((await figure("verde")).status, 200);
  const named = await request("/api/account/color", { method: "PUT", cookie, body: { color: "roxo" } });
  assert.deepEqual((await named.json()).profile,
    { displayName: "Perfil de teste", color: "roxo", figureColor: "verde", iconId: null });

  const otherSession = getSession(await callback(await start()));
  const attributes = body => request("/api/test-attributes", { method: "POST", cookie: otherSession, body });
  assert.deepEqual(await (await attributes({})).json(), { "sofa.color": "roxo", "sofa.figure": "verde" });
  assert.equal(await (await attributes({ guest: true })).json(), null);
  assert.equal((await figure("", otherSession)).status, 200);
  assert.deepEqual(await (await attributes({})).json(), { "sofa.color": "roxo" });
});

test("expired Google attempts and device codes cannot start a session", async context => {
  const { request, start, callback } = await appFor(context);
  let now = Date.now();
  context.mock.method(Date, "now", () => now);
  const attempt = await start("?sala=4321");
  const cookie = getSession(await callback(await start()));
  const { code } = await (await request("/api/account/link", { method: "POST", cookie })).json();
  now += 11 * 60_000;
  assert.equal((await callback(attempt)).headers.get("Location"), "/?sala=4321&login=erro");
  assert.equal((await request("/api/account/link/claim", { method: "POST", body: { code } })).status, 400);
  now += 31 * 24 * 60 * 60_000;
  assert.equal((await (await request("/api/account", { cookie })).json()).profile, null);
});

test("a signed-in owner can keep one permanent room and update it without changing the code", async context => {
  const { request, start, callback } = await appFor(context);
  const path = "/api/account/room";
  const settings = { name: "Sala de teste", password: "uma-senha-de-teste" };
  assert.equal((await request(path, { method: "PUT", body: settings })).status, 401);
  const cookie = getSession(await callback(await start()));
  assert.deepEqual(await (await request(path, { cookie })).json(), { room: null });
  assert.equal((await request(path, { method: "PUT", cookie, body: { name: settings.name } })).status, 400);

  const created = await request(path, { method: "PUT", cookie, body: settings });
  assert.equal(created.status, 200);
  const { room } = await created.json();
  assert.match(room.code, /^[1-9]\d{5}$/);
  assert.deepEqual(Object.keys(room).sort(), ["code", "inviteUrl", "name"]);
  const updated = await request(path, { method: "PUT", cookie, body: { name: "Outro nome" } });
  assert.deepEqual((await updated.json()).room, { ...room, name: "Outro nome" });

  const invited = await callback(await start(`?sala=${room.code}`), { subject: "unrelated-account" });
  assert.equal(invited.headers.get("Location"), `/?sala=${room.code}`);
  const other = getSession(invited);
  assert.deepEqual(await (await request(path, { cookie: other })).json(), { room: null });
  await request(path, { method: "DELETE", cookie: other });
  assert.equal((await (await request(path, { cookie })).json()).room.code, room.code);

  assert.equal((await request("/api/account", { method: "DELETE", cookie })).status, 204);
  const recreated = getSession(await callback(await start()));
  assert.deepEqual(await (await request(path, { cookie: recreated })).json(), { room: null });
});

test("both addresses keep their Google callback while sharing profiles and permanent rooms", async context => {
  const { request, start, callback, origin, secondary } = await appFor(context);
  const accepted = await callback(await start("?sala=432100", secondary));
  assert.equal(accepted.headers.get("Location"), "/?sala=432100");
  const cookie = getSession(accepted);
  const update = { method: "PUT", site: secondary, cookie, body: { color: "roxo" } };
  assert.equal((await request("/api/account/color", { ...update, from: origin })).status, 403);
  assert.equal((await request("/api/account/color", update)).status, 200);

  const saved = await request("/api/account/room", {
    method: "PUT", site: secondary, cookie, body: { name: "Sala do perfil", password: "senha-da-sala" },
  });
  assert.equal(saved.status, 200);
  const { room } = await saved.json();
  assert.equal(room.inviteUrl, `${origin}/?sala=${room.code}`);

  const mainCookie = getSession(await callback(await start()));
  const { profile } = await (await request("/api/account", { cookie: mainCookie })).json();
  assert.equal(profile.color, "roxo");
  assert.deepEqual(await (await request("/api/account/room", { cookie: mainCookie })).json(), { room });

  const issued = await request("/api/account/link", { method: "POST", cookie: mainCookie });
  assert.equal(issued.status, 200);
  const { code } = await issued.json();
  const claimed = await request("/api/account/link/claim", { method: "POST", site: secondary, body: { code } });
  assert.equal(claimed.status, 200);
  const deviceRoom = await request("/api/account/room", { site: secondary, cookie: getSession(claimed) });
  assert.deepEqual(await deviceRoom.json(), { room });
});
