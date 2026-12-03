export const iconSize = 96;

export const nameColors = {
  azul: { label: "Azul", light: "#1949AF", dark: "#AAC1FF", figure: "#3B77F4" },
  roxo: { label: "Roxo", light: "#6336AC", dark: "#D2B9FF", figure: "#9B6AF2" },
  rosa: { label: "Rosa", light: "#A6235C", dark: "#FFADC8", figure: "#E5578D" },
  verde: { label: "Verde", light: "#086149", dark: "#83E5BF", figure: "#2BA987" },
  laranja: { label: "Laranja", light: "#90440D", dark: "#FFD09C", figure: "#E79540" },
};

export function isNameColor(value) {
  return typeof value === "string" && Object.hasOwn(nameColors, value);
}

export function iconUrl(id) {
  return typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
    ? `/api/icons/${id}`
    : null;
}
