import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Account, OutgoingMessage } from "@/backend/types";
import { i18n } from "@/i18n";
import { useUi, type ComposeRequest } from "@/state/ui";
import { Composer } from "./Composer";

const ACCOUNT: Account = {
  id: "acc",
  name: "Work",
  email: "mini@uwumail.example",
  displayName: "Mini",
  color: "pink",
  auth: "password",
  status: { state: "idle" },
  protocol: "jmap",
  protocols: ["jmap"],
};
const RECEIPT = { submissionId: null, sendAt: new Date().toISOString(), pending: false };
const known = {
  listAccounts: vi.fn(async () => [ACCOUNT]),
  listIdentities: vi.fn(async () => []),
  listSignatures: vi.fn(async () => []),
  maxSendDelay: vi.fn(async () => 0),
  sendPolicy: vi.fn(async () => ({ internalOnly: false, internalDomains: [] })),
  searchContacts: vi.fn(async () => []),
  saveDraft: vi.fn(async (_draft: OutgoingMessage) => ({ draftKey: "k2", emailId: "e2", savedAt: "" })),
  deleteDraft: vi.fn(async () => {}),
  send: vi.fn(async (_message: OutgoingMessage) => RECEIPT),
};
const fake = new Proxy(known as Record<string, unknown>, {
  get: (target, name: string) => target[name] ?? (async () => null),
});
vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

const compose = (request: Partial<Omit<ComposeRequest, "key">> = {}) =>
  useUi.getState().openCompose({ mode: "new", subject: "Hi", ...request });

async function open(request?: Parameters<typeof compose>[0]) {
  compose(request);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Composer />
    </QueryClientProvider>,
  );
  await act(async () => {});
}
const type = (text: string) => fireEvent.change(screen.getByLabelText("To"), { target: { value: text } });
const ctrlEnter = () => fireEvent.keyDown(screen.getByLabelText("To"), { key: "Enter", ctrlKey: true });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  useUi.getState().closeCompose();
  vi.clearAllMocks();
});

it("sends to an address that is still being typed, and to nobody twice", async () => {
  await open({ to: [{ email: "leni@wanders.example" }] });
  type("mia@mood.example, LENI@wanders.example");
  ctrlEnter();
  await waitFor(() => expect(known.send).toHaveBeenCalled());
  expect(known.send.mock.calls[0]![0].to.map((a) => a.email)).toEqual(["leni@wanders.example", "mia@mood.example"]);
});

it("doesn't leave out half an address quietly", async () => {
  await open({ to: [{ email: "leni@wanders.example" }] });
  type("mia@");
  ctrlEnter();
  expect(screen.getByRole("alert").textContent).toContain("isn't an email address");
  expect(known.send).not.toHaveBeenCalled();
});

it("waits for files that are still being read", async () => {
  await open({ to: [{ email: "leni@wanders.example" }] });
  let read = () => {};
  vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (this: FileReader) {
    read = () => {
      Object.defineProperty(this, "result", { value: "data:text/plain;base64,aGk=" });
      this.onload?.(new ProgressEvent("load") as ProgressEvent<FileReader>);
    };
  });
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(["hi"], "plan.txt", { type: "text/plain" })] } });
  await screen.findByText(/still being added/);
  ctrlEnter();
  expect(known.send).not.toHaveBeenCalled();
  read();
  await screen.findByText("plan.txt");
  ctrlEnter();
  await waitFor(() => expect(known.send).toHaveBeenCalled());
  expect(known.send.mock.calls[0]![0].attachments).toHaveLength(1);
});

it("leaves a mail alone that was opened while another one was going out", async () => {
  let done = (_receipt: typeof RECEIPT) => {};
  known.send.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
  await open({ to: [{ email: "leni@wanders.example" }] });
  ctrlEnter();
  await waitFor(() => expect(known.send).toHaveBeenCalled());
  await act(async () => useUi.setState({ compose: { key: 7, mode: "new", subject: "Second" } }));
  await act(async () => done(RECEIPT));
  expect(useUi.getState().compose?.key).toBe(7);
});

it("deletes a discarded draft by its id", async () => {
  await open({
    accountId: "acc",
    restore: { mode: "new", accountId: "acc", to: [], cc: [], bcc: [], subject: "Hi", html: "", draftId: "e1" },
  } as Parameters<typeof compose>[0]);
  fireEvent.click(screen.getAllByRole("button", { name: /Discard/ })[0]!);
  await waitFor(() => expect(known.deleteDraft).toHaveBeenCalledWith("acc", { draftKey: undefined, draftId: "e1" }));
});
