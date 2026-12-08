/**
 * Approvals of AI assistants in the demo: an assistant called "Claude" waits for a yes to send a
 * reply, to delete two newsletters and to set a vacation reply. Deciding works as on the server,
 * without anything really happening.
 */

import { BackendError } from "./backend";
import type { McpApproval, McpDecision } from "./types";

const HOUR = 3600_000;

function iso(time: number): string {
  return new Date(time).toISOString().replace(/\.\d+Z$/, "Z");
}

export function demoApprovals(lang: "de" | "en", now = Date.now()): McpApproval[] {
  const de = lang === "de";
  const base = {
    connectionId: "p1",
    connectionName: "Claude",
    status: "pending" as const,
    decidedAt: null,
    outcome: null,
  };
  return [
    {
      ...base,
      id: "q3",
      kind: "send",
      summary: de
        ? "Claude möchte eine Mail an sam@example.net senden: Re: Rechnung 1234"
        : "Claude wants to send a mail to sam@example.net: Re: Invoice 1234",
      createdAt: iso(now - 10 * 60_000),
      expiresAt: iso(now - 10 * 60_000 + 24 * HOUR),
      details: {
        kind: "send",
        emailId: "demo-ai-draft",
        from: { name: "Nyu", email: "nyu@uwumail.example" },
        sendAs: "self",
        to: [{ name: "Sam Example", email: "sam@example.net", known: true }],
        cc: [{ name: null, email: "billing@unknown.example", known: false }],
        bcc: [],
        subject: de ? "Re: Rechnung 1234" : "Re: Invoice 1234",
        text: de
          ? "Hallo Sam,\n\ndanke für die Rechnung. Ich überweise den Betrag bis Freitag.\n\n<b>Viele Grüße</b>\nNyu"
          : "Hi Sam,\n\nthanks for the invoice. I'll transfer the amount by Friday.\n\n<b>Best</b>\nNyu",
        attachments: [{ name: de ? "Überweisung.pdf" : "transfer.pdf", type: "application/pdf", size: 48_213 }],
      },
    },
    {
      ...base,
      id: "q2",
      kind: "delete",
      summary: de ? "Claude möchte 2 Mails löschen" : "Claude wants to delete 2 mails",
      createdAt: iso(now - 40 * 60_000),
      expiresAt: iso(now - 40 * 60_000 + 24 * HOUR),
      details: {
        kind: "delete",
        emails: [
          {
            id: "m1",
            from: "Café Pfote",
            subject: de ? "Unsere Herbstkarte ist da" : "Our autumn menu is here",
            receivedAt: iso(now - 26 * HOUR),
          },
          {
            id: "m2",
            from: "news@shop.example",
            subject: de ? "Nur heute: 20 % auf alles" : "Today only: 20% off everything",
            receivedAt: iso(now - 50 * HOUR),
          },
        ],
        count: null,
      },
    },
    {
      ...base,
      id: "q1",
      kind: "vacation",
      status: "declined",
      decidedAt: iso(now - 20 * HOUR),
      summary: de ? "Claude möchte die Abwesenheitsnotiz einschalten" : "Claude wants to switch the vacation reply on",
      createdAt: iso(now - 22 * HOUR),
      expiresAt: iso(now + 2 * HOUR),
      details: {
        kind: "vacation",
        isEnabled: true,
        fromDate: iso(now + 24 * HOUR),
        toDate: iso(now + 8 * 24 * HOUR),
        subject: de ? "Bin im Urlaub" : "On vacation",
        textBody: de ? "Ich bin bis nächsten Montag weg." : "I'm away until next Monday.",
      },
    },
  ];
}

/** The demo's approvals, decided like the server decides them. */
export class DemoApprovals {
  private list: McpApproval[];

  constructor(
    lang: "de" | "en",
    private readonly changed: () => void,
  ) {
    this.list = demoApprovals(lang);
  }

  all(ids?: string[]): McpApproval[] {
    return structuredClone(ids ? this.list.filter((approval) => ids.includes(approval.id)) : this.list);
  }

  pending(): McpApproval[] {
    return this.all().filter((approval) => approval.status === "pending");
  }

  decide(id: string, decision: "approved" | "declined"): McpDecision {
    const approval = this.list.find((entry) => entry.id === id);
    if (!approval) throw new BackendError("not_found", "No such approval.");
    if (approval.status !== "pending") throw new BackendError("invalid_input", "not pending");
    approval.status = decision;
    approval.decidedAt = new Date().toISOString();
    this.changed();
    return { status: decision };
  }
}
