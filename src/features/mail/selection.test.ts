import { describe, expect, it } from "vitest";
import type { Folder, FolderRights } from "@/backend/types";
import { takesThreadDrag, type ThreadDrag } from "./selection";

const folder = (id: string, extra: Partial<Folder> = {}): Folder => ({
  id,
  accountId: "a1",
  name: id,
  path: id,
  role: null,
  parentId: null,
  selectable: true,
  unread: 0,
  total: 0,
  ...extra,
});

const drag = (from: ThreadDrag["from"], accountId = "a1"): ThreadDrag => ({
  threads: [{ id: "t1", accountId }],
  from,
});

describe("takesThreadDrag", () => {
  it("takes mail into another folder of the same account", () => {
    expect(takesThreadDrag(drag({ folderId: "inbox" }), folder("archive"), "a1")).toBe(true);
  });

  it("refuses the folder the mail is in, also the inbox of All inboxes", () => {
    expect(takesThreadDrag(drag({ folderId: "archive" }), folder("archive"), "a1")).toBe(false);
    expect(takesThreadDrag(drag({ role: "inbox" }), folder("in", { role: "inbox" }), "a1")).toBe(false);
  });

  it("refuses containers, read-only shares and other accounts", () => {
    expect(takesThreadDrag(drag({}), folder("root", { selectable: false }), "a1")).toBe(false);
    const readOnly = { mayAddItems: false } as FolderRights;
    expect(takesThreadDrag(drag({}), folder("team", { shared: true, rights: readOnly }), "a1")).toBe(false);
    expect(takesThreadDrag(drag({}, "a2"), folder("archive"), "a1")).toBe(false);
  });
});
