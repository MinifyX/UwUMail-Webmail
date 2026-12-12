import { Badge, Icon, IconButton, ICONS, useDropTarget } from "@uwusuite/design";
import clsx from "clsx";
import { useState } from "react";
import type { AssistLabel, MailboxView } from "@/backend/types";
import { useT } from "@/i18n";
import { useUi } from "@/state/ui";
import { useAssistLabels } from "../assist/useAssist";
import type { ThreadDrag } from "../mail/selection";
import { sameView } from "../mail/view";
import { LabelDot } from "./LabelMenus";
import { useLabelActions } from "./useLabels";

/**
 * The labels in the sidebar, like folders: each shows its unread mail and opens every mail with it
 * across the folders. Mail dragged onto one gets that label.
 */
export function LabelNavSection() {
  const { t } = useT();
  const { data: labels = [] } = useAssistLabels();
  const [open, setOpen] = useState(true);
  if (labels.length === 0) return null;
  return (
    <section className="flex flex-col gap-0.5">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg pr-1 pl-3 text-caption font-bold tracking-wide text-muted uppercase hover:text-ink"
        >
          <span className="min-w-0 flex-1 truncate text-left">{t("labels.nav.title")}</span>
          <Icon icon={ICONS.expand} className={clsx("size-3.5 transition-transform", !open && "-rotate-90")} />
        </button>
        <IconButton
          icon={ICONS.settings}
          size="sm"
          label={t("labels.nav.manage")}
          onClick={() => useUi.getState().openSettings("labels")}
          className="size-7"
        />
      </div>
      {open && (
        <ul aria-label={t("labels.nav.title")} className="flex flex-col gap-0.5">
          {labels.map((label) => (
            <LabelItem key={label.id} label={label} />
          ))}
        </ul>
      )}
    </section>
  );
}

function LabelItem({ label }: { label: AssistLabel }) {
  const { t } = useT();
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const { set } = useLabelActions();
  const target: MailboxView = { kind: "label", keyword: label.keyword };
  const active = sameView(view, target);
  // The label goes on, the mail stays where it is.
  const drop = useDropTarget<ThreadDrag, HTMLButtonElement>({
    accepts: () => true,
    onDrop: (drag) => {
      useUi.getState().setCheckedThreadIds([]);
      void set(
        drag.threads.map((thread) => thread.id),
        label,
        true,
      );
    },
    dropEffect: "copy",
  });
  return (
    <li>
      <button
        type="button"
        onClick={() => setView(target)}
        aria-current={active ? "page" : undefined}
        title={label.description || label.name}
        aria-label={
          label.unreadEmails > 0 ? t("labels.nav.unread", { name: label.name, count: label.unreadEmails }) : label.name
        }
        {...drop.props}
        className={clsx(
          "group flex h-9 w-full items-center gap-3 rounded-xl px-3 text-left text-body transition-colors",
          active ? "bg-accent-tint font-semibold text-accent-ink" : "text-ink/85 hover:bg-accent-tint/50",
        )}
      >
        <span className="grid size-[18px] shrink-0 place-items-center" aria-hidden>
          <LabelDot color={label.color} />
        </span>
        <span className="min-w-0 flex-1 truncate">{label.name}</span>
        <Badge count={label.unreadEmails} />
      </button>
    </li>
  );
}
