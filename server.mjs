import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { mountAccounts } from "./accounts.mjs";
import { acceptsRoomPassword } from "./permanent-rooms.mjs";
import { isRoomCode, permanentRoomCode } from "./room-rules.mjs";

const {
  HOST = "127.0.0.1",
  PORT = "8093",
  APP_URL = `http://localhost:${PORT}`,
  APP_SECONDARY_URL,
  LIVEKIT_API_URL = "http://127.0.0.1:7880",
  LIVEKIT_URL = "ws://localhost:7880",
  LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET,
  TRUST_PROXY_HOPS = "0",
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_ANDROID_CLIENT_ID,
  SOFA_PROFILE_DB = "./data/profiles.sqlite",
} = process.env;

if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) throw new Error("Configure a chave e o segredo do LiveKit.");
const publicAddress = new URL(APP_URL);
const origin = publicAddress.origin;
const originsByHost = new Map([[publicAddress.host, origin]]);
if (APP_SECONDARY_URL) {
  const secondary = new URL(APP_SECONDARY_URL);
  if (secondary.protocol !== publicAddress.protocol) throw new Error("Os endereços do Sofá On precisam usar o mesmo protocolo.");
  originsByHost.set(secondary.host, secondary.origin);
}
const mediaOrigin = new URL(LIVEKIT_URL).origin;
const rooms = new RoomServiceClient(LIVEKIT_API_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { requestTimeout: 5 });
const app = express();
const dist = new URL("./dist/", import.meta.url);
const roomLimits = { emptyTimeout: 300, departureTimeout: 60, maxParticipants: 20 };
let roomAllocation = Promise.resolve();

function originFor(request) {
  return originsByHost.get(request.get("Host")?.toLowerCase()) ?? origin;
}

