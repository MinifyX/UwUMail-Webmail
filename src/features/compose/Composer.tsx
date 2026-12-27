import { Button, Icon, IconButton, ICONS, Menu } from "@uwusuite/design";
import clsx from "clsx";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { backend, BackendError } from "@/backend/backend";
import type { Identity, OutgoingAttachment, Signature } from "@/backend/types";
import { defaultSignature, withSignature, withoutSignatureMarker } from "@/lib/signatures";
import { useBackLayer } from "@/lib/backStack";
import { useIsPhone } from "@/lib/device";
import { insertDroppedHtml } from "./droppedHtml";
import { clearLocalDraft, markLocalDraftSaved, saveLocalDraft } from "./localDraft";
import { AccountDot } from "@/components/ui/Avatar";
import { useT } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { readAsDataUrl } from "@/lib/files";
import { escapeHtml, formatSize } from "@/lib/format";
import { modKey } from "@/lib/platform";
import { htmlToPlainText, isSafeLinkTarget, quotableHtml } from "@/lib/safeHtml";
import {
  useAccounts,
  useDomainSignatures,
  useIdentities,
  useMaxSendDelay,
  useMaxUploadSize,
  useMessageActions,
  useSendPolicy,
  useSignatures,
} from "@/lib/queries";
import { OPEN_SEND_POLICY, undeliverableRecipients } from "@/lib/internalOnly";
import { companyFooterFor } from "@/lib/domainSignatures";
import { toast } from "@/state/toasts";
import { useUi, type ComposeRequest } from "@/state/ui";
import { forwardedAttachments, initialDraft, replyFrom, type DraftState } from "./draft";
import { RecipientInput, type RecipientHandle } from "./RecipientInput";
import { SendLaterDialog } from "./SendLater";
import { announceSent } from "./undoSend";
import {
  ComposeAssistButton,
  ComposeAssistPanel,
  type ComposeAssistContext,
  type ComposeAssistStart,
} from "../assist/ComposeAssist";
import { appendToOwnText, ownText, replaceOwnText } from "../assist/draftText";
import { useAssistFeature } from "../assist/useAssist";
import { needsAttachmentReminder } from "./attachmentReminder";
import { AttachmentReminderDialog } from "./AttachmentReminderDialog";
import { insertableTemplateHtml, SaveTemplateDialog, TemplatesMenu } from "./TemplatesMenu";
import { fillText, templateValues } from "@/lib/templates";
import { useSettings, type MailTemplate } from "@/state/settings";

/** Quiet for this long after the last change, then the draft goes to the server. */
const DRAFT_SAVE_DELAY = 2500;
/** While someone keeps typing, it still goes at least this often. */
const DRAFT_SAVE_MAX_WAIT = 15_000;

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: string } | { kind: "local" };

export function Composer() {
  const request = useUi((s) => s.compose);
  if (!request) return null;
  return <ComposerWindow key={request.key} request={request} />;
}

