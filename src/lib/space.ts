import type { SpaceBucket, SpaceTask, SpaceTaskInput } from "@/backend/types";
import { dateOf, zonedWall } from "./calendarDates";

/** How many of each kind a list loads; more are not shown (no paging yet). */
export const SPACE_LIST_LIMIT = 1000;

/** Today in the account's zone, the one the server reads buckets in (UTC without one, like the server). */
export const todayIn = (zone: string | null | undefined, now = Date.now()): string =>
  dateOf(zonedWall(now, zone || "UTC"));

/** The day of a due value: "YYYY-MM-DD" or the date of "YYYY-MM-DDTHH:MM:SS". */
export const dueDay = (due: string | null): string | null => (due ? due.slice(0, 10) : null);

/**
 * The bucket a task reads as, the way the server works it out: due today or earlier is today,
 * else the kept bucket (today, soon, someday), else a due date is planned, else the inbox.
 */
export function bucketOf(due: string | null, kept: SpaceBucket | null, today: string): SpaceBucket {
  const day = dueDay(due);
  if (day && day <= today) return "today";
  if (kept === "today" || kept === "soon" || kept === "someday") return kept;
  return day ? "planned" : "inbox";
}

/**
 * What moving a task to `bucket` writes: the server refuses a bucket the task wouldn't then read
 * as, so a due date that would pull it elsewhere goes. Planned needs a date: tomorrow when it has none.
 */
export function movePatch(task: Pick<SpaceTask, "due">, bucket: SpaceBucket, today: string): SpaceTaskInput {
  const day = dueDay(task.due);
  switch (bucket) {
    case "inbox":
      return { bucket, due: null };
    case "planned":
      return { bucket, due: day && day > today ? task.due : addDay(today) };
    case "today":
      return { bucket };
    default:
      return day && day <= today ? { bucket, due: null } : { bucket };
  }
}

/**
 * What the task editor writes for a due value and the bucket picked: the bucket only for a new
 * task or a changed one. `reads` is where the task then lands, `dropsDate` when the bucket can't
 * keep the date given.
 */
export function editPatch(
  task: Pick<SpaceTask, "bucket"> | undefined,
  due: string | null,
  bucket: SpaceBucket,
  today: string,
): { patch: SpaceTaskInput; reads: SpaceBucket; dropsDate: boolean } {
  const patch: SpaceTaskInput = { due };
  if (!task || bucket !== task.bucket) Object.assign(patch, movePatch({ due }, bucket, today));
  const kept = patch.bucket ?? task!.bucket;
  const next = patch.due ?? null;
  return {
    patch,
    reads: bucketOf(next, kept === "inbox" || kept === "planned" ? null : kept, today),
    dropsDate: due !== null && next === null,
  };
}

function addDay(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** A task with its open sub-tasks that are in the same view. */
export interface TaskNode {
  task: SpaceTask;
  children: SpaceTask[];
}

/** The tasks of a view, each sub-task under its parent when the parent is there too. */
export function nestTasks(tasks: SpaceTask[]): TaskNode[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const shown = new Set(byId.keys());
  const nodes = new Map<string, TaskNode>();
  const top: TaskNode[] = [];
  for (const task of tasks) {
    if (task.parentId && shown.has(task.parentId)) continue;
    const node = { task, children: [] };
    nodes.set(task.id, node);
    top.push(node);
  }
  for (const task of tasks) {
    if (task.parentId && shown.has(task.parentId)) nodes.get(rootOf(task, byId))?.children.push(task);
  }
  return top;
}

/** The top task above a sub-sub-task, so deeper levels show flat under it. */
function rootOf(task: SpaceTask, byId: Map<string, SpaceTask>): string {
  let current = task;
  for (let depth = 0; depth < 50 && current.parentId && byId.has(current.parentId); depth++)
    current = byId.get(current.parentId)!;
  return current.id;
}
