import { Button, Dialog, TextArea } from "@uwusuite/design";
import { useId, useState } from "react";
import { useT } from "@/i18n";
import { toast } from "@/state/toasts";
import { useSpaceUi } from "./state";
import { useSpaceActions, useSpaceSupport } from "./useSpace";

/** One field, open at once: Enter stores the raw text in the inbox, Shift+Enter starts a new line. */
export function CaptureDialog() {
  const open = useSpaceUi((s) => s.captureOpen);
  return open ? <Capture onClose={() => useSpaceUi.setState({ captureOpen: false })} /> : null;
}

function Capture({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const actions = useSpaceActions();
  const { data: support } = useSpaceSupport();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const hintId = useId();
  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const id = await actions.capture(text);
    setBusy(false);
    if (id === undefined) return;
    toast(t("space.captured"), "success");
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("space.capture")}
      width="md"
      describedBy={hintId}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" busy={busy} disabled={!text.trim()} onClick={() => void save()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2 px-6 pt-1 pb-5">
        <TextArea
          autoFocus
          rows={3}
          value={text}
          maxLength={support?.maxTextChars}
          aria-label={t("space.capture")}
          placeholder={t("space.capturePlaceholder")}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void save();
            }
          }}
          className="min-h-24 resize-y py-2.5"
        />
        <p id={hintId} className="text-meta text-muted">
          {t("space.captureHint")}
        </p>
      </div>
    </Dialog>
  );
}
