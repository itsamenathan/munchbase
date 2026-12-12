import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as db from "./offline-db";
import { replayQueue } from "./offline-replay";

const request = vi.fn<typeof fetch>();
beforeEach(async () => {
  await db.clearAllOfflineData();
  vi.stubGlobal("fetch", request.mockReset());
  await db.enqueueAction(1, "updateEntryAndRatings", [["rating:1", "a"], ["rating:1", "b"]]);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("acknowledges only the successful prefix, then stops at the first conflict", async () => {
  await db.enqueueAction(1, "updateEntryAndRatings", {});
  await db.enqueueAction(1, "createCheckIn", {});
  const [, second, third] = await db.getQueuedActions(1);
  request.mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: false, code: "conflict", message: "Changed" }, { status: 409 }));
  expect(await replayQueue(1)).toMatchObject({ succeeded: 1, blocker: { kind: "conflict", actionId: second.id } });
  expect(await db.getQueuedActions(1)).toEqual([{ ...second, retries: 1, lastError: "Changed" }, third]);
  expect(request).toHaveBeenCalledTimes(2);
});

it("retries a failed fetch once with the original mutation ID and repeated values", async () => {
  const [action] = await db.getQueuedActions(1);
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  request.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(Response.json({ ok: true }));
  const replay = replayQueue(1);
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(1000);
  expect(await replay).toEqual({ succeeded: 1 });
  expect(request).toHaveBeenCalledTimes(2);
  for (const [, options] of request.mock.calls) {
    const form = options?.body as FormData;
    expect(form.get("__mutationId")).toBe(action.mutationId);
    expect(form.getAll("rating:1")).toEqual(["a", "b"]);
  }
});

it("keeps an unacknowledged write after local storage fails", async () => {
  request.mockResolvedValueOnce(Response.json({ ok: true }));
  vi.spyOn(db, "removeQueuedAction").mockRejectedValueOnce(new TypeError("storage"));
  expect(await replayQueue(1)).toEqual({ succeeded: 0, blocker: { kind: "storage", message: "storage" } });
  expect(await db.getQueuedActions(1)).toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(1);
});

it("does not retry an unreadable response", async () => {
  request.mockResolvedValueOnce(new Response("invalid"));
  expect(await replayQueue(1)).toMatchObject({ blocker: { kind: "response" } });
  expect(request).toHaveBeenCalledTimes(1);
});
