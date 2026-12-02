import { randomInt, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { mountAccounts } from "./accounts.mjs";

const {
  HOST = "127.0.0.1",
  PORT = "8093",
  APP_URL = `http://localhost:${PORT}`,
  LIVEKIT_API_URL = "http://127.0.0.1:7880",
  LIVEKIT_URL = "ws://localhost:7880",
  LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET,
  TRUST_PROXY_HOPS = "0",
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  SOFA_PROFILE_DB = "./data/profiles.sqlite",
} = process.env;

if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) throw new Error("Configure a chave e o segredo do LiveKit.");
const origin = new URL(APP_URL).origin;
const mediaOrigin = new URL(LIVEKIT_URL).origin;
const rooms = new RoomServiceClient(LIVEKIT_API_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { requestTimeout: 5 });
const app = express();
let roomAllocation = Promise.resolve();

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
app.use("/api", express.json({ limit: "2kb" }), (request, response, next) => {
  response.set("Cache-Control", "no-store");
  if (request.get("Origin") && request.get("Origin") !== origin) {
    return response.status(403).json({ error: "Origem inválida." });
  }
  next();
});

const participantAttributes = mountAccounts(app, {
  origin, clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, databaseFile: SOFA_PROFILE_DB,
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

async function grant(code, roomName, name, attributes) {
  const credentials = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: randomUUID(), name, ttl: "10m", attributes,
  });
  credentials.addGrant({
    room: roomName, roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: true, canUpdateOwnMetadata: false,
    canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  });
  return { code, url: LIVEKIT_URL, token: await credentials.toJwt() };
}

function allocateRoom() {
  // One allocation at a time keeps the code namespace and room cap consistent.
  const allocation = roomAllocation.then(async () => {
    const active = await rooms.listRooms();
    if (active.length >= 128) return null;
    const used = new Set(active.map(room => room.metadata || room.name));
    let code;
    do {
      code = String(randomInt(1000, 10000));
    } while (used.has(code));
    // The media room has its own ID so a token cannot reach a future call using the same code.
    const room = await rooms.createRoom({
      name: randomUUID(), metadata: code, emptyTimeout: 300, departureTimeout: 60, maxParticipants: 20,
    });
    return { code, roomName: room.name };
  });
  roomAllocation = allocation.catch(() => undefined);
  return allocation;
}

app.post("/api/rooms", async (request, response) => {
  const name = nameFrom(request.body);
  if (!name) return response.status(400).json({ error: "Digite seu nome para criar a sala." });
  const admission = await allocateRoom();
  if (!admission) {
    return response.status(503).json({ error: "O Sofá On está cheio. Tente em alguns minutos." });
  }
  response.status(201).json(await grant(admission.code, admission.roomName, name, participantAttributes(request)));
});

app.post("/api/rooms/join", async (request, response) => {
  const name = nameFrom(request.body);
  const code = request.body?.code;
  if (!name || typeof code !== "string" || !/^[1-9]\d{3}$/.test(code)) {
    return response.status(400).json({ error: "Digite seu nome e um código de quatro dígitos." });
  }
  const room = (await rooms.listRooms()).find(room => (room.metadata || room.name) === code);
  if (!room) {
    return response.status(404).json({ error: "Sala não encontrada. Confira o código com quem convidou você." });
  }
  response.json(await grant(code, room.name, name, participantAttributes(request)));
});

app.use(express.static(fileURLToPath(new URL("./dist/", import.meta.url)), {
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
