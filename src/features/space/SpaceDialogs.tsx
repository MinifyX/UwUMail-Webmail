import { useEffect, useMemo } from "react";
import { backend } from "@/backend/backend";
import { translate } from "@/i18n";
import { useHotkeys } from "@/lib/hotkeys";
import { toast } from "@/state/toasts";
import { CaptureDialog } from "./Capture";
import { NoteEditorDialog } from "./Notes";
import { SortWatcher } from "./Sorted";
import { openCapture, openSpaceTask } from "./state";
import { TaskEditorDialog } from "./Tasks";

/**
 * Space's dialogs, the watch over notes being sorted, reminders while the webmail is open, and Q
 * for quick capture from anywhere in the app.
 */
export function SpaceDialogs() {
  useHotkeys(useMemo(() => ({ q: openCapture }), []));
  useEffect(
    () =>
      backend().subscribe((event) => {
        if (event.type !== "space:reminder") return;
        // Stays until it is seen: a reminder that goes by unnoticed is no reminder.
        toast(
          translate("space.reminder.toast", { title: event.title || translate("space.task.untitled") }),
          "info",
          undefined,
          {
            duration: 60_000,
            action: { label: translate("space.reminder.open"), run: () => openSpaceTask(event.taskId) },
          },
        );
      }),
    [],
  );
  return (
    <>
      <CaptureDialog />
      <TaskEditorDialog />
      <NoteEditorDialog />
      <SortWatcher />
    </>
  );
}
