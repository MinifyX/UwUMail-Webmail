// Made-up notes, journal entries and tasks for the demo. They start over with every reload.

import { addDays, todayKey } from "@/lib/calendarDates";
import { bucketOf } from "@/lib/space";
import { BackendError } from "./backend";
import type {
  JournalEntry,
  JournalInput,
  SpaceBucket,
  SpaceLink,
  SpaceLinkedItem,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceResult,
  SpaceTask,
  SpaceTaskInput,
} from "./types";

type Lang = "de" | "en";

/** A task as the demo keeps it: the bucket it was given, besides the one it reads as. */
type StoredTask = Omit<SpaceTask, "bucket"> & { kept: SpaceBucket | null };

const now = () => new Date().toISOString();

/** The demo's prompts of the day, like the server's built-in list (a few of its 30). */
const PROMPTS = {
  de: [
    "Wofür bist du heute dankbar?",
    "Was hat dich heute zum Lächeln gebracht?",
    "Was hast du heute gelernt?",
    "Wem möchtest du bald mal wieder schreiben?",
    "Was würdest du morgen gern anders machen?",
  ],
  en: [
    "What are you grateful for today?",
    "What made you smile today?",
    "What did you learn today?",
    "Who would you like to write to again soon?",
    "What would you like to do differently tomorrow?",
  ],
};

export class DemoSpace {
  private notes: SpaceNote[];
  private entries: JournalEntry[];
  private tasks: StoredTask[];
  private next = 100;
  /** Photos by blob id, as object URLs. */
  private photos = new Map<string, string>();

