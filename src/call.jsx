import React, { useEffect, useRef, useState } from "react";
import { ConnectionState, RoomEvent, Track } from "livekit-client";

const chatTopic = "piik-grupo.chat";
const encode = new TextEncoder();
const decode = new TextDecoder();
const mediaEvents = [
  RoomEvent.ConnectionStateChanged, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
  RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed,
  RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
  RoomEvent.AudioPlaybackStatusChanged, RoomEvent.ActiveSpeakersChanged,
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

const icons = {
  mic: <><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3" /></>,
  micOff: <><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M3 3l18 18" /></>,
  camera: <><path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11" /><rect x="2" y="6" width="14" height="12" rx="2" /></>,
  cameraOff: <><path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11" /><rect x="2" y="6" width="14" height="12" rx="2" /><path d="M3 3l18 18" /></>,
  screen: <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  screenStop: <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4M9 7l6 6M15 7l-6 6" /></>,
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  people: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  leave: <path d="M10.7 13.3a16 16 0 0 0 3.4 2.5l1.3-1.3a2 2 0 0 1 2-.5c.9.3 1.9.5 2.9.6a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .3 2 .6 2.9a2 2 0 0 1-.5 2L7.9 9.9" />,
  pin: <path d="M12 17v5M9 10.8V4h6v6.8l3 3.2v2H6v-2z" />,
  expand: <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />,
  speaker: <><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></>,
  speakerOff: <><path d="M11 5 6 9H2v6h4l5 4z" /><path d="m22 9-6 6M16 9l6 6" /></>,
  copy: <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
  send: <><path d="m22 2-7 20-4-9-9-4z" /><path d="M22 2 11 13" /></>,
  close: <path d="M18 6 6 18M6 6l12 12" />,
};

function Icon({ name, size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

function Media({ track, video = false, mirror = false }) {
  const element = useRef(null);
  useEffect(() => {
    if (!track) return;
    const media = element.current;
    track.attach(media);
    return () => { track.detach(media); };
  }, [track]);
  return video
    ? <video ref={element} autoPlay muted playsInline className={mirror ? "mirror" : undefined} />
    : <audio ref={element} autoPlay />;
}

const palette = ["#6965ed", "#e5577b", "#2fb38a", "#e59a35", "#3b9be0", "#b35fd6", "#d9644a", "#4cb5c4"];
function colorOf(identity) {
  let hash = 0;
  for (const char of identity) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return palette[Math.abs(hash) % palette.length];
}
function labelOf(participant) { return participant.name || "Participante"; }
function initialOf(participant) { return labelOf(participant).trim().charAt(0).toUpperCase() || "?"; }

function columnsFor(count, wide) {
  if (count <= 1) return 1;
  if (count === 2) return wide ? 2 : 1;
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

function Tile({ tile, local, pinned, small, onPin, screenMuted, onToggleScreenSound }) {
  const box = useRef(null);
  const { participant, kind, pub, sound } = tile;
  const mine = participant === local;
  const showVideo = pub && pub.track && !pub.isMuted;
  const speaking = kind === "person" && participant.isSpeaking;
  const name = kind === "screen" ? `Tela de ${labelOf(participant)}` : labelOf(participant);
  return <article ref={box} className={`tile ${kind}${speaking ? " speaking" : ""}${small ? " small" : ""}`}>
    <button type="button" className="tile-surface" onClick={onPin}
      aria-label={pinned ? `Desafixar ${name}` : `Fixar ${name} em destaque`}>
      {showVideo
        ? <Media track={pub.track} video mirror={mine && kind === "person"} />
        : <span className="avatar" style={{ "--avatar": colorOf(participant.identity) }}>{initialOf(participant)}</span>}
    </button>
    <div className="tile-name">
      {kind === "person" && !participant.isMicrophoneEnabled && <span className="tile-muted"><Icon name="micOff" size={14} /></span>}
      {kind === "screen" && <Icon name="screen" size={14} />}
      <span>{name}{mine ? " (você)" : ""}</span>
    </div>
    {!small && <div className="tile-actions">
      {kind === "screen" && sound && !mine && <button type="button" className="icon-button" onClick={onToggleScreenSound}
        title={screenMuted ? "Ouvir esta tela" : "Silenciar esta tela"} aria-label={screenMuted ? "Ouvir esta tela" : "Silenciar esta tela"}>
        <Icon name={screenMuted ? "speakerOff" : "speaker"} size={18} /></button>}
      <button type="button" className={`icon-button${pinned ? " on" : ""}`} onClick={onPin}
        title={pinned ? "Desafixar" : "Fixar em destaque"} aria-label={pinned ? "Desafixar" : "Fixar em destaque"}>
        <Icon name="pin" size={18} /></button>
      {showVideo && <button type="button" className="icon-button" title="Tela cheia" aria-label="Tela cheia"
        onClick={() => void box.current?.requestFullscreen?.().catch(() => {})}><Icon name="expand" size={18} /></button>}
    </div>}
    {kind === "screen" && mine && !small && <div className="presenting">Você está apresentando</div>}
  </article>;
}

function ControlButton({ icon, label, onClick, active, danger, off, disabled, badge, wide }) {
  return <button type="button" className={`control${off ? " off" : ""}${active ? " active" : ""}${danger ? " danger" : ""}${wide ? " wide" : ""}`}
    onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active || undefined}>
    <Icon name={icon} size={22} />
    {badge ? <span className="badge">{badge > 9 ? "9+" : badge}</span> : null}
  </button>;
}

export function Call({ room, code, leave }) {
  const [, update] = useState(0);
  const [pinnedKey, setPinnedKey] = useState(null);
  const [mutedScreens, setMutedScreens] = useState(() => new Set());
  const [panel, setPanel] = useState(null);
  const [unread, setUnread] = useState(0);
  const [working, setWorking] = useState(false);
  const [micPending, setMicPending] = useState(false);
  const [cameraPending, setCameraPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [wide, setWide] = useState(() => innerWidth > innerHeight);
  const share = useRef(null);
  const current = useRef(true);
  const messageId = useRef(0);
  const chatEnd = useRef(null);
  const panelRef = useRef(panel);
  panelRef.current = panel;

  useEffect(() => {
    current.current = true;
    const refresh = () => update(count => count + 1);
    const disconnected = () => { void stopShare(); leave(); };
    const resize = () => setWide(innerWidth > innerHeight);
    function receive(payload, participant, _kind, topic) {
      if (topic !== chatTopic || !participant || payload.byteLength > 1600) return;
      const text = decode.decode(payload);
      if (text.length > 400 || !text.trim()) return;
      addMessage(labelOf(participant), text, false);
      if (panelRef.current !== "chat") setUnread(count => count + 1);
    }
    mediaEvents.forEach(event => room.on(event, refresh));
    room.on(RoomEvent.DataReceived, receive).on(RoomEvent.Disconnected, disconnected);
    addEventListener("resize", resize);
    return () => {
      current.current = false;
      mediaEvents.forEach(event => room.off(event, refresh));
      room.off(RoomEvent.DataReceived, receive).off(RoomEvent.Disconnected, disconnected);
      removeEventListener("resize", resize);
      void stopShare();
      void room.disconnect();
    };
  }, [room]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [messages, panel]);
  useEffect(() => { if (panel === "chat") setUnread(0); }, [panel]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const local = room.localParticipant;
  const remote = Array.from(room.remoteParticipants.values());
  const participants = [local, ...remote];
  const screens = participants.flatMap(participant => {
    const pub = participant.getTrackPublication(Track.Source.ScreenShare);
    return pub ? [{ key: `s:${pub.trackSid}`, kind: "screen", participant, pub,
      sound: participant.getTrackPublication(Track.Source.ScreenShareAudio)?.track }] : [];
  });
  const people = participants.map(participant => ({ key: `p:${participant.identity}`, kind: "person", participant,
    pub: participant.getTrackPublication(Track.Source.Camera) }));
  const tiles = [...screens, ...people];
  const pinned = tiles.find(tile => tile.key === pinnedKey);
  const others = pinned ? tiles.filter(tile => tile !== pinned) : tiles;
  const microphone = local.isMicrophoneEnabled;
  const camera = local.isCameraEnabled;
  const sharing = local.isScreenShareEnabled;
  const online = room.state === ConnectionState.Connected;
  const canShare = Boolean(navigator.mediaDevices?.getDisplayMedia);
  // Like Discord: a pinned screen is the one you hear; in the grid you hear every screen you did not mute.
  const audibleScreens = screens.filter(screen => screen.sound && screen.participant !== local && !mutedScreens.has(screen.key)
    && (!pinned || pinned.kind !== "screen" || pinned.key === screen.key));

  function addMessage(author, text, mine) {
    const entry = { id: ++messageId.current, author, text, mine, time: new Date() };
    setMessages(previous => [...previous.slice(-99), entry]);
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending || !online) return;
    setSending(true);
    try {
      await local.publishData(encode.encode(text), { reliable: true, topic: chatTopic });
      addMessage(labelOf(local), text, true);
      setDraft(value => value.trim() === text ? "" : value);
    } catch {
      setNotice("Não foi possível enviar a mensagem.");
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
      if (failure.name !== "NotAllowedError") setNotice("Não foi possível transmitir a tela.");
    } finally {
      setWorking(false);
    }
  }

  async function toggleMicrophone() {
    if (micPending || !online) return;
    setMicPending(true);
    try {
      await local.setMicrophoneEnabled(!microphone);
      void room.startAudio().catch(() => {});
    } catch {
      setNotice("Permita o acesso ao microfone e tente de novo.");
    } finally {
      setMicPending(false);
    }
  }

  async function toggleCamera() {
    if (cameraPending || !online) return;
    setCameraPending(true);
    try {
      await local.setCameraEnabled(!camera);
    } catch {
      setNotice("Permita o acesso à câmera e tente de novo.");
    } finally {
      setCameraPending(false);
    }
  }

  async function copyInvite() {
    const link = new URL("/", location.origin);
    link.searchParams.set("sala", code);
    try {
      await navigator.clipboard.writeText(link.href);
      setNotice("Link de convite copiado.");
    } catch {
      setNotice(`Passe o código ${code} para convidar alguém.`);
    }
  }

  function togglePin(key) { setPinnedKey(value => value === key ? null : key); }
  function toggleScreenSound(key) {
    void room.startAudio().catch(() => {});
    setMutedScreens(previous => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  const tileProps = tile => ({
    tile, local, pinned: tile === pinned, onPin: () => togglePin(tile.key),
    screenMuted: mutedScreens.has(tile.key), onToggleScreenSound: () => toggleScreenSound(tile.key),
  });
  const columns = columnsFor(tiles.length, wide);

  return <main className={`meet${panel ? " with-panel" : ""}`}>
    <header className="meet-top">
      <div className="meet-room">
        <span className="brand-name">Piik</span>
        <button type="button" className="code-chip" onClick={() => void copyInvite()} title="Copiar link de convite">
          Sala <strong>{code}</strong><Icon name="copy" size={15} />
        </button>
      </div>
      <div className="meet-status">
        {!online && <span className="reconnecting">Reconectando…</span>}
        {screens.length > 0 && <span className="live-count"><i />{screens.length === 1 ? "1 tela ao vivo" : `${screens.length} telas ao vivo`}</span>}
      </div>
    </header>

    <section className={`meet-stage${pinned ? " has-pin" : ""}`} aria-label="Participantes e telas">
      {pinned ? <>
        <div className="pinned"><Tile {...tileProps(pinned)} /></div>
        {others.length > 0 && <div className="filmstrip">{others.map(tile => <Tile key={tile.key} {...tileProps(tile)} small />)}</div>}
      </> : <div className="grid" style={{ "--cols": columns, "--rows": Math.ceil(tiles.length / columns) }}>
        {tiles.map(tile => <Tile key={tile.key} {...tileProps(tile)} />)}
      </div>}
      {!room.canPlaybackAudio && <button type="button" className="audio-gate" onClick={() => void room.startAudio()}>
        <Icon name="speaker" /> Clique para ativar o som da chamada</button>}
    </section>

    {panel && <aside className="meet-panel" aria-label={panel === "chat" ? "Bate-papo" : "Pessoas"}>
      <header>
        <div className="panel-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={panel === "chat"} onClick={() => setPanel("chat")}>Bate-papo</button>
          <button type="button" role="tab" aria-selected={panel === "people"} onClick={() => setPanel("people")}>Pessoas ({participants.length})</button>
        </div>
        <button type="button" className="icon-button" aria-label="Fechar painel" onClick={() => setPanel(null)}><Icon name="close" size={18} /></button>
      </header>
      {panel === "chat" ? <>
        <div className="messages" role="log" aria-label="Mensagens da sala">
          {messages.length === 0 && <p className="muted panel-empty">As mensagens aparecem para todos na sala. Ninguém vê o histórico de antes de entrar.</p>}
          {messages.map(message => <div key={message.id} className={`message${message.mine ? " mine" : ""}`}>
            <div className="message-head"><strong>{message.mine ? "Você" : message.author}</strong>
              <time>{message.time.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time></div>
            <p>{message.text}</p>
          </div>)}
          <div ref={chatEnd} />
        </div>
        <form className="composer" onSubmit={event => void sendMessage(event)}>
          <input aria-label="Mensagem" placeholder="Enviar mensagem para todos" maxLength={400} value={draft}
            onChange={event => setDraft(event.target.value)} />
          <button type="submit" className="icon-button" aria-label="Enviar" disabled={!draft.trim() || sending || !online}><Icon name="send" size={18} /></button>
        </form>
      </> : <ul className="roster">
        {participants.map(participant => {
          const live = participant.isScreenShareEnabled;
          return <li key={participant.identity} className={participant.isSpeaking ? "speaking" : undefined}>
            <span className="avatar mini" style={{ "--avatar": colorOf(participant.identity) }}>{initialOf(participant)}</span>
            <span className="roster-name">{labelOf(participant)}{participant === local ? " (você)" : ""}
              {live && <small>Transmitindo a tela</small>}</span>
            {live && <Icon name="screen" size={16} />}
            <Icon name={participant.isMicrophoneEnabled ? "mic" : "micOff"} size={16} />
          </li>;
        })}
      </ul>}
    </aside>}

    <footer className="meet-dock" aria-label="Controles da chamada">
      <div className="dock-side"><span className="dock-code">Sala {code}</span></div>
      <div className="dock-main">
        <ControlButton icon={microphone ? "mic" : "micOff"} label={microphone ? "Desativar microfone" : "Ativar microfone"}
          off={!microphone} disabled={micPending || !online} onClick={() => void toggleMicrophone()} />
        <ControlButton icon={camera ? "camera" : "cameraOff"} label={camera ? "Desativar câmera" : "Ativar câmera"}
          off={!camera} disabled={cameraPending || !online} onClick={() => void toggleCamera()} />
        {canShare && <ControlButton icon={sharing ? "screenStop" : "screen"} label={sharing ? "Parar de apresentar" : "Apresentar tela"}
          active={sharing} disabled={working || !online} onClick={() => void toggleShare()} />}
        <ControlButton icon="leave" label="Sair da chamada" danger wide onClick={leave} />
      </div>
      <div className="dock-side end">
        <ControlButton icon="chat" label="Bate-papo" active={panel === "chat"} badge={unread}
          onClick={() => setPanel(value => value === "chat" ? null : "chat")} />
        <ControlButton icon="people" label="Pessoas" active={panel === "people"}
          onClick={() => setPanel(value => value === "people" ? null : "people")} />
      </div>
    </footer>

    {notice && <div className="toast" role="status">{notice}</div>}
    <div hidden>
      {remote.map(participant => {
        const mic = participant.getTrackPublication(Track.Source.Microphone)?.track;
        return mic && <Media key={participant.identity} track={mic} />;
      })}
      {audibleScreens.map(screen => <Media key={screen.key} track={screen.sound} />)}
    </div>
  </main>;
}
