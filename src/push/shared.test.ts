// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEXTS,
  PUSH_TYPES,
  approvalNotification,
  approvalTarget,
  approvalUrl,
  reviewNotification,
  reviewTarget,
  reviewUrl,
  yearReviewTarget,
  yearReviewUrl,
  deliveredTo,
  inQuietHours,
  messageTarget,
  notificationName,
  notificationsFor,
  openUrl,
  parsePayload,
  readFilter,
  reminderNotification,
  reminderTarget,
  reminderUrl,
} from "./shared";

describe("what the server pushes", () => {
  it("reads verifications and state changes, nothing else", () => {
    expect(parsePayload({ "@type": "PushVerification", pushSubscriptionId: "w1", verificationCode: "c" })).toEqual({
      kind: "verification",
      subscriptionId: "w1",
      code: "c",
    });
    const change = parsePayload({ "@type": "StateChange", changed: { a1: { EmailDelivery: "5", Email: "5" } } });
    expect(change.kind).toBe("state");
    expect(deliveredTo(change)).toEqual(["a1"]);
    const shared = parsePayload({
      "@type": "StateChange",
      changed: { a1: { Email: "6" }, a3: { Email: "2", EmailDelivery: "2" } },
    });
    expect(deliveredTo(shared)).toEqual(["a3"]);
    expect(deliveredTo(parsePayload({ "@type": "StateChange", changed: { a1: { Email: "6" } } }))).toEqual([]);
    for (const junk of [null, "text", 5, { "@type": "PushVerification" }, { "@type": "Other" }]) {
      expect(parsePayload(junk)).toEqual({ kind: "unknown" });
    }
  });

  it("reads an AI assistant's approval request, and only with a usable id", () => {
    const request = {
      "@type": "McpApprovalRequest",
      accountId: "a3",
      approvalId: "q17",
      kind: "send",
      summary: "Claude wants to send a mail to sam@example.net: Re: Invoice 1234",
    };
    expect(parsePayload(request)).toEqual({
      kind: "approval",
      accountId: "a3",
      approvalId: "q17",
      summary: "Claude wants to send a mail to sam@example.net: Re: Invoice 1234",
    });
    expect(parsePayload({ ...request, approvalId: "../q17" })).toEqual({ kind: "unknown" });
    expect(parsePayload({ ...request, approvalId: 17 })).toEqual({ kind: "unknown" });
    expect(PUSH_TYPES).toContain("McpApprovalRequest");
  });

  it("reads the evening review, shows what was done when it came, and opens the review", () => {
    const push = { "@type": "SpaceReview", accountId: "a1", date: "2026-12-21", doneCount: 2, left: 1 };
    const payload = parsePayload({ ...push, done: ["Tax", "Dishes", 3] });
    expect(payload).toEqual({ kind: "review", date: "2026-12-21", done: ["Tax", "Dishes"] });
    expect(parsePayload({ ...push, date: "../x" })).toEqual({ kind: "unknown" });
    expect(PUSH_TYPES).toContain("SpaceReview");
    const spec = reviewNotification(payload as Extract<typeof payload, { kind: "review" }>, {
      showContent: true,
      texts: DEFAULT_TEXTS,
    });
    expect(spec).toEqual({
      title: "What did you get done today?",
      options: { tag: "uwumail-review-2026-12-21", body: "Tax, Dishes", data: { reviewDate: "2026-12-21" } },
    });
    // Unencrypted: no titles, no body.
    const bare = parsePayload(push) as Extract<typeof payload, { kind: "review" }>;
    expect(reviewNotification(bare, { showContent: true, texts: DEFAULT_TEXTS }).options).not.toHaveProperty("body");
    // Content hidden: the lock screen shows no task titles.
    const quiet = reviewNotification(payload as Extract<typeof payload, { kind: "review" }>, {
      showContent: false,
      texts: DEFAULT_TEXTS,
    });
    expect(quiet.title).toBe("What did you get done today?");
    expect(quiet.options).not.toHaveProperty("body");
    expect(reviewTarget(spec.options.data)).toBe("2026-12-21");
    expect(reviewTarget({ reviewDate: "x" })).toBeNull();
    expect(reviewUrl("/mail/", "2026-12-21")).toBe("/mail/?review=2026-12-21");
  });

  it("reads the year review's offer, and only with a year it can use", () => {
    const push = { "@type": "SpaceYearReview", accountId: "a1", year: 2026 };
    expect(parsePayload(push)).toEqual({ kind: "yearReview", year: 2026 });
    expect(parsePayload({ ...push, year: "2026" })).toEqual({ kind: "unknown" });
    expect(parsePayload({ ...push, year: 26.5 })).toEqual({ kind: "unknown" });
    expect(PUSH_TYPES).toContain("SpaceYearReview");
    expect(yearReviewTarget({ reviewYear: 2026 })).toBe(2026);
    expect(yearReviewTarget({ reviewYear: "../x" })).toBeNull();
    expect(yearReviewUrl("/mail/", 2026)).toBe("/mail/?yearReview=2026");
  });

  it("reads a task's reminder and shows it with its title, or the generic one without", () => {
    const push = { "@type": "SpaceReminder", accountId: "a1", spaceTaskId: "st4", uid: "u@uwumail", alertId: "due" };
    const payload = parsePayload({ ...push, title: "Call\u202e the dentist" });
    expect(payload).toEqual({ kind: "reminder", spaceTaskId: "st4", alertId: "due", title: "Call\u202e the dentist" });
    expect(parsePayload({ ...push, spaceTaskId: "../st4" })).toEqual({ kind: "unknown" });
    expect(PUSH_TYPES).toContain("SpaceReminder");
    const spec = reminderNotification(payload as Extract<typeof payload, { kind: "reminder" }>, {
      showContent: true,
      texts: DEFAULT_TEXTS,
    });
    expect(spec).toEqual({
      title: "Call the dentist",
      options: {
        tag: "uwumail-reminder-st4-due",
        body: "Reminder",
        requireInteraction: true,
        data: { spaceTaskId: "st4" },
      },
    });
    const hidden = parsePayload(push) as Extract<typeof payload, { kind: "reminder" }>;
    expect(reminderNotification(hidden, { showContent: true, texts: DEFAULT_TEXTS }).title).toBe("Reminder");
    // Content hidden: the generic title, no task title anywhere.
    const quiet = reminderNotification(payload as Extract<typeof payload, { kind: "reminder" }>, {
      showContent: false,
      texts: DEFAULT_TEXTS,
    });
    expect(quiet.title).toBe("Reminder");
    expect(quiet.options).not.toHaveProperty("body");
    expect(reminderTarget({ spaceTaskId: "st4" })).toBe("st4");
    expect(reminderTarget({ spaceTaskId: "a/b" })).toBeNull();
    expect(reminderUrl("/mail/", "st4")).toBe("/mail/?task=st4");
  });

  it("shows an approval as a notification that waits, with the server's sentence cleaned", () => {
    const payload = {
      kind: "approval" as const,
      accountId: null,
      approvalId: "q17",
      summary: "Claude\u202e wants\n to send " + "x".repeat(400),
    };
    const spec = approvalNotification(payload, {
      showContent: true,
      texts: { ...DEFAULT_TEXTS, approval: "Approval needed" },
    });
    expect(spec.title).toBe("Approval needed");
    expect(spec.options).toMatchObject({
      tag: "uwumail-approval-q17",
      requireInteraction: true,
      data: { approvalId: "q17" },
    });
    expect(spec.options.body!.startsWith("Claude wants to send x")).toBe(true);
    expect([...spec.options.body!]).toHaveLength(300);
    // Texts left by an older webmail have no title for it.
    const old = { ...DEFAULT_TEXTS, approval: undefined };
    expect(approvalNotification(payload, { showContent: true, texts: old }).title).toBe(DEFAULT_TEXTS.approval);
    // Content hidden: only that an approval waits, not what for.
    expect(approvalNotification(payload, { showContent: false, texts: DEFAULT_TEXTS }).options).not.toHaveProperty(
      "body",
    );
  });

  it("leads a click to the approval", () => {
    expect(approvalTarget({ approvalId: "q17" })).toBe("q17");
    expect(approvalTarget({ approvalId: "q 17" })).toBeNull();
    expect(approvalTarget({ emailId: "e1", threadId: "t1" })).toBeNull();
    expect(approvalTarget(null)).toBeNull();
    expect(approvalUrl("/mail/", "q17")).toBe("/mail/?approval=q17");
  });

  it("leads a click to the message, in a shared folder too", () => {
    expect(openUrl("/mail/", { emailId: "e12", threadId: "t3" })).toBe("/mail/?open=e12&thread=t3");
    expect(openUrl("/mail/", { emailId: "e12", threadId: "t3", accountId: "a3", mailboxId: "s2" })).toBe(
      "/mail/?open=e12&thread=t3&account=a3&mailbox=s2",
    );
    expect(messageTarget({ emailId: "e1", threadId: "t1", accountId: null })).toEqual({
      emailId: "e1",
      threadId: "t1",
    });
    expect(messageTarget({ emailId: "e1" })).toBeNull();
  });

  it("names the sender, or falls back to the address and a plain title", () => {
    const [named, unnamed] = notificationsFor(
      [
        {
          id: "e1",
          threadId: "t1",
          subject: " Hi ",
          from: [{ name: "Nyu", email: "nyu@example.org" }],
          receivedAt: "",
        },
        { id: "e2", threadId: "t2", subject: null, from: null, receivedAt: "" },
      ],
      { showContent: true, texts: DEFAULT_TEXTS },
    );
    expect([named!.title, named!.options.body]).toEqual(["Nyu", "Hi"]);
    expect([unnamed!.title, unnamed!.options.body]).toEqual([DEFAULT_TEXTS.newMail, DEFAULT_TEXTS.noSubject]);
  });
});