  constructor(
    lang: Lang,
    private readonly changed: () => void = () => {},
    /** How long the stand-in AI takes. */
    private readonly sortDelay = 1200,
  ) {
    const de = lang === "de";
    const today = todayKey();
    const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const note = (id: string, patch: Partial<SpaceNote>): SpaceNote => ({
      id,
      state: "note",
      text: "",
      tags: [],
      pinned: false,
      links: [],
      sourceNoteId: null,
      results: [],
      sortError: null,
      createdAt: at(1),
      updatedAt: at(1),
      ...patch,
    });
    this.notes = [
      note("sn1", {
        state: "inbox",
        text: de ? "Tom wegen Samstag zurückrufen" : "Call Tom back about Saturday",
        createdAt: at(0),
      }),
      note("sn2", {
        state: "inbox",
        text: de ? "Idee: Kräuter auf dem Balkon" : "Idea: herbs on the balcony",
        createdAt: at(0.2),
      }),
      note("sn3", {
        text: de
          ? "WLAN Gäste: Netz „Gast“, Passwort hängt am Kühlschrank"
          : "Guest Wi-Fi: network “Guest”, password on the fridge",
        tags: [de ? "zuhause" : "home"],
        pinned: true,
        createdAt: at(10),
      }),
      note("sn4", {
        text: de
          ? "Bücher: Der Hobbit, Momo, Die unendliche Geschichte"
          : "Books: The Hobbit, Momo, The Neverending Story",
        tags: [de ? "lesen" : "reading"],
        createdAt: at(4),
      }),
      note("sn6", {
        state: "processed",
        text: de
          ? "Mama wegen Weihnachten anrufen, Kino mit Lea am Freitag"
          : "Call mum about Christmas, cinema with Lea on Friday",
        createdAt: at(1.5),
        results: [
          {
            type: "SpaceTask",
            id: "st9",
            title: de ? "Mama wegen Weihnachten anrufen" : "Call mum about Christmas",
            suggestedLinks: [{ type: "contact", id: "contact-mia" }],
          },
          {
            type: "EventSuggestion",
            title: de ? "Kino mit Lea" : "Cinema with Lea",
            notes: "",
            start: `${addDays(today, 2)}T20:00:00`,
            end: null,
            people: ["Lea"],
            suggestedLinks: [],
          },
        ],
      }),
      note("sn5", {
        text: de ? "Geschenkideen Mama: Teeset, Kalender mit Fotos" : "Gift ideas for mum: tea set, photo calendar",
        tags: [de ? "geschenke" : "gifts", de ? "zuhause" : "home"],
        createdAt: at(2),
      }),
    ];
    const entry = (
      id: string,
      days: number,
      text: string,
      isPrivate = false,
      mood: number | null = null,
    ): JournalEntry => ({
      id,
      date: addDays(today, -days),
      text,
      private: isPrivate,
      mood,
      prompt: null,
      photos: [],
      links: [],
      createdAt: at(days),
      updatedAt: at(days),
    });
    this.entries = [
      entry(
        "sj1",
        1,
        de ? "Langer Spaziergang am Fluss, danach Pizza mit Lea." : "Long walk by the river, then pizza with Lea.",
        false,
        5,
      ),
      entry(
        "sj2",
        2,
        de ? "Viel geschafft, aber müde. Früh ins Bett." : "Got a lot done, but tired. Early night.",
        true,
        3,
      ),
      entry("sj3", 5, de ? "Erster Schnee! Die Katze fand ihn unmöglich." : "First snow! The cat did not approve."),
    ];
    const task = (id: string, title: string, patch: Partial<StoredTask> = {}): StoredTask => ({
      id,
      title,
      notes: "",
      due: null,
      kept: null,
      done: false,
      order: null,
      parentId: null,
      alert: null,
      completedAt: null,
      links: [],
      updatedAt: at(1),
      ...patch,
    });
    this.tasks = [
      task("st1", de ? "Rechnung Strom bezahlen" : "Pay the power bill", { due: today, order: 1 }),
      task("st2", de ? "Paket zur Post bringen" : "Take the parcel to the post office", { kept: "today", order: 2 }),
      task("st3", de ? "Umzug vorbereiten" : "Get ready for the move", { kept: "soon", order: 3 }),
      task("st4", de ? "Kartons besorgen" : "Get boxes", { kept: "soon", parentId: "st3", order: 4 }),
      task("st5", de ? "Nachsendeauftrag stellen" : "Set up mail forwarding", {
        kept: "soon",
        parentId: "st3",
        order: 5,
      }),
      task("st6", de ? "Zahnarzt" : "Dentist", { due: `${addDays(today, 3)}T10:30:00`, order: 6 }),
      task("st7", de ? "Japanisch lernen" : "Learn Japanese", { kept: "someday", order: 7 }),
      task("st8", de ? "Fahrrad aufpumpen" : "Pump up the bike tyres", { order: 8 }),
      task("st9", de ? "Mama wegen Weihnachten anrufen" : "Call mum about Christmas", {
        kept: "soon",
        order: 9,
        alert: `${addDays(today, 1)}T18:00:00`,
      }),
      task("st10", de ? "Steuererklärung abschicken" : "Send off the tax return", {
        done: true,
        completedAt: at(0.05),
        order: 10,
      }),
      task("st11", de ? "Geschirr spülen" : "Do the dishes", { done: true, completedAt: at(0.1), order: 11 }),
    ];
    // Something linked already, so a contact's and a mail's "In Space" have something to show.
    this.tasks.find((t) => t.id === "st1")!.links = [{ type: "email", id: "msg-1" }];
    this.notes.find((n) => n.id === "sn5")!.links = [{ type: "contact", id: "contact-leni" }];
  }

  private id(prefix: string) {
    this.next += 1;
    return `${prefix}${this.next}`;
  }

  capture(text: string): string {
    if (!text.trim()) throw new BackendError("invalid_input", "invalidArguments");
    const id = this.id("sn");
    this.notes.unshift({
      id,
      state: "inbox",
      text,
      tags: [],
      pinned: false,
      links: [],
      sourceNoteId: null,
      results: [],
      sortError: null,
      createdAt: now(),
      updatedAt: now(),
    });
    this.changed();
    return id;
  }

