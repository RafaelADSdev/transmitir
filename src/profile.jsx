import React, { useEffect, useId, useRef, useState } from "react";
import { iconSize, iconUrl, isNameColor, nameColors } from "../profile.mjs";
import { isRoomCode } from "../room-rules.mjs";

export function portraitOf(participant) {
  return {
    color: participant.attributes?.["sofa.color"],
    figureColor: participant.attributes?.["sofa.figure"],
    iconId: participant.attributes?.["sofa.icon"],
  };
}

export function nameColorStyle(color) {
  if (!isNameColor(color)) return undefined;
  return { "--profile-light": nameColors[color].light, "--profile-dark": nameColors[color].dark };
}

function PortraitImage({ src, className, fallback }) {
  const [failed, setFailed] = useState(false);
  return failed ? fallback : <img className={`${className} profile-portrait`} src={src} alt=""
    width={iconSize} height={iconSize} decoding="async" onError={() => setFailed(true)} />;
}

export function Portrait({ iconId, className, children }) {
  const src = iconUrl(iconId);
  return src ? <PortraitImage key={src} src={src} className={className} fallback={children} /> : children;
}

export function SofaFigure({ iconId, figureColor, defaultColor = "var(--accent)", className = "figure" }) {
  const color = isNameColor(figureColor) ? nameColors[figureColor].figure : defaultColor;
  const photo = iconUrl(iconId);
  const faceClip = useId();
  const [loaded, setLoaded] = useState(null);
  const showFallback = !photo || loaded !== photo;
  return <svg className={className} viewBox="0 0 40 44" aria-hidden="true">
    <path d="M5 44v-7a15 15 0 0 1 30 0v7z" fill={color} />
    <circle cx="20" cy="12" r="11" fill={color} />
    {showFallback && <>
      <circle cx="16.4" cy="11.5" r="1.5" fill="#15161b" />
      <circle cx="23.6" cy="11.5" r="1.5" fill="#15161b" />
    </>}
    {photo && <>
      <defs><clipPath id={faceClip}><circle cx="20" cy="12" r="11" /></clipPath></defs>
      <image key={photo} href={photo} x="9" y="1" width="22" height="22" preserveAspectRatio="xMidYMid slice"
        clipPath={`url(#${faceClip})`} onLoad={() => setLoaded(photo)} onError={() => setLoaded(null)} />
    </>}
  </svg>;
}

export function useAccount() {
  const [account, setAccount] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/account", { signal: controller.signal }).then(response => response.ok ? response.json() : null)
      .then(result => { if (result) setAccount(result); }).catch(() => {});
    return () => controller.abort();
  }, []);
  return [account, profile => setAccount(previous => ({ ...previous, profile }))];
}

export async function accountRequest(path, method = "GET", body, binary = false) {
  const response = await fetch(`/api/account${path}`, {
    method,
    ...(body !== undefined && {
      headers: { "Content-Type": binary ? "application/octet-stream" : "application/json" },
      body: binary ? body : JSON.stringify(body),
    }),
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Não foi possível atualizar seu perfil.");
  return result;
}

export async function iconPixels(file) {
  if (file.size > 5 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Escolha um PNG, JPG ou WebP de até 5 MB.");
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = iconSize;
    const painter = canvas.getContext("2d", { willReadFrequently: true });
    const crop = Math.min(image.width, image.height);
    painter.drawImage(image, (image.width - crop) / 2, (image.height - crop) / 2, crop, crop, 0, 0, iconSize, iconSize);
    return painter.getImageData(0, 0, iconSize, iconSize).data.buffer;
  } finally {
    image.close();
  }
}

export function useAccountAction() {
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  async function run(action, success) {
    if (working) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível concluir agora.");
    } finally {
      setWorking(false);
    }
  }
  const feedback = error ? <p className="error" role="alert">{error}</p>
    : notice && <p className="muted" role="status">{notice}</p>;
  return { working, run, feedback };
}

export function ProfileIdentity({ profile, name, preview = false }) {
  const display = name.trim() || profile.displayName || "Seu nome";
  return <div className="account-identity">
    {preview ? <SofaFigure iconId={profile.iconId} figureColor={profile.figureColor} className="profile-figure" />
      : <Portrait iconId={profile.iconId} className="account-avatar">
      <span className="account-avatar account-initial" aria-hidden="true">{Array.from(display)[0].toUpperCase()}</span>
    </Portrait>}
    <div><strong className="profile-name" style={nameColorStyle(profile.color)}>{display}</strong>
      <p className="muted">{preview ? "Prévia no sofá" : "Conta conectada"}</p></div>
  </div>;
}

export function ProfileColors({ color, figure = false, disabled, onChange }) {
  return <fieldset className="profile-colors" disabled={disabled}>
    <legend>{figure ? "Cor do bonequinho" : "Cor do nome"}</legend>
    {[["", { label: "Padrão" }], ...Object.entries(nameColors)].map(([key, tone]) =>
      <button type="button" key={key} className={figure ? undefined : "profile-name"}
        style={figure ? { "--figure-swatch": tone.figure } : nameColorStyle(key)}
        aria-pressed={(color ?? "") === key} onClick={() => onChange(key)}>
        {figure && <span className="figure-swatch" aria-hidden="true" />}{tone.label}
      </button>
    )}
  </fieldset>;
}

function GoogleButtonContents({ opensBrowser = false }) {
  return <>
    <img src="/google-g.png" alt="" width="18" height="18" />
    <span>Entrar com Google</span>
    {opensBrowser && <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 4h5v5M16 4l-6 6m5 1.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3.5" />
    </svg>}
  </>;
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function windowsGoogleTicket(signal) {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));
  if (signal.aborted) return null;
  const ticket = await new Promise(resolve => {
    window.addEventListener("sofa-on-google-result", event => {
      if (event.detail?.challenge === challenge) resolve(event.detail.ticket);
    }, { signal });
    signal.addEventListener("abort", () => {
      resolve(null);
      window.ipc.postMessage("cancel-google");
    }, { once: true });
    window.ipc.postMessage(`sign-in-google:${challenge}`);
  });
  if (signal.aborted) return null;
  if (!ticket) throw new Error("Não foi possível concluir o login no navegador. Tente novamente.");
  return { ticket, verifier };
}

