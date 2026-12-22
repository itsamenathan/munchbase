/** A coordinate as typed or posted: null when left blank, an error when it is not a real position. */
function readCoordinate(value: string | null | undefined, limit: number, label: string) {
  const text = value?.trim() ?? "";
  if (!text) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) {
    throw new Error(`${label} must be between -${limit} and ${limit}.`);
  }
  return parsed;
}

export function readLatitude(value: string | null | undefined) {
  return readCoordinate(value, 90, "Latitude");
}

export function readLongitude(value: string | null | undefined) {
  return readCoordinate(value, 180, "Longitude");
}
