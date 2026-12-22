// Creates and removes everything that belongs to a Restaurant together: its Place,
// List membership, database rows and photo files.
import type { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import { cleanupPhotoDirectory, deletePhotoFiles } from "@/lib/restaurant-photos";

type Db = ReturnType<typeof getDb>;

export type NewRestaurant = {
  osmType: string | null;
  osmId: string | null;
  name: string;
  address: string | null;
  lat: number | null;
  lon: number | null;
  rawJson: string | null;
  notes: string | null;
  googleMapsUrl: string | null;
  createdBy: number;
  listId: number | null;
};

/** Adds a Restaurant and returns its id. A Place that is already saved returns the Restaurant it has. */
export function createRestaurant(db: Db, input: NewRestaurant): number {
  return db.transaction(() => {
    const existing = input.osmType && input.osmId
      ? db.prepare("SELECT id FROM places WHERE osm_type = ? AND osm_id = ?").get(input.osmType, input.osmId) as { id: number } | undefined
      : undefined;
    const placeId = existing?.id ?? Number(db
      .prepare("INSERT INTO places (osm_type, osm_id, name, address, lat, lon, raw_json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(input.osmType, input.osmId, input.name, input.address, input.lat, input.lon, input.rawJson).lastInsertRowid);
    db.prepare("INSERT OR IGNORE INTO restaurants (place_id, notes, google_maps_url, created_by) VALUES (?, ?, ?, ?)")
      .run(placeId, input.notes, input.googleMapsUrl, input.createdBy);
    const restaurant = db.prepare("SELECT id FROM restaurants WHERE place_id = ?").get(placeId) as { id: number } | undefined;
    if (!restaurant) throw new Error("Restaurant could not be created.");
    if (input.listId) {
      db.prepare("INSERT OR IGNORE INTO list_restaurants (list_id, restaurant_id) VALUES (?, ?)").run(input.listId, restaurant.id);
    }
    return restaurant.id;
  })();
}

/** Files go last: once the rows are gone the delete has happened, so a disk error is logged, not reported as a failed delete. */
async function removeFiles(remove: Promise<void>, context: Record<string, unknown>) {
  try {
    await remove;
  } catch (error) {
    logger.error("Photo files could not be removed", { ...context, error: error instanceof Error ? error.message : String(error) });
  }
}

export async function removeRestaurant(db: Db, restaurantId: number) {
  const restaurant = db.prepare("SELECT place_id AS placeId FROM restaurants WHERE id = ?").get(restaurantId) as { placeId: number } | undefined;
  if (!restaurant) throw new Error("Restaurant not found.");
  db.transaction(() => {
    db.prepare("DELETE FROM restaurants WHERE id = ?").run(restaurantId);
    db.prepare("DELETE FROM places WHERE id = ?").run(restaurant.placeId);
  })();
  await removeFiles(cleanupPhotoDirectory(restaurantId), { restaurantId });
}

/** Removes a user. The database removes their photos with them, so the files have to be listed first. */
export async function removeUser(db: Db, userId: number) {
  const storageKeys = db.transaction(() => {
    const photos = db
      .prepare("SELECT original_storage_key AS original, storage_key AS gallery, thumbnail_storage_key AS thumbnail FROM restaurant_photos WHERE uploaded_by = ?")
      .all(userId) as Array<{ original: string; gallery: string; thumbnail: string }>;
    if (!db.prepare("DELETE FROM users WHERE id = ?").run(userId).changes) throw new Error("User not found.");
    return photos.flatMap((photo) => [photo.original, photo.gallery, photo.thumbnail]);
  })();
  await removeFiles(deletePhotoFiles(storageKeys), { userId });
}
