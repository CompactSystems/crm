// WhatsApp consent as shown and enforced on the WhatsApp Messages page.
//
// Company decision (2026-12-11): the numbers uploaded here belong to existing
// service customers, so a number with no consent record (UNKNOWN) may be opened
// without anyone registering an opt-in first. It is still shown as "no consent
// on record", never as opted in, and nothing is written to the database.
// An opt-out always blocks, and so does anything that could not be checked.
// This applies to this page only; bulk WhatsApp still requires an opt-in.

export const CONSENT = {
    OPTED_IN: { label: "Opted in", badge: "text-bg-success", short: "opted in" },
    OPTED_OUT: { label: "Opted out - blocked", badge: "text-bg-danger", short: "opted out" },
    UNKNOWN: {
        label: "No consent on record", badge: "text-bg-warning", short: "no consent on record",
        note: "Allowed under the existing-customer policy",
    },
    UNSUPPORTED: {
        label: "Unsupported number - cannot be checked", badge: "text-bg-secondary", short: "unsupported",
        note: "Only Indian mobile numbers can be checked",
    },
    CHECK_FAILED: { label: "Check failed - opt-out not ruled out", badge: "text-bg-danger", short: "check failed" },
    CHECKING: { label: "Checking for opt-out...", badge: "text-bg-light border", short: "being checked" },
};

const SERVER_STATUSES = new Set(["OPTED_IN", "OPTED_OUT", "UNKNOWN", "UNSUPPORTED"]);

// the server's limit per request
export const BATCH_SIZE = 500;

// The one rule for enabling "Open WhatsApp": the spreadsheet row is complete
// AND the server has just said the number is opted in or has no record.
const OPENABLE = new Set(["OPTED_IN", "UNKNOWN"]);

export const mayOpen = (row) => row.errors.length === 0 && OPENABLE.has(row.consent);

// The server's answer for the numbers asked about: { phone: status }, or null
// unless it covers exactly those numbers, once each, with known statuses.
export function readLookup(data, phones) {

    const results = data?.results;

    if (!Array.isArray(results) || results.length !== phones.length) return null;

    const waiting = new Set(phones);
    const statuses = {};

    for (const result of results) {
        // delete() is false for a number not asked about, or answered twice
        if (!SERVER_STATUSES.has(result?.status) || !waiting.delete(result.phone)) return null;
        statuses[result.phone] = result.status;
    }

    return statuses;
}

function failureMessage(error) {
    const status = error?.response?.status;
    if (status === 403) return "You don't have permission to check for opt-outs. Ask an administrator.";
    if (status === 429) {
        const seconds = Number(error.response.headers?.["retry-after"]);
        const wait = seconds > 0 ? `about ${Math.ceil(seconds / 60)} minute(s)` : "a few minutes";
        return `Too many opt-out checks. Wait ${wait}, then retry.`;
    }
    return "Opt-outs could not be checked. Check your connection, then retry.";
}

// phones: distinct "+<digits>" strings. -> { statuses, problem }
// All or nothing: if any batch fails, every number is CHECK_FAILED.
// lookup: (batch) => Promise of the server response. isCurrent: false once the
// answer is no longer wanted, so the remaining batches are not sent.
export async function checkConsent(phones, lookup, isCurrent = () => true) {

    const statuses = {};
    let problem = null;

    for (let start = 0; start < phones.length && !problem && isCurrent(); start += BATCH_SIZE) {

        const batch = phones.slice(start, start + BATCH_SIZE);

        try {
            const answered = readLookup(await lookup(batch), batch);
            if (answered) Object.assign(statuses, answered);
            else problem = "The opt-out check returned an incomplete answer. Retry.";
        } catch (error) {
            problem = failureMessage(error);
        }
    }

    if (problem) {
        for (const phone of phones) statuses[phone] = "CHECK_FAILED";
    }

    return { statuses, problem };
}