export function AccountPanel({ account, setProfile, name, roomCode, guest, setGuest, roomPending, openProfile, profileButton }) {
  const { working, run, feedback } = useAccountAction();
  const windowsWait = useRef(null);
  const googleButton = useRef(null);
  const [windowsWaiting, setWindowsWaiting] = useState(false);
  const [followingCode, setFollowingCode] = useState("");
  const [loginFailed] = useState(() => new URLSearchParams(location.search).get("login") === "erro");
  const desktop = Boolean(window.chrome?.webview);
  const windowsGoogle = desktop && window.sofaOnWindowsGoogle === true &&
    typeof window.ipc?.postMessage === "function" && account?.windowsGoogleEnabled;
  const profile = account?.profile;
  const disabled = working || roomPending;
  const hasRoomCode = isRoomCode(roomCode);
  const returnTo = hasRoomCode ? `/?sala=${roomCode}` : "/";

  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("login")) return;
    url.searchParams.delete("login");
    history.replaceState(history.state, "", url);
  }, []);
  useEffect(() => () => windowsWait.current?.abort(), []);
  useEffect(() => {
    if (roomPending) windowsWait.current?.abort();
  }, [roomPending]);

  function connect(profile) {
    setGuest(false);
    setProfile(profile);
    requestAnimationFrame(() => profileButton.current?.focus());
  }

  function signInWindows() {
    if (disabled || windowsWait.current) return;
    void run(async () => {
      const waiting = new AbortController();
      windowsWait.current = waiting;
      setWindowsWaiting(true);
      let credentials;
      try { credentials = await windowsGoogleTicket(waiting.signal); }
      finally {
        waiting.abort();
        windowsWait.current = null;
        setWindowsWaiting(false);
      }
      if (!credentials) return;
      const result = await accountRequest("/windows/google", "POST", credentials);
      connect(result.profile);
    });
  }

  if (!account || (!account.googleEnabled && !loginFailed)) return null;
  return <section className="account-panel" aria-label="Perfil opcional">
    {account?.googleEnabled && (profile ? <>
      <div className="account-summary">
        <ProfileIdentity profile={profile} name={name} />
        <button type="button" ref={profileButton} disabled={disabled} onClick={openProfile}>Meu perfil <span aria-hidden="true">›</span></button>
      </div>
      <label className="account-check">
        <input type="checkbox" checked={!guest} disabled={disabled} onChange={event => setGuest(!event.target.checked)} />
        Usar meu perfil na sala
      </label>
    </> : desktop ? <>
      {windowsGoogle && <>
        <p className="muted">Tenha seu perfil e sua sala permanente neste PC.</p>
        <button type="button" className="google-sign-in" ref={googleButton} disabled={disabled}
          aria-busy={working} onClick={signInWindows}>
          <GoogleButtonContents opensBrowser />
        </button>
        {windowsWaiting && <div className="google-progress">
          <p className="muted" role="status">Escolha sua conta no navegador e volte para cá.</p>
          <button type="button" onClick={() => {
            windowsWait.current?.abort();
            requestAnimationFrame(() => googleButton.current?.focus());
          }}>Cancelar</button>
        </div>}
      </>}
      <details className="account-details">
        <summary>{windowsGoogle ? "Conectar com código" : "Conectar meu perfil Google"}</summary>
        <form className="account-fields" onSubmit={event => {
          event.preventDefault();
          if (disabled || followingCode.length !== 24) return;
          void run(async () => {
            const result = await accountRequest("/link/claim", "POST", { code: followingCode });
            setFollowingCode("");
            connect(result.profile);
          }, "Perfil conectado.");
        }}>
          <p className="muted">No navegador, entre com Google e abra Meu perfil → Conta → Vincular app do Windows para gerar o código.</p>
          <button type="button" disabled={disabled} onClick={() => void run(async () => {
            await navigator.clipboard.writeText(new URL(returnTo, location.origin).href);
          }, "Link copiado. Abra-o no navegador.")}>Copiar link para o navegador</button>
          <label>Código de conexão
            <input autoComplete="off" spellCheck={false} maxLength={24} value={followingCode} disabled={disabled}
              onChange={event => setFollowingCode(event.target.value.trim())} />
          </label>
          <button type="submit" disabled={disabled || followingCode.length !== 24}>Conectar perfil</button>
        </form>
      </details>
    </> : <>
      <p className="muted">Use seu perfil e sua sala permanente em qualquer aparelho.</p>
      <a className="google-sign-in" aria-disabled={roomPending || undefined}
        href={roomPending ? undefined : `/auth/google${hasRoomCode ? `?sala=${roomCode}` : ""}`}
        onClick={() => {
          try { sessionStorage.setItem("sofa-on.nome-rascunho", name); } catch { /* Storage is optional. */ }
        }}>
        <GoogleButtonContents />
      </a>
    </>)}
    {!profile && (feedback || (loginFailed && <p className="error" role="alert">
      Não foi possível entrar com Google. Você pode tentar novamente ou entrar como visitante.
    </p>))}
  </section>;
}