app.disable("x-powered-by");
app.set("trust proxy", Number(TRUST_PROXY_HOPS));
app.use((request, response, next) => {
  response.set({
    "Content-Security-Policy": `default-src 'self'; connect-src 'self' ${mediaOrigin}; media-src 'self' blob:; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    "Permissions-Policy": "microphone=(self), camera=(self), display-capture=(self)",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  next();
});
app.get("/healthz", (_request, response) => response.json({ status: "ok" }));
app.use("/api", (request, response, next) => {
  response.set("Cache-Control", "no-store");
  if (request.get("Origin") && request.get("Origin") !== originFor(request)) {
    return response.status(403).json({ error: "Origem inválida." });
  }
  next();
});
app.post("/api/account/android/google", express.json({ limit: "8kb", inflate: false }));
app.use("/api", express.json({ limit: "2kb" }));

const { permanentRooms, profileFor, participantAttributes } = mountAccounts(app, {
  origin, originFor, clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET,
  androidClientId: GOOGLE_ANDROID_CLIENT_ID, databaseFile: SOFA_PROFILE_DB,
});

app.use("/api/rooms", rateLimit({
  windowMs: 60_000,
  limit: 25,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Muitas tentativas. Aguarde um minuto e tente novamente." },
}));

function nameFrom(body) {
  return typeof body?.name === "string" ? body.name.trim().slice(0, 32) : "";
}

async function grant(code, mediaName, name, attributes, roomName) {
  const credentials = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: randomUUID(), name, ttl: roomName ? "2m" : "10m", attributes,
  });
  credentials.addGrant({
    room: mediaName, roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: true, canUpdateOwnMetadata: false,
    canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  });
  return { code, url: LIVEKIT_URL, inviteUrl: `${origin}/?sala=${code}`, token: await credentials.toJwt(), ...(roomName && { roomName }) };
}

function serializeAllocation(action) {
  // One allocation at a time keeps the code namespace and room cap consistent.
  const allocation = roomAllocation.then(action);
  roomAllocation = allocation.catch(() => undefined);
  return allocation;
}

function allocateRoom() {
  return serializeAllocation(async () => {
    const active = await rooms.listRooms();
    if (active.length >= 128) return null;
    const used = new Set(active.map(room => room.metadata || room.name));
    let code;
    do {
      code = String(randomInt(1000, 10000));
    } while (used.has(code));
    // The media room has its own ID so a token cannot reach a future call using the same code.
    const room = await rooms.createRoom({
      name: randomUUID(), metadata: code, ...roomLimits,
    });
    return { code, roomName: room.name };
  });
}

function openPermanentRoom(mediaName) {
  return serializeAllocation(async () => {
    const active = await rooms.listRooms();
    if (active.some(room => room.name === mediaName)) return true;
    if (active.length >= 128) return false;
    await rooms.createRoom({ name: mediaName, ...roomLimits });
    return true;
  });
}

function roomNotFound(response) {
  return response.status(404).json({ error: "Sala não encontrada. Confira o código com quem convidou você." });
}

function roomFull(response) {
  return response.status(503).json({ error: "O Sofá On está cheio. Tente em alguns minutos." });
}

async function joinPermanent(request, response, code, name) {
  const room = permanentRooms?.getByCode(code);
  if (!room) return roomNotFound(response);
  const { password } = request.body;
  const isOwner = profileFor(request)?.subject === room.subject;
  if (!isOwner && !await acceptsRoomPassword(room, password)) {
    return response.status(403).json({ error: password ? "Senha da sala incorreta." : "Digite a senha da sala." });
  }
  if (!await openPermanentRoom(room.mediaName)) return roomFull(response);
  const current = permanentRooms.getByCode(code);
  if (!current || current.mediaName !== room.mediaName) return roomNotFound(response);
  const stillAuthorized = isOwner ? profileFor(request)?.subject === room.subject
    : Buffer.from(current.passwordHash).equals(room.passwordHash);
  if (!stillAuthorized) return response.status(403).json({ error: "A autorização mudou. Confira a senha e tente novamente." });
  return response.json(await grant(code, room.mediaName, name, participantAttributes(request), current.name));
}

app.post("/api/rooms", async (request, response) => {
  const name = nameFrom(request.body);
  if (!name) return response.status(400).json({ error: "Digite seu nome para criar a sala." });
  const admission = await allocateRoom();
  if (!admission) return roomFull(response);
  response.status(201).json(await grant(admission.code, admission.roomName, name, participantAttributes(request)));
});

app.post("/api/rooms/join", async (request, response) => {
  const name = nameFrom(request.body);
  const code = request.body?.code;
  if (!name || !isRoomCode(code)) {
    return response.status(400).json({ error: "Digite seu nome e o código de quatro ou seis dígitos." });
  }
  if (permanentRoomCode.test(code)) return joinPermanent(request, response, code, name);
  const room = (await rooms.listRooms()).find(room => (room.metadata || room.name) === code);
  if (!room) return roomNotFound(response);
  response.json(await grant(code, room.name, name, participantAttributes(request)));
});

function publicUrl(request, path) {
  const target = new URL(origin);
  target.pathname = path;
  const query = request.originalUrl.indexOf("?");
  if (query !== -1) target.search = request.originalUrl.slice(query);
  return target.href;
}

app.get(["/", "/index.html", "/privacidade.html"], async (request, response, next) => {
  if (originFor(request) === origin) return next();
  const privacy = /^\/privacidade\.html\/?$/i.test(request.path);
  const file = new URL(privacy ? "privacidade.html" : "index.html", dist);
  response.vary("Sec-CH-UA").vary("User-Agent").set("Cache-Control", "no-store");
  const brands = request.get("Sec-CH-UA") ?? "";
  if (brands.includes('"Microsoft Edge WebView2"')) {
    return response.set("X-Robots-Tag", "noindex").sendFile(fileURLToPath(file));
  }
  if (!/\bEdg\//i.test(request.get("User-Agent") ?? "")) {
    return response.redirect(308, publicUrl(request, privacy ? "/privacidade.html" : "/"));
  }
  // Older WebView2 runtimes can look like Edge without sending a distinct brand.
  const html = await readFile(file, "utf8");
  const redirect = `<script src="/legacy-site.js" data-origin="${origin}"></script>`;
  return response.set("X-Robots-Tag", "noindex").type("html").send(html.replace("<head>", `<head>\n    ${redirect}`));
});

app.get("/downloads/*file", (request, response, next) => {
  if (originFor(request) === origin) return next();
  return response.redirect(308, publicUrl(request, request.path));
});

app.use(express.static(fileURLToPath(dist), {
  setHeaders(response, path) {
    if (path.endsWith("index.html")) response.setHeader("Cache-Control", "no-cache");
  },
}));
app.use("/downloads", express.static(fileURLToPath(new URL("./downloads/", import.meta.url)), {
  index: false,
  setHeaders(response) { response.setHeader("Content-Disposition", "attachment"); },
}));
app.use((error, _request, response, _next) => {
  if (error.status === 400 || error.status === 413 || error.status === 415) {
    return response.status(error.status).json({ error: "Pedido inválido." });
  }
  console.error("room request failed", error.name);
  return response.status(503).json({ error: "Não foi possível conectar agora. Tente novamente." });
});
app.listen(Number(PORT), HOST, () => console.log(`Sofá On: ${APP_URL}`));
