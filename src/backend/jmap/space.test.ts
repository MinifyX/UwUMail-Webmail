import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackendError } from "../backend";
import { JmapMethodError } from "./client";
import { SPACE, SpaceApi, spaceReminder, spaceSupport, toSpaceResult, toSpaceTask } from "./space";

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
    expect(toSpaceResult({ type: "SpaceTask", id: "st1" })).toEqual({ type: "SpaceTask", id: "st1", title: null });
    expect(toSpaceResult({ type: "EventSuggestion", start: "2026-12-21T09:00:00", people: ["Tom", 2] })).toEqual({
      type: "EventSuggestion",
      title: "",
      notes: "",
      start: "2026-12-21T09:00:00",
      end: null,
      people: ["Tom"],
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
});
