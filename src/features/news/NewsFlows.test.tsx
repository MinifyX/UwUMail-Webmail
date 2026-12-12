import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoNews } from "@/backend/demo-news";
import type { NewsCollectionInput, NewsFilter, NewsSourceInput } from "@/backend/types";
import { i18n } from "@/i18n";
import { useSettings } from "@/state/settings";
import { useToasts } from "@/state/toasts";
import { useUi } from "@/state/ui";
import { NewsDialogs } from "./NewsDialogs";
import { NewsShell } from "./NewsShell";
import { useNewsUi } from "./state";

let store = new DemoNews("en", () => {});

const fake = {
  newsSupport: vi.fn(async () => ({
    maxSources: 500,
    maxCollections: 200,
    retentionDays: [90],
    defaultRetentionDays: 90,
  })),
  newsSources: vi.fn(async () => store.listSources()),
  newsCollections: vi.fn(async () => store.listCollections()),
  newsItems: vi.fn(async (filter: NewsFilter, position: number) => store.query(filter, position)),
  newsCount: vi.fn(async (filter: NewsFilter) => store.query(filter, 0).total),
  newsContent: vi.fn(async (id: string) => store.content(id)),
  setNewsItems: vi.fn(async (ids: string[], patch: { isRead?: boolean }) => store.set(ids, patch)),
  markAllNewsRead: vi.fn(async (scope: { sourceId?: string }) => store.markAllRead(scope)),
  addNewsSource: vi.fn(async (input: NewsSourceInput) => store.add(input)),
  saveNewsCollection: vi.fn(async (id: string | null, input: NewsCollectionInput) => store.saveCollection(id, input)),
  imageProxy: () => null,
};

vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

function renderNews() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NewsShell />
      <NewsDialogs />
    </QueryClientProvider>,
  );
}

describe("news flows", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
    useSettings.getState().update({ tone: "neutral" });
  });
  beforeEach(() => {
    store = new DemoNews("en", () => {});
    vi.clearAllMocks();
    act(() => useUi.getState().setSection("news"));
  });
  afterEach(() => {
    cleanup();
    act(() => {
      useNewsUi.setState({ view: { kind: "all" }, search: "", selectedId: null, picked: null, adding: false });
      useToasts.setState({ toasts: [] });
    });
  });

  it("opens an article and reads it, and marks the rest read with undo", async () => {
    renderNews();
    const list = await screen.findByRole("list", { name: "Articles" });
    fireEvent.click(await within(list).findByText("Why cats love boxes"));
    await waitFor(() => expect(fake.setNewsItems).toHaveBeenCalledWith(["ni1"], { isRead: true }));
    expect(await screen.findByRole("heading", { name: "Why cats love boxes" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(fake.markAllNewsRead).toHaveBeenCalledWith({}));
    const undo = await screen.findByRole("button", { name: "Undo" }).catch(() => null);
    // The toast lives in the app's Toaster; its action is in the store either way.
    const toast = useToasts.getState().toasts.at(-1);
    expect(toast?.message).toMatch(/marked as read/);
    act(() => (undo ? fireEvent.click(undo) : toast?.action?.run()));
    await waitFor(() => expect(fake.setNewsItems).toHaveBeenLastCalledWith(["ni2", "ni3", "ni4"], { isRead: false }));
  });

  it("asks which feed when a page names several, then shows the new source", async () => {
    renderNews();
    act(() => useNewsUi.setState({ adding: true }));
    const field = await screen.findByLabelText("Address");
    fireEvent.change(field, { target: { value: "https://cats.example.com/" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const atom = await screen.findByRole("radio", { name: /atom\.xml/ });
    fireEvent.click(atom);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(fake.addNewsSource).toHaveBeenLastCalledWith({
        kind: "feed",
        url: "https://cats.example.com/atom.xml",
        folder: null,
      }),
    );
    await waitFor(() => expect(useNewsUi.getState().view).toEqual({ kind: "source", id: "ns10" }));
  });
});
