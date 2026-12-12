import { Button, Dialog, Icon, ICONS, Tag, type TagTone } from "@uwusuite/design";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { backend, BackendError } from "@/backend/backend";
import type {
  McpApprovalDetails,
  McpApprovalStatus,
  McpEventChange,
  McpEventDetails,
  McpRecipient,
} from "@/backend/types";
import { useT } from "@/i18n";
import { formatFullDate, formatSize } from "@/lib/format";
import { errorText, queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { useUi } from "@/state/ui";
import {
  canApprove,
  canDecline,
  changeValue,
  detailsApprovable,
  effectiveStatus,
  eventEnd,
  outcomeKey,
  sortApprovals,
  statusTone,
} from "./logic";
import { useApproval, useApprovals, useMcpOptions } from "./useApprovals";

/*
 * Everything an approval shows is text the server handed over, much of it written by others (a
 * subject, a mail's whole text): it goes into the page as React text, never as markup, and with
 * `dir="auto"` so a name in another script can't turn the line around it.
 */

const KIND_ICONS: Record<string, typeof ICONS.send> = {
  send: ICONS.send,
  delete: ICONS.delete,
  emptyTrash: ICONS.delete,
  vacation: ICONS.vacation,
  vacationOff: ICONS.vacation,
  invite: ICONS.invitation,
  respond: ICONS.invitation,
  cancel: ICONS.removeEvent,
  prmDelete: ICONS.contact,
};

const TAG_TONES: Record<ReturnType<typeof statusTone>, TagTone> = {
  pending: "warning",
  good: "success",
  neutral: "neutral",
  bad: "danger",
};

function StatusTag({ status }: { status: McpApprovalStatus }) {
  const { t } = useT();
  return <Tag tone={TAG_TONES[statusTone(status)]}>{t(`approvals.status.${status}`)}</Tag>;
}

/** The approvals of AI assistants: the list, or one approval with everything that will happen. */
export function ApprovalsDialog() {
  const { t } = useT();
  const state = useUi((s) => s.approvals);
  const close = useUi((s) => s.closeApprovals);
  return (
    <Dialog open={state !== null} onClose={close} title={t("approvals.title")} width="md">
      {state && (state.id ? <ApprovalDetail id={state.id} /> : <ApprovalList />)}
    </Dialog>
  );
}

function ApprovalList() {
  const { t, i18n } = useT();
  const { data, isPending, isError } = useApprovals();
  const [now] = useState(() => Date.now());
  const list = sortApprovals(data ?? []);
  return (
    <div className="flex flex-col gap-3 px-6 pt-1 pb-6">
      <p className="text-meta text-muted">{t("approvals.intro")}</p>
      {isPending && <p className="text-meta text-muted">{t("status.loading")}</p>}
      {isError && <p className="text-meta text-danger-ink">{t("approvals.loadFailed")}</p>}
      {!isPending && !isError && list.length === 0 && <p className="text-meta text-muted">{t("approvals.empty")}</p>}
      {list.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {list.map((approval) => (
            <li key={approval.id}>
              <button
                type="button"
                onClick={() => useUi.getState().openApprovals(approval.id)}
                className="flex w-full items-start gap-3 rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-left hover:bg-elevated focus-visible:shadow-focus focus-visible:outline-none"
              >
                <Icon icon={KIND_ICONS[approval.kind] ?? ICONS.bot} className="mt-0.5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="line-clamp-2 text-body break-words">
                    {approval.summary || t(`approvals.kind.${known(approval.kind)}`)}
                  </span>
                  <span className="text-caption text-muted">{formatFullDate(approval.createdAt, i18n.language)}</span>
                </span>
                <StatusTag status={effectiveStatus(approval, now)} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const KINDS = ["send", "delete", "emptyTrash", "vacation", "vacationOff", "invite", "respond", "cancel", "prmDelete"];

/** The kind for texts: one this webmail doesn't know is "something else". */
function known(kind: string): string {
  return KINDS.includes(kind) ? kind : "unknown";
}

function ApprovalDetail({ id }: { id: string }) {
  const { t, i18n } = useT();
  const { data: approval, isPending, isError } = useApproval(id);
  const { data: options } = useMcpOptions();
  const client = useQueryClient();
  const [busy, setBusy] = useState<"approved" | "declined" | null>(null);
  const [now] = useState(() => Date.now());
  const back = (
    <Button variant="ghost" size="sm" icon={ICONS.back} onClick={() => useUi.getState().openApprovals(null)}>
      {t("approvals.back")}
    </Button>
  );

  if (isPending)
    return (
      <Body>
        {back}
        <p className="text-meta text-muted">{t("status.loading")}</p>
      </Body>
    );
  if (isError || !approval) {
    return (
      <Body>
        {back}
        <p className="text-meta text-muted">{isError ? t("approvals.loadFailed") : t("approvals.gone")}</p>
      </Body>
    );
  }

  const status = effectiveStatus(approval, now);
  const live = { ...approval, status };
  const decide = async (decision: "approved" | "declined") => {
    setBusy(decision);
    try {
      const result = await backend().decideApproval(approval.id, decision);
      toast(
        t(`approvals.decided.${result.status}`, { name: approval.connectionName }),
        result.status === decision ? "success" : "error",
      );
    } catch (error) {
      // No longer pending (decided elsewhere, run out): the view shows what it is now.
      toast(
        error instanceof BackendError && error.code === "invalid_input" ? t("approvals.notPending") : errorText(error),
        "error",
      );
    } finally {
      await client.invalidateQueries({ queryKey: queryKeys.approvals });
      setBusy(null);
    }
  };
  const outcome = outcomeKey(approval.outcome);
  // What can't be shown completely (an unknown kind, unreadable changes) can only be rejected.
  const approvable = detailsApprovable(approval.details);
  const approveLabel = approval.kind === "send" ? t("approvals.send") : t("approvals.approve");

  return (
    <Body>
      {back}
      <header className="flex items-start gap-3">
        <Icon icon={KIND_ICONS[approval.kind] ?? ICONS.bot} className="mt-1 shrink-0 text-accent-ink" />
        <div className="min-w-0 flex-1">
          <p className="text-caption font-semibold text-muted">
            {t("approvals.asks", { name: approval.connectionName || t("approvals.anAssistant") })}
          </p>
          <p dir="auto" className="text-reading font-bold break-words">
            {approval.summary || t(`approvals.kind.${known(approval.kind)}`)}
          </p>
          <p className="text-caption text-muted">
            {t("approvals.asked", { date: formatFullDate(approval.createdAt, i18n.language) })}
            {status === "pending" &&
              approval.expiresAt &&
              ` · ${t("approvals.expires", { date: formatFullDate(approval.expiresAt, i18n.language) })}`}
          </p>
        </div>
        <StatusTag status={status} />
      </header>

      <Details details={approval.details} />

      {status !== "pending" && (
        <div className="rounded-xl bg-canvas px-3 py-2 text-meta">
          <p className="font-semibold">{t(`approvals.result.${status}`, { name: approval.connectionName })}</p>
          {approval.decidedAt && (
            <p className="text-caption text-muted">
              {t("approvals.decidedAt", { date: formatFullDate(approval.decidedAt, i18n.language) })}
            </p>
          )}
          {approval.outcome && (
            <p className="text-caption text-muted">
              {outcome ? t(outcome) : t("approvals.outcome.other", { outcome: approval.outcome })}
            </p>
          )}
        </div>
      )}

      {canDecline(live) && (
        <div className="flex flex-col gap-2">
          {approvable && !canApprove(live, options) && (
            <p className="text-meta text-muted">{t("approvals.disabled")}</p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="danger"
              icon={ICONS.close}
              busy={busy === "declined"}
              disabled={busy !== null}
              onClick={() => void decide("declined")}
            >
              {t("approvals.reject")}
            </Button>
            {approvable && (
              <Button
                variant="primary"
                icon={approval.kind === "send" ? ICONS.send : ICONS.done}
                busy={busy === "approved"}
                disabled={busy !== null || !canApprove(live, options)}
                onClick={() => void decide("approved")}
              >
                {approveLabel}
              </Button>
            )}
          </div>
        </div>
      )}
    </Body>
  );
}

function Body({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-stretch gap-4 px-6 pt-1 pb-6 [&>button:first-child]:self-start">{children}</div>
  );
}

/** A labelled part of the details: "To", "Subject", … */
function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-caption font-semibold text-muted">{label}</p>
      <div className="text-body">{children}</div>
    </div>
  );
}

/** Why only a no is offered: shown where the details would be. */
function Warning({ children }: { children: ReactNode }) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-meta text-danger-ink">
      <p className="font-semibold">{children}</p>
      <p>{t("approvals.onlyReject")}</p>
    </div>
  );
}

/** Text someone else wrote, whole, as plain text. */
function PlainText({ text, empty }: { text: string; empty: string }) {
  if (!text) return <p className="text-meta text-muted italic">{empty}</p>;
  return (
    <pre
      dir="auto"
      className="selectable max-h-80 overflow-auto rounded-xl border border-hairline bg-canvas px-3 py-2 font-sans text-body break-words whitespace-pre-wrap"
    >
      {text}
    </pre>
  );
}

function Recipients({ list }: { list: McpRecipient[] }) {
  const { t } = useT();
  return (
    <ul className="flex flex-col gap-1">
      {list.map((recipient, index) => (
        <li key={`${recipient.email}-${index}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span dir="auto" className="min-w-0 break-words">
            {recipient.name ? (
              <>
                <span className="font-semibold">{recipient.name}</span>{" "}
                <span className="selectable text-muted">&lt;{recipient.email}&gt;</span>
              </>
            ) : (
              <span className="selectable">{recipient.email}</span>
            )}
          </span>
          <Tag tone={recipient.known ? "success" : "warning"}>
            {recipient.known ? t("approvals.known") : t("approvals.unknown")}
          </Tag>
        </li>
      ))}
    </ul>
  );
}

function Details({ details }: { details: McpApprovalDetails }) {
  const { t, i18n } = useT();
  const date = (iso: string | null) => (iso ? formatFullDate(iso, i18n.language) : "—");
  switch (details.kind) {
    case "send":
      return (
        <section className="flex flex-col gap-3">
          <Part label={t("approvals.from")}>
            <span dir="auto" className="break-words">
              {details.from.name && <span className="font-semibold">{details.from.name} </span>}
              <span className="selectable text-muted">&lt;{details.from.email}&gt;</span>
            </span>
            {details.sendAs !== "self" && (
              <Tag tone="warning" className="ml-2">
                {t(`approvals.sendAs.${details.sendAs}`)}
              </Tag>
            )}
          </Part>
          {details.to.length > 0 && (
            <Part label={t("approvals.to")}>
              <Recipients list={details.to} />
            </Part>
          )}
          {details.cc.length > 0 && (
            <Part label={t("approvals.cc")}>
              <Recipients list={details.cc} />
            </Part>
          )}
          {details.bcc.length > 0 && (
            <Part label={t("approvals.bcc")}>
              <Recipients list={details.bcc} />
            </Part>
          )}
          <Part label={t("approvals.subject")}>
            <span dir="auto" className="font-semibold break-words">
              {details.subject || <span className="font-normal text-muted italic">{t("approvals.noSubject")}</span>}
            </span>
          </Part>
          <Part label={t("approvals.text")}>
            <PlainText text={details.text} empty={t("approvals.noText")} />
          </Part>
          {details.attachments.length > 0 && (
            <Part label={t("approvals.attachments", { count: details.attachments.length })}>
              <ul className="flex flex-col gap-1">
                {details.attachments.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="flex items-center gap-2">
                    <Icon icon={ICONS.attachment} size="xs" className="shrink-0 text-muted" />
                    <span dir="auto" className="min-w-0 flex-1 truncate">
                      {file.name || t("approvals.unnamed")}
                    </span>
                    <span className="shrink-0 text-meta text-muted tabular-nums">
                      {formatSize(file.size, i18n.language)}
                    </span>
                  </li>
                ))}
              </ul>
            </Part>
          )}
        </section>
      );
    case "delete":
    case "emptyTrash": {
      const count = details.count ?? details.emails.length;
      return (
        <section className="flex flex-col gap-2">
          <p className="text-body font-semibold">
            {t(details.kind === "emptyTrash" ? "approvals.trashCount" : "approvals.deleteCount", { count })}
          </p>
          <ul className="flex flex-col divide-y divide-hairline rounded-xl border border-hairline">
            {details.emails.map((mail, index) => (
              <li key={`${mail.id}-${index}`} className="flex flex-col px-3 py-1.5">
                <span dir="auto" className="truncate text-body font-semibold">
                  {mail.subject || t("approvals.noSubject")}
                </span>
                <span className="flex gap-2 text-caption text-muted">
                  <span dir="auto" className="min-w-0 flex-1 truncate">
                    {mail.from}
                  </span>
                  {mail.receivedAt && <span className="shrink-0">{date(mail.receivedAt)}</span>}
                </span>
              </li>
            ))}
          </ul>
          {count > details.emails.length && (
            <p className="text-caption text-muted">{t("approvals.more", { count: count - details.emails.length })}</p>
          )}
        </section>
      );
    }
    case "vacation":
      return (
        <section className="flex flex-col gap-3">
          <Part label={t("approvals.vacation.state")}>
            {details.isEnabled ? t("approvals.vacation.on") : t("approvals.vacation.off")}
          </Part>
          {details.isEnabled && (
            <Part label={t("approvals.vacation.period")}>
              {t("approvals.vacation.range", { from: date(details.fromDate), to: date(details.toDate) })}
            </Part>
          )}
          {details.isEnabled && (
            <>
              <Part label={t("approvals.subject")}>
                <span dir="auto" className="break-words">
                  {details.subject || <span className="text-muted italic">{t("approvals.noSubject")}</span>}
                </span>
              </Part>
              <Part label={t("approvals.text")}>
                <PlainText text={details.textBody} empty={t("approvals.noText")} />
              </Part>
            </>
          )}
        </section>
      );
    case "vacationOff":
      return (
        <section className="flex flex-col gap-3">
          <p className="text-body font-semibold">{t("approvals.vacationOff")}</p>
        </section>
      );
    case "invite":
    case "respond":
    case "cancel":
      return <EventDetails details={details} />;
    case "prmDelete":
      return (
        <section className="flex flex-col gap-2">
          <p className="text-body font-semibold">{t("approvals.prmCount", { count: details.entries.length })}</p>
          <ul className="flex flex-col gap-1.5">
            {details.entries.map((entry, index) => (
              <li key={`${entry.id}-${index}`} className="rounded-xl border border-hairline px-3 py-2">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span dir="auto" className="font-semibold break-words">
                    {entry.contactName}
                  </span>
                  {entry.kind && <span className="text-caption text-muted">{entry.kind}</span>}
                </p>
                {entry.title && (
                  <p dir="auto" className="text-body break-words">
                    {entry.title}
                  </p>
                )}
                {entry.text && (
                  <p dir="auto" className="text-meta break-words whitespace-pre-wrap text-muted">
                    {entry.text}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      );
    default:
      return <Warning>{t("approvals.unknownKind")}</Warning>;
  }
}

function EventDetails({ details }: { details: McpEventDetails }) {
  const { t, i18n } = useT();
  const end = eventEnd(details.start, details.duration);
  const when = details.start
    ? end
      ? `${formatFullDate(details.start, i18n.language)} – ${formatFullDate(end.toISOString(), i18n.language)}`
      : formatFullDate(details.start, i18n.language)
    : "—";
  return (
    <section className="flex flex-col gap-3">
      {details.changes === "unreadable" && <Warning>{t("approvals.changes.unreadable")}</Warning>}
      {Array.isArray(details.changes) && (
        <Part label={t("approvals.changes.title")}>
          <EventChanges changes={details.changes} />
        </Part>
      )}
      <Part label={t("approvals.event.title")}>
        <span dir="auto" className="font-semibold break-words">
          {details.title || t("approvals.noSubject")}
        </span>
      </Part>
      <Part label={t("approvals.event.when")}>{when}</Part>
      {details.participation && (
        <Part label={t("approvals.event.answer")}>{t(`approvals.event.participation.${details.participation}`)}</Part>
      )}
      {details.attendees.length > 0 && (
        <Part label={t("approvals.event.attendees")}>
          <Recipients list={details.attendees} />
        </Part>
      )}
      {details.note && (
        <Part label={t("approvals.event.note")}>
          <PlainText text={details.note} empty="" />
        </Part>
      )}
    </section>
  );
}

/** Every change of an event, one line each: "property: old → new", as plain text. */
function EventChanges({ changes }: { changes: McpEventChange[] }) {
  const { t } = useT();
  return (
    <ul className="flex flex-col gap-1.5">
      {changes.map((change, index) => {
        const before = changeValue(change.old);
        const after = changeValue(change.new);
        return (
          <li key={`${change.property}-${index}`} className="rounded-xl border border-hairline bg-canvas px-3 py-1.5">
            <p dir="auto" className="selectable text-body break-words whitespace-pre-wrap">
              {`${change.property}: ${before.text} → ${after.text}`}
            </p>
            {(before.shortened || after.shortened) && (
              <p className="text-caption text-muted">{t("approvals.changes.shortened")}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
