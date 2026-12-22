import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { resolvePhotoStoragePath } from "@/lib/restaurant-photos";
import { resetDatabaseConnectionForTests } from "./database/connection";
import { resetDatabaseStartupForTests } from "./database/startup";
import { createRestaurant, removeRestaurant, removeUser, type NewRestaurant } from "./restaurant-lifecycle";

vi.hoisted(() => {
  process.env.MUNCHBASE_LOG_LEVEL = "fatal";
});
vi.mock("@/lib/auth", () => ({ currentUser: async () => ({ id: 1 }) }));

let directory: string;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "munchbase-lifecycle-"));
  process.env.DATABASE_PATH = path.join(directory, "munchbase.db");
  const insert = getDb().prepare("INSERT INTO users (id, name, email, password_hash, role, active) VALUES (?, 'A', ?, 'h', 'user', 1)");
  insert.run(1, "a@x.test");
  insert.run(2, "b@x.test");
});

afterEach(() => {
  resetDatabaseStartupForTests();
  resetDatabaseConnectionForTests();
  delete process.env.DATABASE_PATH;
  fs.rmSync(directory, { recursive: true, force: true });
});

const place: NewRestaurant = {
  osmType: "node", osmId: "7", name: "Harbor", address: null, lat: 1, lon: 2, rawJson: null,
  notes: null, googleMapsUrl: null, createdBy: 1, listId: null,
};

function addPhoto(restaurantId: number, uploadedBy: number, name: string) {
  const keys = ["original.jpg", "gallery.webp", "thumb.webp"].map((suffix) => `restaurants/${restaurantId}/${name}-${suffix}`);
  for (const key of keys) {
    fs.mkdirSync(path.dirname(resolvePhotoStoragePath(key)), { recursive: true });
    fs.writeFileSync(resolvePhotoStoragePath(key), "x");
  }
  getDb().prepare("INSERT INTO restaurant_photos (restaurant_id, original_storage_key, storage_key, thumbnail_storage_key, uploaded_by) VALUES (?, ?, ?, ?, ?)")
    .run(restaurantId, ...keys, uploadedBy);
  return keys;
}

const onDisk = (keys: string[]) => keys.filter((key) => fs.existsSync(resolvePhotoStoragePath(key)));
const count = (table: string) => (getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("Restaurant lifecycle", () => {
  it("reuses a saved Place instead of adding it twice", () => {
    expect(createRestaurant(getDb(), place)).toBe(createRestaurant(getDb(), { ...place, name: "Again" }));
    expect(count("places")).toBe(1);
  });

  it("leaves nothing behind when adding fails partway", () => {
    expect(() => createRestaurant(getDb(), { ...place, listId: 999 })).toThrow();
    expect(count("places")).toBe(0);
    expect(count("restaurants")).toBe(0);
  });

  it("deletes the Restaurant's photo files and no one else's", async () => {
    const first = createRestaurant(getDb(), place);
    const second = createRestaurant(getDb(), { ...place, osmId: "8" });
    const removed = addPhoto(first, 1, "a");
    const kept = addPhoto(second, 1, "b");
    await removeRestaurant(getDb(), first);
    expect(onDisk(removed)).toEqual([]);
    expect(onDisk(kept)).toEqual(kept);
    expect(count("places")).toBe(1);
  });

  it("deletes only the removed user's photo files", async () => {
    const id = createRestaurant(getDb(), place);
    const theirs = addPhoto(id, 2, "theirs");
    const mine = addPhoto(id, 1, "mine");
    await removeUser(getDb(), 2);
    expect(onDisk(theirs)).toEqual([]);
    expect(onDisk(mine)).toEqual(mine);
    expect(count("restaurants")).toBe(1);
  });
});

describe("addRestaurant", () => {
  it("rejects a position that does not exist", async () => {
    const { addRestaurant } = await import("@/lib/mutations");
    const form = new FormData();
    form.set("name", "Nowhere");
    form.set("lat", "500");
    form.set("lon", "10");
    await expect(addRestaurant(form)).rejects.toThrow("Latitude must be between -90 and 90.");
    expect(count("places")).toBe(0);
  });
});
