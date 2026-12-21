import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoSpace } from "@/backend/demo-space";
import type { BackendEvent, JournalInput, SpaceNoteFilter, SpaceNoteInput, SpaceTaskInput } from "@/backend/types";
import { i18n } from "@/i18n";
import { deviceTimeZone, todayKey } from "@/lib/calendarDates";
import { useSettings } from "@/state/settings";
import { useToasts } from "@/state/toasts";
import { SpaceDialogs } from "./SpaceDialogs";
import { SpaceShell } from "./SpaceShell";
import { useCalendarUi } from "../calendar/state";
import { useSpaceUi } from "./state";

/** The demo's stand-in AI sorts at once; every change refreshes the views, like a push would. */
const newStore = () => new DemoSpace("en", () => void client?.invalidateQueries(), 0);
let store = newStore();
let listeners: ((event: BackendEvent) => void)[] = [];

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
  processSpaceNotes: vi.fn(async (ids: string[]) => store.process(ids)),
  undoSpaceNote: vi.fn(async (id: string) => store.undo(id)),
  loadUserSettings: vi.fn(async () => ({ state: "1", values: {} as Record<string, unknown> })),
  saveUserSettings: vi.fn(async () => ({ ok: true as const, state: "2" })),
  subscribe: vi.fn((listener: (event: BackendEvent) => void) => {
    listeners.push(listener);
    return () => (listeners = listeners.filter((item) => item !== listener));
  }),
  calendarsAvailable: vi.fn(async () => false),
  calendars: vi.fn(async () => [{ id: "c", isDefault: true, sharedBy: null, timeZone: deviceTimeZone() }]),
};

vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

let client: QueryClient;

function renderSpace() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
    store = newStore();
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
        sorting: {},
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

  it("deletes a task with undo", async () => {
    renderSpace();
    fireEvent.click(await screen.findByRole("button", { name: "Actions for Pay the power bill" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete task" }));
    await waitFor(() => expect(fake.removeSpaceTask).toHaveBeenCalledWith("st1"));
    const toast = useToasts.getState().toasts.at(-1);
    expect(toast?.message).toBe("Task deleted.");
    act(() => toast?.action?.run());
    await waitFor(() =>
      expect(fake.saveSpaceTask).toHaveBeenLastCalledWith(
        null,
        expect.objectContaining({ title: "Pay the power bill" }),
      ),
    );
    expect(await screen.findByRole("checkbox", { name: "Done: Pay the power bill" })).toBeTruthy();
  });

  it("says the task is made when the captured note can't be removed", async () => {
    const id = store.capture("Call the vet");
    fake.removeSpaceNote.mockRejectedValueOnce(new Error("offline"));
    act(() => useSpaceUi.getState().setView("inbox"));
    renderSpace();
    const card = (await screen.findByText("Call the vet")).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Make a task" }));
    await waitFor(() => expect(fake.removeSpaceNote).toHaveBeenCalledWith(id));
    await waitFor(() =>
      expect(useToasts.getState().toasts.at(-1)?.message).toBe("The task is made, but the note couldn't be removed."),
    );
  });

  it("keeps unsaved journal text when the entry changes elsewhere", async () => {
    store.saveJournal(null, { date: todayKey(), text: "Morning.", private: false });
    act(() => useSpaceUi.getState().setView("journal"));
    renderSpace();
    const field = await screen.findByDisplayValue("Morning.");
    fireEvent.change(field, { target: { value: "Morning. Then snow." } });
    const entry = store.listJournal({})[0]!;
    store.saveJournal(entry.id, { text: "Morning, from the phone." });
    // A later version than the one on screen (the demo's clock may not have moved on).
    const later = async (range: { after?: string; before?: string }) =>
      store.listJournal(range).map((item) => ({ ...item, updatedAt: "2099-01-01T00:00:00Z" }));
    fake.journal.mockImplementation(later);
    await act(() => client.invalidateQueries());
    // The list of entries shows the phone's version once it is in.
    await screen.findByText("Morning, from the phone.");
    expect(screen.getByDisplayValue("Morning. Then snow.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fake.saveJournal).toHaveBeenLastCalledWith(entry.id, {
        date: todayKey(),
        text: "Morning. Then snow.",
        private: false,
      }),
    );
    fake.journal.mockImplementation(async (range) => store.listJournal(range));
  });

  it("sorts a captured note again, says what it became, and undoes it", async () => {
    const id = store.capture("Buy oat milk");
    act(() => useSpaceUi.getState().setView("inbox"));
    renderSpace();
    const card = (await screen.findByText("Buy oat milk")).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Sort" }));
    await waitFor(() => expect(fake.processSpaceNotes).toHaveBeenCalledWith([id]));
    await waitFor(() => expect(useToasts.getState().toasts.at(-1)?.message).toBe("This became: Task “Buy oat milk”"));
    expect(store.listTasks({}).some((task) => task.title === "Buy oat milk")).toBe(true);
    act(() => useToasts.getState().toasts.at(-1)?.action?.run());
    await waitFor(() => expect(fake.undoSpaceNote).toHaveBeenCalledWith(id));
    expect(store.listNotes({ state: "inbox" }).some((note) => note.id === id)).toBe(true);
    expect(store.listTasks({}).some((task) => task.title === "Buy oat milk")).toBe(false);
  });

  it("shows what the AI made, and puts a suggested event into the calendar's editor", async () => {
    act(() => useSpaceUi.getState().setView("processed"));
    renderSpace();
    const made = await screen.findByRole("list", { name: "This became" });
    expect(made.textContent).toContain("Task “Call mum about Christmas”");
    fireEvent.click(within(made).getByRole("button", { name: "Add to calendar" }));
    expect(useCalendarUi.getState().editor?.draft).toMatchObject({ title: "Cinema with Lea", allDay: false });
    act(() => useCalendarUi.getState().closeEditor());
  });

  it("sets a reminder on a task, and only writes it when it changed", async () => {
    renderSpace();
    fireEvent.click(await screen.findByText("Pay the power bill"));
    fireEvent.change(await screen.findByLabelText("Remind on"), { target: { value: "2026-12-24" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fake.saveSpaceTask).toHaveBeenCalledWith("st1", expect.objectContaining({ alert: "2026-12-24T09:00:00" })),
    );
    fireEvent.click(await screen.findByText("Pay the power bill"));
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(fake.saveSpaceTask).toHaveBeenCalledTimes(2));
    expect(fake.saveSpaceTask.mock.lastCall?.[1]).not.toHaveProperty("alert");
  });

  it("shows a reminder that rings while the webmail is open, and opens its task", async () => {
    renderSpace();
    await screen.findByText("Pay the power bill");
    act(() =>
      listeners.forEach((listener) => listener({ type: "space:reminder", taskId: "st1", title: "Pay the power bill" })),
    );
    const toast = useToasts.getState().toasts.at(-1);
    expect(toast?.message).toBe("Reminder: Pay the power bill");
    act(() => toast?.action?.run());
    expect(await screen.findByRole("dialog", { name: "Edit task" })).toBeTruthy();
  });
});
