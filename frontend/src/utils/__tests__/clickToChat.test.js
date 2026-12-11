import { describe, expect, it } from "vitest";

import { extraVariables, suggestMapping } from "../clickToChat/fields";
import { buildWhatsAppUrl, cleanCountryCode, normalizePhone } from "../clickToChat/phone";
import { buildRows, unavailablePlaceholders } from "../clickToChat/rows";
import { defaultTemplates, fillTemplate, hasBrokenPlaceholder, isWebUrl } from "../clickToChat/templates";

const phone = (text, code = "91") => normalizePhone({ text }, code).phone;
const templates = defaultTemplates();

describe("phone numbers", () => {

    it("formats Indian local numbers", () => {
        expect(phone("9876543210")).toBe("919876543210");
        expect(phone("98765 43210")).toBe("919876543210");
        expect(phone("98765-43210")).toBe("919876543210");
        expect(phone("09876543210")).toBe("919876543210");
        expect(phone("919876543210")).toBe("919876543210");
        // a 10-digit mobile that happens to start with 91
        expect(phone("9123456789")).toBe("919123456789");
    });

    it("keeps an explicit country code", () => {
        expect(phone("+91 98765-43210")).toBe("919876543210");
        expect(phone("+971 (50) 123 4567")).toBe("971501234567");
        expect(phone("0044 7911 123456")).toBe("447911123456");
        expect(phone("+1 415 555 2671", "91")).toBe("14155552671");
    });

    it("reads numeric Excel cells", () => {
        expect(normalizePhone({ text: "9.87654E+9", number: 9876543210 }, "91").phone).toBe("919876543210");
        expect(normalizePhone({ text: "x", number: 98765.5 }, "91").phone).toBeNull();
    });

    it.each([
        "", "12345", "987654321", "98765432101", "5876543210", "971501234567", "0221234567",
        "9876543210 / 9123456789", "9876543210,9123456789", "9.87654E+11", "9876543210.0",
        "call 9876543210", "+91 98765 4321", "+91 (0) 98765 43210", "+0123456789",
        // written with the code, but not an Indian mobile (the server refuses these too)
        "+91 0987654321", "+91 5876543210", "0091 0987654321",
    ])("rejects the ambiguous or invalid number %j with a reason", (text) => {
        const result = normalizePhone({ text }, "91");
        expect(result.phone).toBeNull();
        expect(result.error).toBeTruthy();
    });

    it("uses another default country code conservatively", () => {
        expect(phone("050 123 4567", "971")).toBe("971501234567");
        expect(phone("501234567", "+971")).toBe("971501234567");
        expect(phone("971501234567", "971")).toBeNull(); // code already there?
        expect(phone("4155552671", "1")).toBe("14155552671");
        expect(phone("14155552671", "1")).toBeNull();
    });

    it("never assumes a country code that was not configured", () => {
        expect(phone("9876543210", "")).toBeNull();
        expect(phone("9876543210", "abc")).toBeNull();
        expect(phone("+919876543210", "")).toBe("919876543210");
        expect(cleanCountryCode("+91")).toBe("91");
        expect(cleanCountryCode("0091")).toBe("");
    });
});

describe("WhatsApp link", () => {

    it("encodes punctuation, spaces, line breaks and non-ASCII text", () => {
        const message = "Dear A & B,\r\nRef #12?x=1+2% - ₹500 👍";
        const url = buildWhatsAppUrl("919876543210", message);
        expect(url.startsWith("https://wa.me/919876543210?text=Dear%20A%20%26%20B%2C%0ARef%20%2312%3Fx%3D1%2B2%25")).toBe(true);
        expect(new URL(url).searchParams.get("text")).toBe(message.replace("\r\n", "\n"));
    });

    it("does not crash on a broken emoji", () => {
        expect(() => buildWhatsAppUrl("919876543210", "hi \uD83D")).not.toThrow();
    });

    it("refuses anything that is not a digits-only number", () => {
        for (const bad of ["+919876543210", "javascript:alert(1)", "91987/../x", "", null]) {
            expect(() => buildWhatsAppUrl(bad, "hi")).toThrow();
        }
    });
});

