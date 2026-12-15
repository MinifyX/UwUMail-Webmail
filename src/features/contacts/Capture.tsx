import { Button, Dialog, Icon, ICONS, TextInput } from "@uwusuite/design";
import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useId, useState } from "react";
import { backend } from "@/backend/backend";
import type { ContactEntryInput, PrmProposal } from "@/backend/types";
import { useT } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { useContacts } from "./useContactsData";

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * "Festhalten": a line about a meeting goes to the AI (`Prm/capture`), which proposes entries; the
 * ticked ones are saved. Nothing is stored before that.
 */
export function CaptureBar({
  contactIds = [],
  placeholder,
  className,
}: {
  contactIds?: string[];
  placeholder?: string;
  className?: string;
}) {
  const { t } = useT();
  const id = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<PrmProposal[] | null>(null);

  const submit = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const found = await backend().prmCapture(text.trim(), contactIds);
      if (found.length === 0) toast(t("prm2.capture.nothing"), "info");
      else setProposals(found);
    } catch (error) {
      toast(t("contacts.toast.failed", { reason: reason(error) }), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* A plain form: Enter submits natively, so it waits for IME input to finish. */}
      <form
        className={clsx("flex items-center gap-2 rounded-full border border-line bg-surface py-1.5 pr-1.5 pl-4", className)}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Icon icon={ICONS.edit} className="shrink-0 text-accent-ink" />
        <label htmlFor={id} className="sr-only">
          {t("prm2.capture.label")}
        </label>
        <TextInput
          id={id}
          value={text}
          maxLength={4000}
          onChange={(event) => setText(event.target.value)}
          placeholder={placeholder ?? t("prm2.capture.placeholder")}
          className="min-w-0 flex-1 border-0 bg-transparent shadow-none focus:shadow-none"
        />
        <Button type="submit" variant="primary" size="sm" busy={busy} disabled={!text.trim()}>
          {t("prm2.capture.button")}
        </Button>
      </form>
      <Dialog
        open={proposals !== null}
        onClose={() => setProposals(null)}
        title={t("prm2.capture.title")}
        width="md"
      >
        {proposals && (
          <Proposals
            proposals={proposals}
            onDone={() => {
              setProposals(null);
              setText("");
            }}
          />
        )}
      </Dialog>
    </>
  );
}

/** A proposal in words: "Aufgabe · Leni: Fotos schicken". */
function useDescribe() {
  const { t } = useT();
  const { data: contacts = [] } = useContacts();
  return (entry: ContactEntryInput) => {
    const names = entry.contactIds
      .map((id) => contacts.find((c) => c.id === id)?.displayName)
      .filter(Boolean)
      .join(", ");
    const what = entry.title || entry.text || "";
    return { kind: t(`prm.kind.${entry.kind}`), names, what };
  };
}

/** The proposals to tick; all ticked at first, the person unticks what's wrong. */
export function Proposals({
  proposals,
  onDone,
}: {
  proposals: PrmProposal[];
  onDone: (saved: number) => void;
}) {
  const { t } = useT();
  const client = useQueryClient();
  const describe = useDescribe();
  const [ticked, setTicked] = useState(() => proposals.map(() => true));
  const [busy, setBusy] = useState(false);
  const count = ticked.filter(Boolean).length;

  const save = async () => {
    setBusy(true);
    let saved = 0;
    try {
      for (const [index, proposal] of proposals.entries()) {
        if (!ticked[index]) continue;
        await backend().createContactEntry(proposal.entry);
        saved += 1;
      }
      toast(t("prm2.capture.saved", { count: saved }), "success");
    } catch (error) {
      toast(t("contacts.toast.failed", { reason: reason(error) }), "error");
    } finally {
      setBusy(false);
      await client.invalidateQueries({ queryKey: queryKeys.contacts });
      onDone(saved);
    }
  };

  return (
    <div className="flex flex-col gap-4 px-6 pb-6">
      <p className="text-meta text-muted">{t("prm2.capture.intro")}</p>
      <ul className="flex flex-col gap-1">
        {proposals.map((proposal, index) => {
          const { kind, names, what } = describe(proposal.entry);
          return (
            <li key={index}>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl px-2 py-2 hover:bg-canvas">
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0"
                  checked={ticked[index]}
                  onChange={() => setTicked(ticked.map((on, i) => (i === index ? !on : on)))}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-body font-semibold">
                    {kind}
                    {names && ` · ${names}`}
                  </span>
                  {what && <span className="text-body break-words">{what}</span>}
                  {proposal.reason && <span className="text-meta text-muted">{proposal.reason}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onDone(0)}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" busy={busy} disabled={count === 0} onClick={() => void save()}>
          {t("prm2.capture.save", { count })}
        </Button>
      </div>
    </div>
  );
}
