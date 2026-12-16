import { describe, expect, it } from "vitest";
import type { ContactEntry, PrmChannel, PrmHandle, PrmSignal } from "@/backend/types";
import { currentPreset, presetPatch } from "./presets";
import { subtractAmount } from "./prm";
import { paymentPlan } from "./Suggestions";
import { linkFor, mainChannel } from "./usePrm2";

type Debt = Extract<ContactEntry, { kind: "debt" }>;
const debt = (id: string, amount: string, settled = false) =>
  ({ id, kind: "debt", direction: "owedToMe", amount: { amount, currency: "EUR" }, settled }) as unknown as Debt;
const channel = (id: string, linkTemplate: string | null, kind = "custom") =>
  ({ id, kind, name: id, linkTemplate }) as PrmChannel;
const handle = (channelId: string, value: string) => ({ channelId, value }) as PrmHandle;
const signal = (channelId: string, count: number) => ({ channelId, count, day: "2026-12-01" }) as PrmSignal;

describe("PRM 2 helpers", () => {
  it("subtracts money without float errors", () => {
    expect(subtractAmount("35.00", "20")).toBe("15");
    expect(subtractAmount("0.3", "0.1")).toBe("0.2");
    expect(subtractAmount("10", "12.5")).toBe("-2.5");
  });

  it("settles, subtracts or creates a debt for a payment", () => {
    const debts = [debt("d1", "35"), debt("d2", "20", true)];
    const pay = (amount: string, debtIds: string[]) =>
      paymentPlan({ amount: { amount, currency: "EUR" }, debtIds }, debts);
    expect(pay("20", ["d1"])).toMatchObject({ kind: "subtract", rest: "15" });
    expect(pay("35", ["d1"])).toMatchObject({ kind: "settle" });
    expect(pay("50", ["d1"])).toMatchObject({ kind: "settle" });
    expect(pay("20", ["d2"])).toEqual({ kind: "create" });
    expect(paymentPlan({ amount: "20" }, debts)).toBeNull();
  });

  it("matches and writes presets", () => {
    expect(currentPreset({})).toBe("balanced");
    expect(currentPreset(presetPatch("off"))).toBe("off");
    expect(currentPreset({ ...presetPatch("on"), "prm.photos": false })).toBe("custom");
  });

  it("links only to web templates and picks the most used linked channel", () => {
    expect(linkFor(channel("a", "https://messenger.example/{handle}"), handle("a", "a b"))).toBe(
      "https://messenger.example/a%20b",
    );
    expect(linkFor(channel("a", "javascript:alert({handle})"), handle("a", "x"))).toBeNull();
    const channels = [channel("a", "https://a.example/{handle}"), channel("b", null), channel("pc-call", null, "call")];
    const handles = [handle("a", "x"), handle("b", "y")];
    const main = mainChannel([signal("b", 9), signal("a", 2), signal("pc-call", 20)], channels, handles);
    expect(main?.channel.id).toBe("a");
    expect(mainChannel([signal("b", 9)], channels, handles)).toBeNull();
  });
});
