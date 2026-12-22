import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { readLatitude, readLongitude } from "@/lib/coordinates";
import type { Coords } from "@/lib/distance";
import { logger } from "@/lib/logger";
import { nearbyPlaces, PlaceLookupError, searchPlaces } from "@/lib/photon";

let lastRequestAt = 0;

/** Null when either half is missing or not a real position. */
function readLocation(params: URLSearchParams): Coords | null {
  try {
    const lat = readLatitude(params.get("lat"));
    const lon = readLongitude(params.get("lon"));
    return lat === null || lon === null ? null : { lat, lon };
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";
  const location = readLocation(searchParams);
  const nearby = searchParams.get("nearby") === "1";

  if (nearby && !location) {
    return NextResponse.json({ error: "Location required for nearby search." }, { status: 400 });
  }
  if (!nearby) {
    if (q.length < 3) return NextResponse.json({ results: [] });
    const now = Date.now();
    if (now - lastRequestAt < 1000) {
      return NextResponse.json({ error: "Please wait a moment before searching again." }, { status: 429 });
    }
    lastRequestAt = now;
  }

  const start = Date.now();
  const label = nearby ? "Nearby search" : "Place search";
  try {
    const results = nearby && location
      ? await nearbyPlaces(location)
      : await searchPlaces(q, location, searchParams.get("global") === "1");
    logger.info(label, { userId: user.id, ...(nearby ? location : { q, hasLocation: location !== null }), results: results.length, ms: Date.now() - start });
    return NextResponse.json({ results });
  } catch (error) {
    if (!(error instanceof PlaceLookupError)) throw error;
    logger.warn(`${label} upstream error`, { q, status: error.status });
    return NextResponse.json({ error: `${label} failed.` }, { status: 502 });
  }
}
