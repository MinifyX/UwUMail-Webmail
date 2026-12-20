import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackendError } from "../backend";
import { SPACE, SpaceApi, spaceSupport, toSpaceTask } from "./space";

const sent: { name: string; args: Record<string, unknown> }[] = [];
let answers: Record<string, unknown> = {};

vi.mock("./client", async (original) => {
  const actual = await original<typeof import("./client")>();
  const answer = (name: string, args: Record<string, unknown>) => {
    sent.push({ name, args });
    return answers[name] ?? {};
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
});
