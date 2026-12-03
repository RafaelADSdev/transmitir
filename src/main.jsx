import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Room } from "livekit-client";
import "@fontsource-variable/geist";
import "./style.css";
import "./motion.css";
import "./profile.css";
import { Call } from "./call.jsx";
import { Brand, SofaArt, ThemeButton, useTheme } from "./brand.jsx";
import { MyProfile } from "./my-profile.jsx";
import { AccountPanel, useAccount } from "./profile.jsx";
import { isRoomCode, permanentRoomCode, roomPasswordMax } from "../room-rules.mjs";

function App() {
  const [session, setSession] = useState(null);
  const [rejoin, setRejoin] = useState(null);
  const appearance = useTheme();
  if (session) return <Call room={session.room} code={session.code} roomName={session.roomName} inviteUrl={session.inviteUrl}
    appearance={appearance} leave={() => setSession(null)}
    onReconnect={async () => {
      // Leave first, or the server shows the old connection beside the new one until it times out.
      await session.room.disconnect().catch(() => {});
      setRejoin({ name: session.name, code: session.code, guest: session.guest, password: session.password });
      setSession(null);
    }} />;
  return <div className="lobby">
    <header className="site-header"><Brand /><ThemeButton appearance={appearance} /></header>
    <Lobby key={rejoin ? `${rejoin.code}-again` : "lobby"} rejoin={rejoin} joined={value => { setRejoin(null); setSession(value); }} />
  </div>;
}

function Lobby({ joined, rejoin }) {
  const [name, setName] = useState(() => {
    if (rejoin) return rejoin.name;
    try {
      const draft = sessionStorage.getItem("sofa-on.nome-rascunho");
      sessionStorage.removeItem("sofa-on.nome-rascunho");
      return draft ?? localStorage.getItem("piik-grupo.nome") ?? "";
    } catch { return ""; }
  });
  const [code, setCode] = useState(() => {
    const invite = new URLSearchParams(location.search).get("sala");
    if (rejoin) return rejoin.code;
    return isRoomCode(invite) ? invite : "";
  });
  const [password, setPassword] = useState(rejoin?.password ?? "");
  const [mode, setMode] = useState(() => code ? "join" : "create");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [account, setProfile] = useAccount();
  const [guest, setGuest] = useState(rejoin?.guest ?? false);
  const [showProfile, setShowProfile] = useState(false);
  const profileButton = useRef(null);
  const profileName = account?.profile?.displayName;
  useEffect(() => { if (profileName) setName(previous => previous || profileName); }, [profileName]);

  async function enter(create, roomCode = code, roomPassword = password) {
    if (pending) return;
    if (!name.trim() || (!create && !isRoomCode(roomCode))) {
      setError(create ? "Digite seu nome para criar a sala." : "Digite seu nome e o código de quatro ou seis dígitos.");
      return;
    }
    setPending(true);
    setError("");
    const room = new Room({ adaptiveStream: true, dynacast: true });
    try {
      const response = await fetch(create ? "/api/rooms" : "/api/rooms/join", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, code: roomCode, guest, ...(!create && roomPassword && { password: roomPassword }) }),
      });
      const admission = await response.json();
      if (!response.ok) {
        setError(admission.error || "Não foi possível conectar à sala.");
        return;
      }
      await room.connect(admission.url, admission.token);
      try { localStorage.setItem("piik-grupo.nome", name.trim()); } catch { /* Storage is optional. */ }
      joined({
        room, code: admission.code, roomName: admission.roomName, inviteUrl: admission.inviteUrl, name: name.trim(), guest,
        password: !create && permanentRoomCode.test(roomCode) ? roomPassword : "",
      });
    } catch {
      await room.disconnect();
      setError("Não foi possível conectar à sala. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  useEffect(() => { if (rejoin) void enter(false); }, []);

  if (showProfile && account?.profile) return <MyProfile profile={account.profile} setProfile={setProfile} name={name}
    goBack={() => {
      setShowProfile(false);
      requestAnimationFrame(() => profileButton.current?.focus());
    }}
    enterRoom={ownedCode => {
      setCode(ownedCode);
      setMode("join");
      setPassword("");
      setShowProfile(false);
      void enter(false, ownedCode, "");
    }} />;

  return <main className="entry">
    <section className="lobby-intro" aria-labelledby="lobby-title">
      <h1 id="lobby-title">Puxa o sofá.</h1>
      <p>Reúna a galera, converse e compartilhe várias telas na mesma sala.</p>
      <SofaArt />
    </section>
    <div className="entry-card">
      <form className="entry-form" aria-labelledby="entry-title" aria-busy={pending}
        onSubmit={event => { event.preventDefault(); void enter(mode === "create"); }}>
        <header>
          <h2 id="entry-title">Sua próxima chamada</h2>
          <p className="muted">{account?.profile && !guest ? "Seu perfil vai aparecer na sala." : "Entre como visitante, só com seu nome."}</p>
        </header>
        <fieldset className="entry-modes" disabled={pending}>
          <legend className="visually-hidden">Como entrar</legend>
          {[["create", "Criar sala"], ["join", "Entrar com código"]].map(([value, label]) => (
            <label key={value}>
              <input type="radio" name="room-mode" value={value} checked={mode === value}
                onChange={() => { setMode(value); setError(""); }} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <label>Seu nome
          <input autoComplete="nickname" placeholder="Como quer aparecer?" maxLength={32} value={name}
            onChange={event => setName(event.target.value)} disabled={pending} />
        </label>
        {mode === "join" && <label>Código da sala
          <input className="join-code" inputMode="numeric" autoComplete="off" maxLength={6}
            placeholder="4 ou 6 dígitos" value={code} onChange={event => {
              setCode(event.target.value.replace(/\D/g, ""));
              setPassword("");
              setError("");
            }} disabled={pending} />
        </label>}
        {mode === "join" && permanentRoomCode.test(code) && <label>Senha da sala
          <input type="password" autoComplete="current-password" maxLength={roomPasswordMax} value={password}
            onChange={event => setPassword(event.target.value)} disabled={pending} />
        </label>}
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary entry-submit" type="submit" disabled={pending}>
          {pending ? "Conectando…" : mode === "join" ? "Entrar na sala" : "Criar sala"}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            {pending ? <path d="M20 12a8 8 0 1 1-8-8" strokeLinecap="round" /> : <path d="M4 12h15m-6-6 6 6-6 6" />}
          </svg>
        </button>
      </form>
      <AccountPanel account={account} setProfile={setProfile} name={name} roomCode={mode === "join" ? code : ""}
        guest={guest} setGuest={setGuest} roomPending={pending} openProfile={() => setShowProfile(true)} profileButton={profileButton} />
      <nav className="entry-legal" aria-label="Informações do serviço">
        <a href="/privacidade.html">Privacidade</a>
        <a href="/privacidade.html#termos">Termos de uso</a>
      </nav>
    </div>
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
