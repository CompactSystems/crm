import { formatDateTime } from "../../utils/formatDate";

const OUTCOMES = {
    DUPLICATE: { label: "Duplicate (skipped)", color: "secondary" },
    NEEDS_REVIEW: { label: "Possible match (not imported)", color: "warning" },
    INVALID: { label: "Invalid", color: "danger" },
    FAILED: { label: "Failed", color: "danger" },
};

const STATUS_TEXT = {
    IN_PROGRESS: "Not finished (still running, or interrupted)",
    COMPLETED: "Completed",
    COMPLETED_WITH_ERRORS: "Completed, but some rows were not imported",
};

// The outcome of one confirmed import: the counts and every row that was not
// created, with its row number and reason.
export default function ImportReport({ report }) {

    const b = report.batch;
    const counts = [
        ["Rows read", b.rowsRead],
        ["Created", b.createdCount],
        ["Duplicates skipped", b.duplicateCount],
        ["Possible matches not imported", b.reviewSkippedCount],
        ["Invalid", b.invalidCount],
        ["Failed", b.failedCount],
    ];

    return (

        <div className="card shadow-sm border-0">

            <div className="card-body">

                <div className={`alert ${b.status === "COMPLETED" ? "alert-success" : "alert-warning"}`} role="status">
                    <strong>{STATUS_TEXT[b.status] || b.status}.</strong>{" "}
                    {b.fileName} ({b.provider}), imported by {b.importedByName} on {formatDateTime(b.createdAt)}.
                    {b.status === "IN_PROGRESS" && ` Prospects saved so far: ${report.recordsPresent}.`}
                </div>

                <div className="row g-2 mb-3">
                    {counts.map(([label, value]) => (
                        <div className="col-6 col-md-2" key={label}>
                            <div className="border rounded p-2 text-center h-100">
                                <div className="fs-4 fw-bold" data-testid={`report-${label}`}>{value}</div>
                                <div className="small text-muted">{label}</div>
                            </div>
                        </div>
                    ))}
                </div>

                {report.rows.length > 0 && (
                    <div className="table-responsive" style={{ maxHeight: "480px" }}>
                        <table className="table table-sm align-middle">
                            <thead className="table-light">
                                <tr><th>Row</th><th>Outcome</th><th>Reason</th></tr>
                            </thead>
                            <tbody>
                                {report.rows.map((row) => (
                                    <tr key={row.rowNumber}>
                                        <td>{row.rowNumber}</td>
                                        <td>
                                            <span className={`badge bg-${OUTCOMES[row.outcome]?.color || "secondary"}`}>
                                                {OUTCOMES[row.outcome]?.label || row.outcome}
                                            </span>
                                        </td>
                                        <td>{row.reason}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

            </div>

        </div>

    );

}
