import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Room } from "livekit-client";
import "@fontsource-variable/geist";
import "./style.css";
import { Call } from "./call.jsx";

function App() {
  const [session, setSession] = useState(null);
  const [rejoin, setRejoin] = useState(null);
  if (session) return <Call {...session} leave={() => setSession(null)}
    onReconnect={async () => {
      // Leave first, or the server shows the old connection beside the new one until it times out.
      await session.room.disconnect().catch(() => {});
      setRejoin({ name: session.name, code: session.code });
      setSession(null);
    }} />;
  return <div className="app">
    <header className="brand"><span className="brand-name">Piik</span><span className="brand-detail">Chamada em grupo</span></header>
    <Lobby key={rejoin ? `${rejoin.code}-again` : "lobby"} rejoin={rejoin} joined={value => { setRejoin(null); setSession(value); }} />
  </div>;
}

function Lobby({ joined, rejoin }) {
  const [name, setName] = useState(() => {
    try { return localStorage.getItem("piik-grupo.nome") || ""; } catch { return ""; }
  });
  const [code, setCode] = useState(() => {
    const invite = new URLSearchParams(location.search).get("sala");
    if (rejoin) return rejoin.code;
    return /^[1-9]\d{3}$/.test(invite ?? "") ? invite : "";
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function enter(create) {
    if (pending) return;
    if (!name.trim() || (!create && !/^[1-9]\d{3}$/.test(code))) {
      setError(create ? "Digite seu nome para criar a sala." : "Digite seu nome e o código de quatro dígitos.");
      return;
    }
    setPending(true);
    setError("");
    const room = new Room({ adaptiveStream: true, dynacast: true });
    try {
      const response = await fetch(create ? "/api/rooms" : "/api/rooms/join", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, code }),
      });
      const admission = await response.json();
      if (!response.ok) {
        setError(admission.error || "Não foi possível conectar à sala.");
        return;
      }
      await room.connect(admission.url, admission.token);
      try { localStorage.setItem("piik-grupo.nome", name.trim()); } catch { /* Storage is optional. */ }
      joined({ room, code: admission.code, name: name.trim() });
    } catch {
      await room.disconnect();
      setError("Não foi possível conectar à sala. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  useEffect(() => { if (rejoin) void enter(false); }, []);

  return <main className="entry">
    <form className="entry-card" onSubmit={event => { event.preventDefault(); void enter(false); }}>
      <h1>Salas</h1>
      <p className="muted">Crie uma sala ou entre com o código de quem convidou você.</p>
      <label>Seu nome<input autoComplete="nickname" maxLength={32} value={name}
        onChange={event => setName(event.target.value)} disabled={pending} /></label>
      <button className="primary" type="button" disabled={pending} onClick={() => void enter(true)}>Criar sala</button>
      <hr />
      <label>Código da sala<input inputMode="numeric" autoComplete="off" maxLength={4}
        placeholder="1234" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} disabled={pending} /></label>
      <button type="submit" disabled={pending}>Entrar na sala</button>
      {pending && <p role="status" className="muted">Conectando…</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  </main>;
}


createRoot(document.getElementById("root")).render(<App />);
