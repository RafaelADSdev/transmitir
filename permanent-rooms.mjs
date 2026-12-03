import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { roomNameLimit, roomPasswordMax, roomPasswordMin } from "./room-rules.mjs";

const derive = promisify(scrypt);
// This scrypt configuration uses 16 MiB per derivation, within the web container's memory budget.
const scryptOptions = { N: 2 ** 14, r: 8, p: 5 };

function validPassword(password) {
  return typeof password === "string" && password.length >= roomPasswordMin &&
    password.length <= roomPasswordMax && password.trim() !== "";
}

export async function acceptsRoomPassword(room, password) {
  if (!validPassword(password)) return false;
  return timingSafeEqual(await derive(password, room.salt, 32, scryptOptions), room.passwordHash);
}

export function openPermanentRooms(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS permanent_rooms (
      subject TEXT PRIMARY KEY REFERENCES profiles(subject) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      mediaName TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      salt BLOB NOT NULL,
      passwordHash BLOB NOT NULL
    ) STRICT;
  `);
  const getOwned = db.prepare("SELECT name, code FROM permanent_rooms WHERE subject = ?");
  const getByCode = db.prepare("SELECT * FROM permanent_rooms WHERE code = ?");
  const remove = db.prepare("DELETE FROM permanent_rooms WHERE subject = ?");
  const rename = db.prepare("UPDATE permanent_rooms SET name = ? WHERE subject = ? RETURNING name, code");
  const save = db.prepare(`
    INSERT INTO permanent_rooms (subject, code, mediaName, name, salt, passwordHash) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject) DO UPDATE SET name = excluded.name, salt = excluded.salt, passwordHash = excluded.passwordHash
    ON CONFLICT(code) DO NOTHING
    RETURNING name, code
  `);
  return {
    getOwned: subject => getOwned.get(subject),
    getByCode: code => getByCode.get(code),
    remove: subject => remove.run(subject),
    save(subject, name, credentials) {
      if (!credentials) return rename.get(name, subject);
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = String(randomInt(100_000, 1_000_000));
        const room = save.get(subject, code, randomUUID(), name, credentials.salt, credentials.passwordHash);
        if (room) return room;
      }
    },
  };
}

export function mountPermanentRoomSettings(app, { origin, permanentRooms, signedIn, profileFor }) {
  const path = "/api/account/room";
  const publicRoom = room => room ? { name: room.name, code: room.code, inviteUrl: `${origin}/?sala=${room.code}` } : null;

  app.get(path, signedIn, (_request, response) => {
    return response.json({ room: publicRoom(permanentRooms.getOwned(response.locals.profile.subject)) });
  });
  app.put(path, signedIn, async (request, response) => {
    const { subject } = response.locals.profile;
    const name = typeof request.body?.name === "string" ? request.body.name.trim() : "";
    const password = request.body?.password;
    if (!name || name.length > roomNameLimit) {
      return response.status(400).json({ error: `Digite um nome para a sala de até ${roomNameLimit} caracteres.` });
    }
    if (password === undefined && !permanentRooms.getOwned(subject)) {
      return response.status(400).json({ error: "Escolha uma senha para criar sua sala permanente." });
    }
    let credentials;
    if (password !== undefined) {
      if (!validPassword(password)) {
        return response.status(400).json({ error: `Use uma senha de ${roomPasswordMin} a ${roomPasswordMax} caracteres.` });
      }
      const salt = randomBytes(16);
      credentials = { salt, passwordHash: await derive(password, salt, 32, scryptOptions) };
      if (profileFor(request)?.subject !== subject) {
        return response.status(401).json({ error: "Entre na sua conta para continuar." });
      }
    }
    const room = permanentRooms.save(subject, name, credentials);
    if (!room) return response.status(503).json({ error: "Não foi possível salvar a sala. Tente novamente." });
    return response.json({ room: publicRoom(room) });
  });
  app.delete(path, signedIn, (_request, response) => {
    permanentRooms.remove(response.locals.profile.subject);
    return response.sendStatus(204);
  });
}
