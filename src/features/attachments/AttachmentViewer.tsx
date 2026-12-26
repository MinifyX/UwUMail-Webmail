import { NyuScene } from "@/components/nyu/scenes";
import { Button, Dialog, EmptyState, Icon, IconButton, ICONS } from "@uwusuite/design";
import { useState } from "react";
import { backend } from "@/backend/backend";
import type { Address, Attachment } from "@/backend/types";
import { useT } from "@/i18n";
import { attachmentKind, isDangerous } from "@/lib/attachments";
import { displayName, formatSize } from "@/lib/format";
import { useAttachment } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { FILING_NAMES, fileInUwuDocs, useUwuDocs } from "../uwudocs/useUwuDocs";
import { AttachmentPreview } from "./previews";

interface AttachmentViewerProps {
  attachments: Attachment[];
  index: number | null;
  sender: Address;
  /** Not from a shared folder: only the own account's mail can go to the document service. */
  ownMail?: boolean;
  onIndexChange: (index: number | null) => void;
}

export function AttachmentViewer({ attachments, index, sender, ownMail, onIndexChange }: AttachmentViewerProps) {
  const open = index !== null && attachments[index] !== undefined;
  return (
    <Dialog open={open} onClose={() => onIndexChange(null)} width="viewer">
      {open && (
        <ViewerBody
          key={attachments[index]!.id}
          attachments={attachments}
          index={index}
          sender={sender}
          ownMail={ownMail}
          onIndexChange={onIndexChange}
        />
      )}
    </Dialog>
  );
}

function ViewerBody({
  attachments,
  index,
  sender,
  ownMail = true,
  onIndexChange,
}: AttachmentViewerProps & { index: number }) {
  const { t, i18n } = useT();
  const attachment = attachments[index]!;
  const kind = attachmentKind(attachment.filename, attachment.mimeType);
  const dangerous = isDangerous(attachment.filename);
  const needsFile = kind !== "other";
  const { data: file, error, isPending } = useAttachment(needsFile ? attachment.id : null);
  const [busy, setBusy] = useState<"save" | "uwudocs" | null>(null);
  const { data: uwudocs } = useUwuDocs();
  const count = attachments.length;

  const go = (step: 1 | -1) => onIndexChange((index + step + count) % count);

  // Files that can run programs are confirmed in a dialog before they are downloaded.
  const run = async (action: "save") => {
    setBusy(action);
    try {
      if (await backend().saveAttachment(attachment.id)) {
        toast(t("attachment.saved", { name: attachment.filename }), "success");
      }
    } catch (reason) {
      toast(t("attachment.failed", { reason: reason instanceof Error ? reason.message : String(reason) }), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="flex h-full flex-col"
      onKeyDown={(event) => {
        if (count > 1 && event.key === "ArrowRight") go(1);
        if (count > 1 && event.key === "ArrowLeft") go(-1);
      }}
    >
      <header className="flex items-center gap-2 border-b border-hairline py-2 pr-2 pl-5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-reading font-bold">{attachment.filename}</p>
          <p className="text-caption text-muted">
            {formatSize(attachment.size, i18n.language)}
            {count > 1 && ` · ${t("attachment.counter", { current: index + 1, total: count })}`}
          </p>
        </div>
        {count > 1 && (
          <>
            <IconButton icon={ICONS.previous} label={t("attachment.previous")} onClick={() => go(-1)} />
            <IconButton icon={ICONS.next} label={t("attachment.next")} onClick={() => go(1)} />
          </>
        )}
        <Button icon={ICONS.download} size="sm" busy={busy === "save"} onClick={() => void run("save")}>
          {t("attachment.save")}
        </Button>
        {uwudocs?.kind && ownMail && (
          <Button
            icon={ICONS.files}
            size="sm"
            busy={busy === "uwudocs"}
            onClick={() => {
              setBusy("uwudocs");
              void fileInUwuDocs(uwudocs.kind!, { attachmentId: attachment.id }).finally(() => setBusy(null));
            }}
          >
            {t("uwudocs.file", { service: FILING_NAMES[uwudocs.kind] })}
          </Button>
        )}
        <IconButton icon={ICONS.close} label={t("common.close")} onClick={() => onIndexChange(null)} />
      </header>

      {dangerous && (
        <div role="note" className="border-b border-danger/30 bg-danger-tint px-5 py-3 text-danger-ink">
          <p className="flex items-center gap-2 text-body font-bold">
            <Icon icon={ICONS.warning} size="lg" className="shrink-0" />
            {t("attachment.dangerTitle")}
          </p>
          <p className="pt-1 pl-7 text-meta">
            {t("attachment.dangerBody", {
              name: attachment.filename,
              sender: `${displayName(sender)} <${sender.email}>`,
            })}
          </p>
        </div>
      )}

      <div className="min-h-0 flex-1 bg-canvas">
        {!needsFile ? (
          <EmptyState
            art={<NyuScene name="noPreview" />}
            title={t("attachment.noPreview")}
            body={t("attachment.noPreviewBody")}
            className="h-full"
          />
        ) : isPending ? (
          <p className="grid h-full place-items-center text-meta text-muted">{t("attachment.loading")}</p>
        ) : error || !file ? (
          <p className="grid h-full place-items-center px-6 text-center text-meta text-danger-ink">
            {t("attachment.failed", { reason: error instanceof Error ? error.message : "" })}
          </p>
        ) : (
          <AttachmentPreview file={file} kind={kind} />
        )}
      </div>
    </div>
  );
}
