import { Button } from "@uwusuite/design";
import clsx from "clsx";
import { useT } from "@/i18n";

/** What a list or a page shows when it could not load: what is missing, and trying again. */
export function LoadFailed({ text, retry, className }: { text: string; retry: () => unknown; className?: string }) {
  const { t } = useT();
  return (
    <div role="alert" className={clsx("flex flex-col items-center gap-3 p-8 text-center", className)}>
      <p className="text-body text-muted">{text}</p>
      <Button size="sm" onClick={() => void retry()}>
        {t("common.retry")}
      </Button>
    </div>
  );
}
