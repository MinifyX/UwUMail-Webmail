import { useQueryClient } from "@tanstack/react-query";
import { Button, revealFrom, UwuLabels } from "@uwusuite/design";
import { useEffect, useLayoutEffect, useState } from "react";
import { useApplyNyuLevel } from "@/components/nyu/level";
import { NyuStage } from "@/components/nyu/NyuStage";
import { NyuScene } from "@/components/nyu/scenes";
import { Toaster } from "@/components/ui/Toaster";
import { DangerousFileQuestion } from "@/features/attachments/DangerousFileQuestion";
import { DeleteForeverQuestion } from "@/features/mail/DeleteForeverQuestion";
import { LinkSheet, LinkStatus } from "@/features/mail/LinkPreview";
import { LinkWarning } from "@/features/mail/LinkWarning";
import { MailShell } from "@/features/shell/MailShell";
import { useApplyLanguage, useSuiteLabels, useT } from "@/i18n";
import { BackendError, isDemo, loadBackend } from "@/backend/backend";
import { clearLocalDraft } from "@/features/compose/localDraft";
import { PORTAL_URL, loadSession, webmailAccess } from "@/backend/server";
import { useApplyBrand } from "@/lib/brand";
import { useApplyTheme } from "@/lib/theme";
import { forgetWebPush, startWebPush } from "@/push";
import { startSettingsSync } from "@/state/accountSync";
import { claimBrowser } from "@/state/browserOwner";
import { applyServerPreferences } from "@/state/settings";

type Boot =
  | { state: "loading" }
  | { state: "ready" }
  | { state: "signedOut" }
  | { state: "off"; reason: "server" | "account" }
  | { state: "error"; message: string };

/** Sends someone to the portal's login and back here afterwards. */
function toLogin(): void {
  const next = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
  window.location.replace(`${PORTAL_URL}?next=${next}`);
}

function Message({
  scene,
  title,
  children,
  action,
}: {
  scene: "noAccount" | "loadError" | "offline";
  title: string;
  children: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <NyuScene name={scene} className="h-40 w-auto" />
      <h1 className="text-title font-bold text-ink">{title}</h1>
      <p className="text-ink-soft max-w-[420px] text-body">{children}</p>
      {action && <Button onClick={action.onClick}>{action.label}</Button>}
    </div>
  );
}

function BootScreen({ boot }: { boot: Exclude<Boot, { state: "ready" }> }) {
  const { t } = useT();
  if (boot.state === "loading") {
    return (
      <div className="flex h-full items-center justify-center">
        <NyuScene name="startup" motion="bob" className="h-28 w-auto" />
        <span className="sr-only">{t("status.loading")}</span>
      </div>
    );
  }
  if (boot.state === "signedOut") {
    return (
      <Message
        scene="noAccount"
        title={t("boot.signedOut.title")}
        action={{ label: t("boot.signedOut.action"), onClick: toLogin }}
      >
        {t("boot.signedOut.body")}
      </Message>
    );
  }
  if (boot.state === "off") {
    return (
      <Message
        scene="noAccount"
        title={t("boot.off.title")}
        action={{ label: t("boot.toPortal"), onClick: () => window.location.assign(PORTAL_URL) }}
      >
        {boot.reason === "server" ? t("boot.off.server") : t("boot.off.account")}
      </Message>
    );
  }
  return (
    <Message
      scene="loadError"
      title={t("boot.error.title")}
      action={{ label: t("boot.error.action"), onClick: () => window.location.reload() }}
    >
      {boot.message}
    </Message>
  );
}

export function App() {
  const [boot, setBoot] = useState<Boot>({ state: "loading" });
  useApplyTheme();
  useApplyNyuLevel();
  useApplyLanguage();
  const labels = useSuiteLabels();
  // Name, logo and colour of the server; UwUMail until the session says otherwise, and in the demo.
  useApplyBrand();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Sample data means no server at all: asking it who is signed in would be the one call
        // that still needs one.
        if (isDemo()) {
          await loadBackend();
          void startSettingsSync();
          if (!cancelled) setBoot({ state: "ready" });
          return;
        }
        const session = await loadSession();
        if (cancelled) return;
        if (!session) {
          // The subscription belonged to the session that ended; the browser's goes too, and so
          // does an unsent draft on a shared computer.
          setBoot({ state: "signedOut" });
          return;
        }
        // What an earlier login left in this browser is theirs, not this account's (security-audit W-12).
        claimBrowser(session.account.login);
        applyServerPreferences(session.preferences);
        const access = await webmailAccess();
        if (cancelled) return;
        if (!access.allowed) {
          void forgetWebPush();
          setBoot({ state: "off", reason: access.reason ?? "server" });
          return;
        }
        await loadBackend();
        // The settings that follow the account come from the server's settings extension.
        void startSettingsSync();
        // Notifications while the webmail is closed: renewed on every start, see push/.
        void startWebPush();
        if (!cancelled) setBoot({ state: "ready" });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof BackendError && error.code === "signed_out") {
          setBoot({ state: "signedOut" });
          return;
        }
        if (error instanceof BackendError && error.code === "webmail_disabled") {
          setBoot({ state: "off", reason: "server" });
          return;
        }
        setBoot({ state: "error", message: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Once per start: the mail comes out of the logo (or the middle on a phone) after loading.
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    if (boot.state === "ready" && root) revealFrom(root);
  }, [boot.state]);

  // Signed out: after the shell is gone, so a composer's last local copy is cleared too.
  useEffect(() => {
    if (boot.state !== "signedOut") return;
    void forgetWebPush();
    clearLocalDraft();
  }, [boot.state]);

  // A session that ends while the tab is open leads back to the login, not to error toasts.
  const client = useQueryClient();
  useEffect(() => {
    const ended = (event: { type: string; action?: { type: string; error?: unknown } }) => {
      const error = event.type === "updated" && event.action?.type === "error" ? event.action.error : null;
      if (error instanceof BackendError && error.code === "signed_out") setBoot({ state: "signedOut" });
    };
    const stopQueries = client.getQueryCache().subscribe(ended);
    const stopMutations = client.getMutationCache().subscribe(ended);
    return () => {
      stopQueries();
      stopMutations();
    };
  }, [client]);

  return (
    <UwuLabels labels={labels}>
      {boot.state === "ready" ? <MailShell /> : <BootScreen boot={boot} />}
      <LinkWarning />
      <LinkSheet />
      <LinkStatus />
      <DeleteForeverQuestion />
      <DangerousFileQuestion />
      <NyuStage />
      <Toaster />
    </UwuLabels>
  );
}
