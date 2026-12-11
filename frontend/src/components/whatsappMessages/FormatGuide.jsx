import { MAX_COLUMNS, MAX_FILE_BYTES, MAX_ROWS, MAX_UNZIPPED_BYTES } from "../../services/spreadsheetReader";
import { FIELDS } from "../../utils/clickToChat/fields";
import { MAX_MESSAGE_LENGTH, templateNeeds } from "../../utils/clickToChat/rows";
import { MESSAGE_TYPES } from "../../utils/clickToChat/templates";

const NOTES = {
    registered: "The date and time are when the complaint was registered.",
    closed: "{{date}} and {{time}} come from the closure columns. Registration date and time are not needed.",
    amc: "No complaint details are needed.",
    survey: "Leave out the Survey URL column if you type one link in the Survey URL box: it is used for every row "
        + "without its own. Links must start with http:// or https://.",
    custom: "Add a column for every {{placeholder}} you put in your message. The starting text only uses the name.",
};

const label = (key) => FIELDS.find((f) => f.key === key).label;

// A header the page recognises and maps by itself: "amc expiry" -> "AMC Expiry"
const exampleHeader = (key) => FIELDS.find((f) => f.key === key).aliases[0][0]
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace("Amc", "AMC")
    .replace("Url", "URL");

// Worked out from the default templates, so the guide cannot drift from them.
function columnsFor({ key, template }) {
    const used = templateNeeds(template, key).map((n) => n.field);
    // a survey link can be typed on the page instead
    const required = used.filter((field) => field !== "survey_url");
    const optional = [...(used.includes("survey_url") ? ["survey_url"] : []), "company"];
    const example = ["phone", ...required, ...optional.filter((field) => field === "survey_url")];
    return { required, optional, headers: example.map(exampleHeader) };
}

export default function FormatGuide() {

    return (
        <details className="card mb-4">
            <summary className="card-header fw-semibold" style={{ cursor: "pointer" }}>
                Excel/CSV Format Guide - which columns to prepare
            </summary>
            <div className="card-body small">
                <p className="alert alert-warning py-2">
                    <strong>Use this page only for existing service customers</strong>, for example FieldEZ ticket
                    exports. Numbers with no consent record are allowed on that basis. Opted-out numbers are always
                    blocked.
                </p>
                <p className="mb-2">
                    One row is one recipient. Put column names in a header row. Your names don&apos;t have to match the
                    examples: after uploading you choose which column is which.
                </p>

                <div className="table-responsive">
                    <table className="table table-sm table-bordered align-top" aria-label="Format guide">
                        <thead className="table-light">
                            <tr>
                                <th>Message type</th>
                                <th>Required columns</th>
                                <th>Optional columns</th>
                                <th>Example header row</th>
                                <th>Notes</th>
                            </tr>
                        </thead>
                        <tbody>
                            {MESSAGE_TYPES.map((type) => {
                                const { required, optional, headers } = columnsFor(type);
                                return (
                                    <tr key={type.key}>
                                        <th scope="row">{type.label}</th>
                                        <td>
                                            <div><strong>To contact:</strong> {label("phone")}</div>
                                            <div><strong>For the message:</strong> {required.map(label).join(", ")}</div>
                                        </td>
                                        <td>{optional.map(label).join(", ")}</td>
                                        <td>
                                            <code data-testid={`example-${type.key}`}>{headers.join(",")}</code>
                                            <div>
                                                <a
                                                    download={`whatsapp-${type.key}.csv`}
                                                    href={`data:text/csv;charset=utf-8,${encodeURIComponent(`${headers.join(",")}\r\n`)}`}
                                                >
                                                    Download blank CSV
                                                </a>
                                            </div>
                                        </td>
                                        <td>{NOTES[type.key]}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <h6 className="fw-semibold">Placeholders you can use in a message</h6>
                <p className="mb-1">
                    {FIELDS.filter((f) => f.key !== "phone").map((f) => (
                        <span key={f.key} className="me-3 d-inline-block">
                            <code>{`{{${f.key}}}`}</code> {f.label}
                        </span>
                    ))}
                </p>
                <p>
                    Any other column works too, written in lower case with underscores: a column
                    &quot;Engineer Name&quot; is <code>{"{{engineer_name}}"}</code> (not if two columns have the same
                    name).
                </p>

                <h6 className="fw-semibold">Before you upload</h6>
                <ul className="mb-0">
                    <li>
                        <strong>Phone numbers:</strong> Indian mobiles, 10 digits (with or without 0 or +91). Format the
                        column as Text in Excel. Other countries&apos; numbers can&apos;t be checked, so they can&apos;t
                        be opened.
                    </li>
                    <li>
                        <strong>Missing values:</strong> if a row has nothing for a placeholder in the message, it is
                        marked invalid and can&apos;t be opened until you fix the file or edit that row&apos;s message.
                    </li>
                    <li>
                        <strong>Dates and times:</strong> Excel date cells are shown as dd/mm/yyyy. Dates typed as text
                        are used exactly as written.
                    </li>
                    <li>
                        <strong>Duplicates:</strong> a row is flagged only when both the number and the message match an
                        earlier row. The same number with a different message is not flagged, so that customer would get
                        both.
                    </li>
                    <li>
                        <strong>Files:</strong> .xlsx, .xls or .csv, up to {MAX_FILE_BYTES / 1024 / 1024} MB
                        ({MAX_UNZIPPED_BYTES / 1024 / 1024} MB when an .xlsx is unpacked). Up to{" "}
                        {MAX_ROWS.toLocaleString("en-IN")} rows and {MAX_COLUMNS} columns per worksheet; a bigger
                        worksheet is left out. The header must be within the first 20 rows. A message can be up to{" "}
                        {MAX_MESSAGE_LENGTH.toLocaleString("en-IN")} characters.
                    </li>
                </ul>
            </div>
        </details>
    );
}
