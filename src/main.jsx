import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ConnectionState, Room, RoomEvent, Track } from "livekit-client";
import "@fontsource-variable/geist";
import "./style.css";

const chatTopic = "piik-grupo.chat";
const encode = new TextEncoder();
const decode = new TextDecoder();
const mediaEvents = [
  RoomEvent.ConnectionStateChanged, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
  RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed,
  RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
  RoomEvent.AudioPlaybackStatusChanged,
];

const compatibleAudioKey = "piik-grupo:compatible-screen-audio";
const screenVideo = { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } };

// Own-audio exclusion and window-only sound need per-process loopback, which some
// Windows systems lack (NotReadableError); plain system loopback works there.
async function captureScreen() {
  const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const compatible = { video: screenVideo, audio: plain, systemAudio: "include", windowAudio: "system" };
  let remembered = false;
  try { remembered = localStorage.getItem(compatibleAudioKey) === "1"; } catch {}
  if (remembered) return navigator.mediaDevices.getDisplayMedia(compatible);
  try {
    return await navigator.mediaDevices.getDisplayMedia({
      video: screenVideo, audio: { ...plain, restrictOwnAudio: true },
      audioSelection: "preferred", windowAudio: "window", systemAudio: "include",
    });
  } catch (failure) {
    if (failure.name !== "NotReadableError") throw failure;
    try { localStorage.setItem(compatibleAudioKey, "1"); } catch {}
    return navigator.mediaDevices.getDisplayMedia(compatible);
  }
}

function App() {
  const [session, setSession] = useState(null);
  return <div className="app">
    <header className="brand"><span className="brand-name">Piik</span><span className="brand-detail">Chamada em grupo</span></header>
    {session
      ? <Call {...session} leave={() => setSession(null)} />
      : <Lobby joined={setSession} />}
  </div>;
}

