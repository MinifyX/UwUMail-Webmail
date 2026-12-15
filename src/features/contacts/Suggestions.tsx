import { Button, Dialog, Icon, IconButton, ICONS, Menu } from "@uwusuite/design";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { backend } from "@/backend/backend";
import type { ContactEntry, Money, PrmProposal, PrmSuggestion } from "@/backend/types";
import { toEntryInput, toProposals } from "@/backend/jmap/prmChannels";
import { useT } from "@/i18n";
import { Proposals } from "./Capture";
import { formatMoney, subtractAmount } from "./prm";
import { useContacts } from "./useContactsData";
import { useOpenEntries, usePrm2Actions, useSuggestions } from "./usePrm2";

type Debt = Extract<ContactEntry, { kind: "debt" }>;

const isMoney = (value: unknown): value is Money =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Money).amount === "string" &&
  typeof (value as Money).currency === "string";

/** What a payment means for the open debts: settle one, take a part off, or a new one. */
export function paymentPlan(
  payload: Record<string, unknown>,
  debts: Debt[],
): { kind: "settle" | "subtract"; debt: Debt; rest: string } | { kind: "create" } | null {
  const amount = payload.amount;
  if (!isMoney(amount)) return null;
  const ids = Array.isArray(payload.debtIds) ? payload.debtIds : [];
  const debt = debts.find((d) => ids.includes(d.id) && !d.settled && d.amount.currency === amount.currency);
  if (!debt) return { kind: "create" };
  const rest = subtractAmount(debt.amount.amount, amount.amount);
  return { kind: rest.startsWith("-") || rest === "0" ? "settle" : "subtract", debt, rest };
}

const ICON: Partial<Record<PrmSuggestion["kind"], LucideIcon>> = {
  payment: ICONS.receipt,
  rhythm: ICONS.repeat,
  fact: ICONS.note,
  lifeEvent: ICONS.celebration,
  task: ICONS.done,
  gift: ICONS.celebration,
  askAbout: ICONS.help,
  chatImported: ICONS.import,
};

/** Open suggestions, each to accept, dismiss or never again; nothing happens without a tap. */
export function SuggestionList({ limit }: { limit?: number }) {
  const { t } = useT();
  const { data: suggestions = [] } = useSuggestions();
  // Handles are answered in "Wem gehört …?", photo people where the libraries are set up.
  const shown = suggestions.filter((s) => s.kind !== "assignHandle" && s.kind !== "assignPhotoPerson");
  if (shown.length === 0) return <p className="px-2 text-meta text-muted">{t("prm2.suggest.none")}</p>;
  return (
    <ul className="flex flex-col gap-1">
      {shown.slice(0, limit).map((suggestion) => (
        <SuggestionRow key={suggestion.id} suggestion={suggestion} />
      ))}
    </ul>
  );
}

