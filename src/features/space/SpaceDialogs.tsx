import { useMemo } from "react";
import { useHotkeys } from "@/lib/hotkeys";
import { CaptureDialog } from "./Capture";
import { NoteEditorDialog } from "./Notes";
import { openCapture } from "./state";
import { TaskEditorDialog } from "./Tasks";

/** Space's dialogs, and Q for quick capture from anywhere in the app. */
export function SpaceDialogs() {
  useHotkeys(useMemo(() => ({ q: openCapture }), []));
  return (
    <>
      <CaptureDialog />
      <TaskEditorDialog />
      <NoteEditorDialog />
    </>
  );
}
