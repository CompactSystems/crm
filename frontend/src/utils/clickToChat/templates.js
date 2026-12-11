export const MESSAGE_TYPES = [
    {
        key: "registered", label: "Complaint Registered",
        template: "Dear {{name}}, your service complaint {{complaint_number}} was registered on {{date}} at {{time}}. Regards, Compact Systems.",
    },
    {
        key: "closed", label: "Complaint Closed",
        template: "Dear {{name}}, your service complaint {{complaint_number}} was closed on {{date}} at {{time}}. Thank you, Compact Systems.",
    },
    {
        key: "amc", label: "AMC Reminder",
        template: "Dear {{name}}, this is a reminder regarding your AMC, which is due to expire on {{amc_expiry_date}}. Please contact Compact Systems for assistance.",
    },
    {
        key: "survey", label: "Customer Feedback Survey",
        template: "Dear {{name}}, we would appreciate your feedback regarding your recent service experience. Please share your feedback here: {{survey_url}}. Thank you, Compact Systems.",
    },
    { key: "custom", label: "Custom Message", template: "Dear {{name}}, " },
];

export const defaultTemplates = () => Object.fromEntries(MESSAGE_TYPES.map((t) => [t.key, t.template]));

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export function placeholdersIn(template) {
    return [...new Set([...String(template).matchAll(PLACEHOLDER)].map((m) => m[1].toLowerCase()))];
}

// "{{name}" and friends - would otherwise reach the customer as typed.
export function hasBrokenPlaceholder(template) {
    return /\{\{|\}\}/.test(String(template).replace(PLACEHOLDER, ""));
}

// In the Complaint Closed message, {{date}} and {{time}} mean the closure.
export function fieldForPlaceholder(placeholder, type) {
    if (type === "closed" && placeholder === "date") return "closed_date";
    if (type === "closed" && placeholder === "time") return "closed_time";
    return placeholder;
}

// One pass, so a cell that itself contains "{{x}}" is inserted as plain text.
// A placeholder with no value stays visible in the preview.
export function fillTemplate(template, values) {
    return String(template).replace(PLACEHOLDER, (whole, key) => values[key.toLowerCase()] || whole);
}

export function isWebUrl(value) {
    if (!/^https?:\/\/\S+$/i.test(value)) return false;
    try {
        return Boolean(new URL(value).hostname);
    } catch {
        return false;
    }
}
