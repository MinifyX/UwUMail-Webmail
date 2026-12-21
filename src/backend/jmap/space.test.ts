import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackendError } from "../backend";
import { JmapMethodError } from "./client";
import {
  SPACE,
  SpaceApi,
  spaceReminder,
  spaceReview,
  spaceSupport,
  spaceYearReview,
  toJournalEntry,
  toSpaceResult,
  toSpaceTask,
} from "./space";

const sent: { name: string; args: Record<string, unknown> }[] = [];
let answers: Record<string, unknown> = {};

vi.mock("./client", async (original) => {
  const actual = await original<typeof import("./client")>();
  const answer = (name: string, args: Record<string, unknown>) => {
    sent.push({ name, args });
    const given = answers[name];
    return typeof given === "function" ? (given as (args: Record<string, unknown>) => unknown)(args) : (given ?? {});
  };
  return {
    ...actual,
    one: async (name: string, args: Record<string, unknown>) => answer(name, args),
    call: async (methods: [string, Record<string, unknown>, string][]) => ({
      methodResponses: methods.map(([name, args, id]) => [name, answer(name, args), id]),
    }),
  };
});

const api = new SpaceApi(() => "a1");

function session(top: boolean, account: unknown) {
  return {
    accountId: "a1",
    capabilities: top ? { [SPACE]: {} } : {},
    accounts: {
      a1: {
        name: "mini@uwumail.example",
        isPersonal: true,
        isReadOnly: false,
        accountCapabilities: account === undefined ? {} : { [SPACE]: account },
      },
    },
  };
}

