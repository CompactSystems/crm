import { describe, expect, it } from "vitest";

import {
    AMC_CRM_TEMPLATE, amcProblems, buildAmcSheet, carryOver, formatAmcDate, formatProducts,
} from "../clickToChat/amc";
import { buildRows } from "../clickToChat/rows";
import { defaultTemplates, surveyUrlProblem } from "../clickToChat/templates";
import { extraVariables } from "../clickToChat/fields";

const opp = (over = {}) => ({
    id: 11, reference: "AMC - Acme", companyName: "Acme Pharma", contactName: "Ravi Kumar",
    contactPhone: "9876543210", amcFrom: "2026-04-01", amcTo: "2027-03-31",
    products: ["Online UPS 10kVA"], ...over,
});

function rowsFor(opportunities, missing = []) {
    const { file, mapping } = buildAmcSheet(opportunities, missing);
    const sheet = file.sheets[0];
    return buildRows(sheet.rows.slice(1), {
        mapping, extras: extraVariables(sheet.rows[0].cells.map((c) => c.text)), type: "amc",
        template: AMC_CRM_TEMPLATE, countryCode: "91", surveyUrl: "", edits: {},
    });
}

describe("AMC dates and products", () => {

    it("formats ISO dates readably without a timezone shift", () => {
        expect(formatAmcDate("2026-04-01")).toBe("1 April 2026");
        expect(formatAmcDate("2027-03-31")).toBe("31 March 2027");
        expect(formatAmcDate("2026-12-31")).toBe("31 December 2026");
    });

    it("returns nothing for missing or impossible dates", () => {
        for (const bad of [null, undefined, "", "31/03/2027", "2027-02-30", "2027-13-01", "tomorrow"]) {
            expect(formatAmcDate(bad)).toBe("");
        }
    });

    it("joins one, two and several products", () => {
        expect(formatProducts(["Online UPS"])).toBe("Online UPS");
        expect(formatProducts(["Online UPS", "Servo Stabilizer"])).toBe("Online UPS and Servo Stabilizer");
        expect(formatProducts(["A", "B", "C"])).toBe("A, B and C");
        expect(formatProducts(["A", " A ", "", null])).toBe("A");
        expect(formatProducts([])).toBe("");
        expect(formatProducts(undefined)).toBe("");
    });

    it("flags an end date before the start date", () => {
        expect(amcProblems(opp({ amcFrom: "2027-04-01", amcTo: "2026-03-31" })))
            .toEqual(["AMC end date is before the AMC start date"]);
        expect(amcProblems(opp())).toEqual([]);
    });
});

describe("AMC reminder from a CRM Opportunity", () => {

    it("fills the reminder from the Opportunity's own data", () => {
        const [row] = rowsFor([opp({ products: ["Online UPS 10kVA", "Servo Stabilizer"] })]);

        expect(row.errors).toEqual([]);
        expect(row.phone).toBe("919876543210");
        expect(row.name).toBe("Ravi Kumar");
        expect(row.company).toBe("Acme Pharma");
        expect(row.message).toBe([
            "Dear Ravi Kumar,",
            "",
            "This is a reminder regarding your AMC with Compact Systems for Online UPS 10kVA and Servo Stabilizer.",
            "",
            "Your AMC is valid from 1 April 2026 to 31 March 2027.",
            "",
            "Please contact Compact Systems to discuss renewal and any assistance you may require.",
            "",
            "Regards,",
            "Compact Systems",
        ].join("\n"));
        expect(row.message).not.toMatch(/\{\{|\}\}/);
    });

    it("uses one product as written", () => {
        const [row] = rowsFor([opp()]);
        expect(row.message).toContain("for Online UPS 10kVA.");
    });

    it("never invents a missing field - the row is not sendable", () => {
        const cases = [
            [{ contactPhone: "" }, "Mobile number is missing"],
            [{ contactPhone: "12345" }, "Not a 10-digit Indian mobile"],
            [{ contactName: "" }, "name is missing"],
            [{ amcFrom: null }, "AMC start date is missing"],
            [{ amcTo: null }, "AMC end date is missing"],
            [{ products: [] }, "AMC products is missing"],
            [{ amcFrom: "2027-04-01", amcTo: "2026-03-31" }, "before the AMC start date"],
        ];

        for (const [over, expected] of cases) {
            const [row] = rowsFor([opp(over)]);
            expect(row.errors.join(" | ")).toContain(expected);
        }
    });

    it("keeps an Opportunity that disappeared visible, and unsendable", () => {
        const rows = rowsFor([opp()], [99]);
        expect(rows).toHaveLength(2);
        expect(rows[1].errors.join(" ")).toContain("No longer in the AMC list");
        expect(rows[1].phone).toBeNull();
    });

    it("flags two selected Opportunities giving the same customer the same message", () => {
        const rows = rowsFor([opp({ id: 1 }), opp({ id: 2 })]);
        expect(rows[1].duplicateOf).toBe(rows[0].rowNumber);
    });

    it("keeps the old default AMC template for spreadsheets", () => {
        expect(defaultTemplates().amc).toContain("{{amc_expiry_date}}");
    });
});

