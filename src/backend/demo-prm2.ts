// PRM 2 of the demo: channels, chat handles, messages, signals, suggestions and photo libraries,
// with the rules the server keeps (one signal per card, day, channel and direction; groups never
// stored). Made up; no service names, like the real thing.

import { BackendError } from "./backend";
import type { DemoContacts } from "./demo-contacts";
import { demoDay, type DemoEntries } from "./demo-prm";
import type {
  ContactEntryInput,
  PrmChannel,
  PrmChannelInput,
  PrmHandle,
  PrmMessage,
  PrmMessageFilter,
  PrmPhotoSource,
  PrmPhotoSourceInput,
  PrmProposal,
  PrmSignal,
  PrmSuggestion,
  PrmSuggestionDecision,
} from "./types";

type Lang = "de" | "en";

const at = (days: number, time: string) => `${demoDay(days)}T${time}:00Z`;

function channel(id: string, input: Partial<PrmChannel> & { name: string; icon: string }): PrmChannel {
  return {
    id,
    kind: "custom",
    color: null,
    linkTemplate: null,
    bridge: { hasToken: false, name: null, seenAt: null, state: null, detail: null },
    storeText: true,
    createdAt: at(-400, "10:00"),
    ...input,
  };
}

/** Token like the server's: shown once, then only "has a token". */
const newToken = () => `uwub_${crypto.randomUUID().replaceAll("-", "")}`;

export class DemoPrm2 {
  private channels: PrmChannel[];
  private handles: PrmHandle[];
  private messages: PrmMessage[];
  private checkIns: PrmSignal[] = [];
  private suggestions: (PrmSuggestion & { state: string })[];
  private photos: PrmPhotoSource[] = [];
  private next = 100;

