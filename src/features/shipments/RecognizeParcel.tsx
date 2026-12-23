import { Button, Dialog, Toggle } from "@uwusuite/design";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { create } from "zustand";
import { backend } from "@/backend/backend";
import type { Message, ShipmentCarrier } from "@/backend/types";
import { translate, useT } from "@/i18n";
import { displayName } from "@/lib/format";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { AddShipment } from "./ShipmentsView";
import { shipmentErrorText, showShipment, useShipmentsSupport } from "./useShipments";

interface RecognizeState {
  /** The mail "Als Paket erkennen" was chosen for, while its question shows. */
  asking: Message | null;
  /** Nothing found in it: the "Sendung hinzufügen" dialog, filled in from the mail. */
  adding: { emailId: string; title: string; carrier: ShipmentCarrier | null; learned: boolean } | null;
}

const useRecognize = create<RecognizeState>()(() => ({ asking: null, adding: null }));

/** Starts "Als Paket erkennen" for one mail; the question comes up over the reader. */
export function recognizeParcel(message: Message) {
  useRecognize.setState({ asking: message });
}

/** Whether the server can read one mail for a parcel on request; older servers hide the item. */
export function useCanRecognizeParcel() {
  const { data } = useShipmentsSupport();
  return data?.enabled === true && data.detect;
}

/** Asks the server, says what came of it with an undo, or opens the add dialog filled in. */
export async function runRecognize(message: Message, learnSender: boolean, refresh: () => Promise<unknown>) {
  try {
    const result = await backend().detectShipment(message.id, learnSender);
    await refresh();
    if (!result.shipmentId) {
      useRecognize.setState({
        adding: {
          emailId: message.id,
          title: result.merchant ?? displayName(message.from),
          carrier: result.carrier,
          learned: result.learnedSender !== null,
        },
      });
      return;
    }
    toast(
      translate(result.created ? "shipments.recognize.created" : "shipments.recognize.merged"),
      "success",
      undefined,
      {
        action: {
          label: translate("shipments.undo"),
          run: () =>
            void backend()
              .undoDetectShipment(message.id, result.learnedSender !== null)
              .then(refresh)
              .then(() => toast(translate("shipments.recognize.undone"), "info"))
              .catch((error: unknown) => toast(shipmentErrorText(error), "error")),
        },
      },
    );
  } catch (error) {
    toast(shipmentErrorText(error), "error");
  }
}

/** The question before reading the mail, and the add dialog when it held no parcel number. */
export function RecognizeParcelDialogs() {
  const { t } = useT();
  const client = useQueryClient();
  const asking = useRecognize((s) => s.asking);
  const adding = useRecognize((s) => s.adding);
  const [learn, setLearn] = useState(true);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const refresh = () => client.invalidateQueries({ queryKey: queryKeys.shipments });
  const close = () => {
    useRecognize.setState({ asking: null });
    setLearn(true);
  };
  const start = async () => {
    if (!asking) return;
    setBusy(true);
    await runRecognize(asking, learn, refresh);
    setBusy(false);
    close();
  };

  return (
    <>
      <Dialog
        open={asking !== null}
        onClose={close}
        width="sm"
        labelledBy={titleId}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" busy={busy} onClick={() => void start()}>
              {t("shipments.recognize.start")}
            </Button>
          </>
        }
      >
        {asking && (
          <div className="flex flex-col gap-4 px-6 pt-5 pb-2">
            <h2 id={titleId} className="text-section font-extrabold">
              {t("shipments.recognize.title")}
            </h2>
            <p className="text-meta text-muted">{t("shipments.recognize.body")}</p>
            <Toggle
              checked={learn}
              onChange={setLearn}
              label={t("shipments.recognize.learn")}
              description={t("shipments.recognize.learnHint", { sender: asking.from.email })}
            />
          </div>
        )}
      </Dialog>
      {adding && (
        <AddShipment
          key={adding.emailId}
          open
          prefill={adding}
          onClose={() => {
            // Cancelled: the sender was only learned for this parcel, so it is not kept either.
            const cancelled = useRecognize.getState().adding;
            useRecognize.setState({ adding: null });
            if (cancelled?.learned)
              void backend()
                .undoDetectShipment(cancelled.emailId, true)
                .then(refresh)
                .catch((error: unknown) => toast(shipmentErrorText(error), "error"));
          }}
          onAdded={(id) => {
            useRecognize.setState({ adding: null });
            if (id)
              toast(t("shipments.recognize.added"), "success", undefined, {
                action: { label: t("shipments.recognize.show"), run: () => showShipment(id) },
              });
          }}
        />
      )}
    </>
  );
}
