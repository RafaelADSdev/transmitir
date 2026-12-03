import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

const themeKey = "sofa-on.tema";
const night = "(prefers-color-scheme: dark)";

function savedTheme() {
  try {
    const saved = localStorage.getItem(themeKey);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
}

export function useTheme() {
  const [saved, setSaved] = useState(savedTheme);
  const [systemDark, setSystemDark] = useState(() => matchMedia(night).matches);
  const changing = useRef(null);
  const fadeTimer = useRef(null);
  const theme = saved ?? (systemDark ? "dark" : "light");

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const preference = matchMedia(night);
    const sync = () => setSystemDark(preference.matches);
    sync();
    preference.addEventListener("change", sync);
    return () => {
      preference.removeEventListener("change", sync);
      clearTimeout(fadeTimer.current);
      document.documentElement.classList.remove("theme-fading");
    };
  }, []);

  function toggle({ currentTarget }) {
    const root = document.documentElement;
    const inProgress = changing.current;
    const next = (inProgress?.next ?? theme) === "dark" ? "light" : "dark";
    const apply = () => {
      setSaved(next);
      try { localStorage.setItem(themeKey, next); } catch { /* Keep the choice for this session. */ }
    };
    const fadeColors = () => {
      clearTimeout(fadeTimer.current);
      root.classList.add("theme-fading");
      flushSync(apply);
      fadeTimer.current = setTimeout(() => root.classList.remove("theme-fading"), 300);
    };
    if (inProgress) {
      inProgress.clear();
      inProgress.transition.skipTransition();
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      clearTimeout(fadeTimer.current);
      root.classList.remove("theme-fading");
      flushSync(apply);
      return;
    }
    if (inProgress || root.classList.contains("theme-fading") || typeof document.startViewTransition !== "function" ||
        !CSS.supports("selector(::view-transition-new(root))")) {
      fadeColors();
      return;
    }

    const { left, top, width, height } = currentTarget.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty("--theme-origin", `${x}px ${y}px`);
    root.style.setProperty("--theme-radius", `${radius}px`);
    root.classList.add("theme-changing");

    const resetReveal = () => {
      root.classList.remove("theme-changing");
      root.style.removeProperty("--theme-origin");
      root.style.removeProperty("--theme-radius");
    };
    let transition;
    try {
      transition = document.startViewTransition(() => {
        if (changing.current?.transition === transition) flushSync(apply);
      });
    } catch {
      resetReveal();
      fadeColors();
      return;
    }
    const clear = () => {
      if (changing.current?.transition !== transition) return;
      changing.current = null;
      resetReveal();
    };
    changing.current = { transition, next, clear };
    void transition.ready.catch(() => {});
    void transition.finished.then(clear, clear);
  }

  return { theme, toggle };
}

export function Brand() {
  return <span className="brand-lockup">
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 64 64"><use href="/sofa-on.svg#sofa" /></svg>
    </span>
    <span>Sofá <b>On</b></span>
  </span>;
}

export function ThemeButton({ appearance }) {
  const dark = appearance.theme === "dark";
  const label = dark ? "Ativar modo claro" : "Ativar modo escuro";
  return <button type="button" className="theme-button" onClick={appearance.toggle} aria-label={label} title={label}>
    <svg key={label} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      {dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" /></>
        : <path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />}
    </svg>
    <span>{dark ? "Claro" : "Escuro"}</span>
  </button>;
}

export function SofaArt() {
  return <svg className="lobby-art" viewBox="0 0 520 278" fill="none" aria-hidden="true">
    <path className="art-rule" d="M29 242h462M48 216V61m0 0h424v155M29 103h19m424 82h19M28 235v14m463-14v14" />
    <circle className="art-wash" cx="260" cy="137" r="118" />
    <g className="art-screen" transform="rotate(-9 155 82)">
      <rect x="79" y="33" width="152" height="97" rx="14" />
      <rect className="art-screen-inner" x="89" y="43" width="132" height="66" rx="7" />
      <path className="art-landscape" d="m89 96 42-28 25 17 27-31 38 33v15a7 7 0 0 1-7 7H96a7 7 0 0 1-7-7v-6Z" />
      <path className="art-seam" d="M140 119h29" />
    </g>
    <g className="art-screen" transform="rotate(7 379 80)">
      <rect x="315" y="41" width="128" height="83" rx="13" />
      <rect className="art-screen-inner" x="325" y="51" width="108" height="55" rx="7" />
      <path className="art-landscape" d="M370 64v30l26-15-26-15Z" />
      <path className="art-seam" d="M367 115h24" />
    </g>
    <ellipse className="art-shadow" cx="264" cy="240" rx="164" ry="13" />
    <g className="art-sofa">
      <path className="art-leg" d="M135 218h15l-3 16h-12zm249 0h-15l3 16h12z" />
      <rect className="art-back" x="127" y="114" width="266" height="108" rx="29" />
      <path className="art-seam" d="M260 128v51M146 141c0-8 6-14 14-14h76m48 0h76c8 0 14 6 14 14" />
      <path className="art-cushion" d="M147 181a9 9 0 0 1 9-9h208a9 9 0 0 1 9 9v27H147v-27Z" />
      <path className="art-seam" d="M260 173v29" />
      <path className="art-pillow" d="M171 148a9 9 0 0 1 10-8l29 5a9 9 0 0 1 7 10l-4 20a9 9 0 0 1-10 7l-29-5a9 9 0 0 1-7-10l4-19Z" />
      <path className="art-pillow" d="M303 155a9 9 0 0 1 7-10l29-5a9 9 0 0 1 10 8l4 19a9 9 0 0 1-7 10l-29 5a9 9 0 0 1-10-7l-4-20Z" />
      <path className="art-front" d="M123 155c13 0 23 10 23 23v21h228v-21a23 23 0 1 1 46 0v21c0 16-13 29-29 29H129c-16 0-29-13-29-29v-21c0-13 10-23 23-23Z" />
      <path className="art-seam" d="M129 214h262" />
    </g>
    <path className="art-spark" d="M261 39v22m-11-11h22M463 137v14m-7-7h14M64 153v14m-7-7h14" />
  </svg>;
}
