import { Icon, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useId, useImperativeHandle, useState, type Ref } from "react";
import { backend } from "@/backend/backend";
import type { Address, Contact, SendPolicy } from "@/backend/types";
import { Avatar } from "@/components/ui/Avatar";
import { useT } from "@/i18n";
import { uniqueAddresses } from "@/lib/addresses";
import { displayName, parseAddress } from "@/lib/format";
import { canSendTo, OPEN_SEND_POLICY } from "@/lib/internalOnly";

/** Milliseconds of quiet typing before suggestions are asked for. */
const SUGGEST_DELAY = 180;

export interface RecipientHandle {
  /** Takes in what is still being typed and answers every recipient; null when that is no address. */
  flush: () => Address[] | null;
}

interface RecipientInputProps {
  ref?: Ref<RecipientHandle>;
  label: string;
  value: Address[];
  onChange: (value: Address[]) => void;
  autoFocus?: boolean;
  /** An account limited to its own server: other addresses are marked, and suggested last. */
  policy?: SendPolicy;
  /** A note about the recipients, e.g. that the account only sends within its server. */
  describedBy?: string;
}

export function RecipientInput({
  ref,
  label,
  value,
  onChange,
  autoFocus,
  policy = OPEN_SEND_POLICY,
  describedBy,
}: RecipientInputProps) {
  const { t } = useT();
  const id = useId();
  const [text, setText] = useState("");
  const [suggestions, setSuggestions] = useState<Contact[]>([]);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused || text.trim().length === 0) return;
    let cancelled = false;
    // Asked once typing pauses, not for every letter: the server looks through the mail history.
    const timer = window.setTimeout(() => {
      void backend()
        .searchContacts(text)
        .then((result) => {
          if (cancelled) return;
          const taken = new Set(value.map((a) => a.email.toLowerCase()));
          const open = result.filter((c) => !taken.has(c.email.toLowerCase()));
          // Addresses the account can't send to stay findable, but after those it can.
          setSuggestions([
            ...open.filter((c) => canSendTo(c.email, policy)),
            ...open.filter((c) => !canSendTo(c.email, policy)),
          ]);
          setActive(0);
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        });
    }, SUGGEST_DELAY);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text, focused, value, policy]);

  const add = (address: Address) => {
    if (!value.some((a) => a.email.toLowerCase() === address.email.toLowerCase())) onChange([...value, address]);
    setText("");
    setSuggestions([]);
  };

  const commitText = () => {
    const parts = text
      .split(/[,;]/)
      .map((part) => part.trim())
      .filter(Boolean);
    const parsed = parts.map(parseAddress);
    if (parsed.length === 0) return value;
    if (parsed.some((p) => p === null)) return null;
    const all = uniqueAddresses([...value, ...(parsed as Address[])]);
    onChange(all);
    setText("");
    return all;
  };
  useImperativeHandle(ref, () => ({ flush: commitText }));

  const listId = `${id}-suggestions`;
  const open = focused && text.trim().length > 0 && suggestions.length > 0;

  return (
    <div className="relative flex min-h-11 items-start gap-2 border-b border-hairline px-4 py-1.5">
      <label htmlFor={id} className="min-w-16 shrink-0 pt-2 text-meta font-semibold whitespace-nowrap text-muted">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {value.map((address) => {
          const outside = !canSendTo(address.email, policy);
          return (
            <span
              key={address.email}
              title={outside ? t("compose.externalRecipient", { email: address.email }) : address.email}
              data-undeliverable={outside || undefined}
              className={clsx(
                "inline-flex h-7 items-center gap-1.5 rounded-full pr-1 pl-1 text-meta font-medium",
                outside
                  ? "bg-danger-tint text-danger-ink ring-1 ring-danger ring-inset"
                  : "bg-accent-tint text-accent-ink",
              )}
            >
              {outside ? <Icon icon={ICONS.error} className="shrink-0" /> : <Avatar address={address} size="xs" />}
              {displayName(address)}
              {outside && <span className="sr-only">{t("compose.externalRecipient", { email: address.email })}</span>}
              <button
                type="button"
                aria-label={t("compose.removeRecipient", { email: address.email })}
                onClick={() => onChange(value.filter((a) => a !== address))}
                className={clsx(
                  "grid size-5 place-items-center rounded-full",
                  outside ? "hover:bg-danger/15" : "hover:bg-accent-tint-strong",
                )}
              >
                <Icon icon={ICONS.close} size="xs" />
              </button>
            </span>
          );
        })}
        <input
          id={id}
          value={text}
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={describedBy}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (text.trim()) commitText();
          }}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // Ctrl+Enter sends; the composer takes in what is typed here (see flush).
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) return;
            if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive((current) => (current + step + suggestions.length) % suggestions.length);
            } else if ((event.key === "Enter" || event.key === "Tab") && open) {
              event.preventDefault();
              const pick = suggestions[active];
              if (pick) add({ name: pick.name, email: pick.email });
            } else if ((event.key === "Enter" || event.key === "," || event.key === ";") && text.trim()) {
              if (commitText()) event.preventDefault();
            } else if (event.key === "Backspace" && !text && value.length > 0) {
              onChange(value.slice(0, -1));
            }
          }}
          className="h-8 min-w-[140px] flex-1 bg-transparent text-body outline-none"
        />
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-full right-4 left-16 z-10 mt-1 animate-fade overflow-hidden rounded-2xl border border-line bg-surface p-1 shadow-float"
        >
          {suggestions.map((contact, index) => {
            const outside = !canSendTo(contact.email, policy);
            return (
              <li
                key={contact.email}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => {
                  event.preventDefault();
                  add({ name: contact.name, email: contact.email });
                }}
                className={clsx(
                  "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2",
                  index === active ? "bg-accent-tint" : "hover:bg-elevated",
                )}
              >
                <Avatar address={contact} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-body font-semibold">{displayName(contact)}</span>
                  <span className="block truncate text-caption text-muted">{contact.email}</span>
                  {outside && (
                    <span className="flex items-center gap-1 text-caption font-semibold text-danger-ink">
                      <Icon icon={ICONS.error} size="xs" className="shrink-0" />
                      {t("compose.externalSuggestion")}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