describe("JMAP space", () => {
  beforeEach(() => {
    sent.length = 0;
    answers = {};
  });

  it("is there only while the session and the own account name it", () => {
    expect(spaceSupport(session(true, undefined))).toBeNull();
    expect(spaceSupport(session(false, { maxTextChars: 10 }))).toBeNull();
    expect(spaceSupport(session(true, { maxTextChars: 10 }))).toEqual({
      maxTextChars: 10,
      maxTitleChars: 1000,
      maxTags: 50,
      maxTagChars: 64,
      maxPhotos: 0,
      maxPhotoBytes: 0,
      maxLinks: 0,
      linkTypes: [],
    });
    expect(spaceSupport(session(true, { linkTypes: ["contact", "hologram", "email"], maxLinks: 50 }))).toMatchObject({
      maxLinks: 50,
      linkTypes: ["contact", "email"],
    });
  });

  it("reads a task defensively", () => {
    expect(toSpaceTask({ id: "st1", title: "Milk", bucket: "later", order: 3 })).toMatchObject({
      bucket: "inbox",
      due: null,
      done: false,
      order: 3,
      parentId: null,
    });
    expect(toSpaceTask({ title: "no id" })).toBeNull();
  });

  it("asks for the ids, then the objects, and keeps the query's order", async () => {
    answers = {
      "SpaceNote/query": { ids: ["sn2", "sn1"] },
      "SpaceNote/get": {
        list: [
          { id: "sn1", text: "a" },
          { id: "sn2", text: "b", tags: ["x", 1] },
        ],
      },
    };
    const notes = await api.notes({ state: "note", text: "  ", tag: "x" });
    expect(notes.map((n) => [n.id, n.tags])).toEqual([
      ["sn2", ["x"]],
      ["sn1", []],
    ]);
    expect(sent[0]).toMatchObject({
      name: "SpaceNote/query",
      args: { accountId: "a1", filter: { state: "note", tag: "x" } },
    });
    expect(sent[1]!.args["#ids"]).toEqual({ resultOf: "q", name: "SpaceNote/query", path: "/ids" });
  });

  it("creates, updates and explains a refusal", async () => {
    answers = { "SpaceTask/set": { created: { new: { id: "st9" } } } };
    expect(await api.saveTask(null, { title: "Milk", bucket: "today" })).toBe("st9");
    expect(sent[0]!.args).toEqual({ accountId: "a1", create: { new: { title: "Milk", bucket: "today" } } });

    answers = { "Journal/set": { notUpdated: { sj1: { type: "alreadyExists", existingId: "sj2" } } } };
    const error = await api.saveJournal("sj1", { date: "2026-12-20" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackendError);
    expect((error as BackendError).message).toBe("alreadyExists");

    answers = { "Space/capture": { id: "sn7" } };
    expect(await api.capture("buy milk")).toBe("sn7");
    expect(sent.at(-1)).toEqual({ name: "Space/capture", args: { accountId: "a1", text: "buy milk" } });
  });

  it("reads results defensively and skips kinds it doesn't know", () => {
    expect(toSpaceResult({ type: "SpaceTask", id: "st1" })).toEqual({
      type: "SpaceTask",
      id: "st1",
      title: null,
      suggestedLinks: [],
    });
    expect(
      toSpaceResult({
        type: "SpaceTask",
        id: "st1",
        suggestedLinks: [{ type: "contact", id: "k1" }, { type: "fax", id: "x" }, { type: "email" }, "k2"],
      }),
    ).toMatchObject({ suggestedLinks: [{ type: "contact", id: "k1" }] });
    expect(toSpaceResult({ type: "EventSuggestion", start: "2026-12-21T09:00:00", people: ["Tom", 2] })).toEqual({
      type: "EventSuggestion",
      title: "",
      notes: "",
      start: "2026-12-21T09:00:00",
      end: null,
      people: ["Tom"],
      suggestedLinks: [],
    });
    expect(toSpaceResult({ type: "Hologram", id: "x" })).toBeNull();
    expect(toSpaceResult({ type: "SpaceTask" })).toBeNull();
    expect(toSpaceResult({ type: "EventSuggestion" })).toBeNull();
  });

  it("fills in titles in pages of 500 ids, and keeps the results without them when that fails", async () => {
    const results = Array.from({ length: 501 }, (_, i) => ({ type: "SpaceTask", id: `st${i}` }));
    answers = {
      "SpaceNote/query": { ids: ["sn1"] },
      "SpaceNote/get": { list: [{ id: "sn1", text: "a", state: "processed", results }] },
      "SpaceTask/get": (args: Record<string, unknown>) => ({
        list: (args.ids as string[]).filter((id) => id !== "st3").map((id) => ({ id, title: `T ${id}` })),
      }),
    };
    const [note] = await api.notes({ state: "processed" });
    const gets = sent.filter((s) => s.name === "SpaceTask/get");
    expect(gets.map((g) => (g.args.ids as string[]).length)).toEqual([500, 1]);
    expect(note!.results[0]).toMatchObject({ id: "st0", title: "T st0" });
    expect(note!.results[3]).toMatchObject({ id: "st3", title: null });
    expect(note!.results[500]).toMatchObject({ id: "st500", title: "T st500" });

    answers["SpaceTask/get"] = () => {
      throw new Error("requestTooLarge");
    };
    const [bare] = await api.notes({ state: "processed" });
    expect(bare!.results).toHaveLength(501);
    expect(bare!.results[0]).toMatchObject({ title: null });
  });

  it("sends at most 500 notes to sort and says when no AI may sort", async () => {
    answers = { "SpaceNote/process": { processing: ["sn1", 3] } };
    const ids = Array.from({ length: 600 }, (_, i) => `sn${i}`);
    expect(await api.process(ids)).toEqual(["sn1"]);
    expect((sent[0]!.args.ids as string[]).length).toBe(500);

    answers = {
      "SpaceNote/process": () => {
        throw new JmapMethodError("internal", "no", "assistUnavailable");
      },
    };
    const error = await api.process(["sn1"]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackendError);
    expect((error as BackendError).code).toBe("not_supported");
  });

  it("takes a reminder of the own account only, with a task id it can use", () => {
    expect(spaceReminder({ accountId: "a1", spaceTaskId: "st4", title: "Call Tom" }, "a1")).toEqual({
      taskId: "st4",
      title: "Call Tom",
    });
    expect(spaceReminder({ accountId: "a1", spaceTaskId: "st4" }, "a1")).toEqual({ taskId: "st4", title: "" });
    expect(spaceReminder({ accountId: "a2", spaceTaskId: "st4" }, "a1")).toBeNull();
    expect(spaceReminder({ accountId: "a1", spaceTaskId: "../st4" }, "a1")).toBeNull();
    expect(spaceReminder({ accountId: "a1" }, "a1")).toBeNull();
  });

  it("reads the evening review of the own account only", () => {
    const push = {
      "@type": "SpaceReview",
      accountId: "a1",
      date: "2026-12-21",
      done: ["Tax", 3],
      doneCount: 4,
      left: 2,
    };
    expect(spaceReview(push, "a1")).toEqual({ date: "2026-12-21", done: ["Tax"], doneCount: 4, left: 2 });
    // Unencrypted: no titles, the count still says how many.
    expect(spaceReview({ ...push, done: undefined, doneCount: undefined }, "a1")).toMatchObject({ doneCount: 0 });
    expect(spaceReview(push, "a2")).toBeNull();
    expect(spaceReview({ ...push, "@type": "SpaceReminder" }, "a1")).toBeNull();
  });

  it("reads a journal entry's mood, prompt, photos and links defensively", () => {
    expect(
      toJournalEntry({
        id: "sj1",
        date: "2026-12-21",
        mood: 7,
        prompt: "Why?",
        photos: ["J5", 2],
        links: [{ type: "event", id: "v9" }],
      }),
    ).toMatchObject({ mood: null, prompt: "Why?", photos: ["J5"], links: [{ type: "event", id: "v9" }] });
    expect(toJournalEntry({ id: "sj1", date: "2026-12-21", mood: 4 })).toMatchObject({
      mood: 4,
      photos: [],
      links: [],
    });
  });

  it("starts a year review, reads its result defensively, and explains a refusal", async () => {
    answers = { "Space/review": { accountId: "a1", jobId: "sj40" } };
    expect(await api.review([2025, 2026], "de")).toBe("sj40");
    expect(sent.at(-1)).toEqual({
      name: "Space/review",
      args: { accountId: "a1", years: [2025, 2026], language: "de" },
    });
    answers = {
      "Space/review": () => {
        throw new JmapMethodError("not_found", "Nothing in 1999.", "nothingFound");
      },
    };
    await expect(api.review([1999], "en")).rejects.toMatchObject({ name: "AssistError", type: "nothingFound" });
    const entry = toJournalEntry({
      id: "sj40",
      date: "2026-12-21",
      review: {
        years: [2025, "x", 2026],
        pending: false,
        error: "weird",
        counts: [{ year: 2025, done: 3 }, { done: 1 }],
        summary: "A good year.",
        themes: ["Moving", 4],
        people: ["Nyu Example"],
        highlights: [],
        comparison: "",
      },
    });
    expect(entry?.review).toEqual({
      years: [2025, 2026],
      pending: false,
      error: null,
      counts: [{ year: 2025, done: 3, notes: 0, entries: 0 }],
      summary: "A good year.",
      themes: ["Moving"],
      people: ["Nyu Example"],
      highlights: [],
      comparison: null,
    });
    expect(toJournalEntry({ id: "sj1", date: "2026-12-21" })?.review).toBeNull();
    expect(spaceYearReview({ "@type": "SpaceYearReview", accountId: "a1", year: 2026 }, "a1")).toEqual({ year: 2026 });
    expect(spaceYearReview({ "@type": "SpaceYearReview", accountId: "a2", year: 2026 }, "a1")).toBeNull();
    expect(spaceYearReview({ "@type": "SpaceYearReview", accountId: "a1", year: "2026" }, "a1")).toBeNull();
  });

  it("moves to tomorrow, asks for the prompt and counts what moved", async () => {
    answers = { "SpaceTask/moveToTomorrow": { moved: { st1: {}, st2: {} }, notMoved: { st3: { type: "notFound" } } } };
    expect(await api.moveToTomorrow(null)).toBe(2);
    expect(sent.at(-1)).toEqual({ name: "SpaceTask/moveToTomorrow", args: { accountId: "a1", ids: null } });
    answers = { "Space/prompt": { prompt: "Wofür bist du dankbar?", source: "list" } };
    expect(await api.prompt("2026-12-21", "de")).toBe("Wofür bist du dankbar?");
    answers = { "Space/prompt": { prompt: null, source: null } };
    expect(await api.prompt("2026-12-21", "de")).toBeNull();
  });

  it("lists what links to a contact with titles, and skips items gone since", async () => {
    answers = {
      "Space/linksFor": {
        items: [
          { type: "SpaceTask", id: "st1" },
          { type: "Journal", id: "sj1" },
          { type: "SpaceNote", id: "gone" },
          { type: "Other", id: "x" },
        ],
      },
      "SpaceTask/get": { list: [{ id: "st1", title: "Call Leni" }] },
      "Journal/get": { list: [{ id: "sj1", date: "2026-12-20" }] },
      "SpaceNote/get": { list: [] },
    };
    expect(await api.linksFor({ type: "contact", id: "k1" })).toEqual([
      { type: "SpaceTask", id: "st1", title: "Call Leni" },
      { type: "Journal", id: "sj1", title: "2026-12-20" },
    ]);
    expect(sent[0]).toEqual({ name: "Space/linksFor", args: { accountId: "a1", contactId: "k1" } });
  });

  it("names links by their targets, and a gone one by null", async () => {
    answers = {
      "ContactCard/get": { list: [{ id: "k1", name: { full: "Leni Wanders" } }] },
      "Email/get": { list: [{ id: "e1", subject: "Invoice" }] },
      "CalendarEvent/get": { list: [] },
    };
    expect(
      await api.linkInfo([
        { type: "contact", id: "k1" },
        { type: "email", id: "e1" },
        { type: "event", id: "v1" },
        { type: "document", id: "docs/7" },
      ]),
    ).toEqual([
      { type: "contact", id: "k1", title: "Leni Wanders" },
      { type: "email", id: "e1", title: "Invoice" },
      { type: "event", id: "v1", title: null },
      { type: "document", id: "docs/7", title: "docs/7" },
    ]);
  });
});
