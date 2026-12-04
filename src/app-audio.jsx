import React, { useEffect, useRef, useState } from "react";

const sampleRate = 48_000;
const appLimit = 16;
const requestId = () => crypto.getRandomValues(new Uint32Array(1))[0];
const send = command => window.ipc.postMessage(`app-audio:${JSON.stringify(command)}`);

export function canFilterAppAudio() {
  return window.sofaOnAppAudio === true && typeof window.ipc?.postMessage === "function" &&
    Boolean(window.chrome?.webview && window.AudioContext);
}

export function AppAudioSettings({ enabled, setEnabled, selected, select, sharing, disabled, excludeDiscord }) {
  const [result, setResult] = useState(null);
  const request = useRef(null);
  function refresh() {
    request.current = requestId();
    setResult(null);
    send({ action: "list", id: request.current });
  }
  useEffect(() => {
    if (!enabled) return;
    const webview = window.chrome.webview;
    const receive = ({ data }) => {
      if (data?.type === "apps" && data.id === request.current) setResult(data);
    };
    webview.addEventListener("message", receive);
    refresh();
    return () => webview.removeEventListener("message", receive);
  }, [enabled]);

  return <div className="app-audio-settings">
    <label className="app-audio-check">
      <input type="checkbox" checked={enabled} disabled={sharing || disabled} onChange={event => setEnabled(event.target.checked)} />
      <span>Escolher os aplicativos com som na transmissão</span>
    </label>
    {excludeDiscord && <p className="muted">O Discord instalado fica fora do som da transmissão.</p>}
    {enabled && <>
      <p className="muted">Só os aplicativos marcados enviam som. Desmarque um aplicativo para tirá-lo da transmissão.</p>
      <div className="field-head">
        <span>{selected.length} {selected.length === 1 ? "aplicativo marcado" : "aplicativos marcados"}</span>
        <button type="button" className="plain" disabled={disabled || !result} onClick={refresh}>Atualizar lista</button>
      </div>
      {!result ? <p className="muted" role="status">Procurando aplicativos com som…</p> :
        !result.ok ? <p className="error" role="alert">Não foi possível listar os aplicativos.</p> :
        !result.apps.length ? <p className="muted">Reproduza algum som no aplicativo e atualize a lista.</p> :
        <fieldset className="app-audio-list" aria-label="Aplicativos com som na transmissão" disabled={disabled}>
          {result.apps.map(({ id, name }) => {
            const included = selected.includes(id);
            return <label key={id} className="app-audio-check">
              <input type="checkbox" checked={included} disabled={!included && selected.length >= appLimit} onChange={() => {
                select(included ? selected.filter(value => value !== id) : [...selected, id]);
              }} />
              <span>{name}</span>
            </label>;
          })}
        </fieldset>}
    </>}
    {sharing && <p className="muted">O modo de som é escolhido antes de transmitir.</p>}
  </div>;
}

export function captureAppAudio(apps, notice) {
  const id = requestId();
  const context = new AudioContext();
  const destination = context.createMediaStreamDestination();
  const cursors = new Map();
  const webview = window.chrome.webview;
  let output;
  let revision = 0;
  let closed = false;

  function resetOutput() {
    // Cut any already scheduled samples for applications just removed from the stream.
    output?.disconnect();
    output = context.createGain();
    output.connect(destination);
    cursors.clear();
  }
  resetOutput();

  function receive({ data }) {
    if (data?.id !== id) return;
    if (data.type === "status") {
      if (data.state === "declined") notice("A tela está sendo transmitida sem som dos aplicativos.");
      if (data.revision === revision && data.state === "partial") notice("Alguns aplicativos marcados estão sem som na transmissão.");
      return;
    }
    if (data.type !== "samples" || data.revision !== revision || context.state !== "running") return;
    for (const { pid, pcm } of data.chunks) {
      const bytes = Uint8Array.from(atob(pcm), byte => byte.charCodeAt(0));
      const samples = new Int16Array(bytes.buffer);
      const buffer = context.createBuffer(2, samples.length / 2, sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const outputSamples = buffer.getChannelData(channel);
        for (let index = 0; index < buffer.length; index++) outputSamples[index] = samples[index * 2 + channel] / 32768;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(output);
      const now = context.currentTime;
      const cursor = cursors.get(pid) ?? 0;
      const start = cursor < now || cursor > now + .15 ? now + .035 : cursor;
      source.start(start);
      cursors.set(pid, start + buffer.duration);
    }
  }

  const capture = {
    track: destination.stream.getAudioTracks()[0],
    update(apps) {
      resetOutput();
      send({ action: "update", id, revision: ++revision, apps });
    },
    stop() {
      if (closed) return;
      closed = true;
      webview.removeEventListener("message", receive);
      output.disconnect();
      this.track.stop();
      void context.close().catch(() => {});
      send({ action: "stop", id });
    },
  };
  webview.addEventListener("message", receive);
  try {
    send({ action: "start", id, apps });
    void context.resume().catch(() => { if (!closed) notice("Não foi possível iniciar o som dos aplicativos."); });
    return capture;
  } catch (failure) {
    capture.stop();
    throw failure;
  }
}
