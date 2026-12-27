import { describe, expect, it } from "vitest";
import {
  attachmentKind,
  isAppPackage,
  isDangerous,
  eventTimes,
  parseCsv,
  parseIcalDate,
  parseIcs,
  parseVcf,
} from "./attachments";

describe("attachmentKind", () => {
  it("uses the MIME type first and the extension as fallback", () => {
    expect(attachmentKind("foto.bin", "image/jpeg")).toBe("image");
    expect(attachmentKind("angebot.PDF", "application/octet-stream")).toBe("pdf");
    expect(attachmentKind("termin.ics", "text/calendar")).toBe("calendar");
    expect(attachmentKind("liste.csv", "application/vnd.ms-excel")).toBe("csv");
    expect(attachmentKind("setup.exe", "application/x-msdownload")).toBe("other");
    expect(attachmentKind("readme", "text/plain")).toBe("text");
  });

  it("flags files that run code, even with a harmless looking name", () => {
    expect(isDangerous("Rechnung_2026.pdf.exe")).toBe(true);
    expect(isDangerous("page.xslt")).toBe(true);
    expect(isDangerous("page.xht")).toBe(true);
    for (const name of ["setup.py", "tool.PYZ", "db.accde", "update.msu", "x.cab", "link.website", "app.xbap"]) {
      expect(isDangerous(name), name).toBe(true);
    }
    expect(isDangerous("xrechnung.xml")).toBe(false);
    expect(isDangerous("makro.XLSM")).toBe(true);
    expect(isDangerous("rechnung.pdf")).toBe(false);
  });

  it("flags a name whose only dot is first, and more lure formats (W-6, W-7)", () => {
    expect(isDangerous(".exe")).toBe(true);
    expect(isDangerous("‮.exe")).toBe(true);
    expect(isDangerous("‎.html")).toBe(true);
    expect(isDangerous("login.svg")).toBe(true);
    expect(isDangerous("remote.rdp")).toBe(true);
    expect(isDangerous("sandbox.wsb")).toBe(true);
    expect(isDangerous(".pdf")).toBe(false);
    // svg stays an image for its preview, even though saving it warns.
    expect(attachmentKind("logo.svg", "image/svg+xml")).toBe("image");
  });

  it("knows Android app packages", () => {
    expect(isDangerous("Update.APK")).toBe(true);
    expect(isAppPackage("spiel.xapk. ")).toBe(true);
    expect(isAppPackage("apk.pdf")).toBe(false);
  });

  it("ignores any run of trailing dots and spaces, as Windows does", () => {
    expect(isDangerous("tool.exe. ")).toBe(true);
    expect(isDangerous("tool.exe . . ")).toBe(true);
    expect(isDangerous("‮tool.exe..")).toBe(true);
    expect(isDangerous("rechnung.pdf...")).toBe(false);
    expect(isDangerous(". . .")).toBe(false);
  });

  // Regression (security-audit WEBMAIL-1): a long run of dots and spaces in an attachment name
  // froze the tab for seconds on every render, as `/[. ]+$/` retried from every position of it.
  it("stays fast on a long run of dots and spaces", () => {
    const started = performance.now();
    expect(isDangerous(`a${". ".repeat(100_000)}x`)).toBe(false);
    expect(isDangerous(`tool.exe${". ".repeat(100_000)}`)).toBe(true);
    expect(isAppPackage(`spiel.apk${".".repeat(200_000)}‮`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("parseCsv", () => {
  it("handles quotes, escaped quotes and semicolons", () => {
    const rows = parseCsv('Name;Betrag;Notiz\r\n"Kaffee & Kuchen";12,50;"sagt ""hallo"""\nPixel Parts;99;\n');
    expect(rows).toEqual([
      ["Name", "Betrag", "Notiz"],
      ["Kaffee & Kuchen", "12,50", 'sagt "hallo"'],
      ["Pixel Parts", "99", ""],
    ]);
  });
});

describe("iCalendar", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    "SUMMARY:Logo-Review\\, Runde 2",
    "DTSTART:20260918T120000Z",
    "DTEND:20260918T130000Z",
    "LOCATION:Bright Labs\\, Raum 4",
    'ORGANIZER;CN="Emma Vogt":mailto:emma.vogt@brightlabs.example',
    "DESCRIPTION:Wir schauen uns Variante B an.\\nBitte Entwürfe mitbringen.",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  it("reads events with organizer, location and escaped text", () => {
    const [event] = parseIcs(ics);
    expect(event).toMatchObject({
      summary: "Logo-Review, Runde 2",
      location: "Bright Labs, Raum 4",
      organizer: "Emma Vogt",
      method: "REQUEST",
    });
    expect(event!.start!.date.toISOString()).toBe("2026-09-18T12:00:00.000Z");
    expect(event!.description).toContain("\n");
  });

  it("reads a time in the zone it names, and says so where the zone is unknown", () => {
    expect(parseIcalDate("20260918T140000", "TZID=America/New_York")!.date.toISOString()).toBe(
      "2026-09-18T18:00:00.000Z",
    );
    expect(parseIcalDate("20260918T140000", 'VALUE=DATE-TIME;TZID="Hall 4: Büro"')).toEqual({
      date: new Date(2026, 8, 18, 14),
      allDay: false,
      unknownZone: "Hall 4: Büro",
    });
  });

  it("names the last day only where it is another one", () => {
    const times = (start: string, end: string) =>
      eventTimes(parseIcs(`BEGIN:VEVENT\r\nDTSTART${start}\r\nDTEND${end}\r\nEND:VEVENT`)[0]!, "en").replace(
        /\s/g,
        " ",
      );
    expect(times(":20260918T140000", ":20260918T150000").match(/September/g)).toHaveLength(1);
    expect(times(":20260918T140000", ":20260919T150000")).toMatch(/September 18.*September 19/);
    // DTEND is the day after the last one.
    expect(times(";VALUE=DATE:20260918", ";VALUE=DATE:20260919")).toBe("Friday, September 18, 2026");
    expect(times(";VALUE=DATE:20260918", ";VALUE=DATE:20260921")).toMatch(/September 18.*September 20/);
    expect(times(";TZID=Hall 4:20260918T140000", ";TZID=Hall 4:20260918T150000")).toMatch(/\(Hall 4\)$/);
  });

  it("undoes escapes in one pass and reads quoted colons", () => {
    const [event] = parseIcs(
      'BEGIN:VEVENT\r\nSUMMARY:C:\\\\neu\\, bald\r\nORGANIZER;CN="Labs: Emma":mailto:emma@example.org\r\nEND:VEVENT',
    );
    expect(event!.summary).toBe("C:\\neu, bald");
  });

  it("parses all-day dates", () => {
    expect(parseIcalDate("20261224")).toMatchObject({ allDay: true });
    expect(parseIcalDate("gestern")).toBeNull();
  });
});

describe("vCard", () => {
  it("reads name, addresses, phone and organization, including folded lines", () => {
    const [card] = parseVcf(
      "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Lukas Editz\r\nORG:Pixel Studio;Schnitt\r\nTITLE:Cutter\r\nEMAIL;TYPE=work:lukas@pixel\r\n studio.example\r\nTEL:+49 30 1234567\r\nEND:VCARD\r\n",
    );
    expect(card).toEqual({
      name: "Lukas Editz",
      emails: ["lukas@pixelstudio.example"],
      phones: ["+49 30 1234567"],
      organization: "Pixel Studio",
      title: "Cutter",
    });
  });

  it("reads grouped lines as Apple writes them", () => {
    expect(
      parseVcf(
        "BEGIN:VCARD\r\nFN:Mia\r\nORG:Kaffee\\; Kuchen;Laden\r\nitem1.EMAIL;type=pref:mia@example.org\r\nitem1.X-ABLabel:Shop\r\nitem2.TEL:+49 30 1234567\r\nEND:VCARD",
      ),
    ).toEqual([
      { name: "Mia", emails: ["mia@example.org"], phones: ["+49 30 1234567"], organization: "Kaffee; Kuchen" },
    ]);
  });
});
