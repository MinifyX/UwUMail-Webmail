import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/Toaster";
import { i18n } from "@/i18n";
import { parseRulesScript, rulesToSieve, type RuleSet } from "@/lib/sieveRules";
import { useSettings } from "@/state/settings";
import { MailRules } from "./MailRules";

const RULES: RuleSet = {
  v: 1,
  rules: [
    {
      id: "r1",
      name: "Invoices",
      enabled: true,
      match: "all",
      conditions: [{ field: "subject", op: "contains", value: "Invoice" }],
      actions: [{ type: "flag" }],
      stop: false,
    },
  ],
};

let stored: string | null = null;
const fake = {
  listAccounts: vi.fn(async () => [{ id: "acc", email: "me@example.org" }]),
  listFolders: vi.fn(async () => []),
  mailRulesAvailable: vi.fn(async () => true),
  mailRules: vi.fn(async (): Promise<{ script: string | null; active: boolean; otherActive?: string | null }> => ({
    script: stored,
    active: true,
  })),
  validateMailRules: vi.fn(async (): Promise<string | null> => null),
  saveMailRules: vi.fn(async (script: string, _accountId?: string, _replaces?: string | null) => {
    stored = script;
  }),
};

vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

function renderRules() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MailRules />
      <Toaster />
    </QueryClientProvider>,
  );
}

describe("mail rules settings", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
    useSettings.getState().update({ tone: "neutral" });
  });
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("switches a rule off by checking and storing the regenerated script", async () => {
    stored = rulesToSieve(RULES);
    renderRules();
    fireEvent.click(await screen.findByRole("switch", { name: "Invoices on or off" }));
    await waitFor(() => expect(fake.saveMailRules).toHaveBeenCalledTimes(1));
    expect(fake.validateMailRules).toHaveBeenCalledBefore(fake.saveMailRules);
    const saved = parseRulesScript(fake.saveMailRules.mock.calls[0]![0]);
    expect(saved.kind === "rules" && saved.set.rules[0]!.enabled).toBe(false);
  });

  it("says which script it changes, and undoing brings back only the deleted rule", async () => {
    const other = { ...RULES.rules[0]!, id: "r2", name: "Letters" };
    const before = rulesToSieve({ v: 1, rules: [RULES.rules[0]!, other] });
    stored = before;
    renderRules();
    fireEvent.click(await screen.findByRole("button", { name: "Delete Invoices" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    expect(fake.saveMailRules.mock.calls[0]![2]).toBe(before);
    // The other rule changes before the undo.
    fireEvent.click(screen.getByRole("switch", { name: "Letters on or off" }));
    await waitFor(() => expect(fake.saveMailRules).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Letters on or off" }).getAttribute("aria-checked")).toBe("false"),
    );
    fireEvent.click(undo);
    await waitFor(() => expect(fake.saveMailRules).toHaveBeenCalledTimes(3));
    const saved = parseRulesScript(fake.saveMailRules.mock.calls[2]![0]);
    expect(saved.kind === "rules" && saved.set.rules.map((r) => [r.id, r.enabled])).toEqual([
      ["r1", true],
      ["r2", false],
    ]);
  });

  it("saves nothing the server refuses", async () => {
    stored = rulesToSieve(RULES);
    fake.validateMailRules.mockResolvedValueOnce("line 3: syntax error");
    renderRules();
    fireEvent.click(await screen.findByRole("switch", { name: "Invoices on or off" }));
    await waitFor(() => expect(fake.validateMailRules).toHaveBeenCalled());
    expect(fake.saveMailRules).not.toHaveBeenCalled();
  });

  it("shows a script edited elsewhere as text instead of guessing", async () => {
    stored = 'require ["fileinto"];\nif header :contains "subject" "x" { fileinto "X"; }\n';
    renderRules();
    const text = await screen.findByLabelText<HTMLTextAreaElement>("Sieve script");
    expect(text.value).toBe(stored);
    expect(screen.getByText("These rules were edited elsewhere")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New rule" })).toBeNull();
  });

  it("saves nothing over another app's active script until the person chooses these rules", async () => {
    stored = null;
    fake.mailRules.mockResolvedValueOnce({ script: null, active: false, otherActive: "vacation" });
    renderRules();
    expect(await screen.findByText(/Another filter script, “vacation”/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "New rule" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fake.saveMailRules).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Use these rules instead" }));
    await waitFor(() => expect(fake.saveMailRules).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "New rule" }) as HTMLButtonElement).disabled).toBe(false),
    );
  });
});