function Lobby({ joined }) {
  const [name, setName] = useState(() => {
    try { return localStorage.getItem("piik-grupo.nome") || ""; } catch { return ""; }
  });
  const [code, setCode] = useState(() => {
    const invite = new URLSearchParams(location.search).get("sala");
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
      joined({ room, code: admission.code });
    } catch {
      await room.disconnect();
      setError("Não foi possível conectar à sala. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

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

function Media({ track, video = false }) {
  const element = useRef(null);
  useEffect(() => {
    if (!track) return;
    const media = element.current;
    track.attach(media);
    return () => { track.detach(media); };
  }, [track]);
  return video ? <video ref={element} autoPlay muted playsInline /> : <audio ref={element} autoPlay />;
}

function Call({ room, code, leave }) {
  const [, update] = useState(0);
  const [focused, setFocused] = useState(null);
  const [screenSound, setScreenSound] = useState(null);
  const [working, setWorking] = useState(false);
  const [micPending, setMicPending] = useState(false);
  const [error, setError] = useState("");
  const [copyLabel, setCopyLabel] = useState("Copiar convite");
  const [chatVisible, setChatVisible] = useState(false);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const share = useRef(null);
  const current = useRef(true);
  const messageId = useRef(0);
  const chatEnd = useRef(null);

  useEffect(() => {
    current.current = true;
    const refresh = () => update(count => count + 1);
    const disconnected = () => { void stopShare(); leave(); };
    function receive(payload, participant, _kind, topic) {
      if (topic !== chatTopic || !participant || payload.byteLength > 1600) return;
      const text = decode.decode(payload);
      if (text.length > 400 || !text.trim()) return;
      addMessage(labelOf(participant), text);
    }
    mediaEvents.forEach(event => room.on(event, refresh));
    room.on(RoomEvent.DataReceived, receive).on(RoomEvent.Disconnected, disconnected);
    return () => {
      current.current = false;
      mediaEvents.forEach(event => room.off(event, refresh));
      room.off(RoomEvent.DataReceived, receive).off(RoomEvent.Disconnected, disconnected);
      void stopShare();
      void room.disconnect();
    };
  }, [room]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [messages, chatVisible]);

  const local = room.localParticipant;
  const remote = Array.from(room.remoteParticipants.values());
  const participants = [local, ...remote];
  const screens = participants.flatMap(participant => {
    const video = participant.getTrackPublication(Track.Source.ScreenShare);
    return video ? [{ participant, video,
      sound: participant.getTrackPublication(Track.Source.ScreenShareAudio)?.track }] : [];
  });
  const spotlight = screens.find(screen => screen.video.trackSid === focused);
  const visibleScreens = spotlight ? [spotlight] : screens;
  const audibleScreen = visibleScreens.find(screen => screen.video.trackSid === screenSound);
  const microphone = local.isMicrophoneEnabled;
  const sharing = local.isScreenShareEnabled;
  const online = room.state === ConnectionState.Connected;
  const canShare = Boolean(navigator.mediaDevices?.getDisplayMedia);

  function labelOf(participant) { return participant.name || "Participante"; }

  function addMessage(author, text) {
    const entry = { id: ++messageId.current, author, text };
    setMessages(previous => [...previous.slice(-59), entry]);
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending || !online) return;
    setSending(true);
    try {
      await local.publishData(encode.encode(text), { reliable: true, topic: chatTopic });
      addMessage(labelOf(local), text);
      setDraft(value => value.trim() === text ? "" : value);
    } catch {
      setError("Não foi possível enviar a mensagem.");
    } finally {
      setSending(false);
    }
  }

  async function stopShare() {
    const capture = share.current;
    if (!capture) return;
    share.current = null;
    const tracks = capture.getTracks();
    tracks.forEach(track => track.stop());
    await Promise.allSettled(tracks.map(track => room.localParticipant.unpublishTrack(track)));
  }

  async function toggleShare() {
    if (working || !online) return;
    setError("");
    setWorking(true);
    try {
      if (share.current) return await stopShare();
      const capture = await captureScreen();
      if (!current.current) {
        capture.getTracks().forEach(track => track.stop());
        return;
      }
      share.current = capture;
      const [video] = capture.getVideoTracks();
      const [sound] = capture.getAudioTracks();
      video.addEventListener("ended", () => { if (share.current === capture) void stopShare(); }, { once: true });
      await local.publishTrack(video, { source: Track.Source.ScreenShare, simulcast: true });
      if (share.current !== capture) return await local.unpublishTrack(video);
      if (sound) {
        await local.publishTrack(sound, { source: Track.Source.ScreenShareAudio });
        if (share.current !== capture) await local.unpublishTrack(sound);
      }
    } catch (failure) {
      await stopShare();
      if (failure.name !== "NotAllowedError") setError("Não foi possível transmitir a tela.");
    } finally {
      setWorking(false);
    }
  }

  async function toggleMicrophone() {
    if (micPending || !online) return;
    setMicPending(true);
    setError("");
    try {
      await local.setMicrophoneEnabled(!microphone);
    } catch {
      setError("Permita o acesso ao microfone e tente de novo.");
    } finally {
      setMicPending(false);
    }
  }

  async function copyInvite() {
    const link = new URL("/", location.origin);
    link.searchParams.set("sala", code);
    try {
      await navigator.clipboard.writeText(link.href);
      setCopyLabel("Convite copiado");
    } catch {
      setError(`Compartilhe o código ${code} para convidar alguém.`);
    }
  }

  function select(id) {
    setFocused(spotlight?.video.trackSid === id ? null : id);
  }

  return <main className="call">
    <header className="room-header">
      <div><p className="eyebrow">Sala <strong>{code}</strong></p><h1>Transmissões</h1></div>
      <button type="button" onClick={() => void copyInvite()}>{copyLabel}</button>
    </header>
    <div className={`workspace${chatVisible ? " with-chat" : ""}`}>
      <section className="stage" aria-label="Telas compartilhadas">
        <div className="stage-bar">
          <span className="muted">{screens.length === 1 ? "1 tela ao vivo" : `${screens.length} telas ao vivo`}</span>
          {spotlight && <button className="quiet" type="button" onClick={() => setFocused(null)}>Voltar à grade</button>}
        </div>
        {visibleScreens.length ? (
          <div className={`streams${spotlight || screens.length === 1 ? " spotlight" : ""}`}>
            {visibleScreens.map(({ participant, video, sound }) => (
              <article className="tile" key={video.trackSid}>
                <button className="picture" type="button" onClick={() => select(video.trackSid)}
                  aria-label={`${spotlight ? "Voltar à grade" : "Ampliar tela de"} ${labelOf(participant)}`}>
                  {video.track ? <Media track={video.track} video /> : <span>Conectando à tela…</span>}
                </button>
                <footer className="tile-caption">
                  <span>{labelOf(participant)}{participant === local ? " (você)" : ""}</span>
                  {sound && participant !== local && (
                    <button className="quiet" type="button" aria-pressed={screenSound === video.trackSid}
                      onClick={() => {
                        void room.startAudio().catch(() => {});
                        setScreenSound(value => value === video.trackSid ? null : video.trackSid);
                      }}>{screenSound === video.trackSid ? "Silenciar tela" : "Ouvir tela"}</button>
                  )}
                </footer>
              </article>
            ))}
          </div>
        ) : <div className="empty">
          <span aria-hidden="true">▣</span>
          <h2>Nenhuma tela ao vivo</h2>
          <p className="muted">Você já está na chamada. Qualquer pessoa na sala pode começar a transmitir.</p>
        </div>}
        <div className="controls" aria-label="Controles da chamada">
          <button type="button" disabled={micPending || !online} aria-pressed={microphone}
            onClick={() => void toggleMicrophone()}>{microphone ? "Mutar microfone" : "Ligar microfone"}</button>
          {canShare && <button className={sharing ? "danger" : "primary"} type="button" disabled={working || !online}
            onClick={() => void toggleShare()}>{sharing ? "Parar transmissão" : "Compartilhar tela"}</button>}
          <button type="button" aria-expanded={chatVisible} onClick={() => setChatVisible(value => !value)}>Bate-papo</button>
          <button className="danger" type="button" onClick={leave}>Sair</button>
          {!room.canPlaybackAudio && <button type="button" onClick={() => void room.startAudio()}>Ativar áudio</button>}
        </div>
        {!online && <p className="muted" role="status">Reconectando à chamada…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="people" aria-label="Participantes">
          {participants.map(participant => <span className="person" key={participant.identity}>
            <i aria-hidden="true" className={participant.isMicrophoneEnabled ? "speaking" : ""} />
            {labelOf(participant)}{participant === local ? " (você)" : ""}
          </span>)}
        </div>
      </section>
      {chatVisible && <aside className="chat">
        <h2>Bate-papo</h2>
        <div className="messages" role="log" aria-label="Mensagens da sala">
          {messages.map(message => <div key={message.id}><strong>{message.author}</strong><p>{message.text}</p></div>)}
          <div ref={chatEnd} />
        </div>
        <form onSubmit={event => void sendMessage(event)}>
          <input aria-label="Mensagem" placeholder="Escreva aqui…" maxLength={400} value={draft}
            onChange={event => setDraft(event.target.value)} />
          <button type="submit" disabled={!draft.trim() || sending || !online}>Enviar</button>
        </form>
      </aside>}
    </div>
    <div hidden>
      {remote.map(participant => {
        const mic = participant.getTrackPublication(Track.Source.Microphone)?.track;
        return mic && <Media key={participant.identity} track={mic} />;
      })}
      {audibleScreen?.sound && <Media track={audibleScreen.sound} />}
    </div>
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
