import { beforeEach, describe, expect, it } from "vitest";
import { clearLocalDraft, loadLocalDraft, markLocalDraftSaved, saveLocalDraft } from "./localDraft";

const KEY = "uwumail.phoneDraft.c1";

function writeDraft(copyId = "c1") {
  saveLocalDraft({
    mode: "reply",
    accountId: "a",
    to: [{ email: "friend@example.org" }],
    cc: [],
    bcc: [{ email: "secret@example.org" }],
    subject: "Private",
    html: "<p>Only for me</p><blockquote>The quoted mail</blockquote>",
    inReplyTo: "m1",
    copyId,
    savedToServer: false,
  });
}

beforeEach(() => localStorage.clear());

describe("the draft kept on this device", () => {
  it("keeps only the draft's id once it is in the Drafts folder", () => {
    writeDraft();
    markLocalDraftSaved("c1", "key@example.org", "e7");
    const raw = localStorage.getItem(KEY)!;
    expect(raw).not.toContain("friend@example.org");
    expect(raw).not.toContain("secret@example.org");
    expect(raw).not.toContain("Private");
    expect(raw).not.toContain("quoted mail");
    expect(loadLocalDraft()).toMatchObject({ emailId: "e7", draftKey: "key@example.org", savedToServer: true });
  });

  it("keeps the whole copy when the backend names no id", () => {
    writeDraft();
    markLocalDraftSaved("c1", "key@example.org");
    expect(loadLocalDraft()).toMatchObject({ subject: "Private", savedToServer: true, draftKey: "key@example.org" });
  });

  it("keeps two composers' drafts apart", () => {
    writeDraft("c1");
    writeDraft("c2");
    markLocalDraftSaved("c1", "key@example.org", "e7");
    expect(loadLocalDraft({ unsaved: true })).toMatchObject({ copyId: "c2", subject: "Private" });
    clearLocalDraft("c2");
    expect(loadLocalDraft({ unsaved: true })).toBeNull();
    expect(loadLocalDraft()).toMatchObject({ copyId: "c1", emailId: "e7" });
    writeDraft("c3");
    clearLocalDraft();
    expect(localStorage.length).toBe(0);
  });

  it("still finds the copy an older version kept", () => {
    localStorage.setItem("uwumail.phoneDraft", JSON.stringify({ to: [], cc: [], bcc: [], subject: "Old", html: "" }));
    expect(loadLocalDraft()).toMatchObject({ subject: "Old", copyId: "" });
    clearLocalDraft("");
    expect(loadLocalDraft()).toBeNull();
  });

  it("brings back nothing for an empty copy", () => {
    saveLocalDraft({ mode: "new", accountId: "a", to: [], cc: [], bcc: [], subject: "", html: "<p><br></p>" });
    expect(loadLocalDraft()).toBeNull();
  });
});