function SuggestionRow({ suggestion }: { suggestion: PrmSuggestion }) {
  const { t, i18n } = useT();
  const { data: contacts = [] } = useContacts();
  const { data: open = [] } = useOpenEntries();
  const { run, decide } = usePrm2Actions();
  const [proposals, setProposals] = useState<PrmProposal[] | null>(null);
  const contact = contacts.find((c) => c.id === suggestion.contactId);
  const name = contact?.given || contact?.displayName || String(suggestion.payload.counterparty ?? "");
  const { payload } = suggestion;
  const accept = (work: () => Promise<unknown>) =>
    run(async () => {
      await work();
      await backend().decidePrmSuggestion(suggestion.id, "accepted");
    }, "prm2.toast.accepted");

  let title = "";
  let detail = "";
  let action: { label: string; onClick: () => void } | null = null;

  switch (suggestion.kind) {
    case "payment": {
      const debts = open.filter((e): e is Debt => e.kind === "debt");
      const plan = paymentPlan(payload, debts);
      const amount = isMoney(payload.amount) ? payload.amount : null;
      if (!plan || !amount) break;
      const money = formatMoney(amount, i18n.language);
      title = t(payload.direction === "out" ? "prm2.suggest.paidTo" : "prm2.suggest.paidBy", { name, amount: money });
      const note = typeof payload.note === "string" ? payload.note : "";
      if (plan.kind === "create") {
        detail = [note, t("prm2.suggest.noDebt")].filter(Boolean).join(" · ");
        action = {
          label: t("prm2.suggest.newDebt"),
          onClick: () =>
            void accept(() =>
              backend().createContactEntry({
                kind: "debt",
                contactIds: suggestion.contactId ? [suggestion.contactId] : [],
                title: note || t("prm2.suggest.payment"),
                text: null,
                date: null,
                // Money they sent me is mine to give back; money I sent is theirs.
                direction: payload.direction === "out" ? "owesMe" : "iOwe",
                amount,
                settled: false,
              }),
            ),
        };
      } else {
        const { debt, rest } = plan;
        const debtMoney = formatMoney(debt.amount, i18n.language);
        if (plan.kind === "settle") {
          detail = t("prm2.suggest.matches", { title: debt.title, amount: debtMoney });
          action = {
            label: t("prm2.suggest.settle"),
            onClick: () => void accept(() => backend().updateContactEntry(debt, { ...debt, settled: true })),
          };
        } else {
          const restMoney = formatMoney({ amount: rest, currency: debt.amount.currency }, i18n.language);
          detail = t("prm2.suggest.rest", { title: debt.title, amount: debtMoney, rest: restMoney });
          const part = t("prm2.suggest.settledPart", { amount: money, date: new Date().toLocaleDateString(i18n.language) });
          action = {
            label: t("prm2.suggest.subtract"),
            onClick: () =>
              void accept(() =>
                backend().updateContactEntry(debt, {
                  ...debt,
                  amount: { amount: rest, currency: debt.amount.currency },
                  text: [debt.text, part].filter(Boolean).join("\n"),
                }),
              ),
          };
        }
      }
      break;
    }
    case "rhythm": {
      const days = typeof payload.days === "number" ? payload.days : null;
      if (!days || !contact) break;
      title = days % 7 === 0
        ? t("prm2.suggest.rhythmWeeks", { name, count: days / 7 })
        : t("prm2.suggest.rhythmDays", { name, count: days });
      detail = t("prm2.suggest.rhythmWhy");
      action = {
        label: t("prm2.suggest.yes"),
        onClick: () => void accept(() => backend().updateContactPrivate(contact.id, { stayInTouchDays: days })),
      };
      break;
    }
    case "chatImported": {
      const found = toProposals(payload.proposals);
      title = t("prm2.suggest.imported", { count: found.length });
      action = { label: t("prm2.suggest.review"), onClick: () => setProposals(found) };
      break;
    }
    default: {
      const entry = toEntryInput(payload.entry);
      if (!entry) break;
      title = [t(`prm.kind.${entry.kind}`), name].filter(Boolean).join(" · ");
      detail = [entry.title || entry.text, typeof payload.reason === "string" ? payload.reason : ""]
        .filter(Boolean)
        .join(" · ");
      action = { label: t("prm2.suggest.take"), onClick: () => void accept(() => backend().createContactEntry(entry)) };
    }
  }
  if (!title) return null;

  return (
    <li className="flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-canvas">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-canvas">
        <Icon icon={ICON[suggestion.kind] ?? ICONS.tip} className="text-accent-ink" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-semibold break-words">{title}</span>
        {detail && <span className="text-meta text-muted break-words">{detail}</span>}
        {suggestion.source === "ai" && <span className="sr-only">{t("prm2.suggest.byAi")}</span>}
      </span>
      {action && (
        <Button size="sm" variant="primary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
      <Menu
        align="end"
        trigger={({ toggle, open: _open, ...aria }) => (
          <IconButton icon={ICONS.more} size="sm" label={t("prm2.suggest.more")} onClick={toggle} {...aria} />
        )}
        items={[
          { label: t("prm2.suggest.dismiss"), icon: ICONS.close, onSelect: () => void decide(suggestion.id, "dismissed") },
          { label: t("prm2.suggest.never"), icon: ICONS.block, onSelect: () => void decide(suggestion.id, "never") },
        ]}
      />
      <Dialog open={proposals !== null} onClose={() => setProposals(null)} title={t("prm2.capture.title")} width="md">
        {proposals && (
          <Proposals
            proposals={proposals}
            onDone={(saved) => {
              setProposals(null);
              if (saved > 0) void decide(suggestion.id, "accepted");
            }}
          />
        )}
      </Dialog>
    </li>
  );
}

