import { Button, ICONS, Segmented, TextInput } from "@uwusuite/design";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState, type ComponentProps, type FormEvent } from "react";
import { backend } from "@/backend/backend";
import type { FilingKind, UwuDocsPatch } from "@/backend/types";
import { useT } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { Row } from "../settings/Row";
import { FILING_NAMES, useUwuDocs, uwudocsErrorText } from "./useUwuDocs";

const EMPTY = { code: "", url: "", token: "", organizationId: "" };

/** Connecting the account with the service it files documents in, and the connection's state. */
export function UwuDocsSettings() {
  const { t, i18n } = useT();
  const client = useQueryClient();
  const { data: link } = useUwuDocs();
  const [chosen, setChosen] = useState<FilingKind | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  if (!link) return null;

  const save = async (patch: UwuDocsPatch) => {
    setBusy(true);
    try {
      client.setQueryData(queryKeys.uwudocs, await backend().setUwuDocs(patch));
      setForm(EMPTY);
    } catch (error) {
      toast(uwudocsErrorText(error), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!link.kind) {
    const kind = chosen ?? link.kinds[0] ?? "uwudocs";
    const url = form.url.trim();
    const token = form.token.trim();
    const connect = (event: FormEvent) => {
      event.preventDefault();
      if (kind === "uwudocs") void save({ code: form.code.trim(), ...(url ? { url } : {}) });
      else if (kind === "paperless") void save({ kind, url, token });
      else void save({ kind, url, token, organizationId: form.organizationId.trim() });
    };
    const field = (name: keyof typeof EMPTY) => ({
      value: form[name],
      onChange: (value: string) => setForm((current) => ({ ...current, [name]: value })),
    });
    return (
      <form onSubmit={connect} className="flex flex-col gap-4 py-4">
        <p className="text-meta text-muted">{t("uwudocs.intro")}</p>
        {link.kinds.length > 1 && (
          <Segmented
            label={t("uwudocs.service")}
            value={kind}
            options={link.kinds.map((value) => ({ value, label: FILING_NAMES[value] }))}
            onChange={(value) => {
              setChosen(value);
              // A token typed for one service has no business in another.
              setForm(EMPTY);
            }}
          />
        )}
        {kind === "uwudocs" ? (
          <>
            <Field key="code" label={t("uwudocs.code")} hint={t("uwudocs.codeHint")} required {...field("code")} />
            <Field key="url" label={t("uwudocs.url")} hint={t("uwudocs.urlHint")} type="url" {...field("url")} />
          </>
        ) : (
          <>
            <Field
              key={`${kind}-address`}
              label={t("uwudocs.address")}
              placeholder={`https://${kind}.example.com`}
              type="url"
              inputMode="url"
              required
              {...field("url")}
            />
            <Field
              key={`${kind}-token`}
              label={t("uwudocs.token")}
              hint={t(`uwudocs.tokenHint.${kind}`)}
              type="password"
              required
              {...field("token")}
            />
            {kind === "papra" && (
              <Field
                key="organization"
                label={t("uwudocs.organizationId")}
                hint={t("uwudocs.organizationIdHint")}
                required
                {...field("organizationId")}
              />
            )}
          </>
        )}
        <div>
          <Button type="submit" variant="primary" icon={ICONS.connect} busy={busy}>
            {t("uwudocs.connect")}
          </Button>
        </div>
      </form>
    );
  }

  const time = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <Row label={t("uwudocs.connected", { service: FILING_NAMES[link.kind] })} description={link.url ?? undefined}>
      {link.organizationId && (
        <p className="text-meta break-words text-muted">
          {t("uwudocs.organizationId")}: {link.organizationId}
        </p>
      )}
      {link.lastSentAt && (
        <p className="text-meta text-muted">{t("uwudocs.lastSent", { time: time(link.lastSentAt) })}</p>
      )}
      {link.lastError && (
        <p role="status" className="text-meta text-danger-ink">
          {t("uwudocs.lastError", { error: link.lastError })}
        </p>
      )}
      <div>
        <Button variant="danger" icon={ICONS.disconnect} busy={busy} onClick={() => void save({ disconnect: true })}>
          {t("uwudocs.disconnect")}
        </Button>
      </div>
    </Row>
  );
}

function Field({
  label,
  hint,
  onChange,
  ...input
}: { label: string; hint?: string; onChange: (value: string) => void } & Omit<
  ComponentProps<typeof TextInput>,
  "onChange"
>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-body font-semibold">
        {label}
      </label>
      <TextInput
        {...input}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        // Browsers ignore "off" on password fields and would fill in the mail login.
        autoComplete={input.type === "password" ? "new-password" : "off"}
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-describedby={hint && `${id}-hint`}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
