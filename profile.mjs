export const iconSize = 96;

export const nameColors = {
  azul: { label: "Azul", light: "#1949AF", dark: "#AAC1FF" },
  roxo: { label: "Roxo", light: "#6336AC", dark: "#D2B9FF" },
  rosa: { label: "Rosa", light: "#A6235C", dark: "#FFADC8" },
  verde: { label: "Verde", light: "#086149", dark: "#83E5BF" },
  laranja: { label: "Laranja", light: "#90440D", dark: "#FFD09C" },
};

export function isNameColor(value) {
  return typeof value === "string" && Object.hasOwn(nameColors, value);
}

export function iconUrl(id) {
  return typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
    ? `/api/icons/${id}`
    : null;
}
