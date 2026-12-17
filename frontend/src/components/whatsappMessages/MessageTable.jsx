import { useState } from "react";

import { CONSENT, mayOpen } from "../../utils/clickToChat/consent";

const PAGE_SIZE = 50;

const FILTERS = [
    { key: "all", label: "All rows", test: () => true },
    { key: "valid", label: "Valid", test: (r) => r.errors.length === 0 },
    { key: "invalid", label: "Invalid", test: (r) => r.errors.length > 0 && !r.skipped },
    { key: "opened", label: "Opened", test: (r) => r.opened },
    { key: "skipped", label: "Skipped", test: (r) => r.skipped },
];

function matches(row, query) {

    if (!query) return true;

    if ([row.name, row.complaintNumber, row.phoneText].some((v) => v.toLowerCase().includes(query))) {
        return true;
    }

    // "98765 43210" finds +919876543210
    const digits = query.replace(/[\s()+-]/g, "");
    return /^\d+$/.test(digits) && Boolean(row.phone?.includes(digits));
}

// recordLabel: what the reference column is called for a CRM source
// (default "Opportunity" for the AMC reminders).
export default function MessageTable({ rows, typeLabel, onOpen, onView, onSkip, crm = false, recordLabel = "Opportunity" }) {

    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState("all");
    const [page, setPage] = useState(0);

    const test = FILTERS.find((f) => f.key === filter).test;
    const query = search.trim().toLowerCase();
    const shown = rows.filter((r) => test(r) && matches(r, query));
    const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
    const current = Math.min(page, pages - 1);

    return (
        <>
            <div className="row g-2 mb-3">
                <div className="col-md-8">
                    <input
                        type="search" className="form-control" aria-label="Search rows"
                        placeholder={crm ? `Search name, phone or ${recordLabel}` : "Search name, phone or complaint number"}
                        value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }}
                    />
                </div>
                <div className="col-md-4">
                    <select
                        className="form-select" aria-label="Filter rows" value={filter}
                        onChange={(e) => { setFilter(e.target.value); setPage(0); }}
                    >
                        {FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                    </select>
                </div>
            </div>

            <div className="table-responsive">
                <table className="table table-sm table-hover align-middle" aria-label="Messages">
                    <thead className="table-light">
                        <tr>
                            <th>Row</th>
                            <th>Contact person</th>
                            <th>Company</th>
                            <th>Phone</th>
                            <th>{crm ? recordLabel : "Complaint no."}</th>
                            <th>Message type</th>
                            <th style={{ minWidth: "220px" }}>Message preview</th>
                            <th style={{ minWidth: "160px" }}>{crm ? "CRM data check" : "Spreadsheet check"}</th>
                            <th style={{ minWidth: "130px" }}>Opt-out status</th>
                            <th>Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        {shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((row) => {
                            const valid = row.errors.length === 0;
                            return (
                                <tr key={row.rowNumber} className={row.skipped ? "opacity-50" : undefined}>
                                    <td>{row.rowNumber}</td>
                                    <td>{row.name || "-"}</td>
                                    <td>{row.company || "-"}</td>
                                    <td className="text-nowrap">{row.phone ? `+${row.phone}` : row.phoneText || "-"}</td>
                                    <td>{row.complaintNumber || "-"}</td>
                                    <td>{typeLabel}</td>
                                    <td className="small">
                                        <button
                                            type="button" className="btn btn-link btn-sm p-0 text-start text-break"
                                            aria-label={`View or edit message for row ${row.rowNumber}`}
                                            onClick={() => onView(row.rowNumber)}
                                        >
                                            {row.message.length > 90 ? `${row.message.slice(0, 90)}...` : row.message || "(empty)"}
                                        </button>
                                        {row.edited && <span className="badge text-bg-info ms-1">Edited</span>}
                                    </td>
                                    <td className="small">
                                        {valid
                                            ? <span className="badge text-bg-success">Valid</span>
                                            : <span className="text-danger">{row.errors.join(". ")}</span>}
                                        {row.duplicateOf && (
                                            <div className="text-warning-emphasis">Same message as row {row.duplicateOf}</div>
                                        )}
                                        {row.opened && <div className="fw-semibold">Opened in WhatsApp — send manually</div>}
                                        {row.skipped && <div className="text-muted">Skipped</div>}
                                    </td>
                                    <td>
                                        {row.consent
                                            ? (
                                                <span className={`badge text-wrap ${CONSENT[row.consent].badge}`}>
                                                    {CONSENT[row.consent].label}
                                                </span>
                                            )
                                            : <span className="small text-muted">No usable number</span>}
                                        {CONSENT[row.consent]?.note && (
                                            <div className="small text-muted">{CONSENT[row.consent].note}</div>
                                        )}
                                    </td>
                                    <td className="text-nowrap">
                                        <button
                                            type="button" className="btn btn-success btn-sm me-1"
                                            aria-label={`Open WhatsApp for row ${row.rowNumber}`}
                                            disabled={!mayOpen(row) || row.skipped} onClick={() => onOpen(row)}
                                        >
                                            <i className="bi bi-whatsapp me-1"></i>
                                            {row.opened ? "Open again" : "Open"}
                                        </button>
                                        <button
                                            type="button" className="btn btn-outline-secondary btn-sm"
                                            aria-label={`${row.skipped ? "Restore" : "Skip"} row ${row.rowNumber}`}
                                            onClick={() => onSkip(row.rowNumber)}
                                        >
                                            {row.skipped ? "Restore" : "Skip"}
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                        {shown.length === 0 && (
                            <tr><td colSpan={10} className="text-center text-muted py-4">No rows match.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            {pages > 1 && (
                <div className="d-flex justify-content-end align-items-center gap-2">
                    <button
                        type="button" className="btn btn-outline-secondary btn-sm"
                        disabled={current === 0} onClick={() => setPage(current - 1)}
                    >
                        Previous
                    </button>
                    <span className="small">Page {current + 1} of {pages}</span>
                    <button
                        type="button" className="btn btn-outline-secondary btn-sm"
                        disabled={current >= pages - 1} onClick={() => setPage(current + 1)}
                    >
                        Next
                    </button>
                </div>
            )}
        </>
    );
}
