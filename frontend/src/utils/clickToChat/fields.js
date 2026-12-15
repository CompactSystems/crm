// The spreadsheet fields the module understands, and header suggestions.

// key is also the template placeholder ({{key}}), except for phone.
// aliases are in tiers: the first tier with exactly one matching header wins;
// two matches in a tier means we suggest nothing and ask the employee.
export const FIELDS = [
    {
        key: "name", label: "Contact person's name",
        aliases: [["contact person", "contact person name", "contact name", "person name"], ["customer name", "name"]],
    },
    {
        key: "phone", label: "Mobile number",
        aliases: [["mobile", "mobile number", "mobile no", "contact number", "contact no"], ["phone", "phone number", "phone no"]],
    },
    {
        key: "complaint_number", label: "Complaint number",
        aliases: [["complaint no", "complaint number", "ticket no", "ticket number", "complaint id", "ticket id"]],
    },
    {
        key: "date", label: "Complaint date", type: "date",
        aliases: [["complaint date", "created date", "registration date", "registered date"], ["date"]],
    },
    {
        key: "time", label: "Complaint time", type: "time",
        aliases: [["complaint time", "created time", "registration time", "registered time"], ["time"]],
    },
    // Deliberately separate from the complaint date/time, with no fallback to
    // them: a closure message must never quote the registration date.
    {
        key: "closed_date", label: "Closure date", type: "date",
        aliases: [["closed date", "closure date", "closing date", "close date", "resolved date", "resolution date"]],
    },
    {
        key: "closed_time", label: "Closure time", type: "time",
        aliases: [["closed time", "closure time", "closing time", "close time", "resolved time", "resolution time"]],
    },
    {
        key: "company", label: "Customer / company name",
        aliases: [["company", "company name", "organisation", "organization", "organisation name", "organization name"]],
    },
    {
        key: "amc_expiry_date", label: "AMC expiry date", type: "date",
        aliases: [["amc expiry", "amc expiry date", "amc end date", "amc due date"]],
    },
    {
        key: "amc_from", label: "AMC start date", type: "date",
        aliases: [["amc from", "amc from date", "amc start", "amc start date"]],
    },
    {
        key: "amc_to", label: "AMC end date", type: "date",
        aliases: [["amc to", "amc to date"]],
    },
    {
        key: "amc_products", label: "AMC products",
        aliases: [["amc products", "amc product"]],
    },
    {
        key: "survey_url", label: "Survey URL",
        aliases: [["survey url", "survey link", "feedback url", "feedback link"]],
    },
    {
        key: "status", label: "Complaint status",
        aliases: [["status", "complaint status", "ticket status"]],
    },
];

const normalize = (header) => String(header ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// "Engineer Name" -> "engineer_name", for {{engineer_name}}.
export const slug = (header) => normalize(header).replace(/ /g, "_");

// headers: array of strings. Returns { fieldKey: columnIndex }.
export function suggestMapping(headers) {

    const names = headers.map(normalize);
    const mapping = {};
    const used = new Set();

    for (const field of FIELDS) {
        for (const tier of field.aliases) {
            const matches = names
                .map((name, index) => (tier.includes(name) && !used.has(index) ? index : -1))
                .filter((index) => index >= 0);
            if (matches.length > 1) break;
            if (matches.length === 1) {
                mapping[field.key] = matches[0];
                used.add(matches[0]);
                break;
            }
        }
    }

    return mapping;
}

// Every column can be used as a placeholder named after its header. Built-in
// names always mean the mapped field, and a header that appears twice is left
// out because it is unclear which column is meant.
export function extraVariables(headers) {

    const reserved = new Set(FIELDS.map((f) => f.key));
    const slugs = headers.map(slug);

    return slugs
        .map((key, index) => ({ key, index }))
        .filter(({ key }) => key && !reserved.has(key) && slugs.indexOf(key) === slugs.lastIndexOf(key));
}
