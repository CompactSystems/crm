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
