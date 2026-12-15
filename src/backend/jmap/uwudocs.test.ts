import { describe, expect, it } from "vitest";
import { UWUDOCS, toUwuDocsStatus, uwudocsSupported } from "./uwudocs";

describe("uwudocs", () => {
  it("is there only when the session names it for the own account", () => {
    const session = (own: boolean) => ({
      capabilities: { [UWUDOCS]: {} },
      accounts: { a: { accountCapabilities: own ? { [UWUDOCS]: {} } : {} } },
      accountId: "a",
    });
    expect(uwudocsSupported(session(true) as never)).toBe(true);
    expect(uwudocsSupported(session(false) as never)).toBe(false);
  });

  it("reads the link from a get answer or the object, times as seconds or ISO", () => {
    expect(
      toUwuDocsStatus({
        list: [{ connected: true, url: "https://docs.example.com", autoReceipts: true, lastSentAt: 1_700_000_000 }],
      }),
    ).toEqual({
      connected: true,
      url: "https://docs.example.com",
      autoReceipts: true,
      lastError: null,
      lastSentAt: "2023-11-14T22:13:20.000Z",
    });
    expect(
      toUwuDocsStatus({ connected: false, lastError: "kaputt", lastSentAt: "2026-12-15T10:00:00Z" }),
    ).toMatchObject({
      connected: false,
      lastError: "kaputt",
      lastSentAt: "2026-12-15T10:00:00Z",
    });
    expect(toUwuDocsStatus(null).connected).toBe(false);
  });
});
