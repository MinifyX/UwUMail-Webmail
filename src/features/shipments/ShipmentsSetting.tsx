import { Button, Dialog, IconButton, ICONS, Toggle } from "@uwusuite/design";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { backend } from "@/backend/backend";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { setShipmentsEnabled, useIgnoredSenders, useShipmentActions, useShipmentsSupport } from "./useShipments";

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
  const listId = useId();
  const { data: ignored = [] } = useIgnoredSenders(!!support?.enabled);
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
      {support.enabled && ignored.length > 0 && (
        <section aria-labelledby={listId} className="mt-3 flex flex-col gap-1.5">
          <h3 id={listId} className="text-meta font-semibold">
            {t("shipments.ignored.title")}
          </h3>
          <p className="text-meta text-muted">{t("shipments.ignored.hint")}</p>
          <ul className="flex flex-col">
            {ignored.map((entry) => (
              <li key={entry.id} className="flex items-center gap-2">
                <span className="selectable min-w-0 flex-1 truncate text-reading">{entry.sender}</span>
                <IconButton
                  icon={ICONS.close}
                  label={t("shipments.ignored.remove", { sender: entry.sender })}
                  onClick={() => void actions.unignore(entry.id)}
                />
              </li>
            ))}
          </ul>
        </section>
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
