import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import PageHeader from "../components/PageHeader";
import ImportPreview from "../components/prospects/ImportPreview";
import ImportReport from "../components/prospects/ImportReport";
import { analyzeImport, confirmImport, previewImport } from "../services/prospectService";
import { getAllEmployees } from "../services/employeeService";
import { formatDateTime } from "../utils/formatDate";
import { MAX_IMPORT_BYTES, errorMessage, readAsBase64 } from "../utils/prospects";

const STEPS = ["Upload", "Sheet and source", "Map columns", "Review", "Report"];
const PROVIDERS = ["Apollo", "Prospeo", "Generic"];

function MappingTable({ title, fields, headers, sampleRow, mapping, onChange }) {

    return (
        <>
            <h6 className="fw-semibold mt-3">{title}</h6>
            <div className="table-responsive">
                <table className="table table-sm align-middle">
                    <thead className="table-light">
                        <tr><th>CRM field</th><th>File column</th><th>First value</th></tr>
                    </thead>
                    <tbody>
                        {fields.map((field) => (
                            <tr key={field.key}>
                                <td>{field.label}</td>
                                <td>
                                    <select
                                        className="form-select form-select-sm"
                                        aria-label={`${title}: ${field.label}`}
                                        value={mapping[field.key] ?? ""}
                                        onChange={(e) => onChange(field.key, e.target.value)}
                                    >
                                        <option value="">Not mapped</option>
                                        {headers.map((header, index) => (
                                            <option key={index} value={index}>{header || `Column ${index + 1}`}</option>
                                        ))}
                                    </select>
                                </td>
                                <td className="small text-muted text-break">
                                    {mapping[field.key] != null ? sampleRow?.[mapping[field.key]] : ""}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </>
    );

}

// Upload -> sheet and source -> column mapping -> preview and duplicate review
// -> confirm -> report. Nothing is created before "Import" on the review step.
export default function ProspectImport() {

    const navigate = useNavigate();

    const [step, setStep] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    // one request at a time, even on a double click
    const busyRef = useRef(false);

    const [file, setFile] = useState(null); // { fileName, content }
    const [analysis, setAnalysis] = useState(null);
    const [sheetName, setSheetName] = useState("");
    const [companySheetName, setCompanySheetName] = useState("");
    const [provider, setProvider] = useState("Generic");
    const [mapping, setMapping] = useState({});
    const [companyMapping, setCompanyMapping] = useState({});

    const [preview, setPreview] = useState(null);
    const [approved, setApproved] = useState([]);
    const [employees, setEmployees] = useState([]);
    const [assignee, setAssignee] = useState(localStorage.getItem("employeeId") || "");
    const [acknowledgeRepeat, setAcknowledgeRepeat] = useState(false);

    const [report, setReport] = useState(null);

    useEffect(() => {
        getAllEmployees().then(setEmployees).catch(() => {});
    }, []);

    const sheet = analysis?.sheets.find((s) => s.name === sheetName);
    const companySheet = analysis?.sheets.find((s) => s.name === companySheetName);

    async function run(action, fallback) {

        if (busyRef.current) {
            return;
        }

        busyRef.current = true;
        setBusy(true);
        setError("");

        try {
            await action();
        } catch (e) {
            console.error(e);
            setError(errorMessage(e, fallback));
        } finally {
            busyRef.current = false;
            setBusy(false);
        }

    }

    function chooseFile(picked) {

        if (!picked) {
            return;
        }

        if (!/\.(xlsx|csv)$/i.test(picked.name)) {
            setError("Unsupported file type. Choose an .xlsx or .csv file.");
            return;
        }

        if (picked.size > MAX_IMPORT_BYTES) {
            setError("The file is larger than the 5 MB import limit.");
            return;
        }

        if (picked.size === 0) {
            setError("The file is empty.");
            return;
        }

        run(async () => {

            const next = { fileName: picked.name, content: await readAsBase64(picked) };
            const result = await analyzeImport(next);
            const contacts = result.sheets.find((s) => s.name === result.suggestedSheet);
            const companies = result.sheets.find((s) => s.name === result.suggestedCompanySheet);

            setFile(next);
            setAnalysis(result);
            setSheetName(contacts.name);
            setMapping(contacts.suggestedMapping);
            setCompanySheetName(companies?.name || "");
            setCompanyMapping(companies?.suggestedCompanyMapping || {});
            setProvider(result.suggestedProvider);
            setStep(1);

        }, "The file could not be read. Check it and try again.");

    }

    function selectSheet(name) {
        setSheetName(name);
        setMapping(analysis.sheets.find((s) => s.name === name).suggestedMapping);
        if (name === companySheetName) {
            selectCompanySheet("");
        }
    }

    function selectCompanySheet(name) {
        setCompanySheetName(name);
        setCompanyMapping(analysis.sheets.find((s) => s.name === name)?.suggestedCompanyMapping || {});
    }

    const mapper = (setter) => (key, value) => setter((previous) => {
        const next = { ...previous };
        if (value === "") delete next[key];
        else next[key] = Number(value);
        return next;
    });

    function request() {
        return {
            ...file,
            sheetName,
            mapping,
            companySheetName: companySheetName || null,
            companyMapping: companySheetName ? companyMapping : null,
            provider,
        };
    }

    function runPreview() {

        run(async () => {
            const result = await previewImport(request());
            setPreview(result);
            setApproved([]);
            setAcknowledgeRepeat(false);
            setStep(3);
        }, "The preview failed. Please try again.");

    }

    function runImport() {

        run(async () => {

            try {

                setReport(await confirmImport({
                    ...request(),
                    fileSha256: preview.fileSha256,
                    reviewToken: preview.reviewToken,
                    submissionId: preview.submissionId,
                    approvedRows: approved,
                    assignedEmployeeId: assignee ? Number(assignee) : null,
                    acknowledgeRepeat,
                }));
                setStep(4);

            } catch (e) {

                if (!e.response) {
                    // timeout or lost connection: the server may well have carried on
                    throw Object.assign(e, {
                        response: {
                            data: {
                                message: "The connection was lost during the import. It may still be running - "
                                    + "check Import History before trying again."
                            }
                        }
                    });
                }

                throw e;

            }

        }, "The import failed. Check Import History before trying again.");

    }

    const hasName = ["fullName", "firstName", "lastName"].some((k) => mapping[k] != null);
    const repeat = (preview?.previousImports.length || 0) > 0;
    const importable = preview ? preview.counts.newRows + approved.length : 0;

    return (

        <>

            <PageHeader title="Import Prospects" subtitle="Enriched contacts from any provider (.xlsx or .csv)" />

            <ol className="nav nav-pills mb-3">
                {STEPS.map((label, index) => (
                    <li className="nav-item" key={label}>
                        <span className={`nav-link ${index === step ? "active" : "disabled"}`}>
                            {index + 1}. {label}
                        </span>
                    </li>
                ))}
            </ol>

            {error && <div className="alert alert-danger" role="alert">{error}</div>}
            {busy && <div className="alert alert-info" role="status">Working... please keep this page open.</div>}

            {step === 0 && (
                <div
                    className="card shadow-sm border-0"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => { e.preventDefault(); chooseFile(e.dataTransfer.files?.[0]); }}
                >
                    <div className="card-body text-center py-5">
                        <i className="bi bi-cloud-upload display-4 text-secondary"></i>
                        <p className="mt-3">Drop a file here, or choose one.</p>
                        <input
                            type="file" className="form-control mx-auto" style={{ maxWidth: "420px" }}
                            aria-label="Prospect file" accept=".xlsx,.csv" disabled={busy}
                            onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ""; }}
                        />
                        <p className="small text-muted mt-3 mb-0">
                            Up to 5 MB, 5,000 data rows and 200 columns per sheet. Email is optional.
                        </p>
                    </div>
                </div>
            )}

            {step === 1 && analysis && (
                <div className="card shadow-sm border-0">
                    <div className="card-body">

                        {analysis.previousImports.length > 0 && (
                            <div className="alert alert-warning">
                                This exact file was imported before, on{" "}
                                {formatDateTime(analysis.previousImports[0].createdAt)} by{" "}
                                {analysis.previousImports[0].importedByName}.
                            </div>
                        )}

                        <div className="row">
                            <div className="col-md-4 mb-3">
                                <label className="form-label" htmlFor="contact-sheet">Contacts sheet</label>
                                <select
                                    id="contact-sheet" className="form-select" value={sheetName}
                                    onChange={(e) => selectSheet(e.target.value)}
                                >
                                    {analysis.sheets.map((s) => (
                                        <option key={s.name} value={s.name}>{s.name} ({s.rowCount} rows)</option>
                                    ))}
                                </select>
                            </div>
                            {analysis.sheets.length > 1 && (
                                <div className="col-md-4 mb-3">
                                    <label className="form-label" htmlFor="company-sheet">
                                        Company details sheet (optional)
                                    </label>
                                    <select
                                        id="company-sheet" className="form-select" value={companySheetName}
                                        onChange={(e) => selectCompanySheet(e.target.value)}
                                    >
                                        <option value="">None</option>
                                        {analysis.sheets.filter((s) => s.name !== sheetName).map((s) => (
                                            <option key={s.name} value={s.name}>{s.name} ({s.rowCount} rows)</option>
                                        ))}
                                    </select>
                                    <div className="form-text">
                                        Matched by exact company name (or website). Fills blank company fields only.
                                    </div>
                                </div>
                            )}
                            <div className="col-md-4 mb-3">
                                <label className="form-label" htmlFor="provider">Source / provider</label>
                                <input
                                    id="provider" className="form-control" list="provider-list" maxLength={100}
                                    value={provider} onChange={(e) => setProvider(e.target.value)}
                                />
                                <datalist id="provider-list">
                                    {PROVIDERS.map((p) => <option key={p} value={p} />)}
                                </datalist>
                            </div>
                        </div>

                        <div className="d-flex gap-2 justify-content-end">
                            <button type="button" className="btn btn-outline-secondary" onClick={() => setStep(0)}>
                                Back
                            </button>
                            <button
                                type="button" className="btn btn-primary" disabled={!provider.trim()}
                                onClick={() => setStep(2)}
                            >
                                Map columns
                            </button>
                        </div>

                    </div>
                </div>
            )}

            {step === 2 && sheet && (
                <div className="card shadow-sm border-0">
                    <div className="card-body">
                        <p className="small text-muted">
                            Check the proposed mapping. Columns left unmapped are kept with each prospect as source data.
                            Each row needs a name, and a company, email or LinkedIn profile.
                        </p>

                        <MappingTable
                            title="Contact columns" fields={analysis.fields} headers={sheet.headers}
                            sampleRow={sheet.sampleRows[0]} mapping={mapping} onChange={mapper(setMapping)}
                        />

                        {companySheet && (
                            <MappingTable
                                title="Company sheet columns" fields={analysis.fields.filter((f) => f.companyLevel)}
                                headers={companySheet.headers} sampleRow={companySheet.sampleRows[0]}
                                mapping={companyMapping} onChange={mapper(setCompanyMapping)}
                            />
                        )}

                        {!hasName && (
                            <div className="alert alert-warning">Map a name column (full name, or first / last name).</div>
                        )}

                        <div className="d-flex gap-2 justify-content-end">
                            <button type="button" className="btn btn-outline-secondary" onClick={() => setStep(1)}>
                                Back
                            </button>
                            <button
                                type="button" className="btn btn-primary" disabled={busy || !hasName}
                                onClick={runPreview}
                            >
                                Preview
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {step === 3 && preview && (
                <div className="card shadow-sm border-0">
                    <div className="card-body">

                        <div className="alert alert-light border py-2">Nothing has been imported yet.</div>

                        <ImportPreview preview={preview} approved={approved} onApprovedChange={setApproved} />

                        <hr />

                        <div className="row align-items-end">
                            <div className="col-md-4 mb-2">
                                <label className="form-label" htmlFor="assignee">Assign imported prospects to</label>
                                <select
                                    id="assignee" className="form-select" value={assignee}
                                    onChange={(e) => setAssignee(e.target.value)}
                                >
                                    <option value="">Me</option>
                                    {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                                </select>
                            </div>
                            {repeat && (
                                <div className="col-md-8 mb-2">
                                    <div className="form-check">
                                        <input
                                            id="repeat" type="checkbox" className="form-check-input"
                                            checked={acknowledgeRepeat}
                                            onChange={(e) => setAcknowledgeRepeat(e.target.checked)}
                                        />
                                        <label className="form-check-label" htmlFor="repeat">
                                            This exact file was imported before. Import it again anyway.
                                        </label>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="d-flex gap-2 justify-content-end">
                            <button
                                type="button" className="btn btn-outline-secondary" disabled={busy}
                                onClick={() => setStep(2)}
                            >
                                Back to mapping
                            </button>
                            <button
                                type="button" className="btn btn-success"
                                disabled={busy || importable === 0 || (repeat && !acknowledgeRepeat)}
                                onClick={runImport}
                            >
                                Import {importable} prospect(s)
                            </button>
                        </div>

                    </div>
                </div>
            )}

            {step === 4 && report && (
                <>
                    <ImportReport report={report} />
                    <div className="d-flex gap-2 justify-content-end mt-3">
                        <Link className="btn btn-outline-secondary" to="/prospects/imports">Import History</Link>
                        <button type="button" className="btn btn-primary" onClick={() => navigate("/prospects")}>
                            Go to Prospects
                        </button>
                    </div>
                </>
            )}

            {step < 4 && (
                <div className="mt-3">
                    <Link to="/prospects">Cancel and return to Prospects</Link>
                    {" · "}
                    <Link to="/prospects/imports">Import History</Link>
                </div>
            )}

        </>

    );

}