describe("survey link rules", () => {

    const survey = (rowUrl, sessionUrl) => {
        const rows = buildRows(
            [{ rowNumber: 2, cells: [{ text: "Asha" }, { text: "9876543210" }, { text: rowUrl }] }],
            {
                mapping: { name: 0, phone: 1, survey_url: 2 }, extras: [], type: "survey",
                template: defaultTemplates().survey, countryCode: "91", surveyUrl: sessionUrl, edits: {},
            });
        return rows[0];
    };

    it("uses the configured default when the row has none", () => {
        const row = survey("", "https://forms.gle/Abc123");
        expect(row.errors).toEqual([]);
        expect(row.message).toContain("https://forms.gle/Abc123");
        expect(row.message).not.toMatch(/\{\{|\}\}/);
    });

    it("prefers the row's own link over the default", () => {
        const row = survey("https://forms.gle/RowOwn", "https://forms.gle/Default");
        expect(row.message).toContain("https://forms.gle/RowOwn");
        expect(row.message).not.toContain("Default");
    });

    it("refuses to send without any link", () => {
        const row = survey("", "");
        expect(row.errors.join(" ")).toContain("Survey URL is missing");
    });

    it("refuses a link that is not a web address, in a row or as the default", () => {
        expect(survey("javascript:alert(1)", "").errors.join(" ")).toContain("http");
        expect(survey("", "forms.gle/abc").errors.join(" ")).toContain("http");
    });

    it("refuses the Google Forms editor link", () => {
        const edit = "https://docs.google.com/forms/d/1FAIpQLSdExample/edit";
        expect(surveyUrlProblem(edit)).toContain("editor link");
        expect(survey("", edit).errors.join(" ")).toContain("editor link");
        expect(survey(edit, "https://forms.gle/Abc").errors.join(" ")).toContain("editor link");
    });

    it("accepts responder links", () => {
        expect(surveyUrlProblem("https://docs.google.com/forms/d/e/1FAIpQLSdExample/viewform?usp=sf_link")).toBe("");
        expect(surveyUrlProblem("https://forms.gle/Abc123")).toBe("");
        // behaviour that already existed for CSV uploads
        expect(surveyUrlProblem("https://example.com/my-survey")).toBe("");
    });
});

describe("keeping work across a re-read", () => {

    const rowsOf = (opps) => buildAmcSheet(opps).file.sheets[0].rows.slice(1);

    it("keeps edits and 'opened' only for Opportunities whose data is unchanged", () => {
        const before = rowsOf([opp({ id: 1 }), opp({ id: 2 })]);
        const after = rowsOf([opp({ id: 2 }), opp({ id: 1, amcTo: "2028-01-01" })]); // reordered, 1 changed

        const kept = carryOver(before, after, { 2: "edit one", 3: "edit two" }, { "amc:2": "k1", "amc:3": "k2" });

        // Opportunity 2 moved from row 3 to row 2; Opportunity 1 changed
        expect(kept.edits).toEqual({ 2: "edit two" });
        expect(kept.opened).toEqual({ "amc:2": "k2" });
        expect(kept.changed).toBe(1);
    });

    it("drops work for an Opportunity that is no longer there", () => {
        const before = rowsOf([opp({ id: 1 })]);
        const kept = carryOver(before, [], { 2: "x" }, {});
        expect(kept.edits).toEqual({});
        expect(kept.changed).toBe(1);
    });
});
