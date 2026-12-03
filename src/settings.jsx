import React, { useEffect, useRef, useState } from "react";

export function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try { return { ...initial, ...JSON.parse(localStorage.getItem(key) || "{}") }; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }, [key, value]);
  return [value, patch => setValue(previous => ({ ...previous, ...patch }))];
}

export const defaultQuality = { width: 1920, height: 1080, fps: 30, mbps: 5, preference: "balanced", codec: "auto", audioKbps: 128 };
const presets = [
  { id: "leve", label: "Leve", detail: "720p 30 fps", values: { width: 1280, height: 720, fps: 30, mbps: 2.5 } },
  { id: "hd", label: "HD", detail: "1080p 30 fps", values: { width: 1920, height: 1080, fps: 30, mbps: 5 } },
  { id: "fps", label: "FPS alto", detail: "1080p 60 fps", values: { width: 1920, height: 1080, fps: 60, mbps: 8 } },
];
const resolutions = [["480p", 854, 480], ["720p", 1280, 720], ["1080p", 1920, 1080], ["1440p", 2560, 1440], ["2160p", 3840, 2160]];
const preferences = [["clarity", "Clareza"], ["balanced", "Equilibrado"], ["fluid", "Fluidez"]];
const codecs = [["vp8", "VP8"], ["auto", "Automático"], ["h264", "H264"]];
const audioPresets = [["Padrão", 64], ["Música", 128], ["Estúdio", 192]];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function captureConstraints(quality) {
  return { width: { max: quality.width }, height: { max: quality.height }, frameRate: { ideal: quality.fps, max: quality.fps } };
}

export function videoPublishOptions(quality) {
  return {
    simulcast: true,
    screenShareEncoding: { maxBitrate: Math.round(quality.mbps * 1e6), maxFramerate: quality.fps },
    degradationPreference: { clarity: "maintain-resolution", balanced: "balanced", fluid: "maintain-framerate" }[quality.preference],
    ...(quality.codec === "auto" ? {} : { videoCodec: quality.codec }),
  };
}

export function audioPublishOptions(quality) {
  return { audioPreset: { maxBitrate: quality.audioKbps * 1000 }, dtx: false, red: false, forceStereo: true };
}

function Segmented({ options, value, onChange, label }) {
  return <div className="choice-row" role="radiogroup" aria-label={label}>
    {options.map(([id, text, extra]) => <button key={id} type="button" role="radio" aria-checked={value === id}
      className={`choice${value === id ? " selected" : ""}`} onClick={() => onChange(id)}>{text}{extra ? <small>{extra}</small> : null}</button>)}
  </div>;
}

function NumberField({ value, min, max, step = 1, unit, onChange, label }) {
  return <label className="number-field"><span className="visually-hidden">{label}</span>
    <input type="number" value={value} min={min} max={max} step={step}
      onChange={event => { const next = Number(event.target.value); if (Number.isFinite(next)) onChange(clamp(next, min, max)); }} />
    <span>{unit}</span>
  </label>;
}

export function SenderSettings({ quality, setQuality, sharing, appAudio }) {
  const [tab, setTab] = useState("image");
  const [fine, setFine] = useState(false);
  const preset = presets.find(item => Object.entries(item.values).every(([key, value]) => quality[key] === value))?.id;
  const resolution = resolutions.find(([, width, height]) => width === quality.width && height === quality.height)?.[0];
  return <section className="sender-settings" aria-label="Qualidade e áudio">
    <div className="pill-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === "image"} onClick={() => setTab("image")}>Imagem</button>
      <button type="button" role="tab" aria-selected={tab === "sound"} onClick={() => setTab("sound")}>Som</button>
    </div>
    {tab === "image" ? <>
      <div className="preset-row">
        {presets.map(item => <button key={item.id} type="button" className={`preset${preset === item.id ? " selected" : ""}`}
          aria-pressed={preset === item.id} onClick={() => setQuality(item.values)}>
          <strong>{item.label}</strong><small>{item.detail}</small></button>)}
      </div>
      <button type="button" className="fold" aria-expanded={fine} onClick={() => setFine(value => !value)}>
        <span>Ajuste fino da imagem</span>
        <code>{quality.width} × {quality.height}  {quality.fps} fps  {quality.mbps} Mbps</code>
      </button>
      {fine && <div className="fine">
        <div className="field-head"><span>Limite de resolução</span>
          <span className="pair"><NumberField label="Largura" value={quality.width} min={320} max={3840} onChange={width => setQuality({ width })} unit="×" />
            <NumberField label="Altura" value={quality.height} min={180} max={2160} onChange={height => setQuality({ height })} unit="px" /></span></div>
        <Segmented label="Limite de resolução" value={resolution} options={resolutions.map(([id]) => [id, id])}
          onChange={id => { const [, width, height] = resolutions.find(([name]) => name === id); setQuality({ width, height }); }} />
        <div className="two">
          <div><div className="field-head"><span>Limite de FPS</span><NumberField label="FPS" value={quality.fps} min={15} max={60} unit="fps" onChange={fps => setQuality({ fps })} /></div>
            <input type="range" min={15} max={60} value={quality.fps} aria-label="Limite de FPS" onChange={event => setQuality({ fps: Number(event.target.value) })} />
            <div className="range-ends"><span>15</span><span>60 fps</span></div></div>
          <div><div className="field-head"><span>Limite de taxa de bits</span><NumberField label="Mbps" value={quality.mbps} min={2} max={12} step={0.5} unit="Mbps" onChange={mbps => setQuality({ mbps })} /></div>
            <input type="range" min={2} max={12} step={0.5} value={quality.mbps} aria-label="Limite de taxa de bits" onChange={event => setQuality({ mbps: Number(event.target.value) })} />
            <div className="range-ends"><span>2</span><span>12 Mbps</span></div></div>
        </div>
        <span className="field-label">Preferência de imagem</span>
        <Segmented label="Preferência de imagem" value={quality.preference} options={preferences} onChange={preference => setQuality({ preference })} />
        <span className="field-label">Codec de vídeo</span>
        <Segmented label="Codec de vídeo" value={quality.codec} options={codecs} onChange={codec => setQuality({ codec })} />
      </div>}
    </> : <>
      <p className="muted">Seu microfone já chega a todos pela chamada de voz. Aqui você ajusta só o som da tela transmitida.</p>
      {appAudio}
      <div className="field-head"><span>Qualidade de áudio</span>
        <NumberField label="kbps" value={quality.audioKbps} min={6} max={320} unit="kbps" onChange={audioKbps => setQuality({ audioKbps })} /></div>
      <Segmented label="Qualidade de áudio" value={audioPresets.find(([, kbps]) => kbps === quality.audioKbps)?.[1]}
        options={audioPresets.map(([text, kbps]) => [kbps, text, String(kbps)])} onChange={audioKbps => setQuality({ audioKbps })} />
    </>}
    <p className="muted settings-note">{sharing ? "As mudanças são aplicadas na sua transmissão em instantes." : "Vale para a próxima vez que você transmitir."}</p>
  </section>;
}

