import { describe, expect, it } from "vitest";
import type { SpaceTask } from "@/backend/types";
import { bucketOf, movePatch, nestTasks } from "./space";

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
