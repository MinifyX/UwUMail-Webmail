import { Button, ICONS, TextInput, Toggle } from "@uwusuite/design";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { backend } from "@/backend/backend";
import type { UwuDocsPatch } from "@/backend/types";
import { useT } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { Row } from "../settings/Row";
import { useUwuDocs, uwudocsErrorText } from "./useUwuDocs";

/** Pairing with UwUDocs by the code it shows, the receipt switch and the link's state. */
export function UwuDocsSettings() {
  const { t, i18n } = useT();
  const client = useQueryClient();
  const { data: link } = useUwuDocs();
  const [code, setCode] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const codeId = useId();
  const urlId = useId();
  const codeHintId = useId();
  const urlHintId = useId();
  if (!link) return null;

  const save = async (patch: UwuDocsPatch) => {
    setBusy(true);
    try {
      client.setQueryData(queryKeys.uwudocs, await backend().setUwuDocs(patch));
      return true;
    } catch (error) {
      toast(uwudocsErrorText(error), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const address = url.trim();
    if (await save({ code: code.trim(), ...(address ? { url: address } : {}) })) {
      setCode("");
      setUrl("");
    }
  };

  if (!link.connected) {
    return (
      <form onSubmit={(event) => void connect(event)} className="flex flex-col gap-3 py-4">
        <p className="text-meta text-muted">{t("uwudocs.intro")}</p>
        <div className="flex flex-col gap-1">
          <label htmlFor={codeId} className="text-body font-semibold">
            {t("uwudocs.code")}
          </label>
          <TextInput
            id={codeId}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            required
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={codeHintId}
          />
          <p id={codeHintId} className="text-meta text-muted">
            {t("uwudocs.codeHint")}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={urlId} className="text-body font-semibold">
            {t("uwudocs.url")}
          </label>
          <TextInput
            id={urlId}
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={urlHintId}
          />
          <p id={urlHintId} className="text-meta text-muted">
            {t("uwudocs.urlHint")}
          </p>
        </div>
        <div>
          <Button type="submit" variant="primary" icon={ICONS.connect} busy={busy} disabled={!code.trim()}>
            {t("uwudocs.connect")}
          </Button>
        </div>
      </form>
    );
  }

  const time = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <>
      <Row label={t("uwudocs.connected", { url: link.url ?? "" })} description={t("uwudocs.intro")}>
        {link.lastSentAt && (
          <p className="text-meta text-muted">{t("uwudocs.lastSent", { time: time(link.lastSentAt) })}</p>
        )}
        {link.lastError && (
          <p role="status" className="text-meta text-danger-ink">
            {t("uwudocs.lastError", { error: link.lastError })}
          </p>
        )}
        <div>
          <Button variant="danger" icon={ICONS.disconnect} busy={busy} onClick={() => void save({ disconnect: true })}>
            {t("uwudocs.disconnect")}
          </Button>
        </div>
      </Row>
      <div className="border-b border-hairline py-4 last:border-0">
        <Toggle
          checked={link.autoReceipts}
          disabled={busy}
          onChange={(autoReceipts) => void save({ autoReceipts })}
          label={t("uwudocs.autoReceipts")}
          description={t("uwudocs.autoReceiptsDesc")}
        />
      </div>
    </>
  );
}
