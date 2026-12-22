import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as mutations from "@/lib/mutations";
import { POST } from "./route";

vi.hoisted(() => {
  process.env.MUNCHBASE_LOG_LEVEL = "fatal";
});
vi.mock("@/lib/auth", () => ({ currentUser: async () => null }));
vi.mock("@/lib/csrf", () => ({ assertCsrfToken: async () => undefined, CsrfError: class extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/mutations", async (original) => ({ ...await original<object>(), updateEntryAndRatings: vi.fn() }));

const save = vi.mocked(mutations.updateEntryAndRatings);

async function post() {
  const body = new FormData();
  body.set("__action", "updateEntryAndRatings");
  const response = await POST(new NextRequest("http://localhost/mutate", {
    method: "POST",
    body,
    headers: { accept: "application/json", referer: "http://localhost/restaurants/4?from=map&edit=1" },
  }));
  return { status: response.status, body: await response.json() };
}

describe("/mutate for the notes and ratings edit", () => {
  beforeEach(() => { save.mockReset(); });

  it("leaves edit mode once saved", async () => {
    save.mockResolvedValue(undefined);
    expect(await post()).toMatchObject({ status: 200, body: { ok: true, redirectTo: "/restaurants/4?from=map" } });
  });

  it("stays in edit mode when the save was refused", async () => {
    save.mockRejectedValue(new mutations.MutationError("Sign in to continue.", "auth"));
    const { status, body } = await post();
    expect(status).toBe(400);
    expect(body).toMatchObject({ ok: false, code: "auth", message: "Sign in to continue." });
    expect(new URL(body.redirectTo, "http://localhost").searchParams.get("edit")).toBe("1");
  });
});