export const defaultPlayback = { buffer: false, bufferMs: 500, overlay: false, overlaySize: 100, overlayOpacity: 100, overlaySpeed: 100, overlayColors: false };

function Switch({ checked, onChange, label }) {
  return <label className="switch"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    <span aria-hidden="true" /><strong>{label}</strong></label>;
}

function Slider({ label, value, onChange, min = 0, max = 200 }) {
  return <label className="slider"><span className="field-head"><span>{label}</span><code>{value}%</code></span>
    <input type="range" min={min} max={max} value={value} onChange={event => onChange(Number(event.target.value))} /></label>;
}

export function PlaybackSettings({ name, view, setView, playback, setPlayback, onReconnect, close }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  return <dialog className="playback-settings" ref={dialog} aria-label="Configurações de reprodução" onClose={close}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
        event.currentTarget.close();
      }
    }}>
      <header><h2>Configurações de reprodução</h2>
        <button type="button" className="icon-button" aria-label="Fechar" onClick={() => dialog.current.close()}>✕</button></header>
      <div className="settings-grid">
        <div>
          <h3>Opções de visualização</h3>
          <p className="muted">{name}</p>
          <div className="inline-actions">
            <button type="button" className="plain" onClick={() => setView({ fit: view.fit === "contain" ? "cover" : "contain" })}>
              Ajuste: {view.fit === "contain" ? "inteira" : "preencher"}</button>
            <button type="button" className="plain" onClick={() => setView({ rotate: (view.rotate + 90) % 360 })}>Girar imagem{view.rotate ? ` (${view.rotate}°)` : ""}</button>
          </div>
        </div>
        <div>
          <h3>Buffer de reprodução</h3>
          <Switch label="Aumente o buffer de reprodução" checked={playback.buffer} onChange={buffer => setPlayback({ buffer })} />
          {playback.buffer && <label className="slider"><span className="field-head"><span>Espera</span><code>{playback.bufferMs} ms</code></span>
            <input type="range" min={0} max={4000} step={100} value={playback.bufferMs} onChange={event => setPlayback({ bufferMs: Number(event.target.value) })} /></label>}
          <p className="muted">Defina quanto tempo esperar pelos dados atrasados para reduzir breves paralisações da rede. O navegador determina o buffer real; valores altos atrasam a imagem e o som da tela.</p>
        </div>
        <div>
          <h3>Bate-papo na tela</h3>
          <Switch label="Mostrar mensagens sobre as telas" checked={playback.overlay} onChange={overlay => setPlayback({ overlay })} />
          <Slider label="Tamanho do texto" value={playback.overlaySize} min={50} max={200} onChange={overlaySize => setPlayback({ overlaySize })} />
          <Slider label="Opacidade" value={playback.overlayOpacity} min={10} max={100} onChange={overlayOpacity => setPlayback({ overlayOpacity })} />
          <Slider label="Velocidade de rolagem" value={playback.overlaySpeed} min={25} max={200} onChange={overlaySpeed => setPlayback({ overlaySpeed })} />
          <Switch label="Use as cores dos participantes" checked={playback.overlayColors} onChange={overlayColors => setPlayback({ overlayColors })} />
          <p className="muted">As configurações de bate-papo na tela valem só para você.</p>
        </div>
        <div>
          <h3>Conexão</h3>
          <p className="muted">O servidor de mídia adapta a qualidade para cada pessoa automaticamente.</p>
          <button type="button" className="plain" onClick={() => { close(); onReconnect(); }}>Reconectar</button>
        </div>
      </div>
      <details className="help">
        <summary>Falta o áudio do jogo?</summary>
        <p>Quem transmite precisa deixar marcada a opção de compartilhar o áudio no seletor do navegador. Em <b>Janela</b>, marque também o áudio do sistema se aparecer. Confira se a tela não está silenciada no ícone de som dela e se o volume do seu navegador está ligado.</p>
      </details>
  </dialog>;
}
