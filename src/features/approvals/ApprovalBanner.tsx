import { Button, Icon, ICONS } from "@uwusuite/design";
import { useT } from "@/i18n";
import { useUi } from "@/state/ui";
import { usePendingApprovals } from "./useApprovals";

/**
 * A bar over everything while AI assistants wait for a yes: how many, and a button to look. One
 * approval opens straight away; several open the list.
 */
export function ApprovalBanner() {
  const { t } = useT();
  const { data: pending = [] } = usePendingApprovals();
  if (pending.length === 0) return null;
  const only = pending.length === 1 ? pending[0]! : null;
  const text = only
    ? t("approvals.banner.one", { name: only.connectionName || t("approvals.anAssistant") })
    : t("approvals.banner.many", { count: pending.length });
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-3 border-b border-warning/40 bg-warning-tint px-4 py-1.5 text-meta text-warning-ink"
    >
      <Icon icon={ICONS.bot} className="shrink-0" />
      <span dir="auto" className="min-w-0 flex-1 truncate font-semibold">
        {text}
      </span>
      <Button size="sm" onClick={() => useUi.getState().openApprovals(only ? only.id : null)}>
        {t("approvals.banner.look")}
      </Button>
    </div>
  );
}
