import type { Coords } from "@/lib/distance";

export type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    state?: string;
    postcode?: string;
    country?: string;
    display_name?: string;
  };
};

export type PlaceSearchResult = {
  osmType: string;
  osmId: string;
  name: string;
  address: string;
  lat: string;
  lon: string;
  rawJson: string;
};

const OSM_TYPE: Record<string, string> = { N: "node", W: "way", R: "relation" };

export function buildPhotonAddress(p: PhotonFeature["properties"]): string {
  const parts = [
    [p.housenumber, p.street].filter(Boolean).join(" "),
    p.city,
    p.state,
    p.postcode,
    p.country,
  ].filter(Boolean);
  return parts.join(", ");
}

export function mapPhotonFeature(f: PhotonFeature): PlaceSearchResult {
  const p = f.properties;
  const [fLon, fLat] = f.geometry.coordinates;
  return {
    osmType: OSM_TYPE[p.osm_type ?? ""] ?? p.osm_type ?? "",
    osmId: String(p.osm_id ?? ""),
    name: p.name ?? p.display_name ?? "Unnamed place",
    address: buildPhotonAddress(p),
    lat: String(fLat),
    lon: String(fLon),
    rawJson: JSON.stringify(f),
  };
}

/** Photon did not answer, or answered with an error. */
export class PlaceLookupError extends Error {
  constructor(public readonly status: number | null) {
    super("Place lookup failed.");
    this.name = "PlaceLookupError";
  }
}

const FOOD_TAGS = [
  "amenity:restaurant",
  "amenity:fast_food",
  "amenity:cafe",
  "amenity:bar",
  "amenity:pub",
  "amenity:food_court",
];
const LOOKUP_TIMEOUT_MS = 10_000;
const LOCAL_RADIUS_KM = 50;
const KM_PER_DEGREE_LAT = 111;

function boxAround({ lat, lon }: Coords, radiusKm: number) {
  const latDelta = radiusKm / KM_PER_DEGREE_LAT;
  const lonDelta = radiusKm / (KM_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180));
  return [lon - lonDelta, lat - latDelta, lon + lonDelta, lat + latDelta].join(",");
}

async function photonFeatures(path: "api/" | "reverse", params: Array<[string, string]>, timeoutMs = LOOKUP_TIMEOUT_MS) {
  const url = new URL(path, "https://photon.komoot.io/");
  for (const [key, value] of [...params, ["lang", "en"]]) url.searchParams.append(key, value);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": process.env.OSM_USER_AGENT ?? "munchbase/0.1" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return ((await response.json()) as { features?: PhotonFeature[] }).features ?? [];
  } catch {
    throw new PlaceLookupError(null);
  }
  throw new PlaceLookupError(response.status);
}

function near({ lat, lon }: Coords): Array<[string, string]> {
  return [["lat", String(lat)], ["lon", String(lon)]];
}

/** Places matching `query`. With a location, results stay within 50 km unless `everywhere` is set. */
export async function searchPlaces(query: string, location: Coords | null, everywhere: boolean) {
  const params: Array<[string, string]> = [["q", query], ["limit", "20"]];
  if (location) {
    params.push(...near(location));
    if (!everywhere) params.push(["bbox", boxAround(location, LOCAL_RADIUS_KM)]);
  }
  return (await photonFeatures("api/", params)).map(mapPhotonFeature);
}

/** Places to eat within 1 km, street-level proximity. */
export async function nearbyPlaces(location: Coords) {
  const features = await photonFeatures("reverse", [
    ...near(location),
    ["radius", "1"],
    ["limit", "20"],
    ...FOOD_TAGS.map((tag): [string, string] => ["osm_tag", tag]),
  ]);
  return features.filter((feature) => feature.properties.name).map(mapPhotonFeature);
}

/** The address at a position, or null when there is none or the lookup fails: it only fills in a blank. */
export async function reverseGeocodeAddress(lat: number, lon: number) {
  try {
    const [feature] = await photonFeatures("reverse", [...near({ lat, lon }), ["radius", "0.25"], ["limit", "1"]], 5_000);
    if (!feature) return null;
    return buildPhotonAddress(feature.properties) || feature.properties.display_name || null;
  } catch {
    return null;
  }
}
