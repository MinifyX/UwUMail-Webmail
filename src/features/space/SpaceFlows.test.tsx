import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoSpace } from "@/backend/demo-space";
import type { JournalInput, SpaceNoteFilter, SpaceNoteInput, SpaceTaskInput } from "@/backend/types";
import { i18n } from "@/i18n";
import { todayKey } from "@/lib/calendarDates";
import { useSettings } from "@/state/settings";
import { useToasts } from "@/state/toasts";
import { SpaceDialogs } from "./SpaceDialogs";
import { SpaceShell } from "./SpaceShell";
import { useSpaceUi } from "./state";

let store = new DemoSpace("en");

const fake = {
  spaceSupport: vi.fn(async () => ({ maxTextChars: 100_000, maxTitleChars: 1000, maxTags: 50, maxTagChars: 64 })),
  spaceCapture: vi.fn(async (text: string) => store.capture(text)),
  spaceNotes: vi.fn(async (filter: SpaceNoteFilter) => store.listNotes(filter)),
  saveSpaceNote: vi.fn(async (id: string | null, input: SpaceNoteInput) => store.saveNote(id, input)),
  removeSpaceNote: vi.fn(async (id: string) => store.removeNote(id)),
  journal: vi.fn(async (range: { after?: string; before?: string }) => store.listJournal(range)),
  saveJournal: vi.fn(async (id: string | null, input: JournalInput) => store.saveJournal(id, input)),
  removeJournal: vi.fn(async (id: string) => store.removeJournal(id)),
  spaceTasks: vi.fn(async (filter: { done?: boolean }) => store.listTasks(filter)),
  saveSpaceTask: vi.fn(async (id: string | null, input: SpaceTaskInput) => store.saveTask(id, input)),
  removeSpaceTask: vi.fn(async (id: string) => store.removeTask(id)),
  calendarsAvailable: vi.fn(async () => false),
  calendars: vi.fn(async () => []),
};

vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

function renderSpace() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SpaceShell />
      <SpaceDialogs />
    </QueryClientProvider>,
  );
}

describe("space flows", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
    useSettings.getState().update({ tone: "neutral" });
  });
  beforeEach(() => {
    store = new DemoSpace("en");
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    act(() => {
      useSpaceUi.setState({
        view: "today",
        captureOpen: false,
        editingTask: null,
        editingNote: null,
        journalDate: todayKey(),
      });
      useToasts.setState({ toasts: [] });
    });
  });

  it("captures with Q and Enter, then makes the note a task", async () => {
    renderSpace();
    fireEvent.keyDown(window, { key: "q" });
    const field = await screen.findByRole("textbox", { name: "Quick capture" });
    fireEvent.change(field, { target: { value: "Buy oat milk" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(fake.spaceCapture).toHaveBeenCalledWith("Buy oat milk"));

    act(() => useSpaceUi.getState().setView("inbox"));
    const captured = await screen.findByText("Buy oat milk");
    const card = captured.closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Make a task" }));
    await waitFor(() =>
      expect(fake.saveSpaceTask).toHaveBeenCalledWith(null, { title: "Buy oat milk", notes: "", bucket: "inbox" }),
    );
    await waitFor(() => expect(screen.getByRole("list", { name: "Tasks" }).textContent).toContain("Buy oat milk"));
    expect(store.listNotes({ state: "inbox" }).some((n) => n.text === "Buy oat milk")).toBe(false);
  });

  it("checks a task off with undo and moves one to someday", async () => {
    renderSpace();
    const done = await screen.findByRole("checkbox", { name: "Done: Pay the power bill" });
    fireEvent.click(done);
    await waitFor(() => expect(fake.saveSpaceTask).toHaveBeenCalledWith("st1", { done: true }));
    const toast = useToasts.getState().toasts.at(-1);
    expect(toast?.message).toBe("Checked off.");
    act(() => toast?.action?.run());
    await waitFor(() => expect(fake.saveSpaceTask).toHaveBeenLastCalledWith("st1", { done: false }));

    // Due today: someday has to drop the date, or the server would still read it as today.
    fireEvent.click(await screen.findByRole("button", { name: "Actions for Pay the power bill" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Someday" }));
    await waitFor(() => expect(fake.saveSpaceTask).toHaveBeenLastCalledWith("st1", { bucket: "someday", due: null }));
    expect(store.listTasks({}).find((t) => t.id === "st1")?.bucket).toBe("someday");
  });

  it("writes today's journal entry", async () => {
    act(() => useSpaceUi.getState().setView("journal"));
    renderSpace();
    const field = await screen.findByPlaceholderText("How was your day?");
    fireEvent.change(field, { target: { value: "Snow again." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fake.saveJournal).toHaveBeenCalledWith(null, { date: todayKey(), text: "Snow again.", private: false }),
    );
  });
});
