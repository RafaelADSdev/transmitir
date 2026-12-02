import React, { useEffect, useState } from "react";
import { iconSize, iconUrl, isNameColor, nameColors } from "../profile.mjs";

export function portraitOf(participant) {
  return { color: participant.attributes?.["sofa.color"], iconId: participant.attributes?.["sofa.icon"] };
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

export function useAccount() {
  const [account, setAccount] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/account", { signal: controller.signal }).then(response => response.ok ? response.json() : null)
      .then(result => { if (result) setAccount(result); }).catch(() => {});
    return () => controller.abort();
  }, []);
  return [account, profile => setAccount({ googleEnabled: true, profile })];
}

async function accountRequest(path, method, body, binary = false) {
  const response = await fetch(`/api/account${path}`, {
    method,
    ...(body !== undefined && {
      headers: { "Content-Type": binary ? "application/octet-stream" : "application/json" },
      body: binary ? body : JSON.stringify(body),
    }),
  });
  if (response.status === 204) return { profile: null };
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Não foi possível atualizar seu perfil.");
  return result;
}

async function iconPixels(file) {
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

export function AccountPanel({ account, setProfile, name, roomCode, guest, setGuest, roomPending }) {
  const [working, setWorking] = useState(false);
  const [linkCode, setLinkCode] = useState("");
  const [followingCode, setFollowingCode] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(() => new URLSearchParams(location.search).get("login") === "erro"
    ? "Não foi possível entrar com Google. Você pode tentar novamente ou entrar como visitante."
    : "");
  const desktop = Boolean(window.chrome?.webview);
  const profile = account?.profile;
  const disabled = working || roomPending;
  const hasRoomCode = /^[1-9]\d{3}$/.test(roomCode);
  const returnTo = hasRoomCode ? `/?sala=${roomCode}` : "/";

  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("login")) return;
    url.searchParams.delete("login");
    history.replaceState(history.state, "", url);
  }, []);

  async function run(action, success) {
    if (disabled) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await action();
      if (Object.hasOwn(result, "profile")) setProfile(result.profile);
      if (result.code) setLinkCode(result.code);
      setNotice(success);
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "Não foi possível atualizar seu perfil.");
    } finally {
      setWorking(false);
    }
  }

  if (!account?.googleEnabled && !error) return null;
  const savedName = name.trim() || profile?.displayName || "Seu nome";
  const feedback = error ? <p className="error" role="alert">{error}</p> : notice && <p className="muted" role="status">{notice}</p>;
  return <section className="account-panel" aria-label="Perfil opcional">
    {account?.googleEnabled && (profile ? <>
      <div className="account-identity">
        <Portrait iconId={profile.iconId} className="account-avatar">
          <span className="account-avatar account-initial" aria-hidden="true">{savedName[0].toUpperCase()}</span>
        </Portrait>
        <div><strong className="profile-name" style={nameColorStyle(profile.color)}>{savedName}</strong>
          <p className="muted">Conta conectada</p></div>
      </div>
      <label className="account-check">
        <input type="checkbox" checked={!guest} disabled={disabled} onChange={event => setGuest(!event.target.checked)} />
        Usar meu perfil na sala
      </label>
      <details className="account-details">
        <summary>Personalizar perfil</summary>
        <div className="account-fields">
          <fieldset className="profile-colors" disabled={disabled}>
            <legend>Cor do nome</legend>
            {[["", "Padrão"], ...Object.entries(nameColors).map(([key, value]) => [key, value.label])].map(([key, label]) =>
              <button type="button" key={key} className="profile-name" style={nameColorStyle(key)} aria-pressed={profile.color === key}
                onClick={() => void run(() => accountRequest("/color", "PUT", { color: key }), "Cor salva.")}>{label}</button>
            )}
          </fieldset>
          <label>Ícone do perfil
            <input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={event => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (file) void run(async () => accountRequest("/icon", "PUT", await iconPixels(file), true), "Ícone salvo.");
            }} />
          </label>
          {profile.iconId && <button type="button" disabled={disabled}
            onClick={() => void run(() => accountRequest("/icon", "DELETE"), "Ícone removido.")}>Remover ícone</button>}
        </div>
      </details>
      <details className="account-details">
        <summary>Conta e dispositivos</summary>
        <div className="account-fields">
          {!desktop && <>
            <button type="button" disabled={disabled}
              onClick={() => void run(() => accountRequest("/link", "POST"), "Código válido por 5 minutos e para um único uso.")}>
              Gerar código para o app
            </button>
            {linkCode && <label>Código de conexão <input readOnly value={linkCode} onFocus={event => event.target.select()} /></label>}
          </>}
          <button type="button" disabled={disabled} onClick={() => void run(async () => {
            const result = await accountRequest("/session", "DELETE");
            setLinkCode("");
            setConfirmDelete(false);
            return result;
          }, "Você saiu da conta.")}>Sair da conta</button>
          {confirmDelete ? <>
            <p className="muted">Isso apaga sua cor, seu ícone e encerra as sessões do Sofá On.</p>
            <div className="account-actions">
              <button type="button" disabled={disabled} onClick={() => setConfirmDelete(false)}>Cancelar</button>
              <button type="button" className="account-danger" disabled={disabled} onClick={() => void run(async () => {
                const result = await accountRequest("", "DELETE");
                setLinkCode("");
                setConfirmDelete(false);
                return result;
              }, "Perfil excluído.")}>Confirmar exclusão</button>
            </div>
          </> : <button type="button" className="account-danger" disabled={disabled}
            onClick={() => setConfirmDelete(true)}>Excluir perfil</button>}
        </div>
      </details>
    </> : desktop ? <>
      <details className="account-details">
        <summary>Conectar meu perfil Google</summary>
        <form className="account-fields" onSubmit={event => {
          event.preventDefault();
          if (followingCode.length !== 24) return;
          void run(async () => {
            const result = await accountRequest("/link/claim", "POST", { code: followingCode });
            setFollowingCode("");
            setGuest(false);
            return result;
          }, "Perfil conectado.");
        }}>
          <p className="muted">Abra o Sofá On no navegador, entre com Google e gere um código em Conta e dispositivos.</p>
          <button type="button" disabled={disabled} onClick={() => void run(async () => {
            await navigator.clipboard.writeText(new URL(returnTo, location.origin).href);
            return {};
          }, "Link copiado. Abra-o no navegador.")}>Copiar link para o navegador</button>
          <label>Código de conexão
            <input autoComplete="off" spellCheck={false} maxLength={24} value={followingCode} disabled={disabled}
              onChange={event => setFollowingCode(event.target.value.trim())} />
          </label>
          <button type="submit" disabled={disabled || followingCode.length !== 24}>Conectar perfil</button>
        </form>
      </details>
    </> : <>
      <p className="muted">Entre com Google para salvar a cor do seu nome e usar seu próprio ícone.</p>
      <a className="google-sign-in" href={roomPending ? undefined : `/auth/google${hasRoomCode ? `?sala=${roomCode}` : ""}`}
        onClick={() => {
          try { sessionStorage.setItem("sofa-on.nome-rascunho", name); } catch { /* Storage is optional. */ }
        }}>
        <img src="/google-g.png" alt="" width="18" height="18" /> Entrar com Google
      </a>
    </>)}
    {feedback}
  </section>;
}