  /**
   * The demo's stand-in for the AI: a line about the day goes into today's journal, anything
   * else becomes a task for this week. Notes no longer in the inbox are left alone.
   */
  process(ids: string[]): string[] {
    const sorting = ids.filter((id) => this.notes.some((n) => n.id === id && n.state === "inbox"));
    setTimeout(() => {
      for (const id of sorting) {
        const note = this.notes.find((n) => n.id === id && n.state === "inbox");
        if (!note) continue;
        const text = note.text.trim();
        let result: SpaceResult;
        if (/^(heute|today)\b/i.test(text)) {
          const today = todayKey();
          const entry = this.entries.find((e) => e.date === today);
          if (entry) entry.text = entry.text ? `${entry.text}\n\n${text}` : text;
          else
            this.entries.push({
              id: this.id("sj"),
              date: today,
              text,
              private: false,
              mood: null,
              prompt: null,
              photos: [],
              links: [],
              createdAt: now(),
              updatedAt: now(),
            });
          result = { type: "Journal", id: (entry ?? this.entries.at(-1)!).id, title: text };
        } else {
          const title = [...text.split("\n")[0]!].slice(0, 200).join("");
          const id = this.saveTask(null, { title, bucket: "soon" });
          result = { type: "SpaceTask", id, title, suggestedLinks: [] };
        }
        Object.assign(note, { state: "processed", results: [result], sortError: null, updatedAt: now() });
      }
      this.changed();
    }, this.sortDelay);
    return sorting;
  }

  /** Takes back what `process` made; the note goes back to the inbox. */
  undo(id: string) {
    const note = this.notes.find((n) => n.id === id);
    if (!note) throw new BackendError("not_found", "notFound");
    if (note.state !== "processed") throw new BackendError("invalid_input", "invalidArguments");
    for (const result of note.results) {
      if (result.type === "SpaceTask") this.tasks = this.tasks.filter((t) => t.id !== result.id);
      if (result.type === "SpaceNote") this.notes = this.notes.filter((n) => n.id !== result.id);
      if (result.type === "Journal") {
        const entry = this.entries.find((e) => e.id === result.id);
        if (entry && result.title) entry.text = entry.text.replace(result.title, "").trim();
      }
    }
    Object.assign(note, { state: "inbox", results: [], updatedAt: now() });
    this.changed();
  }

  listNotes(filter: SpaceNoteFilter): SpaceNote[] {
    const search = filter.text?.trim().toLowerCase();
    return this.notes
      .filter(
        (n) =>
          (!filter.state || n.state === filter.state) &&
          (!filter.tag || n.tags.includes(filter.tag)) &&
          (!search || n.text.toLowerCase().includes(search)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((n) => ({ ...n }));
  }

  saveNote(id: string | null, input: SpaceNoteInput): string {
    const tags = input.tags && [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))];
    if (id === null) {
      id = this.id("sn");
      this.notes.unshift({
        id,
        state: "note",
        text: "",
        tags: [],
        pinned: false,
        links: [],
        sourceNoteId: null,
        results: [],
        sortError: null,
        createdAt: now(),
        updatedAt: now(),
        ...input,
        ...(tags ? { tags } : {}),
      });
    } else {
      const note = this.notes.find((n) => n.id === id);
      if (!note) throw new BackendError("not_found", "notFound");
      Object.assign(note, input, tags ? { tags } : {}, { updatedAt: now() });
    }
    this.changed();
    return id;
  }

  removeNote(id: string) {
    this.notes = this.notes.filter((n) => n.id !== id);
    this.changed();
  }

