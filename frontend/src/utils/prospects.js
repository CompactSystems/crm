// Shared constants and helpers for the Prospects pages.

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export const OUTREACH_STATUSES = [
    { value: "UNCONTACTED", label: "Uncontacted" },
    { value: "CONTACTED", label: "Contacted" },
    { value: "INTERESTED", label: "Interested" },
    { value: "NOT_INTERESTED", label: "Not interested" },
    { value: "UNRESPONSIVE", label: "Unresponsive" },
];

export const OUTREACH_CHANNELS = [
    { value: "EMAIL", label: "Email" },
    { value: "PHONE", label: "Phone call" },
    { value: "LINKEDIN", label: "LinkedIn" },
    { value: "WHATSAPP", label: "WhatsApp" },
    { value: "MEETING", label: "Meeting" },
    { value: "OTHER", label: "Other" },
];

// Imported links come from third-party files: only web addresses are ever made
// clickable (never javascript:, data: and the like). Returns null otherwise.
export function safeExternalUrl(value) {

    const text = (value || "").trim();

    if (!text || /\s/.test(text)) {
        return null;
    }

    if (/^https?:\/\//i.test(text)) {
        return text;
    }

    // "www.example.com/x" or "linkedin.com/in/x" - no scheme at all
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(text) ? `https://${text}` : null;

}

// The route of a CRM record a duplicate check matched, or null (file rows).
export function recordPath(match) {

    const base = {
        PROSPECT: "/prospects",
        LEAD: "/leads",
        CUSTOMER: "/customers",
        OPPORTUNITY: "/opportunities",
    }[match.source];

    return base ? `${base}/${match.id}` : null;

}

export function matchLabel(match) {
    return match.source === "FILE_ROW"
        ? `Row ${match.id} of this file`
        : `${match.source.charAt(0)}${match.source.slice(1).toLowerCase()} #${match.id}`;
}

export function errorMessage(error, fallback) {

    if (error?.response?.status === 403) {
        return "Only administrators can use Prospects.";
    }

    return error?.response?.data?.message || fallback;

}

// The file's bytes as base64, which is how the import endpoints take it.
export function readAsBase64(file) {

    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
        reader.onerror = () => reject(new Error("The file could not be read."));
        reader.readAsDataURL(file);
    });

}
