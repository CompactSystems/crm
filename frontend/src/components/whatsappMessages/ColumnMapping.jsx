import { FIELDS } from "../../utils/clickToChat/fields";
import { fieldValue } from "../../utils/clickToChat/rows";

const PREVIEW_ROWS = 5;

export default function ColumnMapping({ headers, dataRows, mapping, suggested, needed, onChange, onConfirm }) {

    const show = (row, field) => {
        const { value, invalid } = fieldValue(row.cells[mapping[field.key]], field.type);
        return invalid ? `Not a valid ${field.type}` : value;
    };

    const mapped = FIELDS.filter((f) => mapping[f.key] != null);

    return (
        <>
            <p className="small text-muted">
                Check every column. Suggestions come from the header names and may be wrong.
                Fields marked <span className="badge text-bg-primary">needed</span> are used by the selected message.
            </p>

            <div className="table-responsive">
                <table className="table table-sm align-middle">
                    <thead className="table-light">
                        <tr><th>Field</th><th>File column</th><th>First value</th></tr>
                    </thead>
                    <tbody>
                        {FIELDS.map((field) => (
                            <tr key={field.key}>
                                <td>
                                    {field.label}{" "}
                                    {needed.has(field.key) && <span className="badge text-bg-primary">needed</span>}
                                </td>
                                <td>
                                    <select
                                        className="form-select form-select-sm"
                                        aria-label={`Column for ${field.label}`}
                                        value={mapping[field.key] ?? ""}
                                        onChange={(e) => onChange(field.key, e.target.value)}
                                    >
                                        <option value="">Not mapped</option>
                                        {headers.map((header, index) => (
                                            <option key={index} value={index}>{header || `Column ${index + 1}`}</option>
                                        ))}
                                    </select>
                                    {mapping[field.key] != null && mapping[field.key] === suggested[field.key] && (
                                        <div className="form-text">Suggested - please check</div>
                                    )}
                                </td>
                                <td className="small text-muted text-break">
                                    {mapping[field.key] != null && dataRows[0] ? show(dataRows[0], field) : ""}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {mapped.length > 0 && (
                <>
                    <h6 className="fw-semibold">
                        Data preview (first {Math.min(PREVIEW_ROWS, dataRows.length)} of {dataRows.length} rows)
                    </h6>
                    <div className="table-responsive">
                        <table className="table table-sm table-bordered small" aria-label="Data preview">
                            <thead className="table-light">
                                <tr>
                                    <th>Row</th>
                                    {mapped.map((f) => <th key={f.key}>{f.label}</th>)}
                                </tr>
                            </thead>
                            <tbody>
                                {dataRows.slice(0, PREVIEW_ROWS).map((row) => (
                                    <tr key={row.rowNumber}>
                                        <td>{row.rowNumber}</td>
                                        {mapped.map((f) => <td key={f.key}>{show(row, f)}</td>)}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            {mapping.phone == null && (
                <div className="alert alert-warning py-2">Map the mobile number column to continue.</div>
            )}

            <div className="text-end">
                <button type="button" className="btn btn-primary" disabled={mapping.phone == null} onClick={onConfirm}>
                    Confirm columns and prepare messages
                </button>
            </div>
        </>
    );
}
