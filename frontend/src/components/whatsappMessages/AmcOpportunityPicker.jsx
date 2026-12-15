import { useCallback, useEffect, useState } from "react";

import { searchAmcOpportunities } from "../../services/whatsappMessagesService";
import { formatAmcDate, formatProducts } from "../../utils/clickToChat/amc";

const PAGE_SIZE = 25;
const MAX_SELECTED = 200; // the server's limit for one lookup
const DEBOUNCE_MS = 300;

function problemsOf(o) {
    return [
        !o.contactName?.trim() && "No contact name",
        !o.contactPhone?.trim() && "No phone number",
        (!o.products || o.products.length === 0) && "No products",
        !formatAmcDate(o.amcFrom) && "No AMC start date",
        !formatAmcDate(o.amcTo) && "No AMC end date",
    ].filter(Boolean);
}

function failureText(error) {
    const status = error?.response?.status;
    if (status === 401) return "Your session has expired. Sign in again, then retry.";
    if (status === 403) return "You don't have permission to send WhatsApp messages, so the AMC list is not available to you.";
    return "The AMC Opportunities could not be loaded from the CRM. Check your connection, then retry.";
}

// Choose which AMC Opportunities to remind. Nothing is sent or opened from here:
// "Prepare messages" only hands the chosen records on for preview.
export default function AmcOpportunityPicker({ onUse, busy = false }) {

    const [search, setSearch] = useState("");
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(0);
    const [attempt, setAttempt] = useState(0);
    // The newest answer, tagged with the request it belongs to: "loading" is
    // simply "no answer for the current request yet".
    const [answer, setAnswer] = useState(null); // { key, data, error }
    const [selected, setSelected] = useState(() => new Map()); // id -> opportunity
    const [limitNotice, setLimitNotice] = useState(false);

    // waits out typing
    useEffect(() => {
        const timer = setTimeout(() => { setQuery(search.trim()); setPage(0); }, DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [search]);

    const requestKey = `${query}|${page}|${attempt}`;

    useEffect(() => {

        let current = true;

        searchAmcOpportunities({ search: query, page, size: PAGE_SIZE })
            .then((data) => current && setAnswer({ key: requestKey, data, error: "" }))
            .catch((e) => current && setAnswer({ key: requestKey, data: null, error: failureText(e) }));

        return () => { current = false; };

    }, [query, page, requestKey]);

    const loading = answer?.key !== requestKey;
    const data = answer?.data ?? null;
    const error = loading ? "" : answer?.error ?? "";

    const toggle = useCallback((o) => {
        setLimitNotice(false);
        setSelected((previous) => {
            const next = new Map(previous);
            if (next.has(o.id)) next.delete(o.id);
            else if (next.size >= MAX_SELECTED) setLimitNotice(true);
            else next.set(o.id, o);
            return next;
        });
    }, []);

    const rows = data?.content ?? [];
    const allShown = rows.length > 0 && rows.every((o) => selected.has(o.id));

    function toggleShown() {
        setLimitNotice(false);
        setSelected((previous) => {
            const next = new Map(previous);
            if (allShown) rows.forEach((o) => next.delete(o.id));
            else {
                for (const o of rows) {
                    if (next.size >= MAX_SELECTED) { setLimitNotice(true); break; }
                    next.set(o.id, o);
                }
            }
            return next;
        });
    }

    const chosen = [...selected.values()];
    const phoneCounts = chosen.reduce((m, o) => {
        const p = (o.contactPhone || "").replace(/\D/g, "").slice(-10);
        return p ? m.set(p, (m.get(p) || 0) + 1) : m;
    }, new Map());
    const sharedNumbers = [...phoneCounts.values()].filter((n) => n > 1).length;

    return (
        <>
            <div className="d-flex gap-2 flex-wrap mb-3">
                <input
                    type="search" className="form-control flex-grow-1" style={{ maxWidth: "32rem" }}
                    aria-label="Search AMC Opportunities"
                    placeholder="Search customer, contact, phone, product or Opportunity"
                    value={search} onChange={(e) => setSearch(e.target.value)}
                />
                <button
                    type="button" className="btn btn-outline-secondary" disabled={loading}
                    onClick={() => setAttempt((a) => a + 1)}
                >
                    Refresh
                </button>
            </div>

            {loading && <div className="alert alert-info py-2" role="status">Loading AMC Opportunities...</div>}

            {error && (
                <div className="alert alert-danger py-2 d-flex justify-content-between align-items-center" role="alert">
                    <span>{error}</span>
                    <button type="button" className="btn btn-outline-danger btn-sm" onClick={() => setAttempt((a) => a + 1)}>
                        Retry
                    </button>
                </div>
            )}

            {data && !data.sourceAvailable && (
                <div className="alert alert-warning py-2" role="alert">
                    The AMC list is not available: {data.sourceMessage} Ask an administrator to check the AMC source
                    employee setting.
                </div>
            )}

            {data?.sourceAvailable && !loading && rows.length === 0 && (
                <div className="alert alert-light border" role="status">
                    {query
                        ? "No AMC Opportunities match this search."
                        : `There are no AMC Opportunities assigned to ${data.sourceName} yet.`}
                </div>
            )}

            {rows.length > 0 && (
                <div className="table-responsive">
                    <table className="table table-sm table-hover align-middle" aria-label="AMC Opportunities">
                        <thead className="table-light">
                            <tr>
                                <th>
                                    <input
                                        type="checkbox" className="form-check-input" aria-label="Select all shown"
                                        checked={allShown} onChange={toggleShown}
                                    />
                                </th>
                                <th>Customer</th>
                                <th>Contact</th>
                                <th>Phone</th>
                                <th>AMC products</th>
                                <th>AMC period</th>
                                <th>Opportunity</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((o) => {
                                const problems = problemsOf(o);
                                return (
                                    <tr key={o.id} className={selected.has(o.id) ? "table-active" : undefined}>
                                        <td>
                                            <input
                                                type="checkbox" className="form-check-input"
                                                aria-label={`Select ${o.reference || `Opportunity ${o.id}`}`}
                                                checked={selected.has(o.id)} onChange={() => toggle(o)}
                                            />
                                        </td>
                                        <td>{o.companyName || "-"}</td>
                                        <td>{o.contactName || "-"}</td>
                                        <td className="text-nowrap">{o.contactPhone || "-"}</td>
                                        <td className="small">{formatProducts(o.products) || "-"}</td>
                                        <td className="small text-nowrap">
                                            {formatAmcDate(o.amcFrom) || "?"} to {formatAmcDate(o.amcTo) || "?"}
                                        </td>
                                        <td className="small">
                                            {o.reference || `#${o.id}`}
                                            {problems.length > 0 && (
                                                <div className="text-danger">Missing: {problems.join(", ")}</div>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {data && data.totalPages > 1 && (
                <div className="d-flex justify-content-end align-items-center gap-2 mb-2">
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

            {limitNotice && (
                <div className="alert alert-warning py-2" role="alert">
                    At most {MAX_SELECTED} Opportunities can be prepared at once.
                </div>
            )}

            {sharedNumbers > 0 && (
                <div className="alert alert-warning py-2" role="alert">
                    {sharedNumbers} phone number{sharedNumbers > 1 ? "s are" : " is"} on more than one selected
                    Opportunity. That customer would get more than one message.
                </div>
            )}

            <div className="d-flex align-items-center gap-3">
                <button
                    type="button" className="btn btn-primary" disabled={chosen.length === 0 || busy}
                    onClick={() => onUse(chosen.map((o) => o.id))}
                >
                    Prepare {chosen.length || ""} message{chosen.length === 1 ? "" : "s"}
                </button>
                <span className="small text-muted" data-testid="amc-selected-count">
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
