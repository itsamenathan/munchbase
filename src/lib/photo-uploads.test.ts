import { afterEach, expect, it, vi } from "vitest";
import { createPhotoUploads } from "./photo-uploads";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps a failed upload across grid remounts and releases the preview once the saved photo appears", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ ok: true, photoId: 42 }));
  vi.stubGlobal("fetch", fetch);
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const refresh = vi.fn();
  const session = createPhotoUploads(7, refresh);
  const mobile = vi.fn();
  const detach = session.subscribe(mobile);
  const file = new File(["photo"], "lunch.jpg");
  session.addFiles([file]);
  detach();
  await vi.waitFor(() => expect(session.snapshot()[0].status).toBe("failed"));
  expect(mobile).toHaveBeenCalledTimes(1);
  const split = vi.fn();
  session.subscribe(split);
  const [item] = session.snapshot();
  session.retry(item.key);
  session.retry(item.key);
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][1].body.get("photo")).toBe(file);
  expect(fetch.mock.calls[1][1].body.get("restaurantId")).toBe("7");
  expect(split).toHaveBeenCalled();
  session.reconcile([{ id: 43 }]);
  expect(session.snapshot()[0].status).toBe("done");
  expect(revoke).not.toHaveBeenCalled();
  session.reconcile([{ id: 42 }]);
  session.clear();
  expect(session.snapshot()).toEqual([]);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(item.preview);
});

it("releases dismissed and in-flight previews without reviving them on late failure", async () => {
  let rejectUpload!: (error: Error) => void;
  const late = new Promise<Response>((_, reject) => { rejectUpload = reject; });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("failed")).mockReturnValueOnce(late));
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const session = createPhotoUploads(1, vi.fn());
  session.addFiles([new File([], "a"), new File([], "b")]);
  await vi.waitFor(() => expect(session.snapshot()[0].status).toBe("failed"));
  session.remove(session.snapshot()[0].key);
  expect(session.snapshot()).toHaveLength(1);
  session.clear();
  rejectUpload(new Error("offline"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(session.snapshot()).toEqual([]);
  expect(revoke).toHaveBeenCalledTimes(2);
});
