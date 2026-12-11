import { describe, expect, it, vi } from "vitest";

import { BATCH_SIZE, checkConsent, mayOpen, readLookup } from "../clickToChat/consent";

const numbers = (n) => Array.from({ length: n }, (_, i) => `+9197${String(i).padStart(8, "0")}`);
const optedIn = (batch) => Promise.resolve({ results: batch.map((phone) => ({ phone, status: "OPTED_IN" })) });

describe("consent rules", () => {

    it("opens a complete row that is opted in, or has no consent record", () => {
        for (const consent of ["OPTED_IN", "UNKNOWN"]) {
            expect(mayOpen({ errors: [], consent })).toBe(true);
            expect(mayOpen({ errors: ["missing"], consent })).toBe(false);
        }
    });

    it("blocks an opt-out and everything that was not successfully checked", () => {
        for (const consent of ["OPTED_OUT", "UNSUPPORTED", "CHECK_FAILED", "CHECKING", "ALLOWED", null, undefined]) {
            expect(mayOpen({ errors: [], consent })).toBe(false);
        }
    });

    it("accepts only an answer covering exactly the numbers asked about", () => {
        const answer = (...pairs) => ({ results: pairs.map(([phone, status]) => ({ phone, status })) });
        const asked = ["+1", "+2"];
        expect(readLookup(answer(["+2", "UNKNOWN"], ["+1", "OPTED_IN"]), asked))
            .toEqual({ "+1": "OPTED_IN", "+2": "UNKNOWN" });
        for (const bad of [
            answer(["+1", "OPTED_IN"]),
            answer(["+1", "OPTED_IN"], ["+1", "OPTED_IN"]),
            answer(["+1", "OPTED_IN"], ["+3", "OPTED_IN"]),
            answer(["+1", "OPTED_IN"], ["+2", "CHECK_FAILED"]),
            answer(["+1", "OPTED_IN"], ["+2", "UNKNOWN"], ["+3", "UNKNOWN"]),
            { results: [null, null] },
            {},
            null,
        ]) {
            expect(readLookup(bad, asked)).toBeNull();
        }
    });

    it("asks in batches of 500", async () => {
        const lookup = vi.fn(optedIn);
        const { statuses, problem } = await checkConsent(numbers(1200), lookup);
        expect(lookup.mock.calls.map(([batch]) => batch.length)).toEqual([BATCH_SIZE, BATCH_SIZE, 200]);
        expect(Object.values(statuses).filter((s) => s === "OPTED_IN")).toHaveLength(1200);
        expect(problem).toBeNull();
    });

    it.each([
        ["fails", () => Promise.reject(new Error("Network Error"))],
        ["comes back short", () => Promise.resolve({ results: [] })],
    ])("approves nothing when a later batch %s", async (name, second) => {
        const lookup = vi.fn(optedIn).mockImplementationOnce(optedIn).mockImplementationOnce(second);
        const { statuses, problem } = await checkConsent(numbers(1200), lookup);
        expect(lookup).toHaveBeenCalledTimes(2);
        expect(Object.values(statuses)).toHaveLength(1200);
        expect(new Set(Object.values(statuses))).toEqual(new Set(["CHECK_FAILED"]));
        expect(problem).toBeTruthy();
    });

    it("says how long to wait when rate limited", async () => {
        const refused = () => Promise.reject({ response: { status: 429, headers: { "retry-after": "420" } } });
        const { problem } = await checkConsent(numbers(1), refused);
        expect(problem).toBe("Too many opt-out checks. Wait about 7 minute(s), then retry.");
    });

    it("sends no further batches once the answer is no longer wanted", async () => {
        let wanted = true;
        const lookup = vi.fn((batch) => { wanted = false; return optedIn(batch); });
        await checkConsent(numbers(1200), lookup, () => wanted);
        expect(lookup).toHaveBeenCalledTimes(1);
    });
});
