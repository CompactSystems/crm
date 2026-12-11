// Phone numbers for WhatsApp Click to Chat. Conservative on purpose: a number
// that could mean two different things is rejected with a reason, never
// "fixed" by guessing - a wrong guess puts a customer's details in a
// stranger's chat.
//
//   +<code><number> or 00<code><number>  -> used as supplied
//   default code 91 (India):
//       9876543210      -> 919876543210   (10 digits starting 6-9)
//       09876543210     -> 919876543210   (trunk 0 removed)
//       919876543210    -> 919876543210   (code already there)
//       anything else   -> rejected
//   any other default code:
//       one leading 0 is removed, then 8-10 digits get the code added;
//       a number that already seems to start with the code is rejected.

const INDIA = "91";

const fail = (error) => ({ phone: null, error });
const ok = (phone) => ({ phone, error: null });

export function cleanCountryCode(value) {
    const code = String(value ?? "").trim().replace(/^\+/, "");
    return /^[1-9]\d{0,2}$/.test(code) ? code : "";
}

function international(digits) {
    if (!/^[1-9]\d{7,14}$/.test(digits)) {
        return fail("Not a valid international number");
    }
    // The same rule as the server: +91, then a 10-digit mobile starting 6-9.
    if (digits.startsWith(INDIA) && !/^91[6-9]\d{9}$/.test(digits)) {
        return fail("An Indian mobile needs 10 digits starting 6-9 after +91");
    }
    return ok(digits);
}

// cell: { text, number? } as produced by the spreadsheet reader.
export function normalizePhone(cell, countryCode) {

    let raw;

    if (typeof cell?.number === "number") {
        // The stored number, not the displayed text, which may be 9.19877E+11.
        if (!Number.isSafeInteger(cell.number) || cell.number <= 0) {
            return fail("Not a whole phone number");
        }
        raw = String(cell.number);
    } else {
        raw = String(cell?.text ?? "").trim();
    }

    if (!raw) {
        return fail("Mobile number is missing");
    }

    if (!/^\+?[\d\s().-]+$/.test(raw) || /\.0+$/.test(raw)) {
        return fail("Mobile number has unexpected characters, or more than one number");
    }

    const digits = raw.replace(/\D/g, "");

    if (raw.startsWith("+")) {
        return international(digits);
    }

    if (digits.startsWith("00")) {
        return international(digits.slice(2));
    }

    const code = cleanCountryCode(countryCode);

    if (!code) {
        return fail("Set a default country code, or write the number with +");
    }

    if (code === INDIA) {
        if (/^[6-9]\d{9}$/.test(digits)) return ok(INDIA + digits);
        if (/^0[6-9]\d{9}$/.test(digits)) return ok(INDIA + digits.slice(1));
        if (/^91[6-9]\d{9}$/.test(digits)) return ok(digits);
        return fail("Not a 10-digit Indian mobile. For another country, write it with + and the country code");
    }

    const hasTrunkZero = digits.startsWith("0");
    const national = hasTrunkZero ? digits.slice(1) : digits;

    if (!hasTrunkZero && national.startsWith(code) && national.length >= 10) {
        return fail("Unclear whether the country code is included. Write it with +");
    }

    if (!/^[1-9]\d{7,9}$/.test(national)) {
        return fail("Not a valid local number. Write it with + and the country code");
    }

    return ok(code + national);
}

// The only link this module ever opens.
export function buildWhatsAppUrl(phone, message) {

    if (!/^[1-9]\d{7,14}$/.test(phone)) {
        throw new Error("Invalid phone number");
    }

    // encodeURIComponent throws on half of an emoji pair; replace it instead.
    const text = String(message).replace(/\r\n?/g, "\n")
        .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");

    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
