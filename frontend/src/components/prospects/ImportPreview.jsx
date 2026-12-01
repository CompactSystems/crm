import { useState } from "react";
import { Link } from "react-router-dom";

import { matchLabel, recordPath } from "../../utils/prospects";

const PAGE_SIZE = 50;

const CLASSES = {
    NEW: { label: "New", color: "success" },
    POSSIBLE_MATCH: { label: "Possible match", color: "warning" },
    CONFIRMED_DUPLICATE: { label: "Duplicate", color: "secondary" },
    INVALID: { label: "Invalid", color: "danger" },
};

// The preview of an import: counts, every row's classification and the records
// it matched. Possible matches are imported only when ticked. The rows are the
// whole preview response, so paging here is only for display.
export default function ImportPreview({ preview, approved, onApprovedChange }) {

    const [view, setView] = useState("ALL");
    const [page, setPage] = useState(0);

    const shown = view === "ALL" ? preview.rows : preview.rows.filter((r) => r.classification === view);
    const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
    const current = Math.min(page, pages - 1);
    const rows = shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

    const possible = preview.rows.filter((r) => r.classification === "POSSIBLE_MATCH").map((r) => r.rowNumber);
    const c = preview.counts;

    const tabs = [
        ["ALL", "All rows", c.rowsRead],
        ["NEW", "New", c.newRows],
        ["POSSIBLE_MATCH", "Possible matches", c.possibleMatches],
        ["CONFIRMED_DUPLICATE", "Duplicates", c.confirmedDuplicates],
        ["INVALID", "Invalid", c.invalid],
    ];

    function toggle(rowNumber) {
        onApprovedChange(approved.includes(rowNumber)
            ? approved.filter((n) => n !== rowNumber)
            : [...approved, rowNumber]);
    }

    return (

        <>

            {preview.companyJoin && (
                <div className="alert alert-info py-2 small">
                    Company sheet: details attached to {preview.companyJoin.matched} row(s),
                    {" "}{preview.companyJoin.unmatched} with no matching company,
                    {" "}{preview.companyJoin.ambiguous} left out because the company sheet has conflicting rows.
                </div>
            )}

            <div className="d-flex flex-wrap gap-2 mb-2">
                {tabs.map(([key, label, count]) => (
                    <button
                        key={key} type="button"
                        className={`btn btn-sm ${view === key ? "btn-primary" : "btn-outline-secondary"}`}
                        onClick={() => { setView(key); setPage(0); }}
                    >
                        {label} ({count})
                    </button>
                ))}
            </div>

            {possible.length > 0 && (
                <div className="alert alert-warning py-2 small">
                    Possible matches are <strong>skipped</strong> unless you tick &quot;Import as new&quot;.
                    Duplicates are always skipped. Existing records are never changed.
                    <button type="button" className="btn btn-sm btn-link" onClick={() => onApprovedChange(possible)}>
                        Tick all
                    </button>
                    <button type="button" className="btn btn-sm btn-link" onClick={() => onApprovedChange([])}>
                        Untick all
                    </button>
                    {approved.length} ticked.
                </div>
            )}

            <div className="table-responsive">
                <table className="table table-sm align-middle">
                    <thead className="table-light">
                        <tr>
                            <th>Row</th><th>Result</th><th>Name / Job title</th><th>Company</th>
                            <th>Contact details</th><th>Notes and matches</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <tr key={row.rowNumber} data-testid={`preview-row-${row.rowNumber}`}>
                                <td>{row.rowNumber}</td>
                                <td>
                                    <span className={`badge bg-${CLASSES[row.classification].color}`}>
                                        {CLASSES[row.classification].label}
                                    </span>
                                    {row.classification === "POSSIBLE_MATCH" && (
                                        <div className="form-check mt-1 text-nowrap">
                                            <input
                                                id={`approve-${row.rowNumber}`} type="checkbox"
                                                className="form-check-input"
                                                checked={approved.includes(row.rowNumber)}
                                                onChange={() => toggle(row.rowNumber)}
                                            />
                                            <label className="form-check-label small" htmlFor={`approve-${row.rowNumber}`}>
                                                Import as new
                                            </label>
                                        </div>
                                    )}
                                </td>
                                <td>
                                    {row.name || "-"}
                                    <div className="small text-muted">{row.jobTitle}</div>
                                </td>
                                <td>{row.company || "-"}</td>
                                <td className="small">
                                    <div>{row.email}</div>
                                    <div>{row.phone}</div>
                                    <div className="text-break">{row.linkedinUrl}</div>
                                </td>
                                <td className="small">
                                    {row.errors.map((e) => <div key={e} className="text-danger">{e}</div>)}
                                    {row.warnings.map((w) => <div key={w} className="text-warning-emphasis">{w}</div>)}
                                    {row.matches.map((m) => (
                                        <div key={`${m.source}-${m.id}`}>
                                            {m.reason}:{" "}
                                            {recordPath(m)
                                                ? <Link to={recordPath(m)} target="_blank" rel="noreferrer">{matchLabel(m)}</Link>
                                                : matchLabel(m)}
                                            <span className="text-muted">
                                                {" "}({[m.name, m.jobTitle, m.company, m.email].filter(Boolean).join(", ")})
                                            </span>
                                        </div>
                                    ))}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {pages > 1 && (
                <div className="d-flex gap-2 align-items-center justify-content-end">
                    <button
                        type="button" className="btn btn-sm btn-outline-secondary"
                        disabled={current === 0} onClick={() => setPage(current - 1)}
                    >
                        Previous
                    </button>
                    <span className="small">Page {current + 1} of {pages}</span>
                    <button
                        type="button" className="btn btn-sm btn-outline-secondary"
                        disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}
                    >
                        Next
                    </button>
                </div>
            )}

        </>

    );

}
