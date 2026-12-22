import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.MUNCHBASE_LOG_LEVEL = "error";
});
vi.mock("@/lib/auth", () => ({ currentUser: async () => ({ id: 1 }) }));

const photon = vi.fn<(url: URL) => Promise<Response>>();

beforeEach(() => {
  vi.resetModules();
  photon.mockResolvedValue(Response.json({ features: [] }));
  vi.stubGlobal("fetch", photon);
});
afterEach(() => {
  vi.unstubAllGlobals();
  photon.mockReset();
});

async function search(query: string) {
  const { GET } = await import("./route");
  return GET(new Request(`http://localhost/api/search?${query}`));
}

describe("Place search", () => {
  it("searches everywhere when no location is sent", async () => {
    await search("q=pizza");
    const { searchParams } = photon.mock.calls[0][0];
    expect(searchParams.get("q")).toBe("pizza");
    expect(searchParams.has("lat")).toBe(false);
    expect(searchParams.has("bbox")).toBe(false);
  });

  it("stays local with a location, unless asked to search everywhere", async () => {
    await search("q=pizza&lat=40.7&lon=-74");
    expect(photon.mock.calls[0][0].searchParams.has("bbox")).toBe(true);
    vi.resetModules();
    await search("q=pizza&lat=40.7&lon=-74&global=1");
    expect(photon.mock.calls[1][0].searchParams.has("bbox")).toBe(false);
    expect(photon.mock.calls[1][0].searchParams.get("lat")).toBe("40.7");
  });

  it("requires a location for nearby places", async () => {
    expect((await search("nearby=1")).status).toBe(400);
    expect(photon).not.toHaveBeenCalled();
  });

  it("reports an unreachable lookup as an error the page can show", async () => {
    photon.mockRejectedValue(new TypeError("fetch failed"));
    const response = await search("q=pizza");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "Place search failed." });
  });
});
