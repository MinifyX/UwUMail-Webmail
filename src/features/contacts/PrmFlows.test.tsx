import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoBackend } from "@/backend/demo";
import { i18n } from "@/i18n";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { ContactsShell } from "./ContactsShell";
import { EntrySheet } from "./EntrySheet";
import { useContactsUi } from "./state";

let demo: DemoBackend;
vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => demo,
}));

function renderContacts() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ContactsShell />
      <EntrySheet />
    </QueryClientProvider>,
  );
}

const list = () => screen.findByRole("list", { name: /^(Contacts|Due)$/ });
const filters = () => screen.findByRole("group", { name: "Filters" });
async function openContact(name: string) {
  fireEvent.click(within(await list()).getByText(name));
  return screen.findByRole("region", { name });
}
async function sheet(title: string) {
  return (await screen.findByRole("heading", { name: title }, { timeout: 4000 })).closest("dialog")!;
}

describe("PRM flows (demo backend)", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
    useSettings.getState().update({ tone: "neutral", language: "en" });
  });
  beforeEach(() => {
    demo = new DemoBackend();
    act(() => useUi.getState().setSection("contacts"));
    // The PRM start page is "Today"; these flows start in the list.
    act(() => useContactsUi.setState({ page: "list" }));
  });
  afterEach(() => {
    cleanup();
    act(() =>
      useContactsUi.setState({
        selectedId: null,
        search: "",
        tags: [],
        onlyFavorites: false,
        archive: false,
        view: "all",
        entrySheet: null,
        page: null,
        chat: null,
      }),
    );
  });

  it("filters favourites, lists who is due and keeps the archive apart", async () => {
    renderContacts();
    await waitFor(async () => expect(within(await list()).getByText("Leni Wanders")).toBeTruthy());
    expect(within(await list()).queryByText("Lukas Editz")).toBeNull();

    fireEvent.click(within(await filters()).getByRole("button", { name: "Favourites" }));
    await waitFor(async () => expect(within(await list()).queryByText("Noah Zockt")).toBeNull());
    expect(within(await list()).getByText("Mia Mood")).toBeTruthy();
    fireEvent.click(within(await filters()).getByRole("button", { name: "Favourites" }));

    fireEvent.click(within(await filters()).getByRole("button", { name: /^Due/ }));
    const due = await screen.findByRole("list", { name: "Due" });
    expect(within(due).getByText("Noah Zockt")).toBeTruthy();
    expect(within(due).queryByText("Leni Wanders")).toBeNull();
    expect(within(due).getByText(/Due for \d+ days/)).toBeTruthy();

    fireEvent.click(within(await filters()).getByRole("button", { name: "Archive" }));
    await waitFor(async () => expect(within(await list()).getByText("Lukas Editz")).toBeTruthy());
    expect(within(await list()).queryByText("Leni Wanders")).toBeNull();
  });

  it("adds a note and a linked relationship that shows on both cards", async () => {
    renderContacts();
    const detail = await openContact("Mia Mood");
    fireEvent.click(within(detail).getByRole("button", { name: "Add Note" }));
    let dialog = await sheet("Add Note");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Fill this in.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "Loves rooftop cafés" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(detail).findByText("Loves rooftop cafés")).toBeTruthy();
    await waitFor(() => expect(dialog.isConnected).toBe(false));

    fireEvent.click(within(detail).getByRole("button", { name: "Add Relationship" }));
    dialog = await sheet("Add Relationship");
    fireEvent.change(within(dialog).getByLabelText("Relationship"), { target: { value: "cousin" } });
    fireEvent.change(within(dialog).getByLabelText("Person"), { target: { value: "contact-emma" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(detail).getByText("Emma Vogt")).toBeTruthy());
    // The save finishes (and closes the sheet) before the test goes on or ends.
    await waitFor(() => expect(dialog.isConnected).toBe(false));

    fireEvent.click(within(detail).getByRole("button", { name: "Open Emma Vogt" }));
    const emma = await screen.findByRole("region", { name: "Emma Vogt" });
    expect(await within(emma).findByText("Mia Mood")).toBeTruthy();
    expect(within(emma).getByText("Cousin")).toBeTruthy();
  });

  it("shows the mail history and logs an activity there", async () => {
    renderContacts();
    const detail = await openContact("Leni Wanders");
    fireEvent.click(within(detail).getByRole("tab", { name: "History" }));
    await waitFor(() => expect(within(detail).getAllByRole("button", { name: /.+/ }).length).toBeGreaterThan(3));
    await waitFor(() => expect(within(detail).queryByText("Loading…")).toBeNull());
    expect(within(detail).getAllByLabelText("mail").length).toBeGreaterThan(0);

    fireEvent.click(within(detail).getByRole("button", { name: "Activity" }));
    const dialog = await sheet("Add Activity");
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Board games night" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(detail).findByText("Board games night")).toBeTruthy();
    await waitFor(() => expect(dialog.isConnected).toBe(false));
  });

  it("is a plain address book while PRM is off", async () => {
    await demo.saveUserSettings({ "prm.enabled": false });
    renderContacts();
    await waitFor(async () => expect(within(await list()).getByText("Leni Wanders")).toBeTruthy());
    expect(screen.queryByRole("group", { name: "Filters" })).toBeNull();
    expect(screen.queryByText("Today with your contacts")).toBeNull();
  });

  it("starts on Today and takes a contact off the list after a hello", async () => {
    act(() => useContactsUi.setState({ page: null }));
    renderContacts();
    const reach = (await screen.findByRole("heading", { name: "Get in touch" }, { timeout: 3000 })).closest("section")!;
    const noah = (await within(reach).findByText("Noah Zockt")).closest("li")!;
    fireEvent.click(within(noah).getByRole("button", { name: "I got in touch" }));
    await waitFor(() => expect(within(reach).queryByText("Noah Zockt")).toBeNull());
  });

  it("hands out a channel token once and proposes entries from a note", async () => {
    const { channel, token } = await demo.createPrmChannel({
      name: "Chat",
      icon: "chat",
      color: null,
      linkTemplate: null,
      storeText: true,
    });
    expect(token).toBeTruthy();
    expect((await demo.prmChannels()).find((c) => c.id === channel.id)?.bridge.hasToken).toBe(true);
    expect(await demo.rotatePrmToken(channel.id)).not.toBe(token);
    const proposals = await demo.prmCapture("Coffee with Leni, she owes me 12 €", []);
    expect(proposals.length).toBeGreaterThan(0);
    expect(proposals.every((p) => p.entry.contactIds.includes("contact-leni"))).toBe(true);
  });
});
