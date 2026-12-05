import { formatDate } from "./formatDate";

// AMC (Annual Maintenance Contract) period helpers. The two dates live on the
// Lead as ISO yyyy-MM-dd strings; Opportunities and Customers read them from
// their linked Lead. Nothing here converts through Date/UTC - formatDate builds
// a local date from the parts, so no timezone can shift a day.

export const AMC_RANGE_MESSAGE = "AMC To Date cannot be earlier than AMC From Date.";

// The error to show when both dates are set and the end is before the start,
// else "". ISO strings compare correctly as plain text.
export function amcRangeError(from, to) {
    return from && to && to < from ? AMC_RANGE_MESSAGE : "";
}

// "01/04/2026 – 31/03/2027"; a lone date is labelled so the missing one is never
// implied; "-" when there is neither.
export function formatAmcPeriod(from, to) {
    if (from && to) {
        return `${formatDate(from)} – ${formatDate(to)}`;
    }
    if (from) {
        return `From ${formatDate(from)}`;
    }
    if (to) {
        return `Until ${formatDate(to)}`;
    }
    return "-";
}
