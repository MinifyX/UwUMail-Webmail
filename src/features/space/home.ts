import type { SpaceTask } from "@/backend/types";
import { addDays } from "@/lib/calendarDates";
import { dueDay } from "@/lib/space";

/**
 * What is due today: the "Für heute" list, anything due today or earlier, and tasks whose reminder
 * rings today. Overdue first, each task once.
 */
export function dueToday(tasks: SpaceTask[], today: string): SpaceTask[] {
  const due = tasks.filter((task) => {
    const day = dueDay(task.due);
    return task.bucket === "today" || (day !== null && day <= today) || dueDay(task.alert) === today;
  });
  const overdue = (task: SpaceTask) => (dueDay(task.due) ?? today) < today;
  // A stable sort: the rest keeps the server's order.
  return due.sort((a, b) => Number(overdue(b)) - Number(overdue(a)));
}

/** Tasks due from tomorrow on for `days` days, by due value. */
export function upcoming(tasks: SpaceTask[], today: string, days = 7): SpaceTask[] {
  const from = addDays(today, 1);
  const to = addDays(today, days);
  return tasks
    .filter((task) => {
      const day = dueDay(task.due);
      return day !== null && day >= from && day <= to;
    })
    .sort((a, b) => a.due!.localeCompare(b.due!));
}