describe("sender names in notifications", () => {
  it("drop direction marks and line breaks and stay short", () => {
    expect(notificationName("\u202eAnna\u202c\nMeier")).toBe("Anna Meier");
    expect(notificationName("Family 👨\u200d👩\u200d👧")).toBe("Family 👨\u200d👩\u200d👧");
    const long = notificationName("x".repeat(500));
    expect([...long]).toHaveLength(80);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("quiet hours", () => {
  // Local time, as the settings mean it: 18 October 2026 was a Sunday (day 0).
  const at = (day: number, hours: number, minutes = 0) => new Date(2026, 9, 18 + day, hours, minutes);
  const WEEKDAYS = [1, 2, 3, 4, 5];

  it("covers the hours between on the listed days", () => {
    const quiet = { from: "09:00", to: "17:30", days: WEEKDAYS };
    expect(inQuietHours(quiet, at(1, 9, 0))).toBe(true);
    expect(inQuietHours(quiet, at(1, 17, 29))).toBe(true);
    expect(inQuietHours(quiet, at(1, 17, 30))).toBe(false);
    expect(inQuietHours(quiet, at(1, 8, 59))).toBe(false);
    expect(inQuietHours(quiet, at(0, 12))).toBe(false);
    expect(inQuietHours(quiet, at(6, 12))).toBe(false);
  });

  it("spans midnight into the day after a listed one", () => {
    const quiet = { from: "22:00", to: "07:00", days: [5] };
    expect(inQuietHours(quiet, at(5, 22, 0))).toBe(true);
    expect(inQuietHours(quiet, at(5, 23, 59))).toBe(true);
    // Saturday morning still belongs to Friday night.
    expect(inQuietHours(quiet, at(6, 0, 0))).toBe(true);
    expect(inQuietHours(quiet, at(6, 6, 59))).toBe(true);
    expect(inQuietHours(quiet, at(6, 7, 0))).toBe(false);
    expect(inQuietHours(quiet, at(6, 22, 30))).toBe(false);
    // Friday morning would belong to Thursday night, which isn't listed.
    expect(inQuietHours(quiet, at(5, 3, 0))).toBe(false);
    expect(inQuietHours(quiet, at(5, 21, 59))).toBe(false);
  });

  it("wraps from Saturday night into Sunday", () => {
    const quiet = { from: "23:00", to: "01:00", days: [6] };
    expect(inQuietHours(quiet, at(7, 0, 30))).toBe(true);
    expect(inQuietHours(quiet, at(1, 0, 30))).toBe(false);
  });

  it("takes the whole listed day when from and to are the same", () => {
    const quiet = { from: "08:00", to: "08:00", days: [0] };
    expect(inQuietHours(quiet, at(0, 0, 0))).toBe(true);
    expect(inQuietHours(quiet, at(0, 7, 59))).toBe(true);
    expect(inQuietHours(quiet, at(0, 23, 59))).toBe(true);
    expect(inQuietHours(quiet, at(1, 0, 0))).toBe(false);
    expect(inQuietHours(quiet, at(6, 23, 59))).toBe(false);
  });

  it("never holds when off, without days, or for broken times", () => {
    expect(inQuietHours(null, at(1, 12))).toBe(false);
    expect(inQuietHours({ from: "00:00", to: "00:00", days: [] }, at(1, 12))).toBe(false);
    expect(inQuietHours({ from: "25:00", to: "07:00", days: [1] }, at(1, 23))).toBe(false);
    expect(inQuietHours({ from: "7:00", to: "09:00", days: [1] }, at(1, 8))).toBe(false);
  });

  it("reads a stored filter back, and nothing that isn't one", () => {
    expect(
      readFilter({ mutedAccounts: ["a3", 5], quietHours: { from: "22:00", to: "07:00", days: [1, "x"] } }),
    ).toEqual({ mutedAccounts: ["a3"], quietHours: { from: "22:00", to: "07:00", days: [1] } });
    expect(readFilter({ mutedAccounts: "a3", quietHours: { from: 1 } })).toEqual({
      mutedAccounts: [],
      quietHours: null,
    });
    for (const junk of [null, undefined, "filter", 5]) expect(readFilter(junk)).toBeNull();
  });
});
