import { useEffect, useState } from "react";

import { lookupWhatsAppConsent } from "../services/whatsappConsentService";
import { checkConsent } from "../utils/clickToChat/consent";

// waits out typing in the country-code box
const DEBOUNCE_MS = 300;

// An opt-out can arrive at any time, so an old answer is not acted on.
export const CONSENT_MAX_AGE_MS = 5 * 60 * 1000;

// Consent for the numbers currently on screen (distinct "+<digits>" strings).
// Held in memory only. Whenever the set of numbers changes, every earlier
// answer stops counting until a new one arrives.
export default function useWhatsAppConsent(phones) {

    const key = phones.join(",");

    // id only ever goes up, so going back to an earlier set of numbers still
    // asks again, and a late reply to an older request can never match.
    const [request, setRequest] = useState({ key, id: 0 });
    const [answer, setAnswer] = useState(null); // { id, statuses, problem, askedAt }

    if (request.key !== key) {
        setRequest({ key, id: request.id + 1 });
    }

    useEffect(() => {

        if (!request.key) {
            return undefined;
        }

        let current = true;

        const timer = setTimeout(async () => {
            // Age counts from when we asked: with many batches, the first
            // answer is already old when the last one arrives.
            const askedAt = Date.now();
            const result = await checkConsent(request.key.split(","), lookupWhatsAppConsent, () => current);
            if (current) {
                setAnswer({ ...result, id: request.id, askedAt });
            }
        }, DEBOUNCE_MS);

        return () => {
            current = false;
            clearTimeout(timer);
        };

    }, [request]);

    const fresh = request.key === key && answer?.id === request.id ? answer : null;

    return {
        statusOf: (phone) => fresh?.statuses[phone] ?? "CHECKING",
        checking: Boolean(key) && !fresh,
        problem: fresh?.problem ?? null,
        recheck: () => setRequest((r) => ({ key: r.key, id: r.id + 1 })),
        isExpired: () => {
            const age = fresh ? Date.now() - fresh.askedAt : NaN;
            // not "age > max": a missing answer or a clock set back must expire too
            return !(age >= 0 && age <= CONSENT_MAX_AGE_MS);
        },
    };
}
