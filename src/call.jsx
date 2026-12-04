import React, { useEffect, useRef, useState } from "react";
import { ConnectionState, RoomEvent, Track } from "livekit-client";
import { Brand, ThemeButton } from "./brand.jsx";
import { AppAudioSettings, canFilterAppAudio, captureAppAudio } from "./app-audio.jsx";
import { nameColorStyle, Portrait, portraitOf, SofaFigure } from "./profile.jsx";
import {
  useStored, defaultQuality, defaultPlayback, captureConstraints, videoPublishOptions, audioPublishOptions,
  SenderSettings, PlaybackSettings,
} from "./settings.jsx";

const chatTopic = "piik-grupo.chat";
const encode = new TextEncoder();
const decode = new TextDecoder();
const mediaEvents = [
  RoomEvent.ConnectionStateChanged, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
  RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed,
  RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
  RoomEvent.AudioPlaybackStatusChanged, RoomEvent.ActiveSpeakersChanged,
  RoomEvent.ParticipantAttributesChanged,
];

const compatibleAudioKey = "piik-grupo:compatible-screen-audio";

// Own-audio exclusion and window-only sound need per-process loopback, which some
// Windows systems lack (NotReadableError); plain system loopback works there.
async function captureScreen(quality, filteredAudio) {
  const screenVideo = captureConstraints(quality);
  if (filteredAudio) return navigator.mediaDevices.getDisplayMedia({ video: screenVideo, audio: false });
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
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  copy: <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
  send: <><path d="m22 2-7 20-4-9-9-4z" /><path d="M22 2 11 13" /></>,
  close: <path d="M18 6 6 18M6 6l12 12" />,
  check: <path d="M20 6 9 17l-5-5" />,
  cast: <><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" /><path d="M2 12a9 9 0 0 1 8 8M2 16a5 5 0 0 1 4 4M2 20h.01" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
};

