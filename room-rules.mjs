export const temporaryRoomCode = /^[1-9]\d{3}$/;
export const permanentRoomCode = /^[1-9]\d{5}$/;
export const roomNameLimit = 48;
export const roomPasswordMin = 8;
export const roomPasswordMax = 96;

export function isRoomCode(value) {
  return typeof value === "string" && (temporaryRoomCode.test(value) || permanentRoomCode.test(value));
}