describe("templates", () => {

    it("substitutes every placeholder, once only", () => {
        expect(fillTemplate("Hi {{name}}, {{ Name }} - {{complaint_number}}", { name: "Asha", complaint_number: "C1" }))
            .toBe("Hi Asha, Asha - C1");
        // a value containing a placeholder is not expanded again
        expect(fillTemplate("{{name}} {{time}}", { name: "{{time}}", time: "10:00" })).toBe("{{time}} 10:00");
    });

    it("leaves a missing value visible rather than inventing one", () => {
        expect(fillTemplate("On {{date}}", {})).toBe("On {{date}}");
    });

    it("detects incomplete placeholders", () => {
        expect(hasBrokenPlaceholder("Hi {{name}")).toBe(true);
        expect(hasBrokenPlaceholder("Hi {{name}}")).toBe(false);
    });

    it("accepts only web survey URLs", () => {
        expect(isWebUrl("https://example.com/f?id=1")).toBe(true);
        for (const bad of ["javascript:alert(1)", "data:text/html,x", "example.com", "https://", "https://a b"]) {
            expect(isWebUrl(bad)).toBe(false);
        }
    });
});

describe("column suggestions", () => {

    it("recognises the common header variants", () => {
        expect(suggestMapping(["Complaint No", "Contact Person", "Mobile Number", "Complaint Date", "Complaint Time",
            "Company Name", "AMC Expiry"])).toEqual({
            complaint_number: 0, name: 1, phone: 2, date: 3, time: 4, company: 5, amc_expiry_date: 6,
        });
        expect(suggestMapping(["Customer Name", "Phone", "Ticket No", "Date", "Time"])).toEqual({
            name: 0, phone: 1, complaint_number: 2, date: 3, time: 4,
        });
    });

    it("suggests nothing when two columns are equally likely", () => {
        expect(suggestMapping(["Mobile", "Mobile Number"]).phone).toBeUndefined();
    });

    it("keeps closure columns separate from complaint columns", () => {
        const mapping = suggestMapping(["Created Date", "Created Time", "Closed Date", "Closed Time"]);
        expect(mapping).toEqual({ date: 0, time: 1, closed_date: 2, closed_time: 3 });
    });

    it("offers other columns as extra placeholders, skipping unclear ones", () => {
        expect(extraVariables(["Engineer Name", "Name", "Site", "Site"])).toEqual([
            { key: "engineer_name", index: 0 },
        ]);
    });
});

