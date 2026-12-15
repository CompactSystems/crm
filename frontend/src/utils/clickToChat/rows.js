// Turns spreadsheet rows into reviewable messages. Pure: nothing is stored,
// logged or sent from here.

import { FIELDS } from "./fields";
import { normalizePhone } from "./phone";
import {
    fieldForPlaceholder, fillTemplate, hasBrokenPlaceholder, placeholdersIn, surveyUrlProblem,
} from "./templates";

export const MAX_MESSAGE_LENGTH = 4000;

const FIELD_BY_KEY = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

// "04/05/2026 14:30" or "2026-05-04T14:30:00": one text column holding both.
const DATE_AND_TIME = /^(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})(?:\s+|T)(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp][Mm])?)$/;

// { value, invalid } for one field of one row. Excel numbers in a date/time
// field use the parts worked out by the reader. Typed text is never re-parsed
// or reordered, so 03/04/2026 reaches the customer exactly as the export wrote
// it; a combined date-and-time is only cut into its two halves.
export function fieldValue(cell, type) {

    if (!cell) return { value: "", invalid: false };

    if ((type === "date" || type === "time") && typeof cell.number === "number") {
        return cell[type] ? { value: cell[type], invalid: false } : { value: "", invalid: true };
    }

    const text = String(cell.text ?? "").trim();
    const both = type === "date" || type === "time" ? DATE_AND_TIME.exec(text) : null;

    if (both) {
        return { value: type === "date" ? both[1] : both[2], invalid: false };
    }

    return { value: text, invalid: false };
}

// The fields the current template needs, as { placeholder, field } pairs.
export function templateNeeds(template, type) {
    return placeholdersIn(template).map((placeholder) => ({
        placeholder,
        field: fieldForPlaceholder(placeholder, type),
    }));
}

// Placeholders that nothing can fill: no mapped column and no session value.
export function unavailablePlaceholders({ template, type, mapping, extras, surveyUrl }) {
    const extraKeys = new Set(extras.map((e) => e.key));
    return templateNeeds(template, type).filter(({ placeholder, field }) => {
        if (mapping[field] != null || extraKeys.has(placeholder)) return false;
        return !(field === "survey_url" && surveyUrl.trim());
    });
}

function buildRow(source, options) {

    const { mapping, extras, type, template, countryCode, surveyUrl, edit } = options;
    const cellFor = (key) => (mapping[key] != null ? source.cells[mapping[key]] : undefined);
    const text = (key) => fieldValue(cellFor(key), FIELD_BY_KEY[key]?.type).value;

    const phoneCell = cellFor("phone");
    const { phone, error: phoneError } = normalizePhone(phoneCell, countryCode);

    const values = {};
    const templateErrors = [];

    for (const { placeholder, field } of templateNeeds(template, type)) {

        const definition = FIELD_BY_KEY[field];
        const extra = extras.find((e) => e.key === placeholder);
        const label = definition?.label || `{{${placeholder}}}`;
        let result;

        if (definition) {
            result = fieldValue(cellFor(field), definition.type);
        } else if (extra) {
            result = fieldValue(source.cells[extra.index]);
        } else {
            templateErrors.push(`No column for {{${placeholder}}}`);
            continue;
        }

        let { value } = result;

        if (field === "survey_url") {
            value = value || surveyUrl.trim();
            const problem = value ? surveyUrlProblem(value) : "";
            if (problem) {
                templateErrors.push(problem);
                continue;
            }
        }

        if (result.invalid) {
            templateErrors.push(`${label} is not a valid ${definition.type}`);
        } else if (!value) {
            templateErrors.push(definition && mapping[field] == null && field !== "survey_url"
                ? `No column mapped for ${label}`
                : `${label} is missing`);
        } else {
            values[placeholder] = value;
        }
    }

    if (hasBrokenPlaceholder(template)) {
        templateErrors.push("The template has an incomplete {{placeholder}}");
    }

    const edited = edit !== undefined;
    const message = edited ? edit : fillTemplate(template, values);

    // A message the employee has rewritten no longer depends on the template's
    // columns - but it still may not contain leftover braces.
    const messageErrors = edited
        ? (/\{\{|\}\}/.test(edit) ? ["The edited message still contains {{ }}"] : [])
        : templateErrors;

    // problems found before the template is even looked at (CRM rows only)
    const errors = [...(source.problems || []), ...(phoneError ? [phoneError] : []), ...messageErrors];

    if (!message.trim()) errors.push("The message is empty");
    if (message.length > MAX_MESSAGE_LENGTH) errors.push(`The message is longer than ${MAX_MESSAGE_LENGTH} characters`);

    return {
        rowNumber: source.rowNumber,
        name: text("name"),
        company: text("company"),
        complaintNumber: text("complaint_number"),
        phone,
        phoneText: String(phoneCell?.text ?? ""),
        message,
        edited,
        errors,
        duplicateOf: null,
    };
}

// edits: { [rowNumber]: text } for the current message type.
export function buildRows(sourceRows, { edits = {}, ...options }) {

    const firstSeen = new Map();

    return sourceRows.map((source) => {

        let row;

        try {
            row = buildRow(source, { ...options, edit: edits[source.rowNumber] });
        } catch {
            // One bad row must not take the rest of the batch down with it.
            row = {
                rowNumber: source.rowNumber, name: "", company: "", complaintNumber: "",
                phone: null, phoneText: "", message: "", edited: false,
                errors: ["This row could not be read"], duplicateOf: null,
            };
        }

        // Same number receiving the same text. Flagged, not removed.
        if (row.phone && row.errors.length === 0) {
            const key = `${row.phone}\n${row.message}`;
            if (firstSeen.has(key)) row.duplicateOf = firstSeen.get(key);
            else firstSeen.set(key, row.rowNumber);
        }

        return row;
    });
}
