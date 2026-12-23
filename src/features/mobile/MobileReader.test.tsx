import "@/test/dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoBackend } from "@/backend/demo";
import { i18n } from "@/i18n";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { ThreadReader } from "../mail/ThreadReader";
import { RecognizeParcelDialogs } from "../shipments/RecognizeParcel";
import { MobileReader } from "./MobileReader";

let demo: DemoBackend;
vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => demo,
}));

async function openReader(threadId?: string, desktop = false) {
  const page = await demo.listThreads({
    view: { kind: "unified", role: "inbox" },
    filter: "all",
    conversations: true,
    limit: 50,
  });
  const ids = page.threads.map((thread) => thread.id);
  const id = threadId ?? ids[0]!;
  act(() => useUi.setState({ visibleThreadIds: ids, selectedThreadId: id }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      {desktop ? <ThreadReader variant="pro" /> : <MobileReader threadId={id} />}
      <RecognizeParcelDialogs />
    </QueryClientProvider>,
  );
  return ids;
}

/** Opens the "…" menu once the mail and what the server offers have loaded. */
async function openMenu() {
  await screen.findAllByRole("article");
  let names: string[] = [];
  await waitFor(() => {
    if (screen.queryByRole("menu")) fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    // The reader's "…" in the toolbar; on the desktop each mail keeps its own "…" beside the date too.
    fireEvent.click(screen.getAllByRole("button", { name: "More" })[0]!);
    names = within(screen.getByRole("menu"))
      .getAllByRole("menuitem")
      .map((item) => item.textContent ?? "");
    expect(names).toContain("Recognize as parcel");
  });
  return names;
}

describe("phone reader", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
    useSettings.getState().update({ tone: "neutral", language: "en" });
  });
  beforeEach(() => {
    demo = new DemoBackend();
  });
  afterEach(cleanup);

  it("has four icon buttons at the bottom, one tab stop, the replies behind the last", async () => {
    await openReader();
    const bar = await screen.findByRole("toolbar", { name: "Actions" });
    const buttons = within(bar).getAllByRole("button");
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Delete", "Archive", "Move", "Reply"]);
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);
    fireEvent.click(buttons[3]!);
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Reply", "Reply all", "Forward"]);
  });

  it("puts every action into the one … menu, delete last", async () => {
    await openReader();
    // Previous is off on the first conversation of the list.
    expect((await screen.findByRole("button", { name: "Previous mail" })).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Next mail" }).hasAttribute("disabled")).toBe(false);
    const items = await openMenu();
    for (const name of ["Reply", "Reply all", "Forward", "Archive", "Move", "Recognize as parcel"]) {
      expect(items).toContain(name);
    }
    expect(items.at(-1)).toBe("Delete");
    expect(items.indexOf("Forward")).toBeLessThan(items.indexOf("Archive"));
    expect(items.indexOf("Archive")).toBeLessThan(items.indexOf("Recognize as parcel"));
  });

  it("recognizes a parcel from the menu, with the sender learned by default", async () => {
    await openReader();
    await openMenu();
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Recognize as parcel" }));
    const learn = await screen.findByRole("switch", { name: /Also recognize future mail/ });
    expect(learn.getAttribute("aria-checked")).toBe("true");
    const detect = vi.spyOn(demo, "detectShipment");
    fireEvent.click(screen.getByRole("button", { name: "Recognize" }));
    await waitFor(() => expect(detect).toHaveBeenCalledWith(expect.any(String), true));
  });

  it("takes parcel and blocking from the mail that came in, also when one's own reply is the newest", async () => {
    // thr-5: Lukas writes, the own answer comes last.
    await openReader("thr-5");
    const items = await openMenu();
    expect(items.some((item) => item.includes("lukas@pixelstudio.example"))).toBe(true);
  });

  it("forgets the learned sender when the add dialog is cancelled", async () => {
    await openReader();
    vi.spyOn(demo, "detectShipment").mockResolvedValue({
      shipmentId: null,
      created: false,
      learnedSender: "news@shop.example",
      carrier: null,
      merchant: "Shop",
    });
    const undo = vi.spyOn(demo, "undoDetectShipment");
    await openMenu();
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Recognize as parcel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Recognize" }));
    const add = await screen.findByRole("dialog", { name: "Add shipment" });
    fireEvent.click(within(add).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(undo).toHaveBeenCalledWith(expect.any(String), true));
  });

  it("shows an HTML mail edge to edge and the date under the sender, clear of the chips", async () => {
    const page = await demo.listThreads({
      view: { kind: "unified", role: "inbox" },
      filter: "all",
      conversations: true,
      limit: 50,
    });
    const wide = page.threads.find((thread) => thread.subject.startsWith("Film newsletter"))!;
    await openReader(wide.id);
    const article = await screen.findByRole("article");
    expect(article.className).toContain("rounded-none");
    const frame = article.querySelector("iframe")!;
    expect(frame.className).not.toContain("rounded");
    // The date sits in the sender's column, not in the row of chips that can wrap.
    const time = article.querySelector("time")!;
    expect(time.parentElement).toBe(within(article).getByText("news@subtitles.example").closest("p")!.parentElement);
  });
});

describe("desktop reader", () => {
  beforeEach(() => {
    demo = new DemoBackend();
  });
  afterEach(cleanup);

  it("lists every action in the toolbar's …, delete last", async () => {
    await openReader(undefined, true);
    const items = await openMenu();
    for (const name of ["Reply", "Reply all", "Forward", "Archive", "Move", "Spam"]) expect(items).toContain(name);
    expect(items.at(-1)).toBe("Delete");
  });

  it("keeps the mail in its card", async () => {
    await openReader(undefined, true);
    const article = (await screen.findAllByRole("article"))[0]!;
    expect(article.className).not.toContain("rounded-none");
    expect(article.querySelector("iframe")!.className).toContain("rounded-2xl");
  });
});
