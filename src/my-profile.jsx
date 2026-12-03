import React, { useEffect, useRef, useState } from "react";
import { roomNameLimit, roomPasswordMax, roomPasswordMin } from "../room-rules.mjs";
import { accountRequest, iconPixels, ProfileColors, ProfileIdentity, useAccountAction } from "./profile.jsx";

function PermanentRoomCard({ displayName, enterRoom }) {
  const defaultName = `Sala de ${displayName}`.slice(0, roomNameLimit);
  const [room, setRoom] = useState(undefined);
  const [name, setName] = useState(defaultName);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { working, run, feedback } = useAccountAction();

  useEffect(() => {
    let active = true;
    accountRequest("/room").then(result => {
      if (!active) return;
      setRoom(result.room);
      if (result.room) setName(result.room.name);
    }).catch(error => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [loading]);

  function save(event) {
    event.preventDefault();
    void run(async () => {
      const result = await accountRequest("/room", "PUT", { name, ...(password && { password }) });
      setRoom(result.room);
      setName(result.room.name);
      setPassword("");
    }, room ? "Sala atualizada." : "Sala permanente criada.");
  }

  return <section className="profile-card profile-room" aria-labelledby="permanent-room-title">
    <header>
      <h2 id="permanent-room-title">Minha sala permanente</h2>
      <p className="muted">O mesmo código em todas as chamadas. Convidados entram com a senha, mesmo sem conta.</p>
    </header>
    {loadError ? <div className="account-fields">
      <p className="error" role="alert">{loadError}</p>
      <button type="button" onClick={() => { setLoadError(""); setLoading(attempt => attempt + 1); }}>Tentar novamente</button>
    </div> : room === undefined ? <p className="muted" role="status">Carregando sua sala…</p> : <>
      {room && <div className="permanent-invite">
        <div><span className="muted">Código fixo</span><strong>{room.code}</strong></div>
        <div className="account-actions">
          <button type="button" disabled={working} onClick={() => void run(
            () => navigator.clipboard.writeText(room.inviteUrl), "Convite copiado. Envie a senha separadamente.",
          )}>Copiar convite</button>
          <button type="button" disabled={working} onClick={() => enterRoom(room.code)}>Entrar na minha sala</button>
        </div>
      </div>}
      <form className="account-fields" aria-label="Configuração da sala permanente" onSubmit={save}>
        <label>Nome da sala
          <input value={name} required maxLength={roomNameLimit} disabled={working} onChange={event => setName(event.target.value)} />
        </label>
        <label>{room ? "Nova senha (opcional)" : "Senha da sala"}
          <input type="password" autoComplete="new-password" value={password} required={!room} minLength={roomPasswordMin}
            maxLength={roomPasswordMax} disabled={working} onChange={event => setPassword(event.target.value)}
            placeholder={room ? "Em branco para manter a senha atual" : `No mínimo ${roomPasswordMin} caracteres`} />
        </label>
        <button type="submit" className="primary" disabled={working}>{room ? "Salvar sala" : "Criar sala permanente"}</button>
      </form>
      {room && (confirmDelete ? <div className="account-fields">
        <p className="muted">O código e o link desta sala deixarão de funcionar.</p>
        <div className="account-actions">
          <button type="button" disabled={working} onClick={() => setConfirmDelete(false)}>Cancelar</button>
          <button type="button" className="account-danger" disabled={working} onClick={() => void run(async () => {
            await accountRequest("/room", "DELETE");
            setRoom(null);
            setName(defaultName);
            setPassword("");
            setConfirmDelete(false);
          }, "Sala removida.")}>Confirmar exclusão da sala</button>
        </div>
      </div> : <button type="button" className="account-danger" disabled={working} onClick={() => setConfirmDelete(true)}>Excluir sala</button>)}
    </>}
    {feedback}
  </section>;
}

export function MyProfile({ profile, setProfile, name, goBack, enterRoom }) {
  const heading = useRef(null);
  const { working, run, feedback } = useAccountAction();
  const accountActions = useAccountAction();
  const busy = working || accountActions.working;
  const [linkCode, setLinkCode] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const displayName = name.trim() || profile.displayName || "Sofá On";
  const desktop = Boolean(window.chrome?.webview);

  useEffect(() => { heading.current?.focus(); }, []);

  function endSession(path) {
    return async () => {
      await accountRequest(path, "DELETE");
      setProfile(null);
      goBack();
    };
  }

  return <main className="profile-page" aria-labelledby="profile-title">
    <button type="button" className="profile-back" disabled={busy} onClick={goBack}>
      <span aria-hidden="true">←</span> Voltar para a entrada
    </button>
    <header className="profile-page-heading">
      <h1 id="profile-title" tabIndex={-1} ref={heading}>Meu perfil</h1>
      <p className="muted">Personalize seu lugar no sofá e cuide da sua sala.</p>
    </header>
    <div className="profile-layout">
      <section className="profile-card profile-appearance" aria-labelledby="profile-appearance">
        <h2 id="profile-appearance">Como você aparece</h2>
        <ProfileIdentity profile={profile} name={name} preview />
        <ProfileColors color={profile.color} disabled={busy} onChange={color => void run(async () => {
          setProfile((await accountRequest("/color", "PUT", { color })).profile);
        }, "Cor do nome salva.")} />
        <ProfileColors figure color={profile.figureColor} disabled={busy} onChange={color => void run(async () => {
          setProfile((await accountRequest("/figure-color", "PUT", { color })).profile);
        }, "Cor do bonequinho salva.")} />
        <label>Foto do rosto
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            input.value = "";
            if (file) void run(async () => {
              setProfile((await accountRequest("/icon", "PUT", await iconPixels(file), true)).profile);
            }, "Foto salva.");
          }} />
        </label>
        {profile.iconId && <button type="button" disabled={busy} onClick={() => void run(async () => {
          setProfile((await accountRequest("/icon", "DELETE")).profile);
        }, "Foto removida.")}>Remover foto</button>}
        {feedback}
      </section>
      <PermanentRoomCard displayName={displayName} enterRoom={enterRoom} />
      <section className="profile-card profile-account" aria-labelledby="profile-account">
        <h2 id="profile-account">Conta</h2>
        <div className="account-actions">
          <button type="button" disabled={busy} onClick={() => void accountActions.run(endSession("/session"), "")}>Sair da conta</button>
          {!confirmDelete && <button type="button" className="account-danger" disabled={busy}
            onClick={() => setConfirmDelete(true)}>Excluir perfil</button>}
        </div>
        {confirmDelete && <>
          <p className="muted">Isso apaga seu perfil e sua sala permanente, e encerra as sessões do Sofá On.</p>
          <div className="account-actions">
            <button type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancelar</button>
            <button type="button" className="account-danger" disabled={busy} onClick={() => void accountActions.run(endSession(""), "")}>
              Confirmar exclusão do perfil
            </button>
          </div>
        </>}
        {!desktop && <details className="account-details">
          <summary>Vincular app do Windows</summary>
          <div className="account-fields">
            <button type="button" disabled={busy} onClick={() => void accountActions.run(async () => {
              setLinkCode((await accountRequest("/link", "POST")).code);
            }, "Código válido por 5 minutos e para um único uso.")}>Gerar código de conexão</button>
            {linkCode && <label>Código de conexão <input readOnly value={linkCode} onFocus={event => event.target.select()} /></label>}
          </div>
        </details>}
        {accountActions.feedback}
      </section>
    </div>
  </main>;
}
