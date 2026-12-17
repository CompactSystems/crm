// Follow-up reminders built from CRM follow-ups rather than a spreadsheet. Pure:
// the follow-ups are turned into the same "sheet" the spreadsheet reader
// produces (as the AMC reminders are), so phone checks, the opt-out lookup,
// previews, edits and opening chats stay the one existing flow.
//
// What goes into a message is deliberately small. The CRM stores no
// customer-facing follow-up text: FollowUp.remarks is the employee's own note
// ("send revised quote", "customer unhappy about price"), so it is shown to the
// employee for context but is NEVER copied into a message. The generated text
// uses only the contact's name and a neutral sentence. The Opportunity title is
// an internal label, so it is not used either, and the message never claims a
// brochure, a call or anything else happened.

import { formatDateTime } from "../formatDate";

export const FOLLOWUP_TYPE = { key: "followup", label: "Follow-up Reminder" };

export const FOLLOWUP_TEMPLATE = [
    "{{greeting}}, I hope you're doing well.",
    "",
    "I'm following up on our previous interaction with Compact Systems. Please let us know if you have any questions or need any further information.",
    "",
    "Thank you.",
].join("\n");

// Column order of the sheet built below; the mapping refers to these. The
// headers of the last three become the placeholders {{greeting}},
// {{follow_up_status}} and {{scheduled_for}}.
const COLUMNS = [
    "Contact person name", "Mobile number", "Follow-up", "Company name",
    "Greeting", "Follow-up status", "Scheduled for",
];

export const FOLLOWUP_CRM_MAPPING = { name: 0, phone: 1, complaint_number: 2, company: 3 };

const text = (value) => String(value ?? "").trim();

// "Hello Ravi Kumar" - or just "Hello" when the CRM has no contact name.
export const greetingFor = (name) => (text(name) ? `Hello ${text(name)}` : "Hello");

// What tells two follow-ups of the same customer apart in the table.
export function referenceFor(f) {
    const what = text(f.opportunityTitle) || text(f.activityType) || `Follow-up ${f.id}`;
    return f.scheduledDate ? `${what} - due ${formatDateTime(f.scheduledDate)}` : what;
}

// followUps: FollowUpReminderResponse[]; missingIds: ids that could not be
// loaded again. -> { file, mapping } shaped like the spreadsheet flow's file.
export function buildFollowUpSheet(followUps, missingIds = []) {

    const cell = (value) => ({ text: text(value) });

    const header = { rowNumber: 1, cells: COLUMNS.map(cell) };

    const rows = followUps.map((f, index) => ({
        rowNumber: index + 2,
        followUpId: f.id,
        // The server decides eligibility (status, missing phone); its reason
        // blocks the row exactly like a spreadsheet error would.
        problems: f.eligible === false ? [f.ineligibleReason || "This follow-up cannot be sent a reminder"] : [],
        cells: [
            cell(f.contactName),
            cell(f.contactPhone),
            cell(referenceFor(f)),
            cell(f.companyName),
            cell(greetingFor(f.contactName)),
            cell(f.status),
            cell(f.scheduledDate ? formatDateTime(f.scheduledDate) : ""),
        ],
    }));

    // Never silently dropped: the employee sees that it is gone, and why.
    const gone = missingIds.map((id, index) => ({
        rowNumber: followUps.length + index + 2,
        followUpId: id,
        problems: ["No longer available (deleted, or outside the follow-ups you can see)"],
        cells: COLUMNS.map(() => cell("")),
    }));

    return {
        file: {
            name: "CRM Follow-ups", isCsv: true, skippedSheets: [],
            sheets: [{ name: "Follow-ups", rows: [header, ...rows, ...gone] }],
        },
        mapping: { ...FOLLOWUP_CRM_MAPPING },
    };
}
