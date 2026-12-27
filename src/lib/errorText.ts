import { BackendError, type BackendErrorCode } from "@/backend/backend";
import { translate } from "@/i18n";

const ERROR_KEYS: Partial<Record<BackendErrorCode, string>> = {
  auth_failed: "errors.authFailed",
  connection_failed: "errors.connectionFailed",
  not_found: "errors.notFound",
  invalid_input: "errors.invalidInput",
  not_supported: "errors.notSupported",
  internal: "errors.internal",
  signed_out: "errors.signedOut",
  webmail_disabled: "errors.webmailDisabled",
  too_late: "errors.tooLate",
  stopped_in_sent: "errors.stoppedInSent",
  forbidden: "sharing.notAllowed",
  internal_only: "errors.internalOnly",
  state_mismatch: "errors.stateMismatch",
};

/** What went wrong, for a toast, in the reader's language; the English message only goes to the console. */
export function errorText(error: unknown): string {
  console.warn(error);
  const key = error instanceof BackendError ? ERROR_KEYS[error.code] : undefined;
  return translate(key ?? "errors.generic");
}
