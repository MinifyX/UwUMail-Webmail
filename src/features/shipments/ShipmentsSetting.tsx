import { Button, Dialog, IconButton, ICONS, Toggle } from "@uwusuite/design";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { backend } from "@/backend/backend";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import {
  setShipmentsEnabled,
  useIgnoredSenders,
  useLearnedSenders,
  useShipmentActions,
  useShipmentsSupport,
} from "./useShipments";
import type { IgnoredSender } from "@/backend/types";

const ARCHIVE_SETTING = "shipmentArchive";

/**
 * The account's switch for parcels, only where the server offers them. Off deletes the parcels
 * the server found, so it asks first.
 */
export function ShipmentsSetting() {
  const { t } = useT();
  const client = useQueryClient();
  const { data: support } = useShipmentsSupport();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const { data: ignored = [] } = useIgnoredSenders(!!support?.enabled);
  const { data: learned = [] } = useLearnedSenders();
  const actions = useShipmentActions();
  // Tracking mail is kept in the Archive once its parcel is gone unless switched off (server default on).
  const archiveKey = [...queryKeys.shipments, "archive"];
  const { data: archive = true } = useQuery({
    queryKey: archiveKey,
    queryFn: async () => (await backend().loadUserSettings()).values[ARCHIVE_SETTING] !== "off",
    enabled: !!support?.enabled,
  });
  if (!support?.offered) return null;

  const saveArchive = async (on: boolean) => {
    const outcome = await backend().saveUserSettings({ [ARCHIVE_SETTING]: on ? "on" : "off" });
    if (!outcome.ok) toast(t("shipments.error.generic"), "error");
    await client.invalidateQueries({ queryKey: archiveKey });
  };

  const change = async (on: boolean) => {
    setAsking(false);
    setBusy(true);
    await setShipmentsEnabled(client, on);
    setBusy(false);
  };

  return (
    <div className="border-b border-hairline py-4 last:border-0">
      <Toggle
        checked={support.enabled}
        disabled={busy}
        onChange={(on) => (on ? void change(true) : setAsking(true))}
        label={t("settings.shipments")}
        description={t("settings.shipmentsDesc")}
      />
      {support.enabled && (
        <div className="mt-3">
          <Toggle
            checked={archive}
            onChange={(on) => void saveArchive(on)}
            label={t("settings.shipmentsArchive")}
            description={t("settings.shipmentsArchiveDesc")}
          />
        </div>
      )}
      {support.enabled && (
        <SenderList
          entries={learned}
          title={t("shipments.learned.title")}
          hint={t("shipments.learned.hint")}
          removeLabel={(sender) => t("shipments.learned.remove", { sender })}
          onRemove={(id) => void actions.unlearn(id)}
        />
      )}
      {support.enabled && (
        <SenderList
          entries={ignored}
          title={t("shipments.ignored.title")}
          hint={t("shipments.ignored.hint")}
          removeLabel={(sender) => t("shipments.ignored.remove", { sender })}
          onRemove={(id) => void actions.unignore(id)}
        />
      )}
      <Dialog open={asking} onClose={() => setAsking(false)} width="sm" labelledBy={titleId}>
        {asking && (
          <div className="flex flex-col items-center gap-3 px-6 pt-2 pb-6 text-center">
            <NyuScene name="goodbye" className="h-24 w-auto" />
            <h2 id={titleId} className="text-section font-extrabold text-balance">
              {t("settings.shipmentsOffTitle")}
            </h2>
            <p className="text-meta text-muted">{t("settings.shipmentsOffBody")}</p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button variant="primary" autoFocus onClick={() => setAsking(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="danger" onClick={() => void change(false)}>
                {t("settings.shipmentsOff")}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** Senders the person decided about once, each with a button to take it back. */
function SenderList({
  entries,
  title,
  hint,
  removeLabel,
  onRemove,
}: {
  entries: IgnoredSender[];
  title: string;
  hint: string;
  removeLabel: (sender: string) => string;
  onRemove: (id: string) => void;
}) {
  const listId = useId();
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby={listId} className="mt-3 flex flex-col gap-1.5">
      <h3 id={listId} className="text-meta font-semibold">
        {title}
      </h3>
      <p className="text-meta text-muted">{hint}</p>
      <ul className="flex flex-col">
        {entries.map((entry) => (
          <li key={entry.id} className="flex items-center gap-2">
            <span className="selectable min-w-0 flex-1 truncate text-reading">{entry.sender}</span>
            <IconButton icon={ICONS.close} label={removeLabel(entry.sender)} onClick={() => onRemove(entry.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