  constructor(
    private lang: Lang,
    private contacts: DemoContacts,
    private entries: DemoEntries,
    private changed: () => void,
  ) {
    const de = lang === "de";
    this.channels = [
      channel("pc-call", { kind: "call", name: "", icon: "phone" }),
      channel("pc-manual", { kind: "manual", name: "", icon: "heart" }),
      channel("pc1", {
        name: "Messenger",
        icon: "message",
        color: "#16a34a",
        linkTemplate: "https://messenger.example/chat/{handle}",
        bridge: { hasToken: true, name: "messenger-link/1.2", seenAt: at(0, "08:58"), state: "ok", detail: null },
      }),
      channel("pc2", {
        name: de ? "Spiele-Chat" : "Game chat",
        icon: "headphones",
        color: "#7c3aed",
      }),
      channel("pc3", {
        name: de ? "Foto-DMs" : "Photo DMs",
        icon: "camera",
        color: "#ea580c",
        linkTemplate: "https://photos.example/direct/{handle}",
        bridge: {
          hasToken: true,
          name: "dm-link/0.4",
          seenAt: at(-1, "19:00"),
          state: "needsLogin",
          detail: de ? "Anmeldung abgelaufen" : "Sign-in expired",
        },
      }),
    ];
    const handle = (id: string, channelId: string, value: string, extra: Partial<PrmHandle>): PrmHandle => ({
      id,
      channelId,
      value,
      displayName: null,
      phone: null,
      contactId: null,
      firstSeen: at(-300, "12:00"),
      lastSeen: at(-1, "12:00"),
      ignored: false,
      suggestedContactIds: [],
      ...extra,
    });
    this.handles = [
      handle("ph1", "pc1", "+491705550101", { displayName: "Leni", contactId: "contact-leni" }),
      handle("ph2", "pc2", "noah#4821", { displayName: "Noah", contactId: "contact-noah" }),
      handle("ph3", "pc1", "+491715550102", { displayName: "Noah W.", contactId: "contact-noah" }),
      handle("ph4", "pc1", "+491515550199", { displayName: "Ole B.", lastSeen: at(-1, "18:40") }),
      handle("ph5", "pc3", "@finn.creates", {
        displayName: "Finn",
        lastSeen: at(-3, "21:12"),
        suggestedContactIds: ["contact-finn"],
      }),
      handle("ph6", "pc2", "pixel_lukas", {
        displayName: "Lukas",
        lastSeen: at(-20, "22:30"),
        suggestedContactIds: ["contact-lukas"],
      }),
    ];
    let id = 0;
    const message = (
      handleId: string,
      conversationId: string,
      direction: "in" | "out",
      sentAt: string,
      body: string | null,
      extra: Partial<PrmMessage> = {},
    ): PrmMessage => {
      const owner = this.handles.find((h) => h.id === handleId)!;
      return {
        id: `pm${++id}`,
        channelId: owner.channelId,
        conversationId,
        handleId,
        contactId: owner.contactId,
        kind: "message",
        direction,
        sentAt,
        text: body,
        attachments: [],
        durationSeconds: null,
        editedAt: null,
        deleted: false,
        ...extra,
      };
    };
    const t = (german: string, english: string) => (de ? german : english);
    this.messages = [
      message("ph1", "pv1", "in", at(-62, "17:02"), t("Laufen am Samstag?", "Running on Saturday?")),
      message("ph1", "pv1", "out", at(-62, "17:10"), t("Klar, 9 Uhr am Park", "Sure, 9 at the park")),
      message(
        "ph1",
        "pv1",
        "in",
        at(-3, "22:04"),
        t("die fotos vom konzert sind sooo gut", "the concert photos are sooo good"),
      ),
      message(
        "ph1",
        "pv1",
        "in",
        at(-3, "22:05"),
        t("Schick mir die mal, die mit dem Konfetti!", "Send them over, the ones with the confetti!"),
        {
          attachments: [{ kind: "image", name: "IMG_0042.jpg", size: 812345 }],
        },
      ),
      message("ph1", "pv1", "out", at(-3, "22:10"), t("klar, schick ich dir morgen", "sure, I'll send them tomorrow")),
      message("ph2", "pv2", "in", at(-50, "20:30"), t("morgen wieder ne Runde?", "another round tomorrow?")),
      message("ph2", "pv2", "out", at(-50, "20:41"), t("bin dabei, ab 8", "I'm in, from 8")),
      message("ph2", "pv2", "out", at(-49, "20:05"), null, { kind: "call", durationSeconds: 2710 }),
      message("ph4", "pv4", "in", at(-1, "18:40"), t("bin um 8 da, glühwein?", "there at 8, mulled wine?")),
      message("ph5", "pv5", "in", at(-3, "21:12"), t("haha das bin ja ich", "haha that's me")),
      message("ph6", "pv6", "in", at(-20, "22:30"), t("gg, morgen revanche", "gg, rematch tomorrow")),
    ];
    for (const m of this.messages)
      if (m.contactId) this.contacts.touched(m.contactId, m.sentAt.slice(0, 10), "channel", m.channelId);
    this.suggestions = this.seedSuggestions(de);
  }

  private seedSuggestions(de: boolean): (PrmSuggestion & { state: string })[] {
    const concert = this.entries.open().find((e) => e.kind === "debt" && e.contactIds.includes("contact-leni"));
    const base = { source: "rule" as const, createdAt: at(-1, "08:00"), state: "open" };
    return [
      {
        ...base,
        id: "ps1",
        kind: "payment",
        contactId: "contact-leni",
        payload: {
          direction: "in",
          amount: { amount: "20.00", currency: "EUR" },
          counterparty: { name: "Leni Wanders", email: null },
          note: de ? "Konzert, Teil 1" : "Concert, part 1",
          debtIds: concert ? [concert.id] : [],
        },
      },
      { ...base, id: "ps2", kind: "rhythm", contactId: "contact-mia", payload: { days: 28 } },
      {
        ...base,
        id: "ps3",
        kind: "task",
        source: "ai",
        contactId: "contact-leni",
        payload: {
          entry: {
            kind: "task",
            contactIds: ["contact-leni"],
            title: de ? "Konzertfotos schicken" : "Send the concert photos",
            text: null,
            date: demoDay(1),
            done: false,
          },
          reason: de ? "„schick ich dir morgen“ im Messenger" : "“I'll send them tomorrow” in Messenger",
        },
      },
    ];
  }

