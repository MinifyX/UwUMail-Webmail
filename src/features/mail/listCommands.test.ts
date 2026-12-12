import { describe, expect, it } from "vitest";
import type { ThreadSummary } from "@/backend/types";
import { listCommands, menuOrder } from "./listCommands";

const t = (key: string) => key;
const all = { shared: false, markSeen: true, flag: true, remove: true, archive: true, spam: true };
const where = { rights: all, isTrash: false, isJunk: false, isSnoozed: false, isDrafts: false, hasLabels: true };
const thread = (id: string, patch: Partial<ThreadSummary> = {}) =>
  ({ id, unreadCount: 0, flagged: false, ...patch }) as ThreadSummary;
const ids = (targets: ThreadSummary[], w = where) => listCommands(targets, w, t).map((command) => command.id);

describe("listCommands", () => {
  it("offers answering only for one conversation that is no draft", () => {
    expect(ids([thread("a")]).slice(0, 3)).toEqual(["reply", "replyAll", "forward"]);
    expect(ids([thread("a"), thread("b")])).not.toContain("reply");
    expect(ids([thread("a")], { ...where, isDrafts: true })).not.toContain("forward");
  });

  it("follows the folder's rights", () => {
    const readOnly = { ...all, markSeen: false, flag: false, remove: false, archive: false, spam: false, shared: true };
    expect(ids([thread("a")], { ...where, rights: readOnly })).toEqual(["reply", "replyAll", "forward"]);
  });

  it("says what read and flag will do for the whole selection", () => {
    const labels = (targets: ThreadSummary[]) => listCommands(targets, where, t).map((command) => command.label);
    expect(labels([thread("a", { unreadCount: 1, flagged: true }), thread("b")])).toEqual(
      expect.arrayContaining(["list.markRead", "reader.flag"]),
    );
    expect(labels([thread("a", { flagged: true })])).toEqual(
      expect.arrayContaining(["reader.markUnread", "reader.unflag"]),
    );
  });

  it("puts delete last in the menu and leaves the labels to their own section", () => {
    const order = menuOrder(listCommands([thread("a")], where, t)).map((command) => command.id);
    expect(order.at(-1)).toBe("trash");
    expect(order).not.toContain("labels");
  });
});
