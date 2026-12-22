import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as db from "./offline-db";
import { PendingChanges } from "./pending-changes";
import type { AppState, Restaurant } from "./types";

function restaurant(id: number, note = "Old note"): Restaurant {
  return {
    id, placeId: id, name: `Restaurant ${id}`, address: null, lat: 1, lon: 2, osmType: null, osmId: null,
    notes: `<!--section:1-->\n${note}`, googleMapsUrl: null, yelpUrl: null, ratings: [], memberships: [],
    ratingGroups: [], latestCheckIn: null, checkIns: [], checkInCount: 0, photos: [],
  };
}

/** What the server sends: every call is a new copy. */
function fromServer(restaurants = [restaurant(10), restaurant(11)]): AppState {
  return {
    user: { id: 7, name: "Test", email: "test@example.com", role: "admin", active: true },
    lists: [], activeList: null, activeListId: null, restaurants, allRestaurants: restaurants,
    globalRatingDefinitions: [{
      id: 1, listId: null, scope: "global", presetKey: "stars", name: "Stars", type: "scale", icon: "star",
      options: [], min: 1, max: 5, active: true, sortOrder: 0,
    }],
    ratingDefinitions: [], allRatingDefinitions: [],
    noteSections: [{ id: 1, presetKey: "notes", name: "Notes", active: true, sortOrder: 0 }],
    users: [], appSettings: { selfSignupEnabled: false },
  };
}

function edit(id: number, fields: Record<string, string>) {
  const form = new FormData();
  form.set("__action", "updateEntryAndRatings");
  form.set("restaurantId", String(id));
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

const request = vi.fn<typeof fetch>();
const onUnreachable = vi.fn();
const offline = { online: false, currentHref: "/explore", onUnreachable };
const online = { ...offline, online: true };
const note = (changes: PendingChanges, id = 10) =>
  changes.getSnapshot().state.allRestaurants.find((entry) => entry.id === id)?.notes;
const accept = () => Promise.resolve(Response.json({ ok: true, redirectTo: "/explore" }));
const sent = (call: number) => request.mock.calls[call][1]?.body as FormData;

beforeEach(async () => {
  await db.clearAllOfflineData();
  onUnreachable.mockReset();
  vi.stubGlobal("fetch", request.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

it("keeps showing a waiting change after a server refresh and after a reload", async () => {
  const changes = new PendingChanges(fromServer());
  expect(await changes.submit(edit(10, { "note:1": "Mine", "rating:1": "4" }), offline)).toMatchObject({ ok: true, queued: true });
  changes.setServerState(fromServer());
  expect(note(changes)).toContain("Mine");
  expect(changes.getSnapshot().state.allRestaurants[0].ratings).toEqual([{ definitionId: 1, value: "4" }]);

  const reloaded = new PendingChanges(fromServer());
  await reloaded.load();
  expect(note(reloaded)).toContain("Mine");
  expect(reloaded.getSnapshot().queue).toHaveLength(1);
});

it("saves the server's copy for offline use, not one with waiting changes mixed in", async () => {
  const changes = new PendingChanges(fromServer());
  await changes.submit(edit(10, { "note:1": "Mine" }), offline);
  const cached = await db.getActiveCachedAppState();
  expect(cached?.state.allRestaurants[0].notes).toContain("Old note");
});

it("keeps a change on screen once it is synced, before the next server copy", async () => {
  const changes = new PendingChanges(fromServer());
  await changes.submit(edit(10, { "note:1": "Mine" }), offline);
  request.mockImplementation(accept);
  expect(await changes.sync()).toBe(1);
  expect(changes.getSnapshot()).toMatchObject({ queue: [], syncing: false, blocker: null });
  expect(note(changes)).toContain("Mine");
});

it("sends an online save after an older waiting change to the same Restaurant", async () => {
  const changes = new PendingChanges(fromServer());
  await changes.submit(edit(10, { "note:1": "First" }), offline);
  request.mockImplementation(accept);

  expect(await changes.submit(edit(10, { "note:1": "Second" }), online)).toMatchObject({ ok: true, queued: true });
  expect(request).not.toHaveBeenCalled();
  expect(await changes.submit(edit(11, { "note:1": "Other" }), online)).toMatchObject({ ok: true, queued: false });

  expect(await changes.sync()).toBe(2);
  expect([0, 1, 2].map((call) => sent(call).get("note:1"))).toEqual(["Other", "First", "Second"]);
  expect(note(changes)).toContain("Second");
});

it("lets a refused change be discarded, so the ones behind it go through", async () => {
  const changes = new PendingChanges(fromServer());
  await changes.submit(edit(10, { "note:1": "Refused" }), offline);
  await changes.submit(edit(11, { "note:1": "Behind" }), offline);
  request.mockResolvedValueOnce(Response.json({ ok: false, code: "validation", message: "Not valid" }, { status: 400 }));
  await changes.sync();
  expect(changes.getSnapshot().blocker).toMatchObject({ kind: "rejected", message: "Not valid" });
  expect(changes.getSnapshot().queue).toHaveLength(2);

  await changes.resolveBlocker("discard");
  expect(note(changes)).toContain("Old note");
  request.mockImplementation(accept);
  expect(await changes.sync()).toBe(1);
  expect(note(changes, 11)).toContain("Behind");
});

it("does not blame a change for being signed out", async () => {
  const changes = new PendingChanges(fromServer());
  await changes.submit(edit(10, { "note:1": "Mine" }), offline);
  request.mockResolvedValueOnce(Response.json({ ok: false, code: "auth", message: "Sign in" }, { status: 401 }));
  await changes.sync();
  expect(changes.getSnapshot().blocker).toEqual({ kind: "response", message: "Sign in" });
  await changes.resolveBlocker("discard");
  expect(changes.getSnapshot().queue).toHaveLength(1);
});

it("shows the rest when a waiting change is to a Restaurant that was deleted", async () => {
  const changes = new PendingChanges(fromServer());
  await changes.submit(edit(10, { "note:1": "Gone" }), offline);
  await changes.submit(edit(11, { "note:1": "Mine" }), offline);
  changes.setServerState(fromServer([restaurant(11)]));
  expect(changes.getSnapshot().state.allRestaurants).toHaveLength(1);
  expect(note(changes, 11)).toContain("Mine");
});

it("queues a save when the server turns out to be unreachable", async () => {
  const changes = new PendingChanges(fromServer());
  request.mockRejectedValue(new TypeError("Failed to fetch"));
  expect(await changes.submit(edit(10, { "note:1": "Mine" }), online)).toMatchObject({ ok: true, queued: true });
  expect(onUnreachable).toHaveBeenCalledOnce();
  expect(note(changes)).toContain("Mine");
});
