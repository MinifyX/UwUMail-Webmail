import { Button, Icon, Skeleton, useDelayedVisible } from "@uwusuite/design";
import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { NyuScene, type SceneName } from "@/components/nyu/scenes";
import { useT } from "@/i18n";

/** A card on Heute, in the Kontakte "Heute" look: icon, title and count on top, its actions at the end. */
export function HomeCard({
  icon,
  title,
  count,
  action,
  loading,
  onRetry,
  children,
}: {
  icon: LucideIcon;
  title: string;
  count?: number;
  action?: ReactNode;
  /** The first load: a skeleton, after a moment. */
  loading?: boolean;
  /** Set when loading failed and there is nothing to show: the card says so and offers to try again. */
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const { t } = useT();
  const titleId = useId();
  const showSkeleton = useDelayedVisible(Boolean(loading));
  return (
    <section
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
      className="flex min-w-0 flex-col gap-2 rounded-[22px] border border-hairline bg-surface p-4"
    >
      <header className="flex min-h-9 items-center gap-2">
        <Icon icon={icon} size="md" className="shrink-0 text-accent-ink" />
        <h2 id={titleId} className="min-w-0 truncate text-section font-bold">
          {title}
        </h2>
        {count ? <span className="text-meta text-muted tabular-nums">{count}</span> : null}
      </header>
      {onRetry ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body text-muted">{t("space.loadFailed")}</p>
          <Button size="sm" variant="secondary" onClick={onRetry}>
            {t("common.retry")}
          </Button>
        </div>
      ) : loading ? (
        showSkeleton && <Skeleton lines={3} />
      ) : (
        <>
          {children}
          {action && <div className="-mb-1 flex flex-wrap items-center justify-end gap-1">{action}</div>}
        </>
      )}
    </section>
  );
}

/** An empty card's one row: a small Nyu and a line of text. */
export function EmptyRow({ scene, text }: { scene: SceneName; text: string }) {
  return (
    <div className="flex items-center gap-3">
      <NyuScene name={scene} className="h-16 w-auto shrink-0" />
      <p className="text-body text-muted">{text}</p>
    </div>
  );
}
