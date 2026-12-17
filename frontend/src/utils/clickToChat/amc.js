// AMC reminders built from CRM Opportunities (the AMC source employee's) rather
// than from a spreadsheet. Pure: the Opportunities are turned into the same
// "sheet" the spreadsheet reader produces, so everything after that - phone
// checks, the opt-out lookup, previews, edits, opening chats - is the one
// existing flow, with no second implementation to keep in step.

export const AMC_CRM_TEMPLATE = [
    "Dear {{name}},",
    "",
    "This is a reminder regarding your AMC with Compact Systems for {{amc_products}}.",
    "",
    "Your AMC is valid from {{amc_from}} to {{amc_to}}.",
    "",
    "Please contact Compact Systems to discuss renewal and any assistance you may require.",
    "",
    "Regards,",
    "Compact Systems",
].join("\n");

// Column order of the sheet built below; the mapping refers to these.
const COLUMNS = ["Contact person name", "Mobile number", "Opportunity", "Company name", "AMC from", "AMC to", "AMC products"];

export const AMC_CRM_MAPPING = {
    name: 0, phone: 1, complaint_number: 2, company: 3, amc_from: 4, amc_to: 5, amc_expiry_date: 5, amc_products: 6,
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December"];

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// "2027-03-31" -> "31 March 2027". Cut apart as text: new Date("2027-03-31") is
// midnight UTC and can show as the previous day. "" for anything that is not a
// real calendar date.
export function formatAmcDate(iso) {

    const match = ISO_DATE.exec(String(iso ?? ""));

    if (!match) return "";

    const [, year, month, day] = match.map(Number);
    const check = new Date(Date.UTC(year, month - 1, day));

    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
        return "";
    }

    return `${day} ${MONTHS[month - 1]} ${year}`;
}

// ["A"] -> "A"; ["A","B"] -> "A and B"; ["A","B","C"] -> "A, B and C"
export function formatProducts(products) {

    const names = [...new Set((products || []).map((p) => String(p ?? "").trim()).filter(Boolean))];

    if (names.length <= 1) return names.join("");

    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// What is wrong with one Opportunity, independent of the template. Empty when
// nothing is. (Missing values are also reported by the template check; this is
// for facts a template cannot see.)
export function amcProblems(opportunity) {

    const problems = [];
    const from = opportunity.amcFrom;
    const to = opportunity.amcTo;

    if (from && !formatAmcDate(from)) problems.push("AMC start date is not a valid date");
    if (to && !formatAmcDate(to)) problems.push("AMC end date is not a valid date");

    // ISO dates compare correctly as text
    if (formatAmcDate(from) && formatAmcDate(to) && to < from) {
        problems.push("AMC end date is before the AMC start date");
    }

    return problems;
}

// opportunities: AmcOpportunityResponse[]; missingIds: ids that could not be
// loaded again. -> { file, mapping } shaped like the spreadsheet flow's file.
export function buildAmcSheet(opportunities, missingIds = []) {

    const cell = (text) => ({ text: String(text ?? "") });

    const header = { rowNumber: 1, cells: COLUMNS.map(cell) };

    const rows = opportunities.map((o, index) => ({
        rowNumber: index + 2,
        opportunityId: o.id,
        problems: amcProblems(o),
        cells: [
            cell(o.contactName?.trim()),
            cell(o.contactPhone?.trim()),
            cell(o.reference || `Opportunity ${o.id}`),
            cell(o.companyName?.trim()),
            cell(formatAmcDate(o.amcFrom)),
            cell(formatAmcDate(o.amcTo)),
            cell(formatProducts(o.products)),
        ],
    }));

    // Never silently dropped: the employee sees that it is gone, and why.
    const gone = missingIds.map((id, index) => ({
        rowNumber: opportunities.length + index + 2,
        opportunityId: id,
        problems: ["No longer in the AMC list (deleted, reassigned or no longer accessible)"],
        cells: COLUMNS.map(() => cell("")),
    }));

    return {
        file: {
            name: "CRM AMC Opportunities", isCsv: true, skippedSheets: [],
            sheets: [{ name: "AMC", rows: [header, ...rows, ...gone] }],
        },
        mapping: { ...AMC_CRM_MAPPING },
    };
}

// How long loaded CRM data is trusted before it is read again, ahead of opening
// a chat (same idea as the opt-out answer's 5 minutes).
export const AMC_DATA_MAX_AGE_MS = 10 * 60 * 1000;

// While the page is open and visible the chosen records are re-read once they
// are this old, so they are normally fresh by the time anyone clicks Open.
export const AMC_AUTO_REFRESH_MS = 8 * 60 * 1000;

const sameData = (a, b) => JSON.stringify([a.cells.map((c) => c.text), a.problems]) ===
    JSON.stringify([b.cells.map((c) => c.text), b.problems]);

// After a re-read: what the employee did to a message (an edit, or having
// opened its chat) stays only for an Opportunity whose data is unchanged.
// Anything else was written for old data, so it is dropped.
// edits: { [rowNumber]: text } (AMC type); opened: { "amc:<row>": chatKey }.
// idKey: which row property holds the CRM record's id (the follow-up reminders
// use "followUpId").
export function carryOver(oldRows, newRows, edits, opened, type = "amc", idKey = "opportunityId") {

    const kept = { edits: {}, opened: {}, changed: 0 };
    const fresh = new Map(newRows.filter((r) => r[idKey] != null).map((r) => [r[idKey], r]));

    for (const old of oldRows.filter((r) => r[idKey] != null)) {

        const now = fresh.get(old[idKey]);

        if (!now || !sameData(old, now)) {
            if (edits[old.rowNumber] !== undefined || opened[`${type}:${old.rowNumber}`] !== undefined) kept.changed += 1;
            continue;
        }

        if (edits[old.rowNumber] !== undefined) kept.edits[now.rowNumber] = edits[old.rowNumber];
        if (opened[`${type}:${old.rowNumber}`] !== undefined) {
            kept.opened[`${type}:${now.rowNumber}`] = opened[`${type}:${old.rowNumber}`];
        }
    }

    return kept;
}
