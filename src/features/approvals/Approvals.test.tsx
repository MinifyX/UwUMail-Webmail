import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { demoApprovals } from "@/backend/demo-approvals";
import { toApproval } from "@/backend/jmap/mcp";
import type { McpApproval, McpDecision, McpEventDetails, McpOptions } from "@/backend/types";
import { i18n } from "@/i18n";
import { useToasts } from "@/state/toasts";
import { useUi } from "@/state/ui";
import { ApprovalBanner } from "./ApprovalBanner";
import { ApprovalsDialog } from "./ApprovalsDialog";

let options: McpOptions | null = { enabled: true, approvalTtlSecs: 86_400 };
let list: McpApproval[] = [];

const fake = {
  kind: "jmap",
  mcpOptions: vi.fn(async () => options),
  approvals: vi.fn(async (ids?: string[]) => (ids ? list.filter((entry) => ids.includes(entry.id)) : list)),
  pendingApprovals: vi.fn(async () => list.filter((entry) => entry.status === "pending")),
  decideApproval: vi.fn(async (_id: string, decision: "approved" | "declined"): Promise<McpDecision> => ({
    status: decision,
  })),
};

vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

function renderWith(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe("approvals of AI assistants", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
  });
  beforeEach(() => {
    options = { enabled: true, approvalTtlSecs: 86_400 };
    list = demoApprovals("en");
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    useUi.setState({ approvals: null });
    useToasts.setState({ toasts: [] });
  });

  it("shows exactly what a mail would be: every recipient, the whole text as plain text, the attachments", async () => {
    useUi.getState().openApprovals("q3");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Claude asks for your approval")).toBeTruthy();
    expect(within(dialog).getByText("Sam Example")).toBeTruthy();
    expect(within(dialog).getByText("billing@unknown.example")).toBeTruthy();
    expect(within(dialog).getByText("known")).toBeTruthy();
    expect(within(dialog).getByText("not known")).toBeTruthy();
    expect(within(dialog).getByText("Re: Invoice 1234")).toBeTruthy();
    // Markup in the text is text: it shows as written and never becomes an element.
    const text = within(dialog).getByText(/I'll transfer the amount by Friday/);
    expect(text.textContent).toContain("<b>Best</b>");
    expect(dialog.querySelector("pre b")).toBeNull();
    expect(within(dialog).getByText("transfer.pdf")).toBeTruthy();
    expect(within(dialog).getByText("Attachment")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(fake.decideApproval).toHaveBeenCalledWith("q3", "approved"));
  });

  it("rejects, also while assistants are switched off, when approving isn't possible", async () => {
    options = { enabled: false, approvalTtlSecs: 86_400 };
    useUi.getState().openApprovals("q2");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("These 2 mails will be deleted:")).toBeTruthy();
    expect(within(dialog).getByText("Our autumn menu is here")).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getByText(/AI assistants are switched off/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(fake.decideApproval).toHaveBeenCalledWith("q2", "declined"));
  });

  it("says what came of a decided approval, without buttons", async () => {
    useUi.getState().openApprovals("q1");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("You rejected it. Nothing happened.")).toBeTruthy();
    expect(within(dialog).getByText("Rejected")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("tells when a draft changed before the yes", async () => {
    fake.decideApproval.mockResolvedValueOnce({ status: "changed" });
    useUi.getState().openApprovals("q3");
    renderWith(<ApprovalsDialog />);
    fireEvent.click(await screen.findByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(useToasts.getState().toasts.map((toast) => toast.message)).toContain(
        "The draft changed meanwhile, so nothing happened.",
      ),
    );
  });

  it("lists pending approvals first and opens one", async () => {
    useUi.getState().openApprovals();
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    const rows = await within(dialog).findAllByRole("button", { name: /Claude wants/ });
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Claude wants to delete 2 mails"),
      expect.stringContaining("Claude wants to send a mail"),
      expect.stringContaining("Claude wants to change the event"),
      expect.stringContaining("vacation reply"),
    ]);
    fireEvent.click(rows[1]!);
    expect(useUi.getState().approvals).toEqual({ id: "q3" });
  });

  it("has a banner while approvals wait: one opens straight away, several open the list", async () => {
    renderWith(<ApprovalBanner />);
    expect(await screen.findByText("3 approvals are waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Look" }));
    expect(useUi.getState().approvals).toEqual({ id: null });
    cleanup();

    list = list.filter((entry) => entry.id !== "q2" && entry.id !== "q4");
    renderWith(<ApprovalBanner />);
    expect(await screen.findByText("Claude is waiting for your approval")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Look" }));
    expect(useUi.getState().approvals).toEqual({ id: "q3" });
    cleanup();

    list = [];
    const { container } = renderWith(<ApprovalBanner />);
    await waitFor(() => expect(fake.pendingApprovals).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("shows every change of a changed event as plain text and lets it be approved", async () => {
    useUi.getState().openApprovals("q4");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("What changes")).toBeTruthy();
    const lines = [
      "title: Lunch with Sam → Lunch with Sam at Café Pfote",
      "duration: PT1H → PT1H30M",
      'locations: null → {"l1":{"@type":"Location","name":"Café Pfote"}}',
      'description: "" → <b>Table</b> is booked for Nyu.',
    ];
    for (const line of lines) expect(within(dialog).getByText(line)).toBeTruthy();
    expect(within(dialog).getByText(/^start: /)).toBeTruthy();
    // Markup in a value is text, never an element.
    expect(dialog.querySelector("li b")).toBeNull();
    expect(within(dialog).queryByText(/Shown shortened/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(fake.decideApproval).toHaveBeenCalledWith("q4", "approved"));
  });

  it("shortens a long value, says so, and still shows every change", async () => {
    const [changed] = demoApprovals("en").filter((entry) => entry.id === "q4");
    list = [
      {
        ...changed!,
        details: {
          ...(changed!.details as McpEventDetails),
          changes: [
            { property: "description", old: "short", new: "x".repeat(5000) },
            { property: "priority", old: 0, new: 9 },
            { property: "showWithoutTime", old: false, new: true },
          ],
        },
      },
    ];
    useUi.getState().openApprovals("q4");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    const long = await within(dialog).findByText(/^description: short → x+…$/);
    expect(long.textContent!.length).toBeLessThan(400);
    expect(within(dialog).getByText("Shown shortened: the value is longer.")).toBeTruthy();
    expect(within(dialog).getByText("priority: 0 → 9")).toBeTruthy();
    expect(within(dialog).getByText("showWithoutTime: false → true")).toBeTruthy();
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(3 + 1);
  });

  it.each([
    ["not a list", "title: a → b"],
    ["an empty list", []],
    ["an entry without new", [{ property: "title", old: "a" }]],
    ["an entry without a property", [{ old: "a", new: "b" }]],
    ["an entry that is no object", [{ property: "title", old: "a", new: "b" }, "start"]],
  ])("offers only Reject when the changes can't be read: %s", async (_, changes) => {
    list = [
      toApproval({
        id: "q9",
        connectionName: "Claude",
        kind: "invite",
        status: "pending",
        summary: "Claude wants to change the event “Lunch”",
        details: { title: "Lunch", start: "2026-12-10T12:00:00+01:00", duration: "PT1H", attendees: [], changes },
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        decidedAt: null,
        outcome: null,
      })!,
    ];
    useUi.getState().openApprovals("q9");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/changes to this event could not be read/)).toBeTruthy();
    expect(within(dialog).getByText("It can't be approved here, only rejected.")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Approve" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(fake.decideApproval).toHaveBeenCalledWith("q9", "declined"));
  });

  function pending(kind: string, details: unknown): McpApproval {
    return toApproval({
      id: "q8",
      connectionName: "Claude",
      kind,
      status: "pending",
      summary: "",
      details,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      decidedAt: null,
      outcome: null,
    })!;
  }

  it("says that the vacation reply will be switched off, and can approve or reject it", async () => {
    list = [pending("vacationOff", {})];
    useUi.getState().openApprovals("q8");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("The vacation reply will be switched off.")).toBeTruthy();
    expect(within(dialog).getByText("Switch the vacation reply off")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Reject" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(fake.decideApproval).toHaveBeenCalledWith("q8", "approved"));
  });

  it("warns about a kind it doesn't know and offers only Reject", async () => {
    list = [pending("teleport", { to: "Mars" })];
    useUi.getState().openApprovals("q8");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/does not know this kind of approval/)).toBeTruthy();
    expect(within(dialog).getByText("It can't be approved here, only rejected.")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(dialog).queryByText(/switched off for your account/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(fake.decideApproval).toHaveBeenCalledWith("q8", "declined"));
  });

  it("says why an approval failed when the assistant lost its permission", async () => {
    list = [
      {
        ...pending("vacationOff", {}),
        status: "failed",
        outcome: "scope_removed",
        decidedAt: new Date().toISOString(),
      },
    ];
    useUi.getState().openApprovals("q8");
    renderWith(<ApprovalsDialog />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/The assistant may no longer do this/)).toBeTruthy();
    expect(within(dialog).queryByText(/Reason:/)).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("asks nothing on a server without assistants", async () => {
    options = null;
    const { container } = renderWith(<ApprovalBanner />);
    await waitFor(() => expect(fake.mcpOptions).toHaveBeenCalled());
    expect(fake.pendingApprovals).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe("");
  });
});
