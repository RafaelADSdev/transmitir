import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { crc32, deflateSync } from "node:zlib";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { OAuth2Client } from "google-auth-library";
import { mountPermanentRoomSettings, openPermanentRooms } from "./permanent-rooms.mjs";
import { iconSize, iconUrl, isNameColor } from "./profile.mjs";
import { isRoomCode } from "./room-rules.mjs";

const attemptLifetime = 10 * 60_000;
const linkLifetime = 5 * 60_000;
const sessionLifetime = 30 * 24 * 60 * 60_000;
const iconBytes = iconSize * iconSize * 4;
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const linkPattern = /^[A-Za-z0-9_-]{24}$/;
const sha = value => createHash("sha256").update(value).digest("base64url");
const secret = () => randomBytes(32).toString("base64url");

function cookieFrom(request, name) {
  return (request.get("Cookie") || "").split(/;\s*/).find(part => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

function chunk(type, bytes) {
  const output = Buffer.alloc(12 + bytes.length);
  output.writeUInt32BE(bytes.length);
  output.write(type, 4, 4, "ascii");
  bytes.copy(output, 8);
  output.writeUInt32BE(crc32(output.subarray(4, -4)), output.length - 4);
  return output;
}

// Accept only fixed-size pixels. Generate the PNG here so no uploaded metadata or file type is served.
function encodeIcon(pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(iconSize);
  header.writeUInt32BE(iconSize, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = iconSize * 4;
  const scanlines = Buffer.alloc(iconSize * (stride + 1));
  for (let row = 0; row < iconSize; row++) {
    pixels.copy(scanlines, row * (stride + 1) + 1, row * stride, (row + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(scanlines)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function mountAccounts(app, { origin, originFor = () => origin, clientId, clientSecret, androidClientId, databaseFile, oauthClient }) {
  function disabled(permanentRooms = null) {
    app.get("/api/account", (_request, response) => response.json({ googleEnabled: false, profile: null }));
    return { permanentRooms, profileFor: () => undefined, participantAttributes: () => undefined };
  }
  const address = new URL(origin);
  const secure = address.protocol === "https:";
  const googleEnabled = clientId && clientSecret && (secure || ["localhost", "127.0.0.1", "[::1]"].includes(address.hostname));
  if (!googleEnabled && (databaseFile === ":memory:" || !existsSync(databaseFile))) return disabled();
  const prefix = secure ? "__Host-" : "";
  const sessionCookie = `${prefix}sofa_session`;
  const attemptCookie = `${prefix}sofa_google`;
  const windowsAttemptCookie = `${prefix}sofa_google_windows`;
  const cookieOptions = { httpOnly: true, secure, sameSite: "lax", path: "/" };
  let db;
  let permanentRooms;
  try {
    if (databaseFile !== ":memory:") mkdirSync(dirname(databaseFile), { recursive: true, mode: 0o700 });
    db = new DatabaseSync(databaseFile);
    db.exec(`
    PRAGMA busy_timeout = 4000;
    PRAGMA journal_mode = WAL;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS profiles (
      subject TEXT PRIMARY KEY,
      displayName TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '',
      iconId TEXT UNIQUE,
      icon BLOB,
      figureColor TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY,
      subject TEXT NOT NULL REFERENCES profiles(subject) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS google_attempts (
      hash TEXT PRIMARY KEY,
      verifier TEXT NOT NULL,
      nonce TEXT NOT NULL,
      code TEXT,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS android_google_attempts (
      hash TEXT PRIMARY KEY,
      nonce TEXT NOT NULL,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS windows_google_attempts (
      hash TEXT PRIMARY KEY,
      origin TEXT NOT NULL,
      port INTEGER NOT NULL,
      challenge TEXT NOT NULL,
      ticketHash TEXT UNIQUE,
      subject TEXT REFERENCES profiles(subject) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS app_links (
      sessionHash TEXT PRIMARY KEY REFERENCES sessions(hash) ON DELETE CASCADE,
      hash TEXT NOT NULL UNIQUE,
      expires INTEGER NOT NULL
    ) STRICT;
    `);
    transaction(() => {
      const columns = db.prepare("PRAGMA table_info(profiles)").all();
      if (!columns.some(column => column.name === "figureColor")) {
        db.exec("ALTER TABLE profiles ADD COLUMN figureColor TEXT NOT NULL DEFAULT ''");
      }
    });
    permanentRooms = openPermanentRooms(db);
  } catch {
    db?.close();
    console.warn("Não foi possível abrir o armazenamento de perfis.");
    return disabled();
  }
  if (!googleEnabled) return disabled(permanentRooms);
  const google = oauthClient ?? new OAuth2Client({ clientId, clientSecret, transporterOptions: { timeout: 8000 } });
  const redirectFor = request => `${originFor(request)}/auth/google/callback`;

  const activeProfile = db.prepare(`
    SELECT p.subject, p.displayName, p.color, p.figureColor, p.iconId
    FROM profiles p JOIN sessions s ON p.subject = s.subject WHERE s.hash = ? AND s.expires > ?
  `);
  const getProfile = db.prepare("SELECT displayName, color, figureColor, iconId FROM profiles WHERE subject = ?");
  const removeSession = db.prepare("DELETE FROM sessions WHERE hash = ?");
  const saveSession = db.prepare("INSERT INTO sessions(hash, subject, expires) VALUES (?, ?, ?)");
  const forgetAttempt = db.prepare("DELETE FROM google_attempts WHERE hash = ? RETURNING verifier, nonce, code, expires");
  const saveAttempt = db.prepare("INSERT INTO google_attempts VALUES (?, ?, ?, ?, ?)");
  const saveAndroidAttempt = db.prepare("INSERT INTO android_google_attempts VALUES (?, ?, ?)");
  const takeAndroidAttempt = db.prepare("DELETE FROM android_google_attempts WHERE hash = ? AND expires > ? RETURNING nonce");
  const saveWindowsAttempt = db.prepare(`
    INSERT INTO windows_google_attempts(hash, origin, port, challenge, expires) VALUES (?, ?, ?, ?, ?)
  `);
  const getWindowsAttempt = db.prepare("SELECT origin, port, challenge, expires FROM windows_google_attempts WHERE hash = ?");
  const removeWindowsAttempt = db.prepare("DELETE FROM windows_google_attempts WHERE hash = ?");
  const saveWindowsTicket = db.prepare("UPDATE windows_google_attempts SET ticketHash = ?, subject = ?, expires = ? WHERE hash = ?");
  const takeWindowsTicket = db.prepare(`
    DELETE FROM windows_google_attempts WHERE ticketHash = ? AND challenge = ? AND origin = ? AND expires > ?
    RETURNING subject
  `);
  const saveGoogleProfile = db.prepare(`
    INSERT INTO profiles(subject, displayName) VALUES (?, ?)
    ON CONFLICT(subject) DO UPDATE SET displayName = COALESCE(NULLIF(excluded.displayName, ''), profiles.displayName)
  `);
  const updateColor = db.prepare("UPDATE profiles SET color = ? WHERE subject = ?");
  const updateFigureColor = db.prepare("UPDATE profiles SET figureColor = ? WHERE subject = ?");
  const updateIcon = db.prepare("UPDATE profiles SET iconId = ?, icon = ? WHERE subject = ?");
  const getIcon = db.prepare("SELECT icon FROM profiles WHERE iconId = ?");
  const removeProfile = db.prepare("DELETE FROM profiles WHERE subject = ?");
  const saveLink = db.prepare("INSERT OR REPLACE INTO app_links(sessionHash, hash, expires) VALUES (?, ?, ?)");
  const linkedSubject = db.prepare(`
    SELECT s.subject FROM app_links a JOIN sessions s ON a.sessionHash = s.hash
    WHERE a.hash = ? AND a.expires > ? AND s.expires > ?
  `);
  const removeLink = db.prepare("DELETE FROM app_links WHERE hash = ?");
  const cleanup = ["sessions", "google_attempts", "android_google_attempts", "windows_google_attempts", "app_links"]
    .map(table => db.prepare(`DELETE FROM ${table} WHERE expires <= ?`));
  const cleanExpired = () => {
    try {
      const now = Date.now();
      cleanup.forEach(statement => statement.run(now));
    } catch {
      console.warn("Não foi possível limpar as sessões expiradas.");
    }
  };
  cleanExpired();
  setInterval(cleanExpired, attemptLifetime).unref();

  function sessionHash(request) {
    const value = cookieFrom(request, sessionCookie);
    return secretPattern.test(value ?? "") ? sha(value) : "";
  }
  function profileFor(request) {
    const hash = sessionHash(request);
    return hash ? activeProfile.get(hash, Date.now()) : undefined;
  }
  function expose(profile) {
    if (!profile) return null;
    const { displayName, color, figureColor, iconId } = profile;
    return { displayName, color, figureColor, iconId };
  }
  function claimSession(request, subject) {
    const value = secret();
    removeSession.run(sessionHash(request));
    saveSession.run(sha(value), subject, Date.now() + sessionLifetime);
    return value;
  }
  function setSession(response, value) {
    response.cookie(sessionCookie, value, { ...cookieOptions, maxAge: sessionLifetime });
  }
  async function verifyGoogleAccount(idToken, nonce, androidPresenter) {
    // https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
    const ticket = await google.verifyIdToken({ idToken, audience: clientId });
    const account = ticket.getPayload();
    if (!account || account.nonce !== nonce ||
        (account.azp !== undefined && account.azp !== clientId && account.azp !== androidPresenter) ||
        typeof account.sub !== "string" || !/^[\x21-\x7e]{1,255}$/.test(account.sub)) {
      return undefined;
    }
    return account;
  }
  function saveGoogleIdentity(account) {
    const name = typeof account.name === "string" ? account.name.trim().slice(0, 32) : "";
    saveGoogleProfile.run(account.sub, name);
  }
  function createGoogleSession(request, account) {
    return transaction(() => {
      saveGoogleIdentity(account);
      return claimSession(request, account.sub);
    });
  }
  function transaction(action) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function lobby(response, code, failed = false) {
    const query = new URLSearchParams();
    if (code) query.set("sala", code);
    if (failed) query.set("login", "erro");
    return response.redirect(303, query.size ? `/?${query}` : "/");
  }

  const limiter = (limit, windowMs) => rateLimit({
    limit, windowMs, standardHeaders: "draft-8", legacyHeaders: false,
    message: { error: "Muitas tentativas. Aguarde alguns minutos e tente de novo." },
  });
  app.use("/auth/google", limiter(24, attemptLifetime), (_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  function startGoogle(request, response, code, windows) {
    const cookie = windows ? windowsAttemptCookie : attemptCookie;
    const earlier = cookieFrom(request, cookie);
    const state = secret();
    const verifier = secret();
    const nonce = secret();
    const hash = sha(state);
    const expires = Date.now() + attemptLifetime;
    transaction(() => {
      if (secretPattern.test(earlier ?? "")) {
        const earlierHash = sha(earlier);
        if (forgetAttempt.get(earlierHash) && windows) removeWindowsAttempt.run(earlierHash);
      }
      saveAttempt.run(hash, verifier, nonce, code, expires);
      if (windows) saveWindowsAttempt.run(hash, originFor(request), windows.port, windows.challenge, expires);
    });
    response.cookie(cookie, state, { ...cookieOptions, maxAge: attemptLifetime });
    return response.redirect(google.generateAuthUrl({
      scope: ["openid", "profile"], redirect_uri: redirectFor(request), state, nonce,
      prompt: "select_account", hl: "pt-BR", code_challenge: sha(verifier), code_challenge_method: "S256",
    }));
  }

  app.get("/auth/google", (request, response) => {
    const code = isRoomCode(request.query.sala) ? request.query.sala : null;
    if (request.get("Sec-Fetch-Site") === "cross-site") return lobby(response, code, true);
    return startGoogle(request, response, code);
  });

  app.get("/auth/google/windows", (request, response) => {
    const { port, challenge } = request.query;
    const site = request.get("Sec-Fetch-Site");
    if ((site && site !== "none") || typeof port !== "string" || !/^[1-9]\d{3,4}$/.test(port) ||
        Number(port) < 1024 || Number(port) > 65535 || typeof challenge !== "string" || !secretPattern.test(challenge)) {
      return response.status(400).type("text").send("Abra o login pelo app Sofá On para Windows e tente novamente.");
    }
    return startGoogle(request, response, null, { port: Number(port), challenge });
  });

  function returnToWindows(response, { port, challenge }, ticket) {
    const target = new URL(`http://127.0.0.1:${port}/sofa-on/google/${challenge}`);
    if (ticket) target.searchParams.set("ticket", ticket);
    else target.searchParams.set("erro", "1");
    return response.redirect(303, target.href);
  }

  app.get("/auth/google/callback", async (request, response) => {
    const { state, code } = request.query;
    if (typeof state !== "string" || !secretPattern.test(state)) {
      return lobby(response, null, true);
    }
    const hash = sha(state);
    const windows = getWindowsAttempt.get(hash);
    const cookie = windows ? windowsAttemptCookie : attemptCookie;
    if (state !== cookieFrom(request, cookie)) return lobby(response, null, true);
    if (windows && windows.origin !== originFor(request)) return lobby(response, null, true);
    response.clearCookie(cookie, cookieOptions);
    const attempt = forgetAttempt.get(hash);
    if (!attempt) return lobby(response, null, true);
    const fail = () => {
      if (!windows) return lobby(response, attempt.code, true);
      removeWindowsAttempt.run(hash);
      return returnToWindows(response, windows);
    };
    if (attempt.expires <= Date.now() || typeof code !== "string" || !code || code.length > 2048) return fail();
    try {
      const { tokens } = await google.getToken({ code, codeVerifier: attempt.verifier, redirect_uri: redirectFor(request) });
      if (!tokens.id_token) return fail();
      const account = await verifyGoogleAccount(tokens.id_token, attempt.nonce);
      if (!account) return fail();
      if (windows) {
        const now = Date.now();
        if (windows.expires <= now) return fail();
        const ticket = secret();
        transaction(() => {
          saveGoogleIdentity(account);
          saveWindowsTicket.run(sha(ticket), account.sub, Math.min(windows.expires, now + linkLifetime), hash);
        });
        return returnToWindows(response, windows, ticket);
      }
      setSession(response, createGoogleSession(request, account));
      return lobby(response, attempt.code);
    } catch {
      console.warn("Falha na autenticação com Google.");
      return fail();
    }
  });

  app.use("/api/account", (request, response, next) => {
    if (request.method !== "GET" && request.method !== "HEAD" && request.get("Origin") !== originFor(request)) {
      return response.status(403).json({ error: "Origem inválida." });
    }
    next();
  }, limiter(60, 60_000));
  app.get("/api/account", (request, response) => response.json({
    googleEnabled: true, windowsGoogleEnabled: true, ...(androidClientId && { androidGoogleEnabled: true }), profile: expose(profileFor(request)),
  }));

  app.post("/api/account/windows/google", limiter(15, attemptLifetime), (request, response) => {
    const { ticket, verifier } = request.body ?? {};
    if (typeof ticket !== "string" || !secretPattern.test(ticket) || typeof verifier !== "string" || !secretPattern.test(verifier)) {
      return response.status(400).json({ error: "O login do Google não pôde ser lido. Tente novamente." });
    }
    const connected = transaction(() => {
      const result = takeWindowsTicket.get(sha(ticket), sha(verifier), originFor(request), Date.now());
      if (!result) return null;
      return { value: claimSession(request, result.subject), profile: getProfile.get(result.subject) };
    });
    if (!connected) return response.status(401).json({ error: "Não foi possível conectar sua conta Google. Tente novamente." });
    setSession(response, connected.value);
    return response.json({ profile: connected.profile });
  });

  if (androidClientId) {
    app.use("/api/account/android", limiter(24, attemptLifetime));
    app.post("/api/account/android/challenge", (_request, response) => {
      const attempt = secret();
      const nonce = secret();
      saveAndroidAttempt.run(sha(attempt), nonce, Date.now() + attemptLifetime);
      return response.json({ clientId, attempt, nonce });
    });
    app.post("/api/account/android/google", async (request, response) => {
      const { attempt, idToken } = request.body ?? {};
      if (typeof attempt !== "string" || !secretPattern.test(attempt) ||
          typeof idToken !== "string" || !idToken || idToken.length > 8000) {
        return response.status(400).json({ error: "O login do Google não pôde ser lido. Tente novamente." });
      }
      const rejected = () => response.status(401).json({ error: "Não foi possível confirmar sua conta Google. Tente novamente." });
      // Keep the nonce in the ID token separate from the secret required to use the attempt.
      const challenge = takeAndroidAttempt.get(sha(attempt), Date.now());
      if (!challenge) return rejected();
      const account = await verifyGoogleAccount(idToken, challenge.nonce, androidClientId).catch(() => undefined);
      if (!account) return rejected();
      setSession(response, createGoogleSession(request, account));
      return response.json({ profile: getProfile.get(account.sub) });
    });
  }

  function signedIn(request, response, next) {
    response.locals.profile = profileFor(request);
    if (!response.locals.profile) return response.status(401).json({ error: "Entre na sua conta para continuar." });
    next();
  }

  const saveColor = statement => (request, response) => {
    const color = request.body?.color;
    if (color !== "" && !isNameColor(color)) return response.status(400).json({ error: "Escolha uma cor da lista." });
    const { subject } = response.locals.profile;
    statement.run(color, subject);
    return response.json({ profile: getProfile.get(subject) });
  };
  app.put("/api/account/color", signedIn, saveColor(updateColor));
  app.put("/api/account/figure-color", signedIn, saveColor(updateFigureColor));
  app.put("/api/account/icon", signedIn, express.raw({ limit: iconBytes, type: "application/octet-stream", inflate: false }),
    (request, response) => {
      if (!Buffer.isBuffer(request.body) || request.body.length !== iconBytes) {
        return response.status(400).json({ error: "Não foi possível ler esse ícone." });
      }
      const { subject } = response.locals.profile;
      updateIcon.run(randomUUID(), encodeIcon(request.body), subject);
      return response.json({ profile: getProfile.get(subject) });
    });
  app.delete("/api/account/icon", signedIn, (_request, response) => {
    const { subject } = response.locals.profile;
    updateIcon.run(null, null, subject);
    return response.json({ profile: getProfile.get(subject) });
  });
  app.get("/api/icons/:id", (request, response) => {
    const result = iconUrl(request.params.id) && getIcon.get(request.params.id);
    if (!result) return response.sendStatus(404);
    response.type("png").send(Buffer.from(result.icon));
  });

  app.post("/api/account/link", signedIn, (request, response) => {
    const code = randomBytes(18).toString("base64url");
    saveLink.run(sessionHash(request), sha(code), Date.now() + linkLifetime);
    return response.json({ code });
  });
  app.post("/api/account/link/claim", limiter(15, attemptLifetime), (request, response) => {
    const code = request.body?.code;
    if (typeof code !== "string" || !linkPattern.test(code)) {
      return response.status(400).json({ error: "Cole o código gerado no navegador." });
    }
    const hash = sha(code);
    const now = Date.now();
    const linked = transaction(() => {
      const source = linkedSubject.get(hash, now, now);
      if (!source) return null;
      removeLink.run(hash);
      return { value: claimSession(request, source.subject), profile: getProfile.get(source.subject) };
    });
    if (!linked) return response.status(400).json({ error: "Código usado ou expirado. Gere outro no navegador." });
    setSession(response, linked.value);
    return response.json({ profile: linked.profile });
  });
  app.delete("/api/account/session", (request, response) => {
    removeSession.run(sessionHash(request));
    response.clearCookie(sessionCookie, cookieOptions).sendStatus(204);
  });
  app.delete("/api/account", signedIn, (_request, response) => {
    removeProfile.run(response.locals.profile.subject);
    response.clearCookie(sessionCookie, cookieOptions).sendStatus(204);
  });

  mountPermanentRoomSettings(app, { origin, permanentRooms, signedIn, profileFor });

  function participantAttributes(request) {
    if (request.body?.guest === true) return undefined;
    const profile = profileFor(request);
    if (!profile) return undefined;
    return {
      ...(profile.color ? { "sofa.color": profile.color } : {}),
      ...(profile.figureColor ? { "sofa.figure": profile.figureColor } : {}),
      ...(profile.iconId ? { "sofa.icon": profile.iconId } : {}),
    };
  }
  return { permanentRooms, profileFor, participantAttributes };
}