  private find(id: string): PrmChannel {
    const found = this.channels.find((c) => c.id === id);
    if (!found) throw new BackendError("not_found", "This channel is gone.");
    return found;
  }

  list(): PrmChannel[] {
    return structuredClone(this.channels);
  }

  create(input: PrmChannelInput): { channel: PrmChannel; token: string } {
    if (!input.name.trim()) throw new BackendError("invalid_input", "A channel needs a name.");
    if (input.linkTemplate && !/^https?:\/\//i.test(input.linkTemplate)) {
      throw new BackendError("invalid_input", "The link has to start with https:// or http://.");
    }
    if (this.channels.filter((c) => c.kind === "custom").length >= 20) {
      throw new BackendError("invalid_input", "At most 20 channels.");
    }
    const created = channel(`pc${++this.next}`, {
      ...input,
      name: input.name.trim(),
      createdAt: new Date().toISOString(),
    });
    created.bridge.hasToken = true;
    this.channels.push(created);
    this.changed();
    return { channel: structuredClone(created), token: newToken() };
  }

  update(id: string, patch: Partial<PrmChannelInput>) {
    const found = this.find(id);
    Object.assign(found, patch);
    this.changed();
  }

  rotate(id: string): string {
    this.find(id).bridge.hasToken = true;
    return newToken();
  }

  remove(id: string) {
    const found = this.find(id);
    if (found.kind !== "custom") throw new BackendError("invalid_input", "Built-in channels stay.");
    this.channels = this.channels.filter((c) => c.id !== id);
    this.handles = this.handles.filter((h) => h.channelId !== id);
    this.messages = this.messages.filter((m) => m.channelId !== id);
    this.checkIns = this.checkIns.filter((s) => s.channelId !== id);
    this.changed();
  }

  handlesWhere(filter: { unassigned?: boolean; contactId?: string; channelId?: string }): PrmHandle[] {
    return structuredClone(
      this.handles
        .filter((h) => filter.unassigned === undefined || (h.contactId === null && !h.ignored) === filter.unassigned)
        .filter((h) => !filter.contactId || h.contactId === filter.contactId)
        .filter((h) => !filter.channelId || h.channelId === filter.channelId),
    );
  }

  updateHandle(id: string, patch: { contactId?: string | null; ignored?: boolean }) {
    const found = this.handles.find((h) => h.id === id);
    if (!found) throw new BackendError("not_found", "This handle is gone.");
    if (patch.contactId && !this.contacts.exists(patch.contactId)) {
      throw new BackendError("invalid_input", "That contact is gone.");
    }
    Object.assign(found, patch);
    // Assigning backfills: the messages (and so the signals) follow the handle.
    for (const m of this.messages) {
      if (m.handleId !== id) continue;
      m.contactId = found.contactId;
      if (m.contactId) this.contacts.touched(m.contactId, m.sentAt.slice(0, 10), "channel", m.channelId);
    }
    this.changed();
  }

  messagesWhere(filter: PrmMessageFilter, limit = 200): PrmMessage[] {
    const words = filter.text?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    const found = this.messages
      .filter((m) => !filter.contactId || m.contactId === filter.contactId)
      .filter((m) => !filter.channelId || m.channelId === filter.channelId)
      .filter((m) => !filter.conversationId || m.conversationId === filter.conversationId)
      .filter((m) => !filter.before || m.sentAt < filter.before)
      .filter((m) => !filter.after || m.sentAt >= filter.after)
      .filter((m) => words.every((word) => m.text?.toLowerCase().includes(word)))
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .slice(0, limit);
    return structuredClone(found.reverse());
  }

  signals(contactId: string, after?: string): PrmSignal[] {
    const rows = new Map<string, PrmSignal>();
    for (const m of this.messages) {
      if (m.contactId !== contactId) continue;
      const day = m.sentAt.slice(0, 10);
      const key = `${day} ${m.channelId} ${m.direction}`;
      const row = rows.get(key) ?? { contactId, day, channelId: m.channelId, direction: m.direction, count: 0 };
      row.count += 1;
      rows.set(key, row);
    }
    for (const s of this.checkIns) if (s.contactId === contactId) rows.set(`${s.day} ${s.channelId} out`, s);
    return [...rows.values()].filter((s) => !after || s.day >= after).sort((a, b) => b.day.localeCompare(a.day));
  }

