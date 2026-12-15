import { describe, expect, it } from "vitest";
import { toChannel, toPhotoSource, toProposals, toSuggestion } from "./prmChannels";

describe("PRM 2 parsers", () => {
  it("reads a channel and tolerates a missing bridge", () => {
    const channel = toChannel({
      id: "pc1",
      kind: "custom",
      name: "Messenger",
      icon: "message",
      bridge: { hasToken: true, state: "weird" },
    });
    expect(channel).toMatchObject({
      id: "pc1",
      name: "Messenger",
      storeText: true,
      bridge: { hasToken: true, state: null },
    });
    expect(toChannel({ id: "pc2" }).bridge.hasToken).toBe(false);
  });

  it("drops suggestions, proposals and photo sources it doesn't know", () => {
    expect(toSuggestion({ id: "s1", kind: "somethingNew" })).toBeNull();
    expect(toSuggestion({ id: "s1", kind: "rhythm", payload: { days: 28 } })).toMatchObject({
      source: "rule",
      payload: { days: 28 },
    });
    expect(
      toProposals([
        { entry: { kind: "task", title: "Send photos", contactIds: ["c1"] }, reason: "said so" },
        { entry: { kind: "nope" } },
        "junk",
      ]),
    ).toEqual([{ entry: { kind: "task", title: "Send photos", contactIds: ["c1"] }, reason: "said so" }]);
    expect(toPhotoSource({ id: "p1", kind: "other" })).toBeNull();
  });
});
