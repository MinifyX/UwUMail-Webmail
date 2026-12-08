import { describe, expect, it } from "vitest";
import type { McpApproval } from "@/backend/types";
import {
  approvalFromSearch,
  canApprove,
  canDecline,
  changeValue,
  detailsApprovable,
  durationMinutes,
  effectiveStatus,
  eventEnd,
  isApprovalId,
  outcomeKey,
  sortApprovals,
  statusTone,
} from "./logic";

function approval(overrides: Partial<McpApproval>): McpApproval {
  return {
    id: "q1",
    connectionId: "p1",
    connectionName: "Claude",
    kind: "send",
    status: "pending",
    summary: "",
    details: { kind: "unknown" },
    createdAt: "2026-12-07T10:00:00Z",
    expiresAt: "2026-12-08T10:00:00Z",
    decidedAt: null,
    outcome: null,
    ...overrides,
  };
}

describe("approvalFromSearch", () => {
  it("takes the approval out of the address and keeps the rest", () => {
    expect(approvalFromSearch("?approval=q17")).toEqual({ id: "q17", rest: "" });
    expect(approvalFromSearch("?open=e1&approval=q17")).toEqual({ id: "q17", rest: "?open=e1" });
  });

  it("opens the list for an empty or unusable id, and nothing without the parameter", () => {
    expect(approvalFromSearch("?approval")).toEqual({ id: null, rest: "" });
    expect(approvalFromSearch("?approval=..%2Fadmin")).toEqual({ id: null, rest: "" });
    expect(approvalFromSearch("?open=e1")).toBeNull();
    expect(approvalFromSearch("")).toBeNull();
  });

  it("knows a JMAP id", () => {
    expect(isApprovalId("q17")).toBe(true);
    expect(isApprovalId("a-b_C9")).toBe(true);
    expect(isApprovalId("")).toBe(false);
    expect(isApprovalId("q 1")).toBe(false);
    expect(isApprovalId("x".repeat(256))).toBe(false);
    expect(isApprovalId(17)).toBe(false);
  });
});

describe("deciding", () => {
  it("approves only pending approvals while assistants are on; declines without", () => {
    const pending = approval({});
    expect(canApprove(pending, { enabled: true, approvalTtlSecs: 1 })).toBe(true);
    expect(canApprove(pending, { enabled: false, approvalTtlSecs: 1 })).toBe(false);
    expect(canApprove(pending, null)).toBe(false);
    expect(canDecline(pending)).toBe(true);
    expect(canApprove(approval({ status: "approved" }), { enabled: true, approvalTtlSecs: 1 })).toBe(false);
    expect(canDecline(approval({ status: "expired" }))).toBe(false);
  });

  it("shows a pending approval past its time as expired", () => {
    const pending = approval({ expiresAt: "2026-12-08T10:00:00Z" });
    expect(effectiveStatus(pending, Date.parse("2026-12-08T09:59:00Z"))).toBe("pending");
    expect(effectiveStatus(pending, Date.parse("2026-12-08T10:00:00Z"))).toBe("expired");
    expect(effectiveStatus(approval({ status: "declined" }), 0)).toBe("declined");
  });

  it("sorts pending first, soonest to run out first, then the decided ones newest first", () => {
    const list = sortApprovals([
      approval({ id: "old", status: "declined", decidedAt: "2026-12-01T00:00:00Z" }),
      approval({ id: "late", expiresAt: "2026-12-09T00:00:00Z" }),
      approval({ id: "new", status: "approved", decidedAt: "2026-12-05T00:00:00Z" }),
      approval({ id: "soon", expiresAt: "2026-12-07T12:00:00Z" }),
    ]);
    expect(list.map((entry) => entry.id)).toEqual(["soon", "late", "new", "old"]);
  });

  it("gives statuses a tone and known outcomes their own words", () => {
    expect(statusTone("pending")).toBe("pending");
    expect(statusTone("approved")).toBe("good");
    expect(statusTone("expired")).toBe("neutral");
    expect(statusTone("changed")).toBe("bad");
    expect(outcomeKey("quota")).toBe("approvals.outcome.quota");
    expect(outcomeKey("scope_removed")).toBe("approvals.outcome.scope_removed");
    expect(outcomeKey("teapot")).toBeNull();
    expect(outcomeKey(null)).toBeNull();
  });
});

describe("events", () => {
  it("reads ISO durations", () => {
    expect(durationMinutes("PT1H30M")).toBe(90);
    expect(durationMinutes("P1D")).toBe(1440);
    expect(durationMinutes("P1W")).toBe(10080);
    expect(durationMinutes("PT45S")).toBe(0);
    expect(durationMinutes("P")).toBeNull();
    expect(durationMinutes("PT")).toBeNull();
    expect(durationMinutes("1 hour")).toBeNull();
    expect(durationMinutes(null)).toBeNull();
  });

  it("ends an event after its duration", () => {
    expect(eventEnd("2026-12-09T12:00:00Z", "PT1H")?.toISOString()).toBe("2026-12-09T13:00:00.000Z");
    expect(eventEnd("2026-12-09T12:00:00Z", null)).toBeNull();
    expect(eventEnd("soon", "PT1H")).toBeNull();
  });
});

describe("changes of an event", () => {
  it("shows strings as they are and everything else as compact JSON", () => {
    expect(changeValue("Lunch")).toEqual({ text: "Lunch", shortened: false });
    expect(changeValue("")).toEqual({ text: '""', shortened: false });
    expect(changeValue(null)).toEqual({ text: "null", shortened: false });
    expect(changeValue(30)).toEqual({ text: "30", shortened: false });
    expect(changeValue({ a: [1, "b"] })).toEqual({ text: '{"a":[1,"b"]}', shortened: false });
  });

  it("cuts a long value by characters, with an ellipsis", () => {
    expect(changeValue("abcdef", 4)).toEqual({ text: "abcd…", shortened: true });
    expect(changeValue("abcd", 4)).toEqual({ text: "abcd", shortened: false });
    expect(changeValue("😀😀😀", 2)).toEqual({ text: "😀😀…", shortened: true });
    expect(changeValue({ text: "x".repeat(50) }, 10)).toEqual({ text: '{"text":"x…', shortened: true });
  });

  it("can't be approved when the kind is unknown or the changes can't be read", () => {
    const event = {
      kind: "invite" as const,
      title: "",
      start: null,
      duration: null,
      attendees: [],
      participation: null,
      note: null,
    };
    expect(detailsApprovable({ ...event, changes: null })).toBe(true);
    expect(detailsApprovable({ ...event, changes: [{ property: "title", old: "a", new: "b" }] })).toBe(true);
    expect(detailsApprovable({ ...event, changes: "unreadable" })).toBe(false);
    expect(detailsApprovable({ kind: "vacationOff" })).toBe(true);
    expect(detailsApprovable({ kind: "unknown" })).toBe(false);
  });
});
