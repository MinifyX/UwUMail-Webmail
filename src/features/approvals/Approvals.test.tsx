import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { demoApprovals } from "@/backend/demo-approvals";
import type { McpApproval, McpDecision, McpOptions } from "@/backend/types";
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
      expect.stringContaining("vacation reply"),
    ]);
    fireEvent.click(rows[1]!);
    expect(useUi.getState().approvals).toEqual({ id: "q3" });
  });

  it("has a banner while approvals wait: one opens straight away, several open the list", async () => {
    renderWith(<ApprovalBanner />);
    expect(await screen.findByText("2 approvals are waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Look" }));
    expect(useUi.getState().approvals).toEqual({ id: null });
    cleanup();

    list = list.filter((entry) => entry.id !== "q2");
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

  it("asks nothing on a server without assistants", async () => {
    options = null;
    const { container } = renderWith(<ApprovalBanner />);
    await waitFor(() => expect(fake.mcpOptions).toHaveBeenCalled());
    expect(fake.pendingApprovals).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe("");
  });
});