function Icon({ name, size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

function Media({ track, video = false, mirror = false, style }) {
  const element = useRef(null);
  useEffect(() => {
    if (!track) return;
    const media = element.current;
    track.attach(media);
    return () => { track.detach(media); };
  }, [track]);
  return video
    ? <video ref={element} autoPlay muted playsInline className={mirror ? "mirror" : undefined} style={style} />
    : <audio ref={element} autoPlay />;
}

function ChatOverlay({ messages, playback }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const duration = 9 * 100 / playback.overlaySpeed;
  const live = messages.filter(message => now - message.time.getTime() < duration * 1000 + 500);
  if (!live.length) return null;
  return <div className="danmaku" aria-hidden="true" style={{ opacity: playback.overlayOpacity / 100, fontSize: `${18 * playback.overlaySize / 100}px` }}>
    {live.map(message => <span key={message.id} style={{ top: `${8 + (message.id % 6) * 12}%`, animationDuration: `${duration}s`,
      color: playback.overlayColors ? colorOf(message.identity) : "#fff" }}>
      <b className="profile-name" style={playback.overlayColors ? nameColorStyle(message.profile.color) : undefined}>{message.author}:</b> {message.text}
    </span>)}
  </div>;
}

const palette = ["#6965ed", "#e5577b", "#2fb38a", "#e59a35", "#3b9be0", "#b35fd6", "#d9644a", "#4cb5c4"];
function colorOf(identity) {
  let hash = 0;
  for (const char of identity) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return palette[Math.abs(hash) % palette.length];
}
function labelOf(participant) { return participant.name || "Participante"; }
function initialOf(participant) { return labelOf(participant).trim().charAt(0).toUpperCase() || "?"; }

function columnsFor(count) {
  if (count <= 1) return 1;
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

function Tile({ tile, local, pinned, small, onPin, screenMuted, onToggleScreenSound, view, onSettings, overlay }) {
  const box = useRef(null);
  const { participant, kind, pub, sound } = tile;
  const profile = portraitOf(participant);
  const mine = participant === local;
  const showVideo = pub && pub.track && !pub.isMuted;
  const speaking = kind === "person" && participant.isSpeaking;
  const name = kind === "screen" ? `Tela de ${labelOf(participant)}` : labelOf(participant);
  const turned = view.rotate === 90 || view.rotate === 270;
  const videoStyle = { objectFit: view.fit, transform: view.rotate ? `rotate(${view.rotate}deg)${turned ? " scale(.5625)" : ""}` : undefined };
  return <article ref={box} className={`tile ${kind}${speaking ? " speaking" : ""}${small ? " small" : ""}`}>
    <button type="button" className="tile-surface" onClick={onPin}
      aria-label={pinned ? `Desafixar ${name}` : `Fixar ${name} em destaque`}>
      {showVideo
        ? <Media track={pub.track} video mirror={mine && kind === "person"} style={videoStyle} />
        : <Portrait iconId={profile.iconId} className="avatar">
          <span className="avatar" style={{ "--avatar": colorOf(participant.identity) }}>{initialOf(participant)}</span>
        </Portrait>}
    </button>
    {kind === "screen" && !small && overlay}
    <div className="tile-name" key={tile.key}>
      {kind === "person" && !participant.isMicrophoneEnabled && <span className="tile-muted"><Icon name="micOff" size={14} /></span>}
      {kind === "screen" && <Icon name="screen" size={14} />}
      <span className="profile-name" style={nameColorStyle(profile.color)}>{name}{mine ? " (você)" : ""}</span>
    </div>
    {!small && <div className="tile-actions">
      {kind === "screen" && sound && !mine && <button type="button" className="icon-button" onClick={onToggleScreenSound}
        title={screenMuted ? "Ouvir esta tela" : "Silenciar esta tela"} aria-label={screenMuted ? "Ouvir esta tela" : "Silenciar esta tela"}>
        <Icon name={screenMuted ? "speakerOff" : "speaker"} size={18} /></button>}
      {showVideo && <button type="button" className="icon-button" onClick={onSettings}
        title="Configurações de reprodução" aria-label={`Configurações de reprodução de ${name}`}><Icon name="gear" size={18} /></button>}
      <button type="button" className={`icon-button${pinned ? " on" : ""}`} onClick={onPin}
        title={pinned ? "Desafixar" : "Fixar em destaque"} aria-label={pinned ? "Desafixar" : "Fixar em destaque"}>
        <Icon name="pin" size={18} /></button>
      {showVideo && <button type="button" className="icon-button" title="Tela cheia" aria-label="Tela cheia"
        onClick={() => void box.current?.requestFullscreen?.().catch(() => {})}><Icon name="expand" size={18} /></button>}
    </div>}
    {kind === "screen" && mine && !small && <div className="presenting">Você está apresentando</div>}
  </article>;
}

function Figure({ identity, profile, className }) {
  return <SofaFigure iconId={profile.iconId} figureColor={profile.figureColor} defaultColor={colorOf(identity)} className={className} />;
}

function Sofas({ participants, local }) {
  const pairs = [];
  for (let index = 0; index < participants.length; index += 2) pairs.push(participants.slice(index, index + 2));
  return <div className="sofas">
    {pairs.map(pair => <div className="sofa" key={pair[0].identity}>
      {pair.map(participant => <div className={`seat${participant.isSpeaking ? " speaking" : ""}`} key={participant.identity}>
        {participant === local && <i className="me-marker" aria-hidden="true" />}
        {participant.isSpeaking && <span className="seat-voice" aria-hidden="true"><i /><i /><i /></span>}
        {participant.isScreenShareEnabled && <span className="seat-live" title="Transmitindo"><Icon name="screen" size={12} /></span>}
        <Figure identity={participant.identity} profile={portraitOf(participant)} />
        <span className="seat-name profile-name" title={labelOf(participant)}
          style={nameColorStyle(portraitOf(participant).color)}>{labelOf(participant)}</span>
        <span className="visually-hidden">
          {participant === local && ", você"}{participant.isSpeaking && ", falando"}{participant.isScreenShareEnabled && ", transmitindo"}
        </span>
      </div>)}
    </div>)}
  </div>;
}

export function Call({ room, code, roomName, inviteUrl, leave, onReconnect, appearance }) {
  const [, update] = useState(0);
  const [quality, setQuality] = useStored("piik-grupo.qualidade", defaultQuality);
  const [playback, setPlayback] = useStored("piik-grupo.reproducao", defaultPlayback);
  const [views, setViews] = useState({});
  const [settingsFor, setSettingsFor] = useState(null);
  const [senderOpen, setSenderOpen] = useState(false);
  const [filterAudio, setFilterAudio] = useState(false);
  const [selectedApps, setSelectedApps] = useState([]);
  const appAudio = useRef(null);
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const [pinnedKey, setPinnedKey] = useState(null);
  const [mutedScreens, setMutedScreens] = useState(() => new Set());
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState("chat");
  const [unread, setUnread] = useState(0);
  const [working, setWorking] = useState(false);
  const [micPending, setMicPending] = useState(false);
  const [cameraPending, setCameraPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const share = useRef(null);
  const publishedQuality = useRef(null);
  const current = useRef(true);
  const messageId = useRef(0);
  const chatEnd = useRef(null);
  const chatVisible = useRef(false);
  chatVisible.current = panelOpen && tab === "chat";

  useEffect(() => {
    current.current = true;
    const refresh = () => update(count => count + 1);
    const disconnected = () => { void stopShare(); leave(); };
    function receive(payload, participant, _kind, topic) {
      if (topic !== chatTopic || !participant || payload.byteLength > 1600) return;
      const text = decode.decode(payload);
      if (text.length > 400 || !text.trim()) return;
      addMessage(participant, text);
      if (!chatVisible.current) setUnread(count => count + 1);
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

  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [messages, panelOpen, tab]);
  useEffect(() => { if (panelOpen && tab === "chat") setUnread(0); }, [panelOpen, tab]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  // Quality edits during a share apply to the live capture: constraints in place, encoding by republishing the same track.
  useEffect(() => {
    const capture = share.current;
    const previous = publishedQuality.current;
    if (!capture || !previous || previous === quality) return;
    const timer = setTimeout(async () => {
      if (share.current !== capture) return;
      publishedQuality.current = quality;
      const [video] = capture.getVideoTracks();
      const [sound] = capture.getAudioTracks();
      try {
        if (video && ["width", "height", "fps", "mbps", "preference", "codec"].some(key => previous[key] !== quality[key])) {
          await video.applyConstraints(captureConstraints(quality));
          video.contentHint = quality.preference === "fluid" ? "motion" : "detail";
          await local.unpublishTrack(video, false);
          if (share.current !== capture) return;
          await local.publishTrack(video, { source: Track.Source.ScreenShare, ...videoPublishOptions(quality) });
        }
        if (sound && previous.audioKbps !== quality.audioKbps && share.current === capture) {
          await local.unpublishTrack(sound, false);
          if (share.current !== capture) return;
          await local.publishTrack(sound, { source: Track.Source.ScreenShareAudio, ...audioPublishOptions(quality) });
        }
      } catch {
        setNotice("Não foi possível aplicar essa qualidade agora.");
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [quality]);

  useEffect(() => {
    for (const participant of room.remoteParticipants.values()) {
      for (const source of [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]) {
        const receiver = participant.getTrackPublication(source)?.track?.receiver;
        if (receiver && "jitterBufferTarget" in receiver) receiver.jitterBufferTarget = playback.buffer ? playback.bufferMs : null;
      }
    }
  });

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const local = room.localParticipant;
  const remote = Array.from(room.remoteParticipants.values());
  const participants = [local, ...remote];
  const screens = participants.flatMap(participant => {
    const pub = participant.getTrackPublication(Track.Source.ScreenShare);
    return pub ? [{ key: `s:${pub.trackSid}`, kind: "screen", participant, pub,
      sound: participant.getTrackPublication(Track.Source.ScreenShareAudio)?.track }] : [];
  });
  const cameras = participants.flatMap(participant => {
    const pub = participant.getTrackPublication(Track.Source.Camera);
    return pub && !pub.isMuted ? [{ key: `c:${participant.identity}`, kind: "person", participant, pub }] : [];
  });
  const tiles = [...screens, ...cameras];
  const pinned = tiles.find(tile => tile.key === pinnedKey);
  const others = pinned ? tiles.filter(tile => tile !== pinned) : tiles;
  const microphone = local.isMicrophoneEnabled;
  const camera = local.isCameraEnabled;
  const sharing = local.isScreenShareEnabled;
  const online = room.state === ConnectionState.Connected;
  const canShare = Boolean(navigator.mediaDevices?.getDisplayMedia);
  const canChooseApps = canShare && canFilterAppAudio();
  const excludeDiscord = window.sofaOnAppAudioExcludesDiscord === true;
  // Like Discord: an enlarged screen is the one you hear; in the grid you hear every screen you did not mute.
  const audibleScreens = screens.filter(screen => screen.sound && screen.participant !== local && !mutedScreens.has(screen.key)
    && (!pinned || pinned.kind !== "screen" || pinned.key === screen.key));
  const title = pinned ? (pinned.kind === "screen" ? `Tela de ${labelOf(pinned.participant)}` : labelOf(pinned.participant))
    : roomName || (screens.length ? "Transmissões" : "Sala de chamada");
  const subtitle = pinned ? "Em destaque só para você."
    : tiles.length ? "Clique numa tela para ampliar só para você." : "Qualquer pessoa na sala pode compartilhar a tela.";

  function addMessage(participant, text) {
    const entry = { id: ++messageId.current, author: labelOf(participant), identity: participant.identity,
      profile: portraitOf(participant), mine: participant === room.localParticipant, text, time: new Date() };
    setMessages(previous => [...previous.slice(-99), entry]);
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending || !online) return;
    setSending(true);
    try {
      await local.publishData(encode.encode(text), { reliable: true, topic: chatTopic });
      addMessage(local, text);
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
    appAudio.current?.stop();
    appAudio.current = null;
    const tracks = capture.getTracks();
    tracks.forEach(track => track.stop());
    await Promise.allSettled(tracks.map(track => room.localParticipant.unpublishTrack(track)));
  }

  async function toggleShare() {
    if (working || !online) return;
    setWorking(true);
    try {
      if (share.current) return await stopShare();
      const chosen = qualityRef.current;
      const filtered = excludeDiscord || (canChooseApps && filterAudio);
      const capture = await captureScreen(chosen, filtered);
      if (!current.current) {
        capture.getTracks().forEach(track => track.stop());
        return;
      }
      share.current = capture;
      publishedQuality.current = chosen;
      const [video] = capture.getVideoTracks();
      video.contentHint = chosen.preference === "fluid" ? "motion" : "detail";
      video.addEventListener("ended", () => { if (share.current === capture) void stopShare(); }, { once: true });
      if (filtered) {
        for (const track of capture.getAudioTracks()) {
          track.stop();
          capture.removeTrack(track);
        }
        try {
          appAudio.current = captureAppAudio(filterAudio ? selectedApps : null, setNotice);
          capture.addTrack(appAudio.current.track);
        } catch {
          setNotice("O som dos aplicativos não pôde ser iniciado. A tela segue sem som.");
        }
      }
      const [sound] = capture.getAudioTracks();
      await local.publishTrack(video, { source: Track.Source.ScreenShare, ...videoPublishOptions(chosen) });
      if (share.current !== capture) return await local.unpublishTrack(video);
      if (sound) {
        await local.publishTrack(sound, { source: Track.Source.ScreenShareAudio, ...audioPublishOptions(chosen) });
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
    const link = inviteUrl ?? new URL(`/?sala=${code}`, location.origin).href;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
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
    view: viewOf(tile.key), onSettings: () => setSettingsFor(tile.key),
    overlay: playback.overlay ? <ChatOverlay messages={messages} playback={playback} /> : null,
  });
  function viewOf(key) { return views[key] ?? { fit: key.startsWith("c:") ? "cover" : "contain", rotate: 0 }; }
  const settingsTile = tiles.find(tile => tile.key === settingsFor);
  const columns = columnsFor(tiles.length);

  return <div className={`room${panelOpen ? "" : " panel-closed"}`}>
    <header className="room-top">
      <div className="room-identity">
        <Brand />
        <button type="button" className="code-box" data-copied={copied || undefined} onClick={() => void copyInvite()}
          aria-label={`Copiar convite da sala ${code}`} title="Copiar link de convite">
          <span className="code-label">Sala</span>
          <span className="lcd">{code}</span>
          <Icon name={copied ? "check" : "copy"} size={16} />
        </button>
        {copied && <span className="visually-hidden" role="status">Convite copiado.</span>}
      </div>
      <div className="room-top-end">
        <span className={`server-pill${online ? "" : " warn"}`} role="status">
          <i aria-hidden="true" /><span>{online ? "Conectado" : "Reconectando…"}</span>
        </span>
        {!panelOpen && <button type="button" className="conversation-toggle" aria-label="Mostrar conversa"
          title="Mostrar conversa" onClick={() => setPanelOpen(true)}>
          <Icon name="chat" size={18} />{unread > 0 && <span className="badge">{unread > 9 ? "9+" : unread}</span>}
        </button>}
        <ThemeButton appearance={appearance} />
      </div>
    </header>

    <main className="room-main">
      <div className="room-title">
        <div><h1 className="profile-name" style={pinned ? nameColorStyle(portraitOf(pinned.participant).color) : undefined}>{title}</h1>
          <p className="muted">{subtitle}</p></div>
        {screens.length > 0 && <span className="live-count" key={screens.length}>
          <i aria-hidden="true" />{screens.length === 1 ? "1 tela ao vivo" : `${screens.length} telas ao vivo`}
        </span>}
      </div>
      <section className={`stage${pinned ? " has-pin" : ""}${tiles.length ? "" : " is-empty"}`} aria-label="Telas">
        {!tiles.length ? <div className="stage-empty">
          <span className="empty-icon"><Icon name="screen" size={31} /></span>
          <strong>Nenhuma tela ao vivo</strong>
          <span className="muted">{canShare ? "Use Transmitir minha tela para começar." : "As telas aparecem aqui quando alguém começa a transmitir."}</span>
        </div> : pinned ? <>
          <div className="pinned"><Tile {...tileProps(pinned)} /></div>
          {others.length > 0 && <div className="strip">{others.map(tile => <Tile key={tile.key} {...tileProps(tile)} small />)}</div>}
        </> : <div className={`grid${tiles.length === 1 ? " single" : ""}`} style={{ "--cols": columns }}>
          {tiles.map(tile => <Tile key={tile.key} {...tileProps(tile)} />)}
        </div>}
        {!room.canPlaybackAudio && <button type="button" className="audio-gate" onClick={() => void room.startAudio()}>
          <Icon name="speaker" size={18} /> Clique para ativar o som</button>}
      </section>
      <div className="actions" role="group" aria-label="Controles da chamada">
        {canShare && <button type="button" className={sharing ? "stop" : "primary"} aria-busy={working} disabled={working || !online} onClick={() => void toggleShare()}>
          <Icon name={sharing ? "screenStop" : "cast"} size={18} />
          {working ? "Aguarde…" : sharing ? "Parar minha transmissão" : "Transmitir minha tela"}
        </button>}
        <button type="button" className={`plain${microphone ? " on" : ""}`} aria-pressed={microphone} disabled={micPending || !online}
          onClick={() => void toggleMicrophone()}><Icon name={microphone ? "mic" : "micOff"} size={18} />Microfone</button>
        <button type="button" className={`plain${camera ? " on" : ""}`} aria-pressed={camera} disabled={cameraPending || !online}
          onClick={() => void toggleCamera()}><Icon name={camera ? "camera" : "cameraOff"} size={18} />Câmera</button>
        {pinned && <button type="button" className="plain" onClick={() => setPinnedKey(null)}><Icon name="grid" size={18} />Voltar à grade</button>}
        <button type="button" className={`plain${senderOpen ? " on" : ""}`} aria-expanded={senderOpen}
          onClick={() => setSenderOpen(value => !value)}><Icon name="sliders" size={18} />Qualidade e áudio</button>
        <button type="button" className="leave" onClick={leave}><Icon name="leave" size={18} />Sair da sala</button>
      </div>
      {senderOpen && <SenderSettings quality={quality} setQuality={setQuality} sharing={sharing}
        appAudio={canChooseApps && <AppAudioSettings enabled={filterAudio} setEnabled={setFilterAudio}
          selected={selectedApps} sharing={sharing} disabled={working} excludeDiscord={excludeDiscord} select={apps => {
            setSelectedApps(apps);
            appAudio.current?.update(apps);
          }} />} />}
    </main>

    {panelOpen && <aside className="room-panel" aria-label="Conversa da sala">
      <header className="panel-head">
        <span><Icon name="chat" size={18} /> Conversa da sala</span>
        <button type="button" className="icon-button" aria-label="Ocultar conversa" onClick={() => setPanelOpen(false)}><Icon name="close" size={18} /></button>
      </header>
      <div className="segmented" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "chat"} onClick={() => setTab("chat")}>
          <Icon name="chat" size={16} />Bate-papo{unread && tab !== "chat" ? <span className="badge">{unread > 9 ? "9+" : unread}</span> : null}</button>
        <button type="button" role="tab" aria-selected={tab === "voice"} onClick={() => setTab("voice")}>
          <Icon name="mic" size={16} />Voz</button>
      </div>
      {tab === "chat" ? <>
        <div className="messages" role="log" aria-label="Mensagens da sala">
          {messages.length === 0 && <div className="chat-empty"><Icon name="chat" size={22} /><span>Sinta-se em casa. Diga olá.</span></div>}
          {messages.map(message => <div key={message.id} className="message">
            <Figure className="message-avatar" identity={message.identity} profile={message.profile} />
            <div><strong className="profile-name" style={nameColorStyle(message.profile.color)}>
              {message.mine ? `${message.author} (você)` : message.author}</strong>
              <time>{message.time.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time>
              <p>{message.text}</p></div>
          </div>)}
          <div ref={chatEnd} />
        </div>
        <form className="composer" onSubmit={event => void sendMessage(event)}>
          <input aria-label="Mensagem" placeholder="Diga alguma coisa…" maxLength={400} value={draft}
            onChange={event => setDraft(event.target.value)} />
          <button type="submit" className="send" aria-label="Enviar" disabled={!draft.trim() || sending || !online}><Icon name="send" size={17} /></button>
        </form>
      </> : <div className="voice">
        <ul className="voice-list">
          {participants.map(participant => <li key={participant.identity} className={participant.isSpeaking ? "speaking" : undefined}>
            <Figure identity={participant.identity} profile={portraitOf(participant)} />
            <span className="voice-name profile-name" style={nameColorStyle(portraitOf(participant).color)}>
              {labelOf(participant)}{participant === local ? ", você" : ""}
              {participant.isScreenShareEnabled && <small>Transmitindo a tela</small>}</span>
            <Icon name={participant.isMicrophoneEnabled ? "mic" : "micOff"} size={17} />
          </li>)}
        </ul>
        <div className="voice-actions">
          <button type="button" className={`round${microphone ? " on" : ""}`} aria-label={microphone ? "Desligar microfone" : "Ligar microfone"}
            title={microphone ? "Desligar microfone" : "Ligar microfone"} disabled={micPending || !online} onClick={() => void toggleMicrophone()}>
            <Icon name={microphone ? "mic" : "micOff"} size={19} /></button>
          <span className="muted">{microphone ? "Seu microfone está ligado." : "Seu microfone está desligado."}</span>
        </div>
      </div>}
      <section className="participants">
        <div className="participants-head">
          <h2>No sofá</h2>
          <span className="people-count" aria-label={`${participants.length} participantes`}>
            <Icon name="people" size={15} />{participants.length}
          </span>
        </div>
        <Sofas participants={participants} local={local} />
      </section>
    </aside>}

    {settingsTile && <PlaybackSettings name={settingsTile.kind === "screen" ? `Tela de ${labelOf(settingsTile.participant)}` : `Câmera de ${labelOf(settingsTile.participant)}`}
      view={viewOf(settingsTile.key)} setView={patch => setViews(previous => ({ ...previous, [settingsTile.key]: { ...viewOf(settingsTile.key), ...patch } }))}
      playback={playback} setPlayback={setPlayback} onReconnect={onReconnect} close={() => setSettingsFor(null)} />}
    {notice && <div className="toast" role="status">{notice}</div>}
    <div hidden>
      {remote.map(participant => {
        const mic = participant.getTrackPublication(Track.Source.Microphone)?.track;
        return mic && <Media key={participant.identity} track={mic} />;
      })}
      {audibleScreens.map(screen => <Media key={screen.key} track={screen.sound} />)}
    </div>
  </div>;
}
