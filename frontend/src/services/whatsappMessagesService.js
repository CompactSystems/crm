import api from "./api";

// Data for the WhatsApp Messages page (backend WhatsAppMessagesController).
// All of it needs WHATSAPP_SEND and is read-only.

// { surveyUrl, surveyUrlProblem, amcSourceName }
export const getWhatsAppMessagesConfig = async () => (await api.get("/whatsapp-messages/config")).data;

// The AMC Opportunities (those of the CRM's AMC source employee), one page.
// -> { sourceAvailable, sourceName, sourceMessage, content, page, size, totalElements, totalPages }
export const searchAmcOpportunities = async ({ search, page = 0, size = 25 } = {}) =>
    (await api.get("/whatsapp-messages/amc-opportunities", {
        params: { search: search || undefined, page, size },
    })).data;

// The current state of chosen ones (ids go in the body, at most 200).
// -> { sourceAvailable, content, missingIds, ... }
export const lookupAmcOpportunities = async (ids) =>
    (await api.post("/whatsapp-messages/amc-opportunities/lookup", { ids })).data;

// The caller's follow-ups for "Follow-up Reminders from CRM" (needs WHATSAPP_SEND and
// FOLLOWUP_VIEW; the server shows the narrower of the two scopes). Every status unless
// `status` is given; dueFrom / dueTo are yyyy-mm-dd. These only narrow the list.
// -> { content, page, size, totalElements, totalPages }
export const searchFollowUpReminders = async ({ search, status, dueFrom, dueTo, page = 0, size = 25 } = {}) =>
    (await api.get("/whatsapp-messages/followups", {
        params: {
            search: search || undefined, status: status || undefined,
            dueFrom: dueFrom || undefined, dueTo: dueTo || undefined, page, size,
        },
    })).data;

// The current state of chosen follow-ups, whatever their status now (ids in the body, at most 200).
// -> { content, missingIds, ... }
export const lookupFollowUpReminders = async (ids) =>
    (await api.post("/whatsapp-messages/followups/lookup", { ids })).data;
