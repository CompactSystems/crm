import { useCallback, useEffect, useState } from "react";

import BritishDateInput from "../inputs/BritishDateInput";
import { searchFollowUpReminders } from "../../services/whatsappMessagesService";
import { formatDateTime } from "../../utils/formatDate";

const PAGE_SIZE = 25;
const MAX_SELECTED = 200; // the server's limit for one lookup
const DEBOUNCE_MS = 300;

const STATUS_LABEL = { PENDING: "Pending", COMPLETED: "Completed", MISSED: "Missed", CANCELLED: "Cancelled" };
const STATUS_BADGE = {
    PENDING: "text-bg-primary", COMPLETED: "text-bg-success", MISSED: "text-bg-warning", CANCELLED: "text-bg-secondary",
};

// The last 10 digits, the way the CRM's phone numbers are compared elsewhere.
const phoneKey = (f) => (f.contactPhone || "").replace(/\D/g, "").slice(-10);

function failureText(error) {
    const status = error?.response?.status;
    if (status === 401) return "Your session has expired. Sign in again, then retry.";
    if (status === 403) {
        return "You need permission to view follow-ups and to send WhatsApp messages to use this list.";
    }
    return "The follow-ups could not be loaded from the CRM. Check your connection, then retry.";
}

// Choose which follow-ups to remind. Nothing is sent or opened from here:
// "Prepare messages" only hands the chosen records on for preview.
// Every follow-up the caller may see is listed (all statuses by default); the status and
// due-date filters only narrow the list. Only follow-ups the server calls eligible
// (pending, with a phone number) can be ticked; the others show the reason.
export default function FollowUpPicker({ onUse, busy = false }) {

    const [search, setSearch] = useState("");
    const [query, setQuery] = useState("");
    const [status, setStatus] = useState(""); // "" = all statuses
    const [dueFrom, setDueFrom] = useState("");
    const [dueTo, setDueTo] = useState("");
    const [page, setPage] = useState(0);
    const [attempt, setAttempt] = useState(0);
    // The newest answer, tagged with the request it belongs to: "loading" is
    // simply "no answer for the current request yet".
    const [answer, setAnswer] = useState(null); // { key, data, error }
    const [selected, setSelected] = useState(() => new Map()); // id -> follow-up
    const [limitNotice, setLimitNotice] = useState(false);

    // waits out typing
    useEffect(() => {
        const timer = setTimeout(() => { setQuery(search.trim()); setPage(0); }, DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [search]);

    // an inverted range is not sent: the fields say what is wrong instead
    const rangeError = dueFrom && dueTo && dueTo < dueFrom;
    const requestKey = `${query}|${status}|${dueFrom}|${dueTo}|${page}|${attempt}`;

    useEffect(() => {

        let current = true;

        if (rangeError) return undefined;

        searchFollowUpReminders({ search: query, status, dueFrom, dueTo, page, size: PAGE_SIZE })
            .then((data) => current && setAnswer({ key: requestKey, data, error: "" }))
            .catch((e) => current && setAnswer({ key: requestKey, data: null, error: failureText(e) }));

        return () => { current = false; };

    }, [query, status, dueFrom, dueTo, rangeError, page, requestKey]);

    const loading = !rangeError && answer?.key !== requestKey;
    const data = rangeError ? null : answer?.data ?? null;
    const error = loading || rangeError ? "" : answer?.error ?? "";

    const toggle = useCallback((f) => {
        setLimitNotice(false);
        setSelected((previous) => {
            const next = new Map(previous);
            if (next.has(f.id)) next.delete(f.id);
            else if (next.size >= MAX_SELECTED) setLimitNotice(true);
            else next.set(f.id, f);
            return next;
        });
    }, []);

    const rows = data?.content ?? [];
    const selectable = rows.filter((f) => f.eligible);
    const allShown = selectable.length > 0 && selectable.every((f) => selected.has(f.id));

    function toggleShown() {
        setLimitNotice(false);
        setSelected((previous) => {
            const next = new Map(previous);
            if (allShown) selectable.forEach((f) => next.delete(f.id));
            else {
                for (const f of selectable) {
                    if (next.size >= MAX_SELECTED) { setLimitNotice(true); break; }
                    next.set(f.id, f);
                }
            }
            return next;
        });
    }

    // Several follow-ups for one number: shown on the rows, and counted for the selection.
    const shownPhones = rows.reduce((m, f) => (phoneKey(f) ? m.set(phoneKey(f), (m.get(phoneKey(f)) || 0) + 1) : m), new Map());

    const chosen = [...selected.values()];
    const chosenPhones = chosen.reduce((m, f) => (phoneKey(f) ? m.set(phoneKey(f), (m.get(phoneKey(f)) || 0) + 1) : m), new Map());
    const sharedNumbers = [...chosenPhones.values()].filter((n) => n > 1).length;

    return (
        <>
            <div className="d-flex gap-2 flex-wrap align-items-center mb-3">
                <input
                    type="search" className="form-control flex-grow-1" style={{ maxWidth: "32rem" }}
                    aria-label="Search follow-ups"
                    placeholder="Search customer, contact, phone, follow-up or notes"
                    value={search} onChange={(e) => setSearch(e.target.value)}
                />
                <select
                    className="form-select" style={{ maxWidth: "11rem" }} aria-label="Filter by status"
                    value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}
                >
                    <option value="">All statuses</option>
                    {Object.entries(STATUS_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                <div className="d-flex align-items-center gap-1">
                    <span className="small text-muted">Due</span>
                    <div style={{ width: "10.5rem" }}>
                        <BritishDateInput
                            aria-label="Due from" value={dueFrom} max={dueTo || undefined}
                            onChange={(e) => { setDueFrom(e.target.value); setPage(0); }}
                        />
                    </div>
                    <span className="small text-muted">to</span>
                    <div style={{ width: "10.5rem" }}>
                        <BritishDateInput
                            aria-label="Due to" value={dueTo} min={dueFrom || undefined}
                            onChange={(e) => { setDueTo(e.target.value); setPage(0); }}
                        />
                    </div>
                </div>
                {(status || dueFrom || dueTo) && (
                    <button
                        type="button" className="btn btn-link btn-sm"
                        onClick={() => { setStatus(""); setDueFrom(""); setDueTo(""); setPage(0); }}
                    >
                        Clear filters
                    </button>
                )}
                <button
                    type="button" className="btn btn-outline-secondary" disabled={loading}
                    onClick={() => setAttempt((a) => a + 1)}
                >
                    Refresh
                </button>
            </div>

            {loading && <div className="alert alert-info py-2" role="status">Loading follow-ups...</div>}

            {error && (
                <div className="alert alert-danger py-2 d-flex justify-content-between align-items-center" role="alert">
                    <span>{error}</span>
                    <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => setAttempt((a) => a + 1)}>
                        Retry
                    </button>
                </div>
            )}

            {rangeError && (
                <div className="alert alert-warning py-2" role="alert">The due-date range ends before it starts.</div>
            )}

            {data && !loading && rows.length === 0 && (
                <div className="alert alert-light border" role="status">
                    {query || status || dueFrom || dueTo
                        ? "No follow-ups match these filters."
                        : "You have no follow-ups yet."}
                </div>
            )}

            {rows.length > 0 && (
                <div className="table-responsive">
                    <table className="table table-sm table-hover align-middle" aria-label="Follow-ups">
                        <thead className="table-light">
                            <tr>
                                <th>
                                    <input
                                        type="checkbox" className="form-check-input" aria-label="Select all shown"
                                        checked={allShown} disabled={selectable.length === 0} onChange={toggleShown}
                                    />
                                </th>
                                <th>Customer</th>
                                <th>Contact</th>
                                <th>Phone</th>
                                <th>Follow-up</th>
                                <th>Due</th>
                                <th>Status</th>
                                <th>Your notes (not sent)</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((f) => {
                                const label = `${f.companyName || f.contactName || "follow-up"} (${f.id})`;
                                const others = (shownPhones.get(phoneKey(f)) || 0) - 1;
                                return (
                                    <tr key={f.id} className={selected.has(f.id) ? "table-active" : undefined}>
                                        <td>
                                            <input
                                                type="checkbox" className="form-check-input"
                                                aria-label={`Select ${label}`}
                                                checked={selected.has(f.id)} disabled={!f.eligible} onChange={() => toggle(f)}
                                            />
                                        </td>
                                        <td>{f.companyName || "-"}</td>
                                        <td>{f.contactName || "-"}</td>
                                        <td className="text-nowrap">{f.contactPhone || "-"}</td>
                                        <td className="small">
                                            {f.opportunityTitle || f.activityType || `#${f.id}`}
                                            {f.opportunityTitle && f.activityType && (
                                                <div className="text-muted">{f.activityType}</div>
                                            )}
                                            {!f.eligible && <div className="text-danger">{f.ineligibleReason}</div>}
                                            {others > 0 && (
                                                <div className="text-warning-emphasis">
                                                    {others} other follow-up{others > 1 ? "s" : ""} for this number are listed
                                                </div>
                                            )}
                                        </td>
                                        <td className="small text-nowrap">{formatDateTime(f.scheduledDate)}</td>
                                        <td className="small">
                                            <span className={`badge ${STATUS_BADGE[f.status] || "text-bg-light border"}`}>
                                                {STATUS_LABEL[f.status] || f.status || "-"}
                                            </span>
                                        </td>
                                        <td className="small text-break" style={{ maxWidth: "18rem" }}>
                                            {f.remarks
                                                ? (f.remarks.length > 120 ? `${f.remarks.slice(0, 120)}...` : f.remarks)
                                                : "-"}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {data && (
                <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
                    <span className="small text-muted" data-testid="fu-total">
                        {data.totalElements} follow-up{data.totalElements === 1 ? "" : "s"} in total
                        {" "}({selectable.length} of {rows.length} shown can be selected: only pending ones with a phone number)
                    </span>
                    {data.totalPages > 1 && (
                        <div className="d-flex align-items-center gap-2">
                            <button
                                type="button" className="btn btn-outline-secondary btn-sm"
                                disabled={loading || page === 0} onClick={() => setPage(page - 1)}
                            >
                                Previous
                            </button>
                            <span className="small">Page {page + 1} of {data.totalPages}</span>
                            <button
                                type="button" className="btn btn-outline-secondary btn-sm"
                                disabled={loading || page >= data.totalPages - 1} onClick={() => setPage(page + 1)}
                            >
                                Next
                            </button>
                        </div>
                    )}
                </div>
            )}

            {limitNotice && (
                <div className="alert alert-warning py-2" role="alert">
                    At most {MAX_SELECTED} follow-ups can be prepared at once.
                </div>
            )}

            {sharedNumbers > 0 && (
                <div className="alert alert-warning py-2" role="alert">
                    {sharedNumbers} phone number{sharedNumbers > 1 ? "s are" : " is"} on more than one selected
                    follow-up. That customer would get more than one message - untick the ones you do not need.
                </div>
            )}

            <div className="d-flex align-items-center gap-3">
                <button
                    type="button" className="btn btn-primary" disabled={chosen.length === 0 || busy}
                    onClick={() => onUse(chosen.map((f) => f.id))}
                >
                    Prepare {chosen.length || ""} message{chosen.length === 1 ? "" : "s"}
                </button>
                <span className="small text-muted" data-testid="fu-selected-count">
                    {chosen.length} selected. Nothing is sent: you review each message first.
                </span>
                {chosen.length > 0 && (
                    <button type="button" className="btn btn-link btn-sm" onClick={() => setSelected(new Map())}>
                        Clear selection
                    </button>
                )}
            </div>
        </>
    );
}