describe("rows", () => {

    const headers = ["Contact Person", "Mobile", "Complaint No", "Complaint Date", "Complaint Time"];
    const mapping = suggestMapping(headers);
    const source = (rowNumber, ...values) => ({ rowNumber, cells: values.map((text) => ({ text })) });
    const options = {
        mapping, extras: [], type: "registered", template: templates.registered, countryCode: "91", surveyUrl: "",
    };
    const good = source(2, "Asha", "9876543210", "C-1", "04/05/2026", "14:30");

    it("builds the registration message from the mapped columns", () => {
        const [row] = buildRows([good], options);
        expect(row.errors).toEqual([]);
        expect(row.phone).toBe("919876543210");
        expect(row.message).toBe(
            "Dear Asha, your service complaint C-1 was registered on 04/05/2026 at 14:30. Regards, Compact Systems.");
    });

    it.each([
        ["04/05/2026 14:30", "04/05/2026", "14:30"],
        ["2026-05-04T14:30:00", "2026-05-04", "14:30:00"],
        ["4-5-26 2:30 PM", "4-5-26", "2:30 PM"],
    ])("splits the combined text column %j into date and time", (text, date, time) => {
        const [row] = buildRows([source(2, "9876543210", text)], {
            ...options, mapping: { phone: 0, date: 1, time: 1 }, template: "{{date}} | {{time}}",
        });
        expect(row.message).toBe(`${date} | ${time}`);
    });

    it("reports missing fields per row without affecting other rows", () => {
        const rows = buildRows([source(2, "", "12", "", "04/05/2026", "14:30"), { ...good, rowNumber: 3 }], options);
        expect(rows).toHaveLength(2);
        expect(rows[0].errors.join(" ")).toMatch(/10-digit/);
        expect(rows[0].errors).toContain("Contact person's name is missing");
        expect(rows[0].errors).toContain("Complaint number is missing");
        expect(rows[1].errors).toEqual([]);
    });

    it("survives a malformed row", () => {
        const rows = buildRows([{ rowNumber: 2, cells: null }, { ...good, rowNumber: 3 }], options);
        expect(rows[0].errors).toEqual(["This row could not be read"]);
        expect(rows[1].errors).toEqual([]);
    });

    it("flags duplicate rows but keeps them", () => {
        const rows = buildRows([good, { ...good, rowNumber: 3 }, source(4, "Asha", "9876543210", "C-2", "1", "2")], options);
        expect(rows.map((r) => r.duplicateOf)).toEqual([null, 2, null]);
    });

    it("never uses the registration date in a closure message", () => {
        const closed = { ...options, type: "closed", template: templates.closed };
        const [row] = buildRows([good], closed);
        expect(row.errors).toEqual(["No column mapped for Closure date", "No column mapped for Closure time"]);
        expect(row.message).not.toContain("04/05/2026");

        const [mapped] = buildRows([source(2, "Asha", "9876543210", "C-1", "04/05/2026", "14:30", "06/05/2026", "09:15")],
            { ...closed, mapping: { ...mapping, closed_date: 5, closed_time: 6 } });
        expect(mapped.errors).toEqual([]);
        expect(mapped.message).toContain("closed on 06/05/2026 at 09:15");
    });

    it("needs only what the template uses (AMC without a complaint number)", () => {
        const amc = { ...options, type: "amc", template: templates.amc, mapping: { name: 0, phone: 1, amc_expiry_date: 2 } };
        const [row] = buildRows([source(2, "Asha", "9876543210", "31/03/2027")], amc);
        expect(row.errors).toEqual([]);
        expect(row.message).toContain("due to expire on 31/03/2027");
    });

    it("takes the survey URL from the row first, then the session, and rejects unsafe ones", () => {
        const survey = { ...options, type: "survey", template: templates.survey, mapping: { name: 0, phone: 1, survey_url: 2 } };
        const rows = buildRows([
            source(2, "A", "9876543210", "https://row.example/s"),
            source(3, "B", "9876543211", ""),
            source(4, "C", "9876543212", "javascript:alert(1)"),
        ], { ...survey, surveyUrl: "https://session.example/s" });
        expect(rows[0].message).toContain("https://row.example/s");
        expect(rows[1].message).toContain("https://session.example/s");
        expect(rows[2].errors).toEqual(["Survey URL must start with http:// or https://"]);
        expect(buildRows([source(2, "B", "9876543211", "")], survey)[0].errors).toEqual(["Survey URL is missing"]);
    });

    it("warns about placeholders the spreadsheet cannot fill", () => {
        const found = unavailablePlaceholders({
            template: "{{name}} {{company}} {{engineer}} {{survey_url}}", type: "custom",
            mapping: { name: 0 }, extras: [], surveyUrl: "https://x.example",
        });
        expect(found.map((p) => p.placeholder)).toEqual(["company", "engineer"]);
    });

    it("fills extra column placeholders", () => {
        const [row] = buildRows([source(2, "9876543210", "Ravi")], {
            ...options, mapping: { phone: 0 }, extras: [{ key: "engineer", index: 1 }],
            template: "Engineer: {{engineer}}",
        });
        expect(row.message).toBe("Engineer: Ravi");
    });

    it("uses an edited message as written, but not with leftover braces", () => {
        const incomplete = source(2, "Asha", "9876543210", "C-1", "04/05/2026", "");
        expect(buildRows([incomplete], options)[0].errors).toEqual(["Complaint time is missing"]);
        const [fixed] = buildRows([incomplete], { ...options, edits: { 2: "Dear Asha, noted." } });
        expect(fixed).toMatchObject({ message: "Dear Asha, noted.", edited: true, errors: [] });
        expect(buildRows([incomplete], { ...options, edits: { 2: "At {{time}}" } })[0].errors).toHaveLength(1);
    });
});
