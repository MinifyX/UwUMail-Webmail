import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UwuDocsStatus } from "@/backend/types";
import { i18n } from "@/i18n";
import { useSettings } from "@/state/settings";
import { UwuDocsSettings } from "./UwuDocsSettings";

const CONNECTED = { kind: "uwudocs", url: "https://docs.example.org", kinds: ["uwudocs"] } as unknown as UwuDocsStatus;
const fake = {
  uwudocs: vi.fn(async () => CONNECTED),
  setUwuDocs: vi.fn(async (_patch: object) => CONNECTED),
};
vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

describe("the connection to UwUDocs", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
    useSettings.getState().update({ tone: "neutral" });
  });
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);
  const show = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <UwuDocsSettings />
      </QueryClientProvider>,
    );

  it("asks before disconnecting, and leaves the focus in the settings afterwards", async () => {
    fake.setUwuDocs.mockResolvedValueOnce({ ...CONNECTED, kind: null, url: null } as unknown as UwuDocsStatus);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    const dialog = await screen.findByRole("dialog");
    expect(fake.setUwuDocs).not.toHaveBeenCalled();
    const confirm = within(dialog).getByRole("button", { name: "Disconnect" });
    confirm.focus();
    fireEvent.click(confirm);
    await waitFor(() => expect(fake.setUwuDocs).toHaveBeenCalledWith({ disconnect: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it("stores a new address without connecting anew", async () => {
    show();
    fireEvent.change(await screen.findByLabelText("New address"), { target: { value: " https://new.example.org " } });
    fireEvent.click(screen.getByRole("button", { name: "Save address" }));
    await waitFor(() => expect(fake.setUwuDocs).toHaveBeenCalledWith({ url: "https://new.example.org" }));
  });
});
