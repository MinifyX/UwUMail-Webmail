import { describe, expect, it } from "vitest";
import type { SpaceTask } from "@/backend/types";
import { dueToday, upcoming } from "./home";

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

describe("dueToday", () => {
  it("takes today's list, due and reminders today, overdue first and each once", () => {
    const tasks = [
      task("list", { bucket: "today" }),
      task("due", { due: "2026-12-20T14:00:00", bucket: "today" }),
      task("late", { due: "2026-12-18", bucket: "today" }),
      task("ring", { bucket: "someday", alert: "2026-12-20T09:00:00" }),
      task("ringTomorrow", { bucket: "someday", alert: "2026-12-21T09:00:00" }),
      task("later", { due: "2026-12-22", bucket: "planned" }),
    ];
    expect(dueToday(tasks, TODAY).map((t) => t.id)).toEqual(["late", "list", "due", "ring"]);
  });
});

describe("upcoming", () => {
  it("takes the next seven days from tomorrow, by due", () => {
    const tasks = [
      task("today", { due: "2026-12-20", bucket: "today" }),
      task("b", { due: "2026-12-23T10:00:00", bucket: "planned" }),
      task("a", { due: "2026-12-21", bucket: "planned" }),
      task("week", { due: "2026-12-27", bucket: "planned" }),
      task("far", { due: "2026-12-28", bucket: "planned" }),
      task("none", { bucket: "someday" }),
    ];
    expect(upcoming(tasks, TODAY).map((t) => t.id)).toEqual(["a", "b", "week"]);
  });
});