function ComposerWindow({ request }: { request: ComposeRequest }) {
  const { t, i18n } = useT();
  const { data: accounts = [] } = useAccounts();
  const { data: identities } = useIdentities();
  const closeCompose = useUi((s) => s.closeCompose);
  const minimized = useUi((s) => s.composeMinimized);
  const setMinimized = useUi((s) => s.setComposeMinimized);
  const { refresh } = useMessageActions();

  // The draft is created once per compose request (the component is keyed by it).
  const [initial] = useState(() => initialDraft(request, accounts, identities ?? [], t, i18n.language));
  const [draft, setDraft] = useState<DraftState>(initial);
  const accountId = draft.accountId || accounts[0]?.id || "";
  // Show the Cc/Bcc rows when either is set, so a Bcc that arrived (e.g. from a mailto link) is
  // never present but invisible (security-audit W-1).
  const [showCc, setShowCc] = useState(initial.cc.length > 0 || initial.bcc.length > 0);
  const [large, setLarge] = useState(false);
  const [attachments, setAttachments] = useState<OutgoingAttachment[]>(
    () =>
      request.attachments ??
      (request.mode === "forward" && request.source && !request.restore ? forwardedAttachments(request.source) : []),
  );
  const [sending, setSending] = useState(false);
  const [pickingTime, setPickingTime] = useState(false);
  const { data: maxSendDelay = 0 } = useMaxSendDelay();
  const { data: maxUploadSize = 0 } = useMaxUploadSize();
  // An account limited to its own server: other recipients are marked and block sending.
  const queryClient = useQueryClient();
  const { data: sendPolicy = OPEN_SEND_POLICY } = useSendPolicy(accountId);
  const internalNoteId = useId();
  const toInput = useRef<RecipientHandle>(null);
  const ccInput = useRef<RecipientHandle>(null);
  const bccInput = useRef<RecipientHandle>(null);
  /** The recipients with what is still being typed; null, and says why, when the mail can't go to them. */
  const takeRecipients = () => {
    const to = toInput.current ? toInput.current.flush() : draft.to;
    const cc = ccInput.current ? ccInput.current.flush() : draft.cc;
    const bcc = bccInput.current ? bccInput.current.flush() : draft.bcc;
    if (!to || !cc || !bcc) {
      setError(t("compose.unfinishedRecipient"));
      return null;
    }
    const all = [...to, ...cc, ...bcc];
    if (all.length === 0) {
      setError(t("compose.noRecipients"));
      return null;
    }
    const undeliverable = undeliverableRecipients(all, sendPolicy);
    if (undeliverable.length > 0) {
      setError(t("compose.externalBlocked", { list: undeliverable.map((a) => a.email).join(", ") }));
      return null;
    }
    return { to, cc, bcc };
  };
  /** Files still being read into the draft: sending or closing now would leave them out. */
  const [reading, setReading] = useState(0);
  const filesReady = () => {
    if (reading > 0) setError(t("compose.attachReading"));
    return reading === 0;
  };
  /** Sending waits for an answer: the text speaks of an attachment, and there is none. */
  const [reminding, setReminding] = useState<{ sendAt?: string } | null>(null);
  /** The template menu, opened from the toolbar or by typing "/" in the text. */
  const [templatesOpen, setTemplatesOpen] = useState<"toolbar" | "slash" | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const templatePicked = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const editor = useRef<HTMLDivElement | null>(null);
  /** A drag that started in the editor itself: moving text, not markup from elsewhere. */
  const draggingInside = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // Signatures: the address's default goes in when the draft starts, or once they've loaded.
  const { data: signatures } = useSignatures();
  const signatureKind = request.mode === "new" ? "new" : "reply";
  const placement = request.mode === "new" ? "end" : "beforeQuote";
  const emailOf = (account: string, from: string) => from || accounts.find((a) => a.id === account)?.email || "";
  const [signedAtStart] = useState(() => !request.restore && signatures !== undefined && identities !== undefined);
  const [initialBody] = useState(() => {
    if (!signedAtStart || !signatures) return initial.html;
    const from = initial.fromEmail ?? (request.source ? replyFrom(request.source, identities ?? []) : "");
    const signature = defaultSignature(
      signatures,
      emailOf(initial.accountId || accounts[0]?.id || "", from),
      signatureKind,
    );
    return signature ? withSignature(initial.html, signature, placement) : initial.html;
  });
  const signatureAdded = useRef(signedAtStart);
  /** Still the automatic signature, so changing the sender changes it too. */
  const autoSignature = useRef(true);
  // The body lives outside React, so it survives minimizing (the editor unmounts meanwhile).
  const body = useRef(initialBody);
  const [edits, setEdits] = useState(0);
  const phone = useIsPhone();
  // On the phone the back gesture shrinks the draft to a bar instead of losing it.
  useBackLayer(phone && !minimized, () => setMinimized(true));

  const inReplyTo = request.mode === "forward" ? undefined : (request.restore?.inReplyTo ?? request.source?.id);
  // Drafts: changed since the last save, the key of the server copy and where it lives.
  const dirty = useRef(request.restore?.savedToServer === false);
  const draftKey = useRef(request.restore?.draftKey);
  const draftId = useRef(request.restore?.draftId);
  const [copyId] = useState(() => request.restore?.copyId ?? crypto.randomUUID());
  const savedAccount = useRef(
    request.restore?.draftKey || request.restore?.draftId ? request.restore.accountId : undefined,
  );
  const lastSave = useRef(0);
  const saving = useRef<Promise<void>>(Promise.resolve());
  /** Each attachment as the server keeps it after a save, so it is uploaded once, not on every save. */
  const stored = useRef(new WeakMap<OutgoingAttachment, OutgoingAttachment>());
  const onServer = (files: OutgoingAttachment[]) => files.map((file) => stored.current.get(file) ?? file);
  /** Sent or thrown away: nothing may save the draft again. */
  const finished = useRef(false);
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });
  // The AI assistant: what was asked, and where in the draft the answer may go.
  const assistAvailable = useAssistFeature("compose");
  const [assist, setAssist] = useState<{
    key: number;
    start: ComposeAssistStart;
    context: ComposeAssistContext;
    range: Range | null;
  } | null>(null);
  /** The last cursor or marked text inside the editor, kept while the focus is elsewhere. */
  const lastRange = useRef<Range | null>(null);
  useEffect(() => {
    const remember = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || !editor.current) return;
      const range = selection.getRangeAt(0);
      if (editor.current.contains(range.commonAncestorContainer)) lastRange.current = range.cloneRange();
    };
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, []);

  /** Puts `signature` in place of the current one (null removes it). Only touches the editor, not React state. */
  const applySignature = useCallback(
    (signature: Signature | null) => {
      const next = withSignature(editor.current?.innerHTML ?? body.current, signature, placement);
      body.current = next;
      if (editor.current) editor.current.innerHTML = next;
    },
    [placement],
  );
  // Until someone picks a sender, a reply comes from the address it was sent to (also once the addresses load).
  const fromEmail = draft.fromEmail ?? (request.source ? replyFrom(request.source, identities ?? []) : "");
  const senderEmail = emailOf(accountId, fromEmail);
  // The server appends the domain's mandatory company footer on sending; the composer only says so.
  const { data: domainSignatures } = useDomainSignatures();
  const companyFooter = companyFooterFor(domainSignatures, senderEmail);
  useEffect(() => {
    if (signatureAdded.current || request.restore || !signatures || !identities || dirty.current) return;
    signatureAdded.current = true;
    const signature = defaultSignature(signatures, senderEmail, signatureKind);
    if (signature) applySignature(signature);
  }, [signatures, identities, senderEmail, signatureKind, request.restore, applySignature]);
  const latest = useRef({ draft, accountId, attachments, fromEmail });
  useEffect(() => {
    latest.current = { draft, accountId, attachments, fromEmail };
  });

  const localCopy = useCallback(
    (savedToServer: boolean) => {
      const { draft: current } = latest.current;
      saveLocalDraft({
        mode: request.mode,
        accountId: latest.current.accountId,
        fromEmail: latest.current.fromEmail || undefined,
        to: current.to,
        cc: current.cc,
        bcc: current.bcc,
        subject: current.subject,
        html: body.current,
        inReplyTo,
        draftKey: draftKey.current,
        draftId: draftId.current,
        copyId,
        savedToServer,
      });
    },
    [request.mode, inReplyTo, copyId],
  );

  /** Saves the draft into the Drafts folder, one save after the other. */
  const saveDraft = useCallback(() => {
    const run = async () => {
      if (!dirty.current || finished.current) return;
      dirty.current = false;
      lastSave.current = Date.now();
      const { draft: current, accountId: account, attachments: files } = latest.current;
      const html = quotableHtml(editor.current?.innerHTML ?? body.current);
      setSaveState({ kind: "saving" });
      try {
        const saved = await backend().saveDraft({
          accountId: account,
          fromEmail: latest.current.fromEmail || undefined,
          to: current.to,
          cc: current.cc,
          bcc: current.bcc,
          subject: current.subject,
          html,
          text: htmlToPlainText(html),
          inReplyTo,
          attachments: onServer(files),
          draftKey: draftKey.current,
          draftId: savedAccount.current === account ? draftId.current : undefined,
        });
        saved.attachments?.forEach((attachment, index) => stored.current.set(files[index]!, attachment));
        // Written from another mailbox now: the old copy goes.
        const previous = savedAccount.current;
        if (previous && previous !== account)
          void backend()
            .deleteDraft(previous, { draftKey: saved.draftKey, draftId: draftId.current })
            .catch(() => {});
        draftKey.current = saved.draftKey;
        draftId.current = saved.emailId;
        savedAccount.current = account;
        if (!dirty.current) markLocalDraftSaved(copyId, saved.draftKey, saved.emailId);
        setSaveState({ kind: "saved", at: saved.savedAt });
      } catch {
        // Kept on this device; the next change or closing tries again.
        dirty.current = true;
        setSaveState({ kind: "local" });
      }
    };
    saving.current = saving.current.then(run);
    return saving.current;
  }, [inReplyTo, copyId]);

  const changed = () => {
    dirty.current = true;
  };

  useEffect(() => {
    if (!dirty.current || finished.current) return;
    const local = window.setTimeout(() => localCopy(false), 500);
    const sinceSave = Date.now() - lastSave.current;
    const server = window.setTimeout(
      () => void saveDraft(),
      Math.max(0, Math.min(DRAFT_SAVE_DELAY, DRAFT_SAVE_MAX_WAIT - sinceSave)),
    );
    return () => {
      window.clearTimeout(local);
      window.clearTimeout(server);
    };
  }, [draft, edits, attachments, localCopy, saveDraft]);

  // Replaced by another compose window or closed from elsewhere: nothing typed gets lost.
  useEffect(
    () => () => {
      if (dirty.current && !finished.current) {
        localCopy(false);
        void saveDraft();
      }
    },
    [localCopy, saveDraft],
  );

  /** Closes the window; the draft stays in the Drafts folder. */
  const close = () => {
    if (sending || !filesReady()) return;
    const worthKeeping = dirty.current || savedAccount.current !== undefined;
    closeCompose();
    if (!worthKeeping) {
      clearLocalDraft(copyId);
      return;
    }
    if (dirty.current) localCopy(false);
    void saveDraft().then(() => {
      if (dirty.current) {
        toast(t("toast.draftLocal"), "error");
      } else {
        clearLocalDraft(copyId);
        toast(t("toast.draftSaved"), "success");
      }
    });
  };

  /** Throws the draft away, also from the Drafts folder. */
  const discard = () => {
    if (sending) return;
    const hadDraft = savedAccount.current !== undefined || dirty.current;
    finished.current = true;
    clearLocalDraft(copyId);
    closeCompose();
    // After a save that may still be on its way, so it can't bring the draft back.
    void saving.current.then(async () => {
      if (savedAccount.current)
        await backend()
          .deleteDraft(savedAccount.current, { draftKey: draftKey.current, draftId: draftId.current })
          .catch(() => {});
    });
    if (hadDraft) toast(t("toast.draftDiscarded"));
  };

  // Closed: the focus goes back to what opened the composer instead of getting lost.
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && opener instanceof HTMLElement) opener.focus();
      });
    },
    [opener],
  );
  // Minimized with the keyboard, the focus moves to the bar, and back into the text.
  const bar = useRef<HTMLButtonElement>(null);
  const wasMinimized = useRef(minimized);
  useEffect(() => {
    if (wasMinimized.current === minimized) return;
    wasMinimized.current = minimized;
    if (document.activeElement !== document.body) return;
    (minimized ? bar : editor).current?.focus();
  }, [minimized]);

  useEffect(() => {
    if (request.mode !== "new") {
      editor.current?.focus();
      const selection = window.getSelection();
      if (editor.current && selection) {
        selection.selectAllChildren(editor.current);
        selection.collapseToStart();
      }
    }
  }, [initial, request.mode]);

  // Every address to send from; before they load, each mailbox's own.
  const senders =
    identities ??
    accounts.map((a) => ({
      id: a.id,
      accountId: a.id,
      email: a.email,
      name: a.displayName,
      primary: true,
      fromServer: false,
    }));
  const senderOption = (s: Identity) => (
    <option key={s.id} value={senderKey(s.accountId, s.primary ? "" : s.email)}>
      {s.name || accounts.find((a) => a.id === s.accountId)?.displayName} &lt;{s.email}&gt;
    </option>
  );

  const pickSignature = (signature: Signature | null) => {
    autoSignature.current = false;
    applySignature(signature);
    changed();
    setEdits((count) => count + 1);
  };

  const update = (patch: Partial<DraftState>) => {
    setError(null);
    changed();
    setDraft((current) => ({ ...current, ...patch }));
  };

  const format = (command: "bold" | "italic" | "insertUnorderedList" | "createLink") => {
    const selection = window.getSelection();
    const inside = !!editor.current?.contains(selection?.anchorNode ?? null);
    editor.current?.focus();
    // From the phone's format menu the menu had the focus: back to where the cursor was.
    const range = liveRange(lastRange.current);
    if (!inside && range && selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (command === "createLink") {
      const url = window.prompt(t("compose.linkPrompt"), "https://");
      if (url && isSafeLinkTarget(url)) document.execCommand("createLink", false, url.trim());
      return;
    }
    document.execCommand(command);
  };

  /** Puts a template in at the cursor (in place of the "/" that opened the menu); the subject only when empty. */
  const insertTemplate = (template: MailTemplate, fromSlash: boolean) => {
    const node = editor.current;
    if (!node) return;
    const sender = senders.find(
      (s) => s.accountId === accountId && s.email.toLowerCase() === senderEmail.toLowerCase(),
    );
    const values = templateValues({
      to: draft.to,
      myName: sender?.name || accounts.find((a) => a.id === accountId)?.displayName || "",
      language: i18n.language,
    });
    const html = insertableTemplateHtml(template.html, values);
    const range = liveRange(lastRange.current);
    const selection = window.getSelection();
    node.focus();
    if (range && selection) {
      const { startContainer, startOffset } = range;
      if (
        fromSlash &&
        range.collapsed &&
        startContainer.nodeType === Node.TEXT_NODE &&
        startOffset > 0 &&
        startContainer.textContent?.[startOffset - 1] === "/"
      ) {
        range.setStart(startContainer, startOffset - 1);
      }
      selection.removeAllRanges();
      selection.addRange(range);
      document.execCommand("insertHTML", false, html);
    } else {
      // No cursor in the text yet: at the top, above the signature and any quote.
      node.innerHTML = html + node.innerHTML;
    }
    body.current = node.innerHTML;
    setEdits((count) => count + 1);
    if (!draft.subject.trim() && template.subject.trim()) update({ subject: fillText(template.subject, values) });
    else {
      setError(null);
      changed();
    }
  };

  /** False once another mail took this composer's place. */
  const stillOpen = () => useUi.getState().compose?.key === request.key;

  /** Hands the mail to the server: it goes after the undo window, or at `sendAt`. */
  const send = async (sendAt?: string, remindedAlready = false) => {
    // Already on its way (a second Ctrl+Enter): one mail, not two.
    if (finished.current) return;
    const recipients = takeRecipients();
    if (!recipients || !filesReady()) return;
    // Before the undo window too: undoing is for second thoughts, this is for a forgotten file.
    if (
      !remindedAlready &&
      needsAttachmentReminder(
        editor.current?.innerHTML ?? body.current,
        attachments.length,
        useSettings.getState().attachmentReminder,
      )
    ) {
      setReminding({ sendAt });
      return;
    }
    // What people paste can carry forms or remote content; send only the safe part.
    const html = withoutSignatureMarker(quotableHtml(editor.current?.innerHTML ?? body.current));
    setSending(true);
    finished.current = true;
    try {
      await saving.current;
      const message = {
        accountId,
        fromEmail: fromEmail || undefined,
        ...recipients,
        subject: draft.subject,
        html,
        text: htmlToPlainText(html),
        inReplyTo,
        attachments: onServer(attachments),
        ...(savedAccount.current === accountId ? { draftKey: draftKey.current, draftId: draftId.current } : {}),
      };
      // The server holds it back for the undo window (or until `sendAt`) and says until when.
      const receipt = await backend().send(message, sendAt ? { sendAt } : {});
      // Written in another mailbox before: sending there doesn't remove that copy.
      if (savedAccount.current && savedAccount.current !== accountId) {
        void backend()
          .deleteDraft(savedAccount.current, { draftKey: draftKey.current, draftId: draftId.current })
          .catch(() => {});
      }
      clearLocalDraft(copyId);
      if (stillOpen()) closeCompose();
      announceSent(receipt, sendAt !== undefined);
      void refresh();
    } catch (reason) {
      finished.current = false;
      // A refusal may come from a limit an administrator set after the composer looked: read it anew.
      if (reason instanceof BackendError) void queryClient.invalidateQueries({ queryKey: ["sendPolicy"] });
      const message =
        reason instanceof BackendError && reason.code === "internal_only"
          ? t("compose.internalOnlyRefused")
          : t("toast.sendFailed", { reason: errorText(reason) });
      if (stillOpen()) {
        setError(message);
        setMinimized(false);
      } else {
        // Another mail was opened meanwhile: this one stays a draft.
        dirty.current = true;
        localCopy(false);
        void saveDraft();
        toast(message, "error");
      }
    } finally {
      setSending(false);
    }
  };

  /** A range that still points into the editor as it is now. */
  const liveRange = (range: Range | null) =>
    range && editor.current?.contains(range.startContainer) && editor.current.contains(range.endContainer)
      ? range
      : null;

  /** What the draft gives the assistant now: the marked text, or the own part of it. */
  const assistContext = (range = liveRange(lastRange.current)): ComposeAssistContext => {
    const html = editor.current?.innerHTML ?? body.current;
    const marked = range && !range.collapsed ? range.toString().trim() : "";
    return {
      source: marked ? { scope: "selection", text: marked } : { scope: "own", text: ownText(html) },
      subject: draft.subject,
      replyToEmailId: inReplyTo ?? null,
      language: i18n.language,
    };
  };

  const openAssist = (start: ComposeAssistStart) => {
    const range = liveRange(lastRange.current);
    setAssist((current) => ({
      key: (current?.key ?? 0) + 1,
      start,
      range: range?.cloneRange() ?? null,
      context: assistContext(range),
    }));
  };

  /** Puts the assistant's text into the draft, with the browser's undo where it can. */
  const applyAssist = (how: "insert" | "replace", text: string) => {
    const node = editor.current;
    if (!node || !assist) return;
    const inline = escapeHtml(text.trim()).replace(/\r?\n/g, "<br>");
    const target = how === "replace" ? liveRange(assist.range) : liveRange(lastRange.current);
    const selection = window.getSelection();
    if (how === "replace" && assist.context.source.scope === "selection" && target && selection) {
      node.focus();
      selection.removeAllRanges();
      selection.addRange(target);
      document.execCommand("insertHTML", false, inline);
    } else if (how === "replace") {
      node.innerHTML = replaceOwnText(node.innerHTML, text);
    } else if (target && selection) {
      node.focus();
      selection.removeAllRanges();
      target.collapse(false);
      selection.addRange(target);
      document.execCommand("insertHTML", false, inline);
    } else {
      node.innerHTML = appendToOwnText(node.innerHTML, text);
    }
    body.current = node.innerHTML;
    setError(null);
    changed();
    setEdits((count) => count + 1);
    setAssist(null);
    toast(t("assist.compose.applied"), "success");
  };

  const title =
    draft.subject ||
    t(request.mode === "forward" ? "compose.forward" : request.mode === "new" ? "compose.new" : "compose.reply");
  const account = accounts.find((a) => a.id === accountId);

  if (minimized && phone) {
    const names = [...draft.to, ...draft.cc, ...draft.bcc].map((a) => a.name || a.email).join(", ");
    return (
      <div className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex animate-slide-up items-center gap-2 rounded-card bg-window-bar py-1.5 pr-1.5 pl-4 text-window-bar-ink shadow-float">
        <Icon icon={ICONS.compose} className="shrink-0 text-window-bar-accent" />
        <button ref={bar} type="button" onClick={() => setMinimized(false)} className="min-w-0 flex-1 py-1 text-left">
          <span className="block truncate text-body font-bold">
            {names ? t("mobile.draft.to", { names }) : title}
            {names && draft.subject ? `: ${draft.subject}` : ""}
          </span>
          <span className="block text-caption opacity-70">{t("mobile.draft.continue")}</span>
        </button>
        <button
          type="button"
          onClick={discard}
          disabled={sending}
          aria-label={t("compose.discard")}
          title={t("compose.discard")}
          className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-white/10 disabled:opacity-50"
        >
          <Icon icon={ICONS.close} />
        </button>
      </div>
    );
  }

  if (minimized) {
    return (
      <button
        ref={bar}
        type="button"
        onClick={() => setMinimized(false)}
        className="fixed right-6 bottom-0 z-40 flex h-12 w-80 items-center gap-3 rounded-t-2xl bg-window-bar px-4 text-left text-body font-semibold text-window-bar-ink shadow-float"
      >
        <Icon icon={ICONS.send} className="text-window-bar-accent" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <Icon icon={ICONS.expand} className="rotate-180" />
      </button>
    );
  }

  return (
    <section
      role="dialog"
      aria-label={title}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          void send();
        }
        if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "d") {
          event.preventDefault();
          discard();
        }
        if (event.key === "Escape") setMinimized(true);
      }}
      className={clsx(
        // clip, not hidden: focusing a covered button must not scroll the whole composer sideways.
        "fixed z-40 flex animate-slide-up flex-col overflow-clip bg-surface",
        phone
          ? "inset-0"
          : large
            ? "inset-x-[max(24px,calc(50vw-460px))] top-10 bottom-10 rounded-2xl border border-line shadow-float"
            : "right-6 bottom-6 h-[min(620px,calc(100vh-48px))] w-[min(580px,calc(100vw-48px))] rounded-2xl border border-line shadow-float",
      )}
    >
      <header
        className={clsx(
          "flex items-center gap-1 bg-window-bar pr-2 text-window-bar-ink",
          phone ? "py-1.5 pl-1.5" : "py-2 pl-5",
        )}
      >
        {phone && (
          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label={t("compose.minimize")}
            title={t("compose.minimize")}
            className="grid size-10 place-items-center rounded-full hover:bg-white/10"
          >
            <Icon icon={ICONS.back} size="lg" />
          </button>
        )}
        <h2 className="min-w-0 flex-1 truncate text-body font-bold">{title}</h2>
        {!phone && (
          <>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              aria-label={t("compose.minimize")}
              title={t("compose.minimize")}
              className="grid size-8 place-items-center rounded-full hover:bg-white/10"
            >
              <Icon icon={ICONS.expand} />
            </button>
            <button
              type="button"
              onClick={() => setLarge(!large)}
              aria-label={t(large ? "compose.minimize" : "compose.expand")}
              title={t(large ? "compose.minimize" : "compose.expand")}
              className="grid size-8 place-items-center rounded-full hover:bg-white/10"
            >
              {large ? <Icon icon={ICONS.exitFullscreen} /> : <Icon icon={ICONS.fullscreen} />}
            </button>
          </>
        )}
        <button
          type="button"
          onClick={close}
          disabled={sending}
          aria-label={t("compose.close")}
          title={t("compose.close")}
          className="grid size-8 place-items-center rounded-full hover:bg-white/10 disabled:opacity-50"
        >
          <Icon icon={ICONS.close} />
        </button>
      </header>

      {senders.length > 1 && (
        <div className="flex h-11 items-center gap-2 border-b border-hairline px-4">
          <label
            htmlFor="compose-from"
            className="min-w-16 shrink-0 text-meta font-semibold whitespace-nowrap text-muted"
          >
            {t("compose.from")}
          </label>
          {account && <AccountDot color={account.color} />}
          <select
            id="compose-from"
            value={senderKey(accountId, fromEmail)}
            onChange={(event) => {
              const sender = senders.find(
                (s) => senderKey(s.accountId, s.primary ? "" : s.email) === event.target.value,
              );
              if (!sender) return;
              if (autoSignature.current && signatures) {
                applySignature(defaultSignature(signatures, sender.email, signatureKind) ?? null);
              }
              update({ accountId: sender.accountId, fromEmail: sender.primary ? "" : sender.email });
            }}
            className="h-9 min-w-0 flex-1 bg-transparent text-body outline-none"
          >
            {senders.map(senderOption)}
          </select>
        </div>
      )}

      {companyFooter && (
        <p className="border-b border-hairline px-4 py-1.5 text-caption text-muted" data-testid="company-footer-note">
          {t("compose.companyFooter")}
        </p>
      )}

      <div className="relative">
        <RecipientInput
          ref={toInput}
          label={t("compose.to")}
          value={draft.to}
          onChange={(to) => update({ to })}
          autoFocus={request.mode !== "reply" && request.mode !== "replyAll"}
          policy={sendPolicy}
          describedBy={sendPolicy.internalOnly ? internalNoteId : undefined}
        />
        {!showCc && (
          <button
            type="button"
            onClick={() => setShowCc(true)}
            className="absolute top-2.5 right-4 rounded-full px-2 py-1 text-caption font-semibold text-muted hover:bg-accent-tint hover:text-accent-ink"
          >
            {t("compose.showCcBcc")}
          </button>
        )}
      </div>
      {showCc && (
        <>
          <RecipientInput
            ref={ccInput}
            label={t("compose.cc")}
            value={draft.cc}
            onChange={(cc) => update({ cc })}
            policy={sendPolicy}
            describedBy={sendPolicy.internalOnly ? internalNoteId : undefined}
          />
          <RecipientInput
            ref={bccInput}
            label={t("compose.bcc")}
            value={draft.bcc}
            onChange={(bcc) => update({ bcc })}
            policy={sendPolicy}
            describedBy={sendPolicy.internalOnly ? internalNoteId : undefined}
          />
        </>
      )}
      {sendPolicy.internalOnly && (
        <p
          id={internalNoteId}
          className="flex items-center gap-2 border-b border-hairline px-4 py-1.5 text-caption text-muted"
          data-testid="internal-only-note"
        >
          <Icon icon={ICONS.info} size="xs" className="shrink-0" />
          {t("compose.internalOnly")}
        </p>
      )}
      <div className="flex h-11 items-center gap-2 border-b border-hairline px-4">
        <label
          htmlFor="compose-subject"
          className="min-w-16 shrink-0 text-meta font-semibold whitespace-nowrap text-muted"
        >
          {t("compose.subject")}
        </label>
        <input
          id="compose-subject"
          value={draft.subject}
          onChange={(event) => update({ subject: event.target.value })}
          className="h-9 min-w-0 flex-1 bg-transparent text-body font-semibold outline-none"
        />
      </div>

      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div
          ref={(node) => {
            editor.current = node;
            // Clean the restored body too, so nothing remote survives a re-mount (security-audit W-2).
            if (node && node.innerHTML === "") node.innerHTML = quotableHtml(body.current);
          }}
          contentEditable
          role="textbox"
          aria-multiline
          aria-label={t("compose.placeholder")}
          data-placeholder={t("compose.placeholder")}
          onKeyDown={(event) => {
            // "/" at the start of a line or after a space offers the templates; the "/" stays
            // unless one is picked.
            if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
            if (Object.keys(useSettings.getState().templates).length === 0) return;
            const selection = window.getSelection();
            const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
            if (!range?.collapsed) return;
            const before =
              range.startContainer.nodeType === Node.TEXT_NODE
                ? (range.startContainer.textContent ?? "").slice(0, range.startOffset)
                : "";
            if (before !== "" && !/\s$/.test(before)) return;
            // After the browser typed it, so the cursor sits behind the "/".
            requestAnimationFrame(() => {
              const typed = window.getSelection();
              if (typed?.rangeCount) lastRange.current = typed.getRangeAt(0).cloneRange();
              templatePicked.current = false;
              setTemplatesOpen("slash");
            });
          }}
          onPaste={(event) => {
            // Pasted mail HTML goes through the same cleaner as saving and sending, so a remote
            // image (a tracking pixel) copied out of a message does not load from the app page
            // (security-audit W-2). Files/images with no markup are left to the browser.
            const html = event.clipboardData.getData("text/html");
            const text = event.clipboardData.getData("text/plain");
            if (!html && !text) return;
            event.preventDefault();
            const cleaned = html
              ? quotableHtml(html, { foreign: true })
              : text
                  .replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)
                  .replace(/\r?\n/g, "<br>");
            document.execCommand("insertHTML", false, cleaned);
            setError(null);
            changed();
            body.current = event.currentTarget.innerHTML;
            setEdits((count) => count + 1);
          }}
          onDragStart={() => {
            draggingInside.current = true;
          }}
          onDragEnd={() => {
            draggingInside.current = false;
          }}
          onDrop={(event) => {
            // Moving text inside the draft stays the browser's job; markup from elsewhere is cleaned.
            if (draggingInside.current || !insertDroppedHtml(event, (html) => quotableHtml(html, { foreign: true })))
              return;
            setError(null);
            changed();
            body.current = event.currentTarget.innerHTML;
            setEdits((count) => count + 1);
          }}
          onInput={(event) => {
            setError(null);
            changed();
            body.current = event.currentTarget.innerHTML;
            setEdits((count) => count + 1);
          }}
          className="min-h-full px-5 py-4 text-body leading-relaxed outline-none empty:before:pointer-events-none empty:before:text-muted empty:before:content-[attr(data-placeholder)] [&_a]:text-accent-ink [&_a]:underline [&_blockquote]:my-2 [&_blockquote]:border-l-[3px] [&_blockquote]:border-accent-tint-strong [&_blockquote]:pl-3 [&_blockquote]:text-muted [&_p]:min-h-[1.4em] [&_ul]:list-disc [&_ul]:pl-6"
        />
      </div>

      {assist && (
        <ComposeAssistPanel
          key={assist.key}
          start={assist.start}
          context={assist.context}
          subjectEmpty={!draft.subject.trim()}
          onInsert={(text) => applyAssist("insert", text)}
          onReplace={(text) => applyAssist("replace", text)}
          onSubject={(subject) => update({ subject })}
          onClose={() => setAssist(null)}
        />
      )}

      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2 border-t border-hairline px-4 py-2">
          {attachments.map((attachment, index) => (
            <li
              key={`${attachment.filename}-${index}`}
              className="flex h-8 items-center gap-2 rounded-full bg-canvas pr-1 pl-3 text-meta"
            >
              <Icon icon={ICONS.attachment} size="xs" className="text-muted" />
              <span className="max-w-[180px] truncate font-semibold">{attachment.filename}</span>
              <span className="text-muted">{formatSize(attachment.size, i18n.language)}</span>
              <button
                type="button"
                aria-label={t("compose.removeAttachment", { name: attachment.filename })}
                onClick={() => {
                  changed();
                  setAttachments(attachments.filter((_, i) => i !== index));
                }}
                className="grid size-6 place-items-center rounded-full hover:bg-accent-tint"
              >
                <Icon icon={ICONS.close} size="xs" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {reading > 0 && (
        <p role="status" className="border-t border-hairline px-4 py-2 text-meta text-muted">
          {t("compose.attachReading")}
        </p>
      )}

      {error && (
        <p role="alert" className="mx-4 mb-2 rounded-xl bg-danger-tint px-3 py-2 text-meta font-medium text-danger-ink">
          {error}
        </p>
      )}

      <footer className="@container flex min-w-0 flex-wrap items-center gap-1 border-t border-hairline px-3 py-2.5">
        <Button
          variant="primary"
          icon={ICONS.send}
          busy={sending}
          onClick={() => void send()}
          title={`${t("compose.send")} (${modKey}+Enter)`}
        >
          {sending ? t("compose.sending") : t("compose.send")}
        </Button>
        {maxSendDelay > 0 && (
          <>
            <IconButton
              icon={ICONS.sendLater}
              size="sm"
              label={t("compose.later.open")}
              disabled={sending}
              onClick={() => {
                if (takeRecipients()) setPickingTime(true);
              }}
            />
            {/* Keys in the dialog are its own: Escape must not shrink the composer behind it. */}
            <div onKeyDown={(event) => event.stopPropagation()}>
              <SendLaterDialog
                open={pickingTime}
                maxDelay={maxSendDelay}
                onClose={() => setPickingTime(false)}
                onPick={(sendAt) => {
                  setPickingTime(false);
                  void send(sendAt);
                }}
              />
            </div>
          </>
        )}
        {/* Keys in the dialogs are their own: Escape must not shrink the composer behind them. */}
        <div onKeyDown={(event) => event.stopPropagation()}>
          <AttachmentReminderDialog
            open={reminding !== null}
            onClose={() => setReminding(null)}
            onAttach={() => {
              setReminding(null);
              fileInput.current?.click();
            }}
            onSend={() => {
              const sendAt = reminding?.sendAt;
              setReminding(null);
              void send(sendAt, true);
            }}
          />
          <SaveTemplateDialog
            open={savingTemplate}
            subject={draft.subject}
            html={() => editor.current?.innerHTML ?? body.current}
            onClose={() => setSavingTemplate(false)}
          />
        </div>
        <span className="mx-1.5 h-5 w-px bg-line" aria-hidden />
        {phone ? (
          <Menu
            side="above"
            items={[
              { icon: ICONS.bold, label: t("compose.bold"), onSelect: () => format("bold") },
              { icon: ICONS.italic, label: t("compose.italic"), onSelect: () => format("italic") },
              { icon: ICONS.bulletList, label: t("compose.list"), onSelect: () => format("insertUnorderedList") },
              { icon: ICONS.link, label: t("compose.link"), onSelect: () => format("createLink") },
            ]}
            trigger={(menu) => (
              <IconButton
                icon={ICONS.bold}
                size="sm"
                label={t("compose.format")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={menu.toggle}
                aria-haspopup={menu["aria-haspopup"]}
                aria-expanded={menu["aria-expanded"]}
                aria-controls={menu["aria-controls"]}
              />
            )}
          />
        ) : (
          <>
            <IconButton
              icon={ICONS.bold}
              size="sm"
              label={t("compose.bold")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format("bold")}
            />
            <IconButton
              icon={ICONS.italic}
              size="sm"
              label={t("compose.italic")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format("italic")}
            />
            <IconButton
              icon={ICONS.bulletList}
              size="sm"
              label={t("compose.list")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format("insertUnorderedList")}
            />
            <IconButton
              icon={ICONS.link}
              size="sm"
              label={t("compose.link")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format("createLink")}
            />
          </>
        )}
        <IconButton
          icon={ICONS.attachment}
          size="sm"
          label={t("compose.attach")}
          onClick={() => fileInput.current?.click()}
        />
        <Menu
          side="above"
          items={[
            ...(signatures ?? [])
              .filter((signature) => signature.email.toLowerCase() === senderEmail.toLowerCase())
              .map((signature) => ({ label: signature.name, onSelect: () => pickSignature(signature) })),
            { label: t("compose.noSignature"), onSelect: () => pickSignature(null) },
            { label: t("compose.editSignatures"), onSelect: () => useUi.getState().openSettings("compose") },
          ]}
          trigger={(menu) => (
            <IconButton
              icon={ICONS.signature}
              size="sm"
              label={t("compose.signature")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={menu.toggle}
              aria-haspopup={menu["aria-haspopup"]}
              aria-expanded={menu["aria-expanded"]}
              aria-controls={menu["aria-controls"]}
            />
          )}
        />
        <TemplatesMenu
          open={templatesOpen !== null}
          onOpenChange={(open) => {
            const fromSlash = templatesOpen === "slash";
            setTemplatesOpen(open ? (templatesOpen ?? "toolbar") : null);
            // Closed without a pick after "/": back to typing where it was.
            if (!open && fromSlash) {
              requestAnimationFrame(() => {
                if (templatePicked.current) return;
                const range = liveRange(lastRange.current);
                const selection = window.getSelection();
                editor.current?.focus();
                if (range && selection) {
                  selection.removeAllRanges();
                  selection.addRange(range);
                }
              });
            }
          }}
          onPick={(template) => {
            templatePicked.current = true;
            insertTemplate(template, templatesOpen === "slash");
          }}
          onSaveDraft={() => setSavingTemplate(true)}
        />
        {assistAvailable && <ComposeAssistButton onPick={openAssist} context={() => assistContext()} />}
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={async (event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            // Checked before reading: a file the server won't take is not loaded into memory.
            const tooBig = maxUploadSize > 0 ? files.find((file) => file.size > maxUploadSize) : undefined;
            if (tooBig) {
              setError(
                t("compose.attachTooBig", { name: tooBig.name, limit: formatSize(maxUploadSize, i18n.language) }),
              );
              return;
            }
            setReading((count) => count + files.length);
            try {
              const added = await Promise.all(
                files.map(async (file) => ({
                  filename: file.name,
                  mimeType: file.type || "application/octet-stream",
                  size: file.size,
                  source: { kind: "base64" as const, data: (await readAsDataUrl(file)).split(",")[1] ?? "" },
                })),
              );
              changed();
              setAttachments((current) => [...current, ...added]);
              setError(null);
            } catch {
              setError(t("compose.attachFailed"));
            } finally {
              setReading((count) => count - files.length);
            }
          }}
        />
        <div className="ml-auto flex items-center gap-1">
          <DraftStatus state={saveState} />
          <IconButton icon={ICONS.delete} size="sm" label={t("compose.discard")} disabled={sending} onClick={discard} />
        </div>
      </footer>
    </section>
  );
}

function DraftStatus({ state }: { state: SaveState }) {
  const { t, i18n } = useT();
  if (state.kind === "idle") return null;
  const text =
    state.kind === "saving"
      ? t("compose.draftSaving")
      : state.kind === "local"
        ? t("compose.draftLocal")
        : t("compose.draftSaved", {
            time: new Date(state.at).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" }),
          });
  // A narrow footer shows just the icon; the text stays for screen readers and as a tooltip.
  return (
    <span
      role="status"
      title={text}
      className={clsx(
        "mr-1 flex min-w-0 items-center gap-1 text-caption",
        state.kind === "local" ? "font-semibold text-danger-ink" : "text-muted",
      )}
    >
      <Icon
        icon={state.kind === "saved" ? ICONS.done : state.kind === "local" ? ICONS.warning : ICONS.pending}
        size="xs"
        className="shrink-0"
      />
      <span className="sr-only truncate @[44rem]:not-sr-only">{text}</span>
    </span>
  );
}

function senderKey(accountId: string, fromEmail: string) {
  return `${accountId}|${fromEmail.toLowerCase()}`;
}
