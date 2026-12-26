import { describe, expect, it } from "vitest";
import { UWUDOCS, filingKinds, toUwuDocsStatus, uwudocsSupported } from "./uwudocs";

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
      toUwuDocsStatus(
        {
          list: [{ connected: true, url: "https://docs.example.com", lastSentAt: 1_700_000_000 }],
        },
        ["uwudocs"],
      ),
    ).toEqual({
      kinds: ["uwudocs"],
      connected: true,
      kind: "uwudocs",
      url: "https://docs.example.com",
      organizationId: null,
      lastError: null,
      lastSentAt: "2023-11-14T22:13:20.000Z",
    });
    expect(
      toUwuDocsStatus({ connected: false, lastError: "kaputt", lastSentAt: "2026-12-15T10:00:00Z" }, ["uwudocs"]),
    ).toMatchObject({
      connected: false,
      lastError: "kaputt",
      lastSentAt: "2026-12-15T10:00:00Z",
    });
    expect(toUwuDocsStatus(null, []).connected).toBe(false);
  });

  it("knows the services the server names, and only UwUDocs where it names none", () => {
    const kinds = (capability: object) => filingKinds({ capabilities: { [UWUDOCS]: capability } } as never);
    expect(kinds({})).toEqual(["uwudocs"]);
    expect(kinds({ kinds: ["uwudocs", "paperless", "papra", "other"] })).toEqual(["uwudocs", "paperless", "papra"]);
    expect(toUwuDocsStatus({ connected: true, kind: "papra", organizationId: "org_1" }, ["papra"])).toMatchObject({
      kind: "papra",
      organizationId: "org_1",
    });
  });
});
