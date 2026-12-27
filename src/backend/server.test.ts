import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, loadSession } from "./server";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const session = (id: number, csrfToken: string) =>
  json({ account: { id, login: "mini", name: "Mini", role: "member" }, csrfToken, preferences: {}, server: {} });

describe("requests that change something", () => {
  const fetchMock = vi.fn();
  const tokens = () =>
    (fetchMock.mock.calls as [string, RequestInit][])
      .filter(([path]) => path === "/api/thing")
      .map(([, init]) => (init.headers as Headers).get("x-csrf-token"));
  const post = () => api("/api/thing", { method: "POST", body: "{}" });

  beforeEach(async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(session(1, "old"));
    await loadSession();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("read a fresh token once the old one is refused, and keep it", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 403))
      .mockResolvedValueOnce(session(1, "new"))
      .mockResolvedValueOnce(json({ ok: true }))
      .mockResolvedValueOnce(json({ ok: true }));
    await expect(post()).resolves.toEqual({ ok: true });
    await post();
    expect(tokens()).toEqual(["old", "new", "new"]);
  });

  it("aren't repeated for somebody else's login", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 403)).mockResolvedValueOnce(session(2, "new"));
    await expect(post()).rejects.toMatchObject({ code: "signed_out" });
    expect(tokens()).toEqual(["old"]);
  });

  it("stay refused when the token was right", async () => {
    fetchMock.mockResolvedValueOnce(json({ detail: "No." }, 403)).mockResolvedValueOnce(session(1, "old"));
    await expect(post()).rejects.toMatchObject({ code: "webmail_disabled", message: "No." });
    expect(tokens()).toEqual(["old"]);
  });
});
