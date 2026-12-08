import { describe, expect, it } from "vitest";
import { aiDraftOf, asStatus, eventChanges, mcpOptionsFrom, MCP, toApproval, toApprovals, toDetails } from "./mcp";
import { toMessage } from "./convert";

const session = (account: Record<string, unknown> | undefined, announced = true) => ({
  capabilities: announced ? { [MCP]: {} } : {},
  accountId: "a1",
  accounts: { a1: { accountCapabilities: account ? { [MCP]: account } : {} } },
});

describe("mcpOptionsFrom", () => {
  it("reads the own account's capability", () => {
    expect(mcpOptionsFrom(session({ enabled: true, approvalTtlSecs: 3600 }))).toEqual({
      enabled: true,
      approvalTtlSecs: 3600,
    });
    expect(mcpOptionsFrom(session({ enabled: false }))).toEqual({ enabled: false, approvalTtlSecs: 86_400 });
  });

  it("is null on servers without it, and for an account it doesn't name", () => {
    expect(mcpOptionsFrom(session(undefined))).toBeNull();
    expect(mcpOptionsFrom(session({ enabled: true }, false))).toBeNull();
  });
});

describe("toApproval", () => {
  const send = {
    id: "q17",
    connectionId: "p12",
    connectionName: "Claude",
    kind: "send",
    status: "pending",
    summary: "Claude wants to send a mail to sam@example.net: Re: Invoice 1234",
    details: {
      emailId: "e9",
      from: { name: "Nyu", email: "nyu@example.org" },
      sendAs: "alias",
      to: [{ name: "Sam", email: "sam@example.net", known: true }, { email: "x@example.com" }, { name: "no address" }],
      cc: [],
      bcc: [{ name: null, email: "hidden@example.com", known: false }],
      subject: "Re: Invoice 1234",
      text: "Hi <b>Sam</b>,\n<script>alert(1)</script>",
      attachments: [{ name: "a.pdf", type: "application/pdf", size: 1200 }, "nonsense"],
    },
    createdAt: "2026-12-07T10:00:00Z",
    expiresAt: "2026-12-08T10:00:00Z",
    decidedAt: null,
    outcome: null,
  };

  it("reads a send approval with every recipient and the whole text as it is", () => {
    const approval = toApproval(send)!;
    expect(approval).toMatchObject({ id: "q17", connectionName: "Claude", kind: "send", status: "pending" });
    expect(approval.details).toEqual({
      kind: "send",
      emailId: "e9",
      from: { name: "Nyu", email: "nyu@example.org" },
      sendAs: "alias",
      to: [
        { name: "Sam", email: "sam@example.net", known: true },
        { name: null, email: "x@example.com", known: false },
      ],
      cc: [],
      bcc: [{ name: null, email: "hidden@example.com", known: false }],
      subject: "Re: Invoice 1234",
      // Plain text stays plain text: nothing is parsed, nothing is dropped.
      text: "Hi <b>Sam</b>,\n<script>alert(1)</script>",
      attachments: [{ name: "a.pdf", type: "application/pdf", size: 1200 }],
    });
  });

  it("reads the other kinds", () => {
    expect(
      toDetails("emptyTrash", {
        emails: [{ id: "e1", from: [{ name: "Shop", email: "s@shop.example" }], subject: "Sale", receivedAt: "x" }],
        count: 120,
      }),
    ).toEqual({
      kind: "emptyTrash",
      emails: [{ id: "e1", from: "Shop", subject: "Sale", receivedAt: "x" }],
      count: 120,
    });
    expect(
      toDetails("vacation", {
        isEnabled: true,
        fromDate: "2026-12-20T00:00:00Z",
        subject: "Away",
        textBody: "Back soon",
      }),
    ).toEqual({
      kind: "vacation",
      isEnabled: true,
      fromDate: "2026-12-20T00:00:00Z",
      toDate: null,
      subject: "Away",
      textBody: "Back soon",
    });
    expect(
      toDetails("respond", {
        title: "Lunch",
        start: "2026-12-09T12:00:00",
        duration: "PT1H",
        attendees: [{ email: "leni@example.net", known: true }],
        participation: "tentative",
      }),
    ).toMatchObject({
      kind: "respond",
      participation: "tentative",
      note: null,
      attendees: [{ known: true }],
      changes: null,
    });
    expect(toDetails("vacationOff", {})).toEqual({ kind: "vacationOff" });
    expect(toDetails("prmDelete", { entries: [{ id: "n1", kind: "note", contactName: "Leni" }] })).toEqual({
      kind: "prmDelete",
      entries: [{ id: "n1", kind: "note", contactName: "Leni", title: "", text: "" }],
    });
    expect(toDetails("teleport", { anything: 1 })).toEqual({ kind: "unknown" });
  });

  it("reads every change of a changed event, and nothing it can't read", () => {
    expect(
      toDetails("invite", {
        title: "Lunch",
        changes: [
          { property: "title", old: "Brunch", new: "Lunch" },
          { property: "locations", old: null, new: { l1: { name: "Café" } } },
          { property: "priority", old: 0, new: 5 },
        ],
      }),
    ).toMatchObject({
      kind: "invite",
      changes: [
        { property: "title", old: "Brunch", new: "Lunch" },
        { property: "locations", old: null, new: { l1: { name: "Café" } } },
        { property: "priority", old: 0, new: 5 },
      ],
    });
    expect(eventChanges(undefined)).toBeNull();
    expect(eventChanges(null)).toBeNull();
    for (const bad of [
      "title",
      { property: "title", old: "a", new: "b" },
      [],
      [null],
      [{ property: "title", old: "a" }],
      [{ property: "", old: "a", new: "b" }],
      [{ property: 3, old: "a", new: "b" }],
      [{ property: "title", old: "a", new: "b" }, ["start"]],
    ]) {
      expect(eventChanges(bad)).toBe("unreadable");
    }
  });

  it("drops what has no id and treats an unknown status as failed", () => {
    expect(toApprovals([send, { kind: "send" }, null])).toHaveLength(1);
    expect(asStatus("approved")).toBe("approved");
    expect(asStatus("weird")).toBe("failed");
  });
});

describe("AI drafts", () => {
  it("names the connection of a draft with $aiDraft, and nothing for others", () => {
    expect(aiDraftOf({ keywords: { $draft: true, $aidraft: true }, uwuAiDraft: { connectionName: "Claude" } })).toEqual(
      { connectionName: "Claude" },
    );
    expect(aiDraftOf({ keywords: { $aiDraft: true }, uwuAiDraft: null })).toEqual({ connectionName: "" });
    expect(aiDraftOf({ keywords: { $draft: true }, uwuAiDraft: { connectionName: "Claude" } })).toBeUndefined();
  });

  it("puts it on the message only while it is a draft", () => {
    const email = {
      id: "e1",
      threadId: "t1",
      mailboxIds: { d: true },
      keywords: { $draft: true, $aidraft: true, $notforai: true },
      receivedAt: "2026-12-07T10:00:00Z",
      uwuAiDraft: { connectionName: "Claude" },
    };
    const message = toMessage(email, "a1", new Map());
    expect(message.aiDraft).toEqual({ connectionName: "Claude" });
    // "Not for AI" is a label, the other `$` keywords are not.
    expect(message.keywords).toEqual(["$notforai"]);
    expect(toMessage({ ...email, keywords: { $aidraft: true } }, "a1", new Map()).aiDraft).toBeUndefined();
  });
});