  listJournal(range: { after?: string; before?: string }): JournalEntry[] {
    return this.entries
      .filter((e) => (!range.after || e.date >= range.after) && (!range.before || e.date < range.before))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => ({ ...e }));
  }

  saveJournal(id: string | null, input: JournalInput): string {
    const date = input.date;
    // Like the server, a saved upload becomes the entry's own photo with a new `J…` id.
    if (input.photos) input = { ...input, photos: input.photos.map((photo) => this.sealPhoto(photo)) };
    if (date && this.entries.some((e) => e.date === date && e.id !== id))
      throw new BackendError("invalid_input", "alreadyExists");
    if (id === null) {
      if (!date) throw new BackendError("invalid_input", "date");
      id = this.id("sj");
      this.entries.push({
        id,
        date,
        text: "",
        private: false,
        mood: null,
        prompt: null,
        photos: [],
        links: [],
        createdAt: now(),
        updatedAt: now(),
        ...input,
      });
    } else {
      const entry = this.entries.find((e) => e.id === id);
      if (!entry) throw new BackendError("not_found", "notFound");
      Object.assign(entry, input, { updatedAt: now() });
    }
    this.changed();
    return id;
  }

  removeJournal(id: string) {
    this.entries = this.entries.filter((e) => e.id !== id);
    this.changed();
  }

  private read(task: StoredTask): SpaceTask {
    const { kept, ...rest } = task;
    return { ...rest, bucket: bucketOf(task.due, kept, todayKey()) };
  }

  listTasks(filter: { done?: boolean }): SpaceTask[] {
    return this.tasks
      .filter((t) => filter.done === undefined || t.done === filter.done)
      .sort((a, b) =>
        // Done ones newest change first, as the server is asked for them.
        filter.done ? b.updatedAt.localeCompare(a.updatedAt) : (a.order ?? Infinity) - (b.order ?? Infinity),
      )
      .map((t) => this.read(t));
  }

  saveTask(id: string | null, input: SpaceTaskInput): string {
    const stored = id === null ? undefined : this.tasks.find((t) => t.id === id);
    if (id !== null && !stored) throw new BackendError("not_found", "notFound");
    const { bucket, ...rest } = input;
    const next: StoredTask = {
      ...(stored ?? {
        id: this.id("st"),
        title: "",
        notes: "",
        due: null,
        kept: null,
        done: false,
        order: Math.max(0, ...this.tasks.map((t) => t.order ?? 0)) + 1,
        parentId: null,
        alert: null,
        completedAt: null,
        links: [],
        updatedAt: now(),
      }),
      ...rest,
      updatedAt: now(),
    };
    if (rest.done !== undefined) next.completedAt = rest.done ? now() : null;
    // Like the server: the bucket asked for has to be what the task then reads as.
    if (bucket !== undefined) {
      next.kept = bucket === "inbox" || bucket === "planned" ? null : bucket;
      if (bucketOf(next.due, next.kept, todayKey()) !== bucket) throw new BackendError("invalid_input", "bucket");
    }
    if (stored) Object.assign(stored, next);
    else this.tasks.push(next);
    this.changed();
    return next.id;
  }

  removeTask(id: string) {
    this.tasks = this.tasks.filter((t) => t.id !== id && t.parentId !== id);
    this.changed();
  }

  /** Like the server: a due date or alert on or before today goes to tomorrow; done ones are refused. */
  moveToTomorrow(ids: string[] | null): number {
    const today = todayKey();
    const tomorrow = addDays(today, 1);
    const moving = this.tasks.filter((t) =>
      ids ? ids.includes(t.id) && !t.done : !t.done && bucketOf(t.due, t.kept, today) === "today",
    );
    for (const task of moving) {
      if (!task.due || task.due.slice(0, 10) <= today) task.due = task.due ? tomorrow + task.due.slice(10) : tomorrow;
      if (task.alert && task.alert.slice(0, 10) <= today) task.alert = tomorrow + task.alert.slice(10);
      if (task.kept === "today") task.kept = null;
      task.updatedAt = now();
    }
    this.changed();
    return moving.length;
  }

  /** The prompt of the day from the list, the same for everyone on a date. */
  prompt(date: string, language: string): string {
    const list = PROMPTS[language.startsWith("de") ? "de" : "en"];
    return list[Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000) % list.length]!;
  }

  addPhoto(file: Blob): string {
    const id = this.id("blob");
    this.photos.set(id, URL.createObjectURL(file));
    return id;
  }

  private sealPhoto(id: string): string {
    if (id.startsWith("J")) return id;
    const sealed = `J${this.id("")}`;
    this.photos.set(sealed, this.photos.get(id) ?? "");
    return sealed;
  }

  photoUrl(blobId: string): string {
    return this.photos.get(blobId) ?? "";
  }

  /** What is linked to `link`, with titles like the server's `linksFor` plus their `/get`. */
  linksFor(link: SpaceLink): SpaceLinkedItem[] {
    const has = (links: SpaceLink[]) => links.some((l) => l.type === link.type && l.id === link.id);
    return [
      ...this.notes
        .filter((n) => has(n.links))
        .map((n) => ({ type: "SpaceNote" as const, id: n.id, title: n.text.split("\n")[0] ?? "" })),
      ...this.entries.filter((e) => has(e.links)).map((e) => ({ type: "Journal" as const, id: e.id, title: e.date })),
      ...this.tasks.filter((t) => has(t.links)).map((t) => ({ type: "SpaceTask" as const, id: t.id, title: t.title })),
    ];
  }
}
