import type { SavedDraft } from "@/state/ui";

// The composer keeps a copy of the open draft on this device, next to the server draft: the
// server copy can fail (offline) and Android may end UwUMail while a draft waits as a bar.
// Every composer has a copy of its own, so two tabs don't overwrite each other's draft.
// Attachments are left out: they can be too big for local storage.

const KEY = "uwumail.phoneDraft";
/** An empty id is the one copy older versions kept. */
const keyOf = (copyId: string) => (copyId ? `${KEY}.${copyId}` : KEY);

export function saveLocalDraft(draft: SavedDraft) {
  try {
    localStorage.setItem(keyOf(draft.copyId ?? ""), JSON.stringify({ ...draft, keptAt: Date.now() }));
  } catch {
    // Storage full or unavailable: the draft just isn't kept.
  }
}

/** Forgets one composer's copy; without an id every copy on this device. */
export function clearLocalDraft(copyId?: string) {
  try {
    const keys =
      copyId === undefined ? Object.keys(localStorage).filter((key) => key.startsWith(KEY)) : [keyOf(copyId)];
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Nothing to clear.
  }
}

/**
 * Marks the kept copy as safely in the Drafts folder, so it isn't brought back on its own. With the
 * draft's id, only that id stays on this device: addresses, subject and text (and the quoted mail
 * in them) are in the Drafts folder already and needn't wait in local storage after the tab is gone.
 */
export function markLocalDraftSaved(copyId: string, draftKey: string, emailId?: string) {
  const draft = localDrafts().find((copy) => copy.copyId === copyId);
  if (!draft) return;
  // Only the newest saved draft is brought back: the others' ids have nothing left to protect.
  if (emailId)
    localDrafts().forEach((copy) => {
      if (copy.emailId && copy.copyId !== copyId) clearLocalDraft(copy.copyId);
    });
  saveLocalDraft(
    emailId
      ? {
          mode: draft.mode,
          accountId: draft.accountId,
          to: [],
          cc: [],
          bcc: [],
          subject: "",
          html: "",
          draftKey,
          emailId,
          copyId,
          savedToServer: true,
        }
      : { ...draft, draftKey, savedToServer: true },
  );
}

function parseCopy(key: string): (SavedDraft & { copyId: string; keptAt?: number }) | null {
  try {
    const draft = { ...JSON.parse(localStorage.getItem(key)!), copyId: key.slice(KEY.length + 1) };
    if (typeof draft.emailId === "string" && draft.emailId && draft.savedToServer === true) return draft;
    const text = draft.html.replace(/<[^>]*>/g, "").trim();
    return draft.to.length + draft.cc.length + draft.bcc.length > 0 || draft.subject || text ? draft : null;
  } catch {
    return null;
  }
}

/** Every kept draft that has anything worth bringing back, newest first. */
function localDrafts() {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(KEY))
      .map(parseCopy)
      .filter((draft) => draft !== null)
      .sort((a, b) => (b.keptAt ?? 0) - (a.keptAt ?? 0));
  } catch {
    return [];
  }
}

/** The newest kept draft; `unsaved` asks only for one that never reached the Drafts folder. */
export function loadLocalDraft({ unsaved = false } = {}): SavedDraft | null {
  return localDrafts().find((draft) => !unsaved || draft.savedToServer === false) ?? null;
}