  checkIn(contactIds: string[], channelId = "pc-manual") {
    const day = demoDay();
    for (const contactId of contactIds) {
      if (!this.contacts.exists(contactId)) throw new BackendError("invalid_input", "That contact is gone.");
      this.checkIns = this.checkIns.filter(
        (s) => !(s.contactId === contactId && s.day === day && s.channelId === channelId),
      );
      this.checkIns.push({ contactId, day, channelId, direction: "out", count: 1 });
      this.contacts.touched(contactId, day, "channel", channelId);
    }
    this.changed();
  }

  openSuggestions(): PrmSuggestion[] {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    return this.suggestions.filter((s) => s.state === "open").map(({ state, ...s }) => structuredClone(s));
  }

  /** The open suggestion `id`; the caller applies it before `decide`. */
  suggestion(id: string): PrmSuggestion {
    const found = this.suggestions.find((s) => s.id === id && s.state === "open");
    if (!found) throw new BackendError("not_found", "This suggestion is gone.");
    return structuredClone(found);
  }

  decide(id: string, state: PrmSuggestionDecision) {
    const found = this.suggestions.find((s) => s.id === id);
    if (!found) throw new BackendError("not_found", "This suggestion is gone.");
    found.state = state;
  }

  /**
   * shortcut: the demo's "AI" only finds a contact by first name and makes one note (or a task for
   * "versprochen/promised"); the server asks the chosen provider.
   */
  capture(input: string, contactIds: string[]): PrmProposal[] {
    const de = this.lang === "de";
    const lower = input.toLowerCase();
    const named = this.contacts
      .contacts()
      .filter((c) => c.given && lower.includes(c.given.toLowerCase()))
      .map((c) => c.id);
    const who = [...new Set([...contactIds, ...named])];
    if (who.length === 0 || !input.trim()) return [];
    const promise = /versproch|promis|schick|send/.test(lower);
    const entry: ContactEntryInput = promise
      ? { kind: "task", contactIds: who, title: input.trim().slice(0, 120), text: null, date: demoDay(2), done: false }
      : { kind: "note", contactIds: who, title: null, text: input.trim(), date: demoDay(), pinned: false };
    const activity: ContactEntryInput = {
      kind: "activity",
      contactIds: who,
      title: de ? "Getroffen" : "Met",
      text: input.trim(),
      date: demoDay(),
      time: null,
      durationMinutes: null,
    };
    return [
      { entry: activity, reason: de ? "Ihr habt euch heute gesehen" : "You met today" },
      {
        entry,
        reason: promise
          ? de
            ? "Klingt nach einem Versprechen"
            : "Sounds like a promise"
          : de
            ? "Zum Merken"
            : "Worth keeping",
      },
    ];
  }

  cheatSheet(contactId: string): string | null {
    if (contactId !== "contact-leni") return null;
    return this.lang === "de"
      ? "Zuletzt: Konzert. Offen: Konzertfotos schicken. Frag nach: Kletterkurs."
      : "Last time: the concert. Open: send the concert photos. Ask about: the climbing course.";
  }

  photoSources(): PrmPhotoSource[] {
    return structuredClone(this.photos);
  }

  addPhotoSource(input: PrmPhotoSourceInput) {
    if (!/^https?:\/\//i.test(input.baseUrl))
      throw new BackendError("invalid_input", "The address has to start with https://.");
    if (this.photos.length >= 3) throw new BackendError("invalid_input", "At most 3 photo libraries.");
    this.photos.push({
      id: `pp${++this.next}`,
      kind: input.kind,
      name: input.name,
      baseUrl: input.baseUrl,
      username: input.username,
      status: "new",
      detail: null,
      syncedAt: null,
    });
  }

  removePhotoSource(id: string) {
    this.photos = this.photos.filter((p) => p.id !== id);
  }

  testPhotoSource(id: string) {
    const found = this.photos.find((p) => p.id === id);
    return { ok: found !== undefined, detail: found ? null : "not found" };
  }
}
