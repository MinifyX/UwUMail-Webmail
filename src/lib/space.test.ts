import { describe, expect, it } from "vitest";
import type { SpaceTask } from "@/backend/types";
import { bucketOf, editPatch, movePatch, nestTasks, todayIn } from "./space";

const TODAY = "2026-12-20";

const task = (id: string, patch: Partial<SpaceTask> = {}): SpaceTask => ({
  id,
  title: id,
  notes: "",
  due: null,
  bucket: "inbox",
  done: false,
  order: null,
  parentId: null,
  alert: null,
  completedAt: null,
  links: [],
  updatedAt: "",
  ...patch,
});

describe("bucketOf", () => {
  it("reads like the server", () => {
    expect(bucketOf("2026-12-19", "someday", TODAY)).toBe("today");
    expect(bucketOf("2026-12-20T09:00:00", null, TODAY)).toBe("today");
    expect(bucketOf("2026-12-24", "soon", TODAY)).toBe("soon");
    expect(bucketOf("2026-12-24", null, TODAY)).toBe("planned");
    expect(bucketOf(null, null, TODAY)).toBe("inbox");
  });
});

describe("movePatch", () => {
  it("writes only what the server then reads back as the bucket", () => {
    for (const due of [null, "2026-12-18", "2026-12-30"]) {
      for (const bucket of ["inbox", "today", "soon", "planned", "someday"] as const) {
        const patch = movePatch({ due }, bucket, TODAY);
        const next = patch.due === undefined ? due : patch.due;
        const kept = bucket === "inbox" || bucket === "planned" ? null : bucket;
        expect(bucketOf(next, kept, TODAY), `${due} → ${bucket}`).toBe(bucket);
      }
    }
  });

  it("gives a planned task without a date tomorrow", () => {
    expect(movePatch({ due: null }, "planned", TODAY)).toEqual({ bucket: "planned", due: "2026-12-21" });
  });
});

describe("editPatch", () => {
  it("says when the picked bucket drops the date, or the date pulls the task elsewhere", () => {
    // Due today, moved to someday or soon: the date goes.
    expect(editPatch({ bucket: "today" }, TODAY, "someday", TODAY)).toMatchObject({
      patch: { bucket: "someday", due: null },
      reads: "someday",
      dropsDate: true,
    });
    expect(editPatch({ bucket: "today" }, "2026-12-19", "soon", TODAY).dropsDate).toBe(true);
    expect(editPatch(undefined, "2026-12-24", "inbox", TODAY).dropsDate).toBe(true);
    // Later dates stay in soon.
    expect(editPatch({ bucket: "today" }, "2026-12-24", "soon", TODAY)).toMatchObject({
      reads: "soon",
      dropsDate: false,
    });
    // A planned task whose date is cleared, bucket left: it lands in the inbox.
    expect(editPatch({ bucket: "planned" }, null, "planned", TODAY)).toEqual({
      patch: { due: null },
      reads: "inbox",
      dropsDate: false,
    });
    // A someday task given today's date reads as today.
    expect(editPatch({ bucket: "someday" }, TODAY, "someday", TODAY).reads).toBe("today");
  });
});

describe("todayIn", () => {
  it("reads the day in the account's zone, UTC without one", () => {
    const at = Date.parse("2026-12-20T23:30:00Z");
    expect(todayIn("Europe/Berlin", at)).toBe("2026-12-21");
    expect(todayIn("America/New_York", at)).toBe("2026-12-20");
    expect(todayIn(null, at)).toBe("2026-12-20");
  });
});

describe("nestTasks", () => {
  it("puts sub-tasks under their parent when it is in the view, deeper ones flat under the top", () => {
    const nodes = nestTasks([
      task("a"),
      task("b", { parentId: "a" }),
      task("c", { parentId: "b" }),
      task("d", { parentId: "elsewhere" }),
    ]);
    expect(nodes.map((n) => [n.task.id, n.children.map((c) => c.id)])).toEqual([
      ["a", ["b", "c"]],
      ["d", []],
    ]);
  });
});
