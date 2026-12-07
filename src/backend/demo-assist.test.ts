import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistError } from "./backend";
import { DemoAssist, demoKeyword } from "./demo-assist";
import { buildMessages } from "./demo-data";
import type { Message } from "./types";

function setup(lang: "de" | "en" = "de") {
  const messages: Message[] = buildMessages(lang);
  const changes: boolean[] = [];
  const assist = new DemoAssist(
    lang,
    () => messages,
    (mail) => changes.push(mail),
  );
  return { assist, messages, changes };
}

describe("the demo's assistant", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("makes keywords the way the server does", () => {
    expect(demoKeyword("Bestellungen & Versand", [])).toBe("bestellungen-versand");
    expect(demoKeyword("Persönlich", [])).toBe("persoenlich");
    expect(demoKeyword("Reisen", ["reisen"])).toBe("reisen-2");
    expect(demoKeyword("✈️", ["a"])).toBe("label-2");
  });

  it("starts with labels on the sample mail, each with a reason", () => {
    const { assist, messages } = setup();
    const labels = assist.listLabels();
    expect(labels.map((label) => label.keyword)).toEqual([
      "rechnung",
      "versand",
      "termin",
      "newsletter",
      "konto-sicherheit",
      "persoenlich",
      "arbeit-geschaeftlich",
      "werbung",
      // "Not for AI": every person has it, only ever put on by hand.
      "$notforai",
    ]);
    expect(labels.every((label) => label.base !== null && label.auto === (label.base !== "notForAI"))).toBe(true);
    const order = messages.find((message) => message.subject.startsWith("Deine Bestellung"))!;
    expect(order.keywords).toEqual(["versand"]);
    const [entry] = assist.labelLog([order.id], 10);
    expect(entry).toMatchObject({ emailId: order.id, name: "Versand", undone: false });
    expect(entry!.reason).not.toBe("");
  });

  it("labels again: judges every label, says what is set, and changes nothing", async () => {
    const { assist, messages } = setup("en");
    const order = messages.find((message) => message.keywords?.includes("shipping"))!;
    const before = [...order.keywords!];
    const asking = assist.suggest(order.id);
    await vi.runAllTimersAsync();
    const result = await asking;
    // Every label but "Not for AI", which is never the model's to judge.
    expect(result.verdicts.map((verdict) => verdict.labelId)).toEqual(
      assist
        .listLabels()
        .filter((label) => label.base !== "notForAI")
        .map((label) => label.id),
    );
    expect(result.verdicts.every((verdict) => verdict.reason !== "")).toBe(true);
    expect(result.verdicts.find((verdict) => verdict.isSet)?.labelId).toBe(
      assist.listLabels().find((label) => label.keyword === "shipping")!.id,
    );
    expect(order.keywords).toEqual(before);
    expect(result.newLabels.length).toBeLessThanOrEqual(2);
    expect(assist.estimate({ method: "AssistLabel/suggest", emailId: order.id }).totalTokens).toBeGreaterThan(0);
  });

  it("suggests new labels only when none fits", async () => {
    const { assist, messages } = setup("en");
    for (const label of assist.listLabels()) if (label.base !== "notForAI") assist.deleteLabel(label.id);
    const asking = assist.suggest(messages[0]!.id);
    await vi.runAllTimersAsync();
    const result = await asking;
    expect(result.verdicts).toEqual([]);
    expect(result.newLabels.length).toBeGreaterThan(0);
    expect(result.newLabels.length).toBeLessThanOrEqual(2);
  });

  it('never renames or deletes "Not for AI"', () => {
    const { assist } = setup("de");
    const fixed = assist.listLabels().find((label) => label.base === "notForAI")!;
    expect(fixed).toMatchObject({ name: "Nicht für KI", keyword: "$notforai", auto: false });
    expect(() => assist.updateLabel(fixed.id, { name: "Privat" })).toThrow(AssistError);
    expect(() => assist.deleteLabel(fixed.id)).toThrow(AssistError);
  });

  it("keeps base definitions fixed, lets them come back, and doesn't count them toward the limit", () => {
    const { assist } = setup("en");
    const invoice = assist.listLabels().find((label) => label.base === "invoice")!;
    expect(() => assist.updateLabel(invoice.id, { description: "Money" })).toThrow(AssistError);
    assist.updateLabel(invoice.id, { name: "Bills", description: invoice.description, auto: false });
    expect(assist.listLabels().find((label) => label.id === invoice.id)).toMatchObject({ name: "Bills", auto: false });
    const shipping = assist.listLabels().find((label) => label.base === "shipping")!;
    assist.deleteLabel(shipping.id);
    const again = assist.restoreBaseLabel("shipping");
    expect(again).toMatchObject({ base: "shipping", name: "Shipping", auto: true });
    // In its place among the base labels, and answered when it is there.
    expect(assist.listLabels()[1]!.id).toBe(again.id);
    expect(assist.restoreBaseLabel("shipping").id).toBe(again.id);
    for (let n = 0; n < 30; n += 1) assist.createLabel({ name: `Own ${n}`, description: "", color: null });
    expect(() => assist.createLabel({ name: "One more", description: "", color: null })).toThrow(AssistError);
  });

  it("tells overlaps by name, by a base label's meaning, and by shared words", () => {
    const { assist } = setup("de");
    const travel = assist.createLabel({ name: "Reisen", description: "Flüge Hotels Bahntickets", color: null });
    const kinds = (name: string, description = "", except?: string) =>
      assist.checkOverlap(name, description, except).map((overlap) => [overlap.name, overlap.kind]);
    expect(kinds("rechnung")).toEqual([["Rechnung", "name"]]);
    // The base label's English name counts too.
    expect(kinds("Invoice")).toEqual([["Rechnung", "name"]]);
    expect(kinds("Handyrechnungen", "Mobilfunk")).toEqual([["Rechnung", "meaning"]]);
    expect(assist.checkOverlap("Urlaub", "Flüge und Hotels")).toEqual([
      { id: travel.id, name: "Reisen", base: null, kind: "words", words: ["flüge", "hotels"] },
    ]);
    expect(kinds("Reisen", "", travel.id)).toEqual([]);
    expect(kinds("Garten", "Pflanzen und Samen")).toEqual([]);
  });

  it("keeps a label's automatic parts and counts hand-set labels as examples", () => {
    const { assist, messages } = setup("en");
    const made = assist.createLabel({
      name: "Travel",
      description: "",
      color: null,
      rules: { match: "any", conditions: [{ field: "subject", value: "flight" }] },
      detector: null,
      learnSenders: false,
    });
    expect(made).toMatchObject({ learnSenders: false, classifier: true, examples: 0, rules: { match: "any" } });
    assist.keywordsChanged([messages[0]!.id], { [made.keyword]: true });
    assist.updateLabel(made.id, { detector: "appointment", rules: null });
    expect(assist.listLabels().find((label) => label.id === made.id)).toMatchObject({
      detector: "appointment",
      rules: null,
      examples: 1,
    });
  });

  it("streams a text in pieces that add up to the answer, with who wrote it", async () => {
    const { assist } = setup();
    const pieces: string[] = [];
    let subject = "";
    const writing = assist.compose(
      { mode: "write", instruction: "Sag Mia für Freitag ab", wantSubject: true },
      { onDelta: (text) => pieces.push(text), onSubject: (value) => (subject = value) },
    );
    await vi.runAllTimersAsync();
    const result = await writing;
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.join("")).toBe(result.text);
    expect(result.subject).toBe("Sag Mia für Freitag ab");
    expect(subject).toBe(result.subject);
    expect(result).toMatchObject({ providerName: "Mistral (Server)", model: "mistral-medium-latest" });
    expect(assist.usageReport(1).today[0]).toMatchObject({ providerId: "q1", requests: 1, requestsPerDay: 200 });
  });

  it("stops writing once aborted", async () => {
    const { assist } = setup();
    const controller = new AbortController();
    const pieces: string[] = [];
    const writing = assist.summarize(
      { threadId: "thr-1" },
      {
        signal: controller.signal,
        onDelta: (text) => {
          pieces.push(text);
          if (pieces.length === 2) controller.abort();
        },
      },
    );
    const outcome = expect(writing).rejects.toMatchObject({ name: "AbortError" });
    await vi.runAllTimersAsync();
    await outcome;
    expect(pieces).toHaveLength(2);
  });

  it("needs a text to rewrite and an instruction to write", async () => {
    const { assist } = setup();
    await expect(assist.compose({ mode: "rewrite", preset: "formal", text: " " })).rejects.toMatchObject({
      type: "invalidArguments",
    });
    await expect(assist.compose({ mode: "write" })).rejects.toMatchObject({ type: "invalidArguments" });
  });

  it("reads the game night out of Noah's mail", async () => {
    const { assist, messages } = setup();
    const mail = messages.find((message) => message.subject.startsWith("Spieleabend"))!;
    const reading = assist.extractEvents(mail.id);
    await vi.runAllTimersAsync();
    const { events } = await reading;
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event).toMatchObject({ title: "Spieleabend am Freitag", allDay: false, timeZone: null, url: null });
    expect(event!.start).toMatch(/T19:00:00$/);
    expect(new Date(event!.start).getDay()).toBe(5);
    expect(event!.end > event!.start).toBe(true);
    expect(event!.quote).toContain("Freitag");
    expect(event!.participants).toEqual([{ name: mail.from.name, email: mail.from.email }]);
  });

  it("calls the fake invoice phishing and shows the server's findings", async () => {
    const { assist, messages } = setup();
    const mail = messages.find((message) => message.subject.startsWith("Ihre Rechnung"))!;
    const checking = assist.spamCheck(mail.id);
    await vi.runAllTimersAsync();
    const check = await checking;
    expect(check.verdict).toBe("phishing");
    expect(check.signals.authentication.dmarc).toBe("fail");
    expect(check.facts).toMatchObject({ band: "leaningSpam" });
    expect(check.facts!.allowed).toContain("phishing");
    expect(check.reasonDetails.some((reason) => reason.quote !== null)).toBe(true);
    expect(check.droppedReasons).toBe(1);
    expect(check.signals.sender).toMatchObject({ earlierMessages: 0, inContacts: false, firstSeen: null });
  });

  it("keeps the model's spam out for a sale mail from a known shop the facts vouch for", async () => {
    const { assist, messages } = setup();
    const mail = messages.find((message) => message.subject.startsWith("Pixel Days"))!;
    const checking = assist.spamCheck(mail.id);
    await vi.runAllTimersAsync();
    const check = await checking;
    expect(check).toMatchObject({ verdict: "legitimate", modelVerdict: "spam" });
    expect(check.facts).toMatchObject({ band: "clean", allowed: ["legitimate"] });
    expect(check.signals.sender.earlierMessages).toBeGreaterThan(0);
  });

  it("uses an own provider once chosen, and forgets the choice with the provider", () => {
    const { assist } = setup();
    const own = assist.createProvider({ name: "Mein OpenAI", kind: "openai", apiKey: "sk-demo-1234" });
    expect(own).toMatchObject({ scope: "personal", hasKey: true, keyHint: "…1234", connected: true });
    assist.updateSettings({ features: { compose: { providerId: own.id, model: "gpt-5" } } });
    expect(assist.getSettings().effective.compose).toMatchObject({ providerId: own.id, model: "gpt-5" });
    expect(assist.getSettings().effective.summarize?.providerId).toBe("q1");
    assist.deleteProvider(own.id);
    expect(assist.getSettings().features.compose).toBeNull();
    expect(assist.getSettings().effective.compose?.providerId).toBe("q1");
  });

  it("refuses to change the server's providers", () => {
    const { assist } = setup();
    expect(() => assist.updateProvider("q1", { name: "x" })).toThrow(expect.objectContaining({ type: "forbidden" }));
  });

  it("signs a ChatGPT provider in after a few polls", () => {
    const { assist } = setup();
    const chatgpt = assist.createProvider({ name: "ChatGPT", kind: "chatgpt" });
    expect(chatgpt).toMatchObject({ experimental: true, connected: false });
    const login = assist.chatgptLogin(chatgpt.id);
    expect(login.verificationUri).toMatch(/^https:\/\/[^/]+\.example\.com\//);
    expect(assist.chatgptPoll(chatgpt.id).status).toBe("pending");
    expect(assist.chatgptPoll(chatgpt.id).status).toBe("pending");
    expect(assist.chatgptPoll(chatgpt.id).status).toBe("connected");
    expect(assist.listProviders().find((provider) => provider.id === chatgpt.id)?.connected).toBe(true);
  });

  it("takes a label off with undo and off every mail when it goes", () => {
    const { assist, messages, changes } = setup();
    const order = messages.find((message) => message.subject.startsWith("Deine Bestellung"))!;
    const [entry] = assist.labelLog([order.id], 10);
    assist.undo([entry!.id]);
    expect(order.keywords).toEqual([]);
    expect(assist.labelLog([order.id], 10)[0]?.undone).toBe(true);

    const newsletter = assist.listLabels().find((label) => label.keyword === "newsletter")!;
    assist.deleteLabel(newsletter.id);
    expect(messages.some((message) => message.keywords?.includes("newsletter"))).toBe(false);
    expect(changes).toContain(true);
  });

  it("estimates without counting, and counts down what is left once used", async () => {
    const { assist, messages } = setup("en");
    const mail = messages.find((message) => message.subject.startsWith("Game night")) ?? messages[0]!;
    const request = { method: "Assist/summarize", request: { emailId: mail.id } } as const;
    const before = assist.estimate(request);
    expect(before.totalTokens).toBe(before.inputTokens + before.outputTokens);
    expect(before.inputTokens).toBeGreaterThan(350);
    expect(before.providerName).toBe("Mistral (Server)");
    expect(assist.estimate(request).tokensLeftToday).toBe(before.tokensLeftToday);
    const summary = assist.summarize({ emailId: mail.id });
    await vi.runAllTimersAsync();
    await summary;
    const after = assist.estimate(request);
    expect(after.tokensLeftToday!).toBeLessThan(before.tokensLeftToday!);
    expect(after.requestsLeftToday).toBe(before.requestsLeftToday! - 1);
    expect(() => assist.estimate({ method: "Assist/spamCheck", emailId: "gone" })).toThrow(
      expect.objectContaining({ type: "notFound" }),
    );
  });

  it("lists every call of an estimate, with its parts and worst case", () => {
    const { assist, messages } = setup("en");
    const estimate = assist.estimate({ method: "Assist/spamCheck", emailId: messages[0]!.id }, "EUR");
    expect(estimate.calls.map((call) => [call.purpose, call.weight])).toEqual([
      ["main", 1],
      ["retry", 0.05],
    ]);
    const main = estimate.calls[0]!;
    expect(estimate.inputTokens).toBe(Math.round(main.inputTokens * 1.05));
    expect(estimate.totalTokens).toBe(estimate.inputTokens + estimate.outputTokens + estimate.reasoningTokens);
    const cost = estimate.cost!;
    expect(cost.max!.amount).toBeGreaterThan(cost.amount);
    const parts = cost.parts!;
    expect(parts.input + parts.output + parts.images).toBeCloseTo(cost.amount);
  });

  it("prices estimates and usage in the currency asked for, own prices and local models included", async () => {
    const { assist, messages } = setup("en");
    const request = { method: "Assist/spamCheck", emailId: messages[0]!.id } as const;
    const euros = assist.estimate(request, "EUR").cost!;
    const yen = assist.estimate(request, "JPY").cost!;
    expect(euros.currency).toBe("EUR");
    expect(yen.usd).toBeCloseTo(euros.usd!);
    expect(yen.amount).toBeGreaterThan(euros.amount * 100);
    const report = assist.usageReport(30, "USD");
    expect(report.days.every((day) => day.cost?.currency === "USD")).toBe(true);

    const own = assist.createProvider({ name: "Mine", kind: "openai", apiKey: "sk-demo-1234", model: "gpt-5" }); // gitleaks:allow
    expect(own.price).toEqual({ inputPerMillion: 1.25, outputPerMillion: 10, source: "auto" });
    assist.updateProvider(own.id, { inputPricePerMillion: 2 });
    expect(assist.listProviders().find((entry) => entry.id === own.id)!.price).toMatchObject({
      inputPerMillion: 2,
      source: "manual",
    });
    expect(() => assist.updateProvider(own.id, { outputPricePerMillion: -1 })).toThrow(
      expect.objectContaining({ type: "invalidProperties", properties: ["outputPricePerMillion"] }),
    );
    const local = assist.createProvider({ name: "Local", kind: "ollama", baseUrl: "http://192.0.2.10:11434" });
    expect(local.price?.source).toBe("free");
  });

  it("refuses a second label of the same name", () => {
    const { assist } = setup();
    expect(() => assist.createLabel({ name: "newsletter", description: "", color: null })).toThrow(
      expect.objectContaining({ type: "invalidProperties", properties: ["name"] }),
    );
  });
});
