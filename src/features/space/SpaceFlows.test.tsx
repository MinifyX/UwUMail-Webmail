import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistError } from "@/backend/backend";
import { DemoSpace } from "@/backend/demo-space";
import type {
  BackendEvent,
  JournalFilter,
  JournalEntry,
  JournalInput,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceTaskInput,
  SpaceLink,
  SpaceLinkType,
} from "@/backend/types";
import { i18n } from "@/i18n";
import { deviceTimeZone, todayKey } from "@/lib/calendarDates";
import { queryKeys } from "@/lib/queries";
import { useSettings } from "@/state/settings";
import { useToasts } from "@/state/toasts";
import { useUi } from "@/state/ui";
import { SpaceDialogs } from "./SpaceDialogs";
import { SpaceShell } from "./SpaceShell";
import { useCalendarUi } from "../calendar/state";
import { useIsSorting } from "./Sorted";
import { openReview, openTaskFromAddress, openYearReview, useSpaceUi, watchSorting } from "./state";

/** The demo's stand-in AI sorts at once; every change refreshes the views, like a push would. */
const newStore = () => new DemoSpace("en", () => void client?.invalidateQueries(), 0);
let store = newStore();
/** What the person's AI settings say a summary would use; null without a provider. */
let provider: { providerId: string } | null = { providerId: "p1" };
let listeners: ((event: BackendEvent) => void)[] = [];

