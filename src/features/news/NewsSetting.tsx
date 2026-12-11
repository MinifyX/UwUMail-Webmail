import { Button, ICONS, Select } from "@uwusuite/design";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { backend } from "@/backend/backend";
import { NEWS_RETENTION_SETTING } from "@/backend/jmap/news";
import { useT } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { Row } from "../settings/Row";
import { newsErrorText, useNewsSupport } from "./useNews";

/** How long items stay, and the feeds as OPML in and out; only while the server has News on. */
export function NewsSetting() {
  const { t } = useT();
  const client = useQueryClient();
  const { data: support } = useNewsSupport();
  const selectId = useId();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"import" | "export" | null>(null);
  const { data: days } = useQuery({
    queryKey: [...queryKeys.news, "retention"],
    queryFn: async () => {
      const value = (await backend().loadUserSettings()).values[NEWS_RETENTION_SETTING];
      return typeof value === "number" ? value : null;
    },
    enabled: !!support,
  });
  if (!support) return null;

  const saveDays = async (value: number) => {
    const outcome = await backend().saveUserSettings({ [NEWS_RETENTION_SETTING]: value });
    if (!outcome.ok) toast(t("news.error.generic"), "error");
    await client.invalidateQueries({ queryKey: [...queryKeys.news, "retention"] });
  };

  const importFile = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy("import");
    try {
      const result = await backend().importNewsOpml(picked);
      toast(t("news.opml.imported", { count: result.created, skipped: result.skipped }), "success");
    } catch (error) {
      toast(newsErrorText(error), "error");
    } finally {
      setBusy(null);
      if (file.current) file.current.value = "";
    }
  };

  const exportFile = async () => {
    setBusy("export");
    try {
      const blob = await backend().exportNewsOpml();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "uwumail-news.opml";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (error) {
      toast(newsErrorText(error), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Row
        label={<label htmlFor={selectId}>{t("news.settings.retention")}</label>}
        description={t("news.settings.retentionDesc")}
      >
        <Select
          id={selectId}
          value={String(days ?? support.defaultRetentionDays)}
          onChange={(event) => void saveDays(Number(event.target.value))}
          className="max-w-60"
        >
          {support.retentionDays.map((value) => (
            <option key={value} value={value}>
              {t("news.settings.days", { count: value })}
            </option>
          ))}
        </Select>
      </Row>
      <Row label={t("news.settings.opml")} description={t("news.settings.opmlDesc")}>
        <div className="flex flex-wrap gap-2">
          <Button icon={ICONS.import} busy={busy === "import"} onClick={() => file.current?.click()}>
            {t("news.settings.import")}
          </Button>
          <Button icon={ICONS.export} busy={busy === "export"} onClick={() => void exportFile()}>
            {t("news.settings.export")}
          </Button>
          <input
            ref={file}
            type="file"
            accept=".opml,.xml,text/x-opml,text/xml,application/xml"
            className="hidden"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => void importFile(event.target.files?.[0])}
          />
        </div>
      </Row>
    </>
  );
}
