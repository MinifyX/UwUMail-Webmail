import { describe, expect, it } from "vitest";
import type { Folder, Message } from "@/backend/types";
import { movableMessages } from "./movable";

const folders = ["inbox", "sent", "drafts", "trash"].map((role) => ({ id: role, role })) as Folder[];
const message = (folderId: string) => ({ id: folderId, folderId, flags: { draft: folderId === "drafts" } }) as Message;
const all = ["inbox", "sent", "drafts", "trash"].map(message);
const ids = (messages: Message[]) => messages.map((m) => m.id);

describe("movableMessages", () => {
  it("leaves sent mail, drafts and the trash where they are", () => {
    expect(ids(movableMessages(all, folders, { kind: "unified", role: "inbox" }))).toEqual(["inbox"]);
  });

  it("takes along what lies in the folder on screen", () => {
    expect(ids(movableMessages(all, folders, { kind: "folder", accountId: "a", folderId: "trash" }))).toEqual([
      "inbox",
      "trash",
    ]);
    expect(ids(movableMessages(all, folders, { kind: "unified", role: "sent" }))).toEqual(["inbox", "sent"]);
  });

  it("still moves a conversation of nothing but sent mail", () => {
    const own = [message("sent"), message("drafts")];
    expect(ids(movableMessages(own, folders, { kind: "label", keyword: "x" }))).toEqual(["sent"]);
    expect(ids(movableMessages([message("trash")], folders, { kind: "label", keyword: "x" }))).toEqual(["trash"]);
  });
});