const fake = {
  spaceSupport: vi.fn(async () => ({
    maxTextChars: 100_000,
    maxTitleChars: 1000,
    maxTags: 50,
    maxTagChars: 64,
    maxPhotos: 20,
    maxPhotoBytes: 1_000_000,
    maxLinks: 50,
    linkTypes: ["contact", "email", "event"] as SpaceLinkType[],
  })),
  spaceCapture: vi.fn(async (text: string) => store.capture(text)),
  spaceNotes: vi.fn(async (filter: SpaceNoteFilter) => store.listNotes(filter)),
  saveSpaceNote: vi.fn(async (id: string | null, input: SpaceNoteInput) => store.saveNote(id, input)),
  removeSpaceNote: vi.fn(async (id: string) => store.removeNote(id)),
  journal: vi.fn(async (filter: JournalFilter) => store.listJournal(filter)),
  startYearReview: vi.fn(async (years: number[], _language: string) => store.startReview(years)),
  saveJournal: vi.fn(async (id: string | null, input: JournalInput) => store.saveJournal(id, input)),
  removeJournal: vi.fn(async (id: string) => store.removeJournal(id)),
  spaceTasks: vi.fn(async (filter: { done?: boolean }) => store.listTasks(filter)),
  saveSpaceTask: vi.fn(async (id: string | null, input: SpaceTaskInput) => store.saveTask(id, input)),
  removeSpaceTask: vi.fn(async (id: string) => store.removeTask(id)),
  processSpaceNotes: vi.fn(async (ids: string[]) => store.process(ids)),
  undoSpaceNote: vi.fn(async (id: string) => store.undo(id)),
  moveSpaceTasksToTomorrow: vi.fn(async (ids: string[] | null) => store.moveToTomorrow(ids)),
  spacePrompt: vi.fn(async (date: string, language: string) => store.prompt(date, language)),
  uploadSpacePhoto: vi.fn(async () => "blob-up1"),
  spacePhotoUrl: vi.fn((id: string) => `/photo/${id}`),
  spaceLinksFor: vi.fn(async (link: SpaceLink) => store.linksFor(link)),
  spaceLinkInfo: vi.fn(async (links: SpaceLink[]) =>
    links.map((link) => ({
      ...link,
      title: { "contact-leni": "Leni Wanders", "contact-mia": "Mia" }[link.id] ?? null,
    })),
  ),
  contactsAvailable: vi.fn(async () => true),
  contacts: vi.fn(async () => [{ id: "contact-leni", displayName: "Leni Wanders", emails: [] }]),
  loadUserSettings: vi.fn(async () => ({ state: "1", values: {} as Record<string, unknown> })),
  saveUserSettings: vi.fn(async () => ({ ok: true as const, state: "2" })),
  assistSettings: vi.fn(async () => ({ effective: { summarize: provider } })),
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
    provider = { providerId: "p1" };
    vi.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    act(() => {
      useSpaceUi.setState({
        view: "home",
        captureOpen: false,
        editingTask: null,
        editingNote: null,
        journalDate: todayKey(),
        sorting: {},
        yearReviewYears: null,
        yearReviewId: null,
      });
      useToasts.setState({ toasts: [] });
    });
  });

  it("captures with Q and Enter, then makes the note a task", async () => {
    renderSpace();
    fireEvent.keyDown(window, { key: "q" });
    const dialog = await screen.findByRole("dialog", { name: "Quick capture" });
    const field = within(dialog).getByRole("textbox", { name: "Quick capture" });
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

  it("opens on Heute and captures from its bar: Enter saves, Shift+Enter doesn't", async () => {
    renderSpace();
    const due = await screen.findByRole("region", { name: "Due today" });
    expect(await within(due).findByText("Pay the power bill")).toBeTruthy();
    const field = screen.getByRole("textbox", { name: "Quick capture" });
    fireEvent.change(field, { target: { value: "Ring the plumber" } });
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    expect(fake.spaceCapture).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(fake.spaceCapture).toHaveBeenCalledWith("Ring the plumber"));
    await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe(""));
    expect(useToasts.getState().toasts.at(-1)?.message).toBe("Saved to the inbox.");
    const inbox = screen.getByRole("region", { name: "Inbox" });
    expect(await within(inbox).findByText("Ring the plumber")).toBeTruthy();
  });

  it("shows a card that couldn't load with a retry and no Nyu, the others still there", async () => {
    fake.spaceTasks.mockRejectedValueOnce(new Error("offline"));
    renderSpace();
    const due = await screen.findByRole("region", { name: "Due today" });
    const retry = await within(due).findByRole("button", { name: "Try again" });
    expect(due.querySelector("svg[class*=nyu], [class*=nyu]")).toBeNull();
    expect(screen.getByRole("region", { name: "Journal" })).toBeTruthy();
    fireEvent.click(retry);
    expect(await within(due).findByText("Pay the power bill")).toBeTruthy();
  });

  it("shows on the inbox card which note the AI is sorting and which one failed", async () => {
    const busy = store.capture("Buy oat milk");
    const failed = store.capture("Call Tom");
    (store as unknown as { notes: SpaceNote[] }).notes.find((n) => n.id === failed)!.sortError = "failed";
    act(() => watchSorting([{ id: busy, updatedAt: null }]));
    renderSpace();
    const inbox = await screen.findByRole("region", { name: "Inbox" });
    const row = (text: string) => within(inbox).getByText(text).closest("li")!;
    await within(inbox).findByText("Buy oat milk");
    expect(row("Buy oat milk").textContent).toContain("Sorting …");
    expect(row("Call Tom").textContent).toContain("Sorting didn’t work.");
    fireEvent.click(within(row("Call Tom")).getByRole("button", { name: "Sort again" }));
    await waitFor(() => expect(fake.processSpaceNotes).toHaveBeenCalledWith([failed]));
  });

  it("captures through the + button: saves and closes", async () => {
    renderSpace();
    fireEvent.click(await screen.findByRole("button", { name: "Quick capture" }));
    const dialog = await screen.findByRole("dialog", { name: "Quick capture" });
    const field = within(dialog).getByRole("textbox", { name: "Quick capture" });
    fireEvent.change(field, { target: { value: "Water the plants" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(fake.spaceCapture).toHaveBeenCalledWith("Water the plants"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Quick capture" })).toBeNull());
  });

  it("writes today's mood from the journal card", async () => {
    renderSpace();
    const journal = await screen.findByRole("region", { name: "Journal" });
    fireEvent.click(await within(journal).findByRole("button", { name: "Good" }));
    await waitFor(() =>
      expect(fake.saveJournal).toHaveBeenCalledWith(null, expect.objectContaining({ date: todayKey(), mood: 4 })),
    );
    expect(await within(journal).findByRole("img", { name: "Good" })).toBeTruthy();
  });

  it("switches areas with the segments on a phone and opens a task list from Aufgaben", async () => {
    const wide = window.matchMedia;
    window.matchMedia = (query: string) => ({ ...wide(query), matches: query === "(max-width: 699px)" });
    try {
      renderSpace();
      const areas = await screen.findByRole("radiogroup", { name: "Space" });
      fireEvent.click(within(areas).getByRole("radio", { name: "Tasks" }));
      fireEvent.click(await screen.findByRole("button", { name: /^For today/ }));
      expect(useSpaceUi.getState().view).toBe("today");
      expect(await screen.findByRole("checkbox", { name: "Done: Pay the power bill" })).toBeTruthy();
      // A list below Aufgaben: the segments make room, back goes up.
      expect(screen.queryByRole("radiogroup", { name: "Space" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(useSpaceUi.getState().view).toBe("tasks");
    } finally {
      window.matchMedia = wide;
    }
  });

  it("checks a task off on Heute's due card with undo and moves one to someday", async () => {
    renderSpace();
    const due = await screen.findByRole("region", { name: "Due today" });
    const done = await within(due).findByRole("checkbox", { name: "Done: Pay the power bill" });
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
    fireEvent.click(await screen.findByRole("button", { name: "Good" }));
    // The prompt it answers goes with it.
    const prompt = store.prompt(todayKey(), "en");
    await screen.findByText(prompt);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fake.saveJournal).toHaveBeenCalledWith(null, {
        date: todayKey(),
        text: "Snow again.",
        private: false,
        mood: 4,
        prompt,
        photos: [],
        links: [],
      }),
    );
  });

  it("takes the server's photo ids after a save and doesn't save again when leaving the day", async () => {
    URL.createObjectURL = vi.fn(() => "blob:local");
    URL.revokeObjectURL = vi.fn();
    act(() => useSpaceUi.getState().setView("journal"));
    const { container } = renderSpace();
    fireEvent.change(await screen.findByPlaceholderText("How was your day?"), { target: { value: "Sledging." } });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    await screen.findByRole("button", { name: "Open photo 1" });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fake.saveJournal).toHaveBeenCalledWith(null, expect.objectContaining({ photos: ["blob-up1"] })),
    );
    // The server sealed it under a `J…` id; the editor takes that as saved.
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true));
    expect(store.listJournal({})[0]!.photos[0]).toMatch(/^J/);
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    await screen.findByPlaceholderText("How was your day?");
    expect(fake.saveJournal).toHaveBeenCalledTimes(1);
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
      expect(fake.saveJournal).toHaveBeenLastCalledWith(
        entry.id,
        expect.objectContaining({ date: todayKey(), text: "Morning. Then snow.", private: false }),
      ),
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

  it("shows a captured note as being sorted only where the server sorts it", async () => {
    renderSpace();
    const capture = async (text: string) => {
      fireEvent.keyDown(window, { key: "q" });
      const dialog = await screen.findByRole("dialog", { name: "Quick capture" });
      const field = within(dialog).getByRole("textbox", { name: "Quick capture" });
      fireEvent.change(field, { target: { value: text } });
      fireEvent.keyDown(field, { key: "Enter" });
      await waitFor(() => expect(fake.spaceCapture).toHaveBeenCalledWith(text));
      return (await fake.spaceCapture.mock.results.at(-1)!.value) as string;
    };
    const withProvider = await capture("Buy oat milk");
    await waitFor(() => expect(useSpaceUi.getState().sorting[withProvider]).toBeTruthy());

    act(() => useSpaceUi.setState({ sorting: {} }));
    provider = null;
    await client.invalidateQueries();
    await capture("Call Tom");
    await waitFor(() => expect(fake.assistSettings).toHaveBeenCalledTimes(2));
    expect(useSpaceUi.getState().sorting).toEqual({});
  });

  it("doesn't take the lists from before a sort for its outcome", async () => {
    const id = store.capture("Buy oat milk");
    const note = store.listNotes({ state: "inbox" }).find((n) => n.id === id)!;
    renderSpace();
    await screen.findByText("Pay the power bill");
    // Cached from earlier: the note as it was sorted once, before an undo.
    const stale: SpaceNote = {
      ...note,
      state: "processed",
      results: [{ type: "SpaceTask", id: "st1", title: "Old", suggestedLinks: [] }],
    };
    client.setQueryData([...queryKeys.space, "notes", { state: "processed" }], [stale], { updatedAt: 1 });
    client.setQueryData([...queryKeys.space, "notes", { state: "inbox" }], [], { updatedAt: 1 });
    act(() => watchSorting([{ id, updatedAt: note.updatedAt }]));
    await waitFor(() => expect(fake.spaceNotes).toHaveBeenCalledWith({ state: "processed" }));
    await waitFor(() => expect(fake.spaceNotes).toHaveBeenCalledWith({ state: "inbox" }));
    // The fresh lists have it waiting in the inbox: it is still being sorted, nothing became of it.
    await waitFor(() =>
      expect(client.getQueryData<SpaceNote[]>([...queryKeys.space, "notes", { state: "inbox" }])).toContainEqual(
        expect.objectContaining({ id }),
      ),
    );
    expect(useToasts.getState().toasts.some((t) => t.message.startsWith("This became"))).toBe(false);
    expect(useSpaceUi.getState().sorting[id]).toBeTruthy();
  });

  it("shows a note with an error as being sorted again until it changes", () => {
    const note = { id: "sn1", state: "inbox", updatedAt: "u1", sortError: "failed" } as SpaceNote;
    act(() => watchSorting([{ id: "sn1", updatedAt: "u1" }]));
    expect(renderHook(() => useIsSorting(note)).result.current).toBe(true);
    expect(renderHook(() => useIsSorting({ ...note, updatedAt: "u2" })).result.current).toBe(false);
    // Right after capture an error is the answer.
    act(() => watchSorting([{ id: "sn1", updatedAt: null }]));
    expect(renderHook(() => useIsSorting(note)).result.current).toBe(false);
    expect(renderHook(() => useIsSorting({ ...note, sortError: null })).result.current).toBe(true);
  });

  it("opens a task from the address once, and only with an id it can use", () => {
    window.history.replaceState(null, "", "/?task=st4&folder=inbox#top");
    openTaskFromAddress();
    expect(window.location.search).toBe("?folder=inbox");
    expect(window.location.hash).toBe("#top");
    expect(useSpaceUi.getState().editingTask).toEqual({ id: "st4" });

    act(() => useSpaceUi.setState({ editingTask: null }));
    window.history.replaceState(null, "", "/?task=..%2Fst4");
    openTaskFromAddress();
    expect(window.location.search).toBe("");
    expect(useSpaceUi.getState().editingTask).toBeNull();

    window.history.replaceState(null, "", "/?review=2026-12-21");
    openTaskFromAddress();
    expect(window.location.search).toBe("");
    expect(useSpaceUi.getState().reviewDate).toBe("2026-12-21");
    act(() => useSpaceUi.setState({ reviewDate: null }));

    window.history.replaceState(null, "", "/?yearReview=2025");
    openTaskFromAddress();
    expect(window.location.search).toBe("");
    expect(useSpaceUi.getState()).toMatchObject({ view: "yearReview", yearReviewYears: [2025] });
    act(() => useSpaceUi.setState({ yearReviewYears: null }));

    window.history.replaceState(null, "", "/?yearReview=1969");
    openTaskFromAddress();
    expect(window.location.search).toBe("");
    expect(useSpaceUi.getState().yearReviewYears).toBeNull();
  });

  it("says so when a reminder's task isn't open any more", async () => {
    renderSpace();
    await screen.findByText("Pay the power bill");
    act(() => useSpaceUi.setState({ editingTask: { id: "st999" } }));
    await waitFor(() => expect(useSpaceUi.getState().editingTask).toBeNull());
    expect(useToasts.getState().toasts.at(-1)?.message).toBe("It's gone already.");
  });

  it("shows the evening review and moves the rest to tomorrow", async () => {
    renderSpace();
    act(() => openReview(todayKey()));
    const dialog = await screen.findByRole("dialog", { name: "What did you get done today?" });
    // Ticked off today in the demo: the tax return and the dishes.
    expect(await within(dialog).findByText("Send off the tax return")).toBeTruthy();
    expect(within(dialog).getByText("Do the dishes")).toBeTruthy();
    expect(within(dialog).getByText("Pay the power bill")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Move the rest to tomorrow" }));
    await waitFor(() => expect(fake.moveSpaceTasksToTomorrow).toHaveBeenCalledWith(null));
    await waitFor(() => expect(within(dialog).getByText("Nothing left for today.")).toBeTruthy());
    expect(store.listTasks({ done: false }).filter((t) => t.bucket === "today")).toEqual([]);
  });

  it("opens the review from its push while the webmail is open", async () => {
    renderSpace();
    await waitFor(() => expect(listeners.length).toBeGreaterThan(0));
    act(() => listeners.forEach((l) => l({ type: "space:review", date: todayKey(), done: [], doneCount: 0, left: 1 })));
    const toast = useToasts.getState().toasts.at(-1);
    expect(toast?.message).toBe("What did you get done today?");
    act(() => toast?.action?.run());
    expect(useSpaceUi.getState().reviewDate).toBe(todayKey());
  });

  it("writes a year review for the years picked, shows it when done, and opens a person's contact", async () => {
    const year = Number(todayKey().slice(0, 4));
    act(() => openYearReview());
    renderSpace();
    const lastYear = await screen.findByRole("button", { name: String(year - 1) });
    expect(screen.getByRole("button", { name: String(year) }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(lastYear);
    fireEvent.click(screen.getByRole("button", { name: "Write the review" }));
    await waitFor(() => expect(fake.startYearReview).toHaveBeenCalledWith([year - 1, year], "en"));
    // The demo writes it at once; the view follows the change.
    expect(await screen.findByText(/A year with a lot going on/)).toBeTruthy();
    expect(screen.getByText("Moving")).toBeTruthy();
    expect(screen.getByText(`Tasks done in ${year}`)).toBeTruthy();
    expect(screen.getByText(`More done than in ${year - 1}, and more often in the journal.`)).toBeTruthy();
    // A name without a contact stays a plain label.
    expect(screen.queryByRole("button", { name: "Open contact Lea" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Open contact Leni Wanders" }));
    expect(useUi.getState().section).toBe("contacts");
  });

  it("says in plain words why a review can't start, and tries again", async () => {
    fake.startYearReview.mockRejectedValueOnce(new AssistError("nothingFound"));
    const year = Number(todayKey().slice(0, 4)) - 2;
    act(() => openYearReview(year));
    renderSpace();
    fireEvent.click(await screen.findByRole("button", { name: "Write the review" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "These years hold nothing the assistant could look back on.",
    );
    expect(fake.startYearReview).toHaveBeenCalledWith([year], "en");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fake.startYearReview).toHaveBeenCalledTimes(2));
  });

  it("offers the year review from its push, with that year picked", async () => {
    renderSpace();
    await waitFor(() => expect(listeners.length).toBeGreaterThan(0));
    act(() => listeners.forEach((l) => l({ type: "space:yearReview", year: 2025 })));
    const toast = useToasts.getState().toasts.at(-1);
    expect(toast?.message).toBe("Your year in review?");
    act(() => toast?.action?.run());
    expect(useSpaceUi.getState()).toMatchObject({ view: "yearReview", yearReviewYears: [2025] });
    expect((await screen.findByRole("button", { name: "2025" })).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows a review in the journal with its own badge, and opens it from there", async () => {
    const last = Number(todayKey().slice(0, 4)) - 1;
    act(() => useSpaceUi.getState().setView("journal"));
    renderSpace();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`Review ${last}`) }));
    expect(useSpaceUi.getState()).toMatchObject({ view: "yearReview", yearReviewId: "sj9" });
    expect(await screen.findByRole("heading", { name: `Review ${last}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete review" }));
    const ask = await screen.findByRole("dialog", { name: "Delete the review?" });
    expect(fake.removeJournal).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Delete review" }));
    await waitFor(() => expect(fake.removeJournal).toHaveBeenCalledWith("sj9"));
    expect(await screen.findByText("No review yet.")).toBeTruthy();
  });

  it("tries a failed review again: the old one goes quietly, the new one shows", async () => {
    // This year: the demo has something to look back on there.
    const year = Number(todayKey().slice(0, 4));
    const failed = (store as unknown as { entries: JournalEntry[] }).entries.find((e) => e.id === "sj9")!;
    failed.review = { ...failed.review!, years: [year], error: "failed" };
    act(() => useSpaceUi.setState({ view: "yearReview", yearReviewId: "sj9" }));
    renderSpace();
    const before = useToasts.getState().toasts.length;
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fake.startYearReview).toHaveBeenCalledWith([year], "en"));
    await waitFor(() => expect(fake.removeJournal).toHaveBeenCalledWith("sj9"));
    await waitFor(() => expect(useSpaceUi.getState().yearReviewId).not.toBe("sj9"));
    expect(await screen.findByText(/A year with a lot going on/)).toBeTruthy();
    expect(store.listJournal({ review: true }).map((e) => e.id)).not.toContain("sj9");
    expect(
      useToasts
        .getState()
        .toasts.slice(before)
        .map((t) => t.message),
    ).not.toContain("Review deleted.");
  });

  it("links a note to a contact", async () => {
    act(() => useSpaceUi.setState({ editingNote: "sn4" }));
    renderSpace();
    const dialog = await screen.findByRole("dialog", { name: "Edit note" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search contacts, mails, events" }), {
      target: { value: "leni" },
    });
    fireEvent.click(await within(dialog).findByRole("button", { name: /Leni Wanders/ }));
    expect(await within(dialog).findByRole("button", { name: "Remove link to Leni Wanders" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(fake.saveSpaceNote).toHaveBeenCalledWith(
        "sn4",
        expect.objectContaining({ links: [{ type: "contact", id: "contact-leni" }] }),
      ),
    );
    expect(store.linksFor({ type: "contact", id: "contact-leni" }).map((item) => item.id)).toContain("sn4");
  });

  it("links the contact the AI suggests for a task with one click", async () => {
    act(() => useSpaceUi.getState().setView("processed"));
    renderSpace();
    fireEvent.click(await screen.findByRole("button", { name: "Link Mia" }));
    await waitFor(() =>
      expect(fake.saveSpaceTask).toHaveBeenCalledWith("st9", { links: [{ type: "contact", id: "contact-mia" }] }),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Link Mia" })).toBeNull());
  });
});
