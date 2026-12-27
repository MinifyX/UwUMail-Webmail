import { beforeEach, describe, expect, it, vi } from "vitest";

const jmap = vi.hoisted(() => ({ one: vi.fn(), stored: "" }));

vi.mock("./client", async (original) => ({
  ...(await original<typeof import("./client")>()),
  loadJmapSession: async () => ({}),
  jmapSession: () => ({ accountId: "a1", accounts: { a1: { accountCapabilities: {} } }, capabilities: {} }),
  whenSessionChanges: () => {},
  watchPush: () => () => {},
  call: async () => ({ methodResponses: [["Mailbox/get", { list: [], notFound: [], state: "1" }, "m0"]] }),
  one: jmap.one,
  uploadBlob: async () => ({ blobId: "new" }),
  downloadBlob: async () => new Blob([jmap.stored]),
  supports: () => true,
}));
vi.mock("../server", () => ({ currentSession: () => ({ account: { login: "mini@uwumail.example" } }) }));

const save = async (replaces?: string | null) =>
  new (await import("./JmapBackend")).JmapBackend().saveMailRules("after", undefined, replaces);
const sets = () => jmap.one.mock.calls.filter(([method]) => method === "SieveScript/set").map(([, args]) => args);

describe("storing the mail rules", () => {
  let state = 1;
  let refuse = 0;
  beforeEach(async () => {
    state = 1;
    refuse = 0;
    jmap.stored = "before";
    const { JmapMethodError } = await import("./client");
    jmap.one.mockReset().mockImplementation(async (method: string) => {
      if (method === "SieveScript/get")
        return { list: [{ id: "s", name: "UwUMail", blobId: "b", isActive: true }], state: String(state++) };
      if (refuse-- > 0) throw new JmapMethodError("state_mismatch", method, "stateMismatch");
      return { updated: { s: null } };
    });
  });

  it("refuses to replace a script changed elsewhere", async () => {
    await expect(save("older")).rejects.toMatchObject({ code: "state_mismatch" });
    await expect(save(null)).rejects.toMatchObject({ code: "state_mismatch" });
    expect(sets()).toEqual([]);
  });

  it("looks again when only something else in the account changed", async () => {
    refuse = 1;
    await save("before");
    expect(sets().map((args) => args.ifInState)).toEqual(["1", "2"]);
  });
});
