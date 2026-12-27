import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JmapBackend, outOfFolder, throwOnNotDestroyed } from "./JmapBackend";

const DRAFT = { mailboxIds: { d: true }, keywords: { $draft: true } };
const jmap = vi.hoisted(() => ({ one: vi.fn(), answers: {} as Record<string, object>, download: vi.fn() }));

vi.mock("./client", async (original) => ({
  ...(await original<typeof import("./client")>()),
  loadJmapSession: async () => ({}),
  jmapSession: () => ({
    accountId: "a1",
    accounts: { a1: { name: "mini@uwumail.example", isPersonal: true, isReadOnly: false, accountCapabilities: {} } },
    capabilities: {},
    state: "s1",
  }),
  whenSessionChanges: () => {},
  watchPush: () => () => {},
  supports: () => false,
  accountCapability: () => undefined,
  downloadBlob: jmap.download,
  one: jmap.one,
  call: async (batch: [string, object, string][]) => ({
    methodResponses: batch.map(([name, , id]) => [name, jmap.answers[name] ?? { list: [] }, id]),
    sessionState: "s1",
  }),
}));
vi.mock("../server", () => ({ currentSession: () => ({ account: { login: "mini@uwumail.example" } }) }));

const destroyed = () =>
  (jmap.one.mock.calls as [string, { destroy?: string[] }][]).flatMap(([, args]) => args.destroy ?? []);
const message = {
  accountId: "a1",
  to: [{ email: "leni@wanders.example" }],
  cc: [{ email: "LENI@wanders.example" }],
  bcc: [],
  subject: "Plan",
  html: "<p>Hi</p>",
  text: "Hi",
  attachments: [],
};

beforeEach(() => {
  const folder = (id: string, role: string) => ({ id, name: role, role });
  jmap.answers = {
    "Mailbox/get": { list: [folder("d", "drafts"), folder("s", "sent"), folder("t", "trash")], state: "1" },
    "Email/set": { created: { draft: { id: "new" } } },
    "EmailSubmission/set": { created: { send: { id: "sub1", undoStatus: "final" } } },
  };
});
afterEach(() => vi.resetAllMocks());

describe("removing the draft a mail was written from", () => {
  const start = (stored: object) =>
    jmap.one.mockImplementation(async (name: string) => {
      if (name === "Identity/get") return { list: [{ id: "i1", email: "mini@uwumail.example", name: "Mini" }] };
      return name === "Email/get" ? { list: [stored] } : { created: { draft: { id: "new" } } };
    });

  it("works by id for a draft without a Message-ID", async () => {
    start(DRAFT);
    await new JmapBackend().deleteDraft("a1", { draftId: "x1" });
    expect(destroyed()).toEqual(["x1"]);
  });

  it("leaves it alone once it was sent from elsewhere", async () => {
    start({ mailboxIds: { s: true }, keywords: {} });
    await new JmapBackend().deleteDraft("a1", { draftId: "x1" });
    expect(destroyed()).toEqual([]);
  });

  it("doesn't turn a sent mail into a failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    start(DRAFT);
    const answer = jmap.one.getMockImplementation()!;
    jmap.one.mockImplementation(async (name: string, args: { destroy?: string[] }) => {
      if (args.destroy) throw new Error("503");
      return answer(name, args);
    });
    await expect(new JmapBackend().send({ ...message, draftId: "x1" })).resolves.toMatchObject({ pending: false });
  });
});

describe("stopping a mail", () => {
  it("tries the move back to Drafts again, also when an earlier try only stopped it", async () => {
    jmap.answers["EmailSubmission/get"] = { list: [{ id: "sub1", emailId: "e1", undoStatus: "canceled" }] };
    jmap.answers["EmailSubmission/set"] = { notUpdated: { sub1: { type: "cannotUnsend" } } };
    jmap.one.mockRejectedValue(new Error("503"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(new JmapBackend().cancelSend("sub1")).rejects.toMatchObject({ code: "stopped_in_sent" });
    expect(jmap.one).toHaveBeenCalledTimes(2);
  });

  it("is too late once the mail left", async () => {
    jmap.answers["EmailSubmission/get"] = { list: [{ id: "sub1", emailId: "e1", undoStatus: "final" }] };
    jmap.answers["EmailSubmission/set"] = { notUpdated: { sub1: { type: "cannotUnsend" } } };
    await expect(new JmapBackend().cancelSend("sub1")).rejects.toMatchObject({ code: "too_late" });
  });
});

it("opens a draft with its inline pictures in the text", async () => {
  jmap.download.mockResolvedValue(new Blob(["hi"], { type: "image/png" }));
  jmap.one.mockResolvedValue({
    list: [
      {
        id: "e1",
        ...DRAFT,
        receivedAt: "2026-12-01T10:00:00Z",
        uwuSafeHtml: '<p>Look</p><img src="cid:pic@local">',
        attachments: [
          { blobId: "b1", partId: "2", name: "pic.png", type: "image/png", size: 2, cid: "pic@local" },
          { blobId: "b2", partId: "3", name: "plan.pdf", type: "application/pdf", size: 2 },
        ],
      },
    ],
  });
  const draft = await new JmapBackend().openDraft("e1");
  expect(draft.draftId).toBe("e1");
  expect(draft.html).toContain("data:image/png;base64,");
  expect(draft.attachments.map((file) => file.filename)).toEqual(["plan.pdf"]);
});

describe("set answers", () => {
  it("count mail that was gone already as deleted, and nothing else", () => {
    expect(() => throwOnNotDestroyed({ notDestroyed: { a: { type: "notFound" } } })).not.toThrow();
    expect(() =>
      throwOnNotDestroyed({ notDestroyed: { a: { type: "notFound" }, b: { type: "forbidden" } } }),
    ).toThrow();
  });

  it("move only mail to the trash that lies nowhere else", () => {
    expect(outOfFolder({ f: true }, "f", "t")).toEqual({ "mailboxIds/f": null, "mailboxIds/t": true });
    expect(outOfFolder({ f: true, inbox: true }, "f", "t")).toEqual({ "mailboxIds/f": null });
  });
});
