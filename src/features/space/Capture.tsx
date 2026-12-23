import { Dialog } from "@uwusuite/design";
import { useT } from "@/i18n";
import { CaptureBar } from "./CaptureBar";
import { useSpaceUi } from "./state";

/** Quick capture from anywhere (Q, the "+"): the capture bar in a dialog, closing once it saved. */
export function CaptureDialog() {
  const { t } = useT();
  const open = useSpaceUi((s) => s.captureOpen);
  const close = () => useSpaceUi.setState({ captureOpen: false });
  return open ? (
    <Dialog open onClose={close} title={t("space.capture")} width="md">
      <div className="px-6 pt-1 pb-5">
        <CaptureBar autoFocus onDone={close} />
      </div>
    </Dialog>
  ) : null;
}
