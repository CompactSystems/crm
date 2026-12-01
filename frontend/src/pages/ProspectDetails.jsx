import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import DetailHeader from "../components/detail/DetailHeader";
import DetailField from "../components/DetailField";
import SectionCard from "../components/ui/SectionCard";
import LoadingState from "../components/ui/LoadingState";
import ExternalLink from "../components/prospects/ExternalLink";
import BritishDateTimeInput from "../components/inputs/BritishDateTimeInput";
import useListReturn from "../hooks/useListReturn";
import { addProspectActivity, getProspect, updateProspect } from "../services/prospectService";
import { getAllEmployees } from "../services/employeeService";
import { formatDateTime } from "../utils/formatDate";
import {
    OUTREACH_CHANNELS, OUTREACH_STATUSES, errorMessage, matchLabel, recordPath
} from "../utils/prospects";

// [key, label, kind]; keys are the backend's prospect field keys
const GROUPS = [
    ["Contact", [
        ["fullName", "Full name"], ["firstName", "First name"], ["lastName", "Last name"],
        ["jobTitle", "Job title"], ["seniority", "Seniority"], ["department", "Department"],
        ["email", "Email", "email"], ["emailStatus", "Email status (from source)"],
        ["secondaryEmail", "Secondary email", "email"], ["workPhone", "Direct work phone"],
        ["mobilePhone", "Mobile phone"], ["linkedinUrl", "LinkedIn", "url"],
        ["city", "City"], ["state", "State"], ["country", "Country"], ["postalCode", "Postal code"],
    ]],
    ["Company", [
        ["companyName", "Company"], ["companyWebsite", "Website", "url"],
        ["companyLinkedinUrl", "Company LinkedIn", "url"], ["companyPhone", "Company phone"],
        ["companyAddress", "Address"], ["companyCity", "Company city"], ["companyState", "Company state"],
        ["companyCountry", "Company country"], ["industry", "Industry / sector"],
    ]],
    ["Enrichment", [
        ["companyDescription", "What the company does", "long"],
        ["fitNotes", "Why UPS products may fit", "long"],
        ["targetTitles", "Target titles", "long"],
        ["sourceOwner", "Source account owner"],
    ]],
];

function show(value, kind) {
    if (!value) return "";
    if (kind === "url") return <ExternalLink value={value} />;
    if (kind === "email") return <a href={`mailto:${value}`}>{value}</a>;
    if (kind === "long") return <span style={{ whiteSpace: "pre-wrap" }}>{value}</span>;
    return value;
}

const EMPTY_ENTRY = { type: "NOTE", channel: "", details: "", occurredAt: "", outreachStatus: "" };

// Keyed by id: following a link to another prospect starts afresh, so one
// prospect's data or unsaved edit can never be shown or saved under another.
export default function ProspectDetails() {

    const { id } = useParams();

    return <ProspectRecord key={id} id={id} />;

}

function ProspectRecord({ id }) {

    const navigate = useNavigate();
    const { returnTo, returnState } = useListReturn("/prospects");

    const [prospect, setProspect] = useState(null);
    const [loadError, setLoadError] = useState("");
    const [error, setError] = useState("");
    const [employees, setEmployees] = useState([]);

    // null = viewing; otherwise the edited field values
    const [draft, setDraft] = useState(null);
    const [manage, setManage] = useState({ outreachStatus: "", assignedEmployeeId: "", nextAction: "" });
    const [entry, setEntry] = useState(EMPTY_ENTRY);

    const savingRef = useRef(false);
    const [saving, setSaving] = useState(false);

    const accept = useCallback((data) => {
        setProspect(data);
        setManage({
            outreachStatus: data.summary.outreachStatus,
            assignedEmployeeId: data.summary.assignedEmployeeId ?? "",
            nextAction: data.summary.nextAction || "",
        });
    }, []);

    const load = useCallback(() => {
        getProspect(id)
            .then(accept)
            .catch((e) => setLoadError(errorMessage(e, "Unable to load this prospect.")));
    }, [id, accept]);

    useEffect(() => {
        load();
    }, [load]);

    function reload() {
        setLoadError("");
        setError("");
        setDraft(null);
        setProspect(null);
        load();
    }

    useEffect(() => {
        getAllEmployees().then(setEmployees).catch(() => {});
    }, []);

    async function save(action, fallback, after) {

        if (savingRef.current) {
            return;
        }

        savingRef.current = true;
        setSaving(true);
        setError("");

        try {
            accept(await action());
            after?.();
        } catch (e) {
            console.error(e);
            setError(errorMessage(e, fallback));
        } finally {
            savingRef.current = false;
            setSaving(false);
        }

    }

    function saveDetails(e) {

        e.preventDefault();

        // only what was edited is sent, so nothing else can be cleared
        const fields = Object.fromEntries(
            Object.entries(draft).filter(([key, value]) => value !== (prospect.fields[key] || "")));

        if (Object.keys(fields).length === 0) {
            setDraft(null);
            return;
        }

        save(() => updateProspect(id, { version: prospect.version, fields }),
            "Unable to save the prospect.", () => setDraft(null));

    }

    function saveManage(e) {

        e.preventDefault();

        const change = { version: prospect.version };
        const s = prospect.summary;

        if (manage.outreachStatus !== s.outreachStatus) change.outreachStatus = manage.outreachStatus;
        if (manage.nextAction !== (s.nextAction || "")) change.nextAction = manage.nextAction;
        if (String(manage.assignedEmployeeId) !== String(s.assignedEmployeeId ?? "")) {
            // an omitted assignee means "no change", so removing it is explicit
            if (manage.assignedEmployeeId === "") change.unassign = true;
            else change.assignedEmployeeId = Number(manage.assignedEmployeeId);
        }

        save(() => updateProspect(id, change), "Unable to save the changes.");

    }

    function saveEntry(e) {

        e.preventDefault();

        const outreach = entry.type === "OUTREACH";

        save(() => addProspectActivity(id, {
            type: entry.type,
            channel: outreach ? entry.channel || null : null,
            details: entry.details,
            occurredAt: outreach && entry.occurredAt ? entry.occurredAt : null,
            outreachStatus: entry.outreachStatus || null,
        }), "Unable to add the entry.", () => setEntry(EMPTY_ENTRY));

    }

    if (loadError) {
        return (
            <div className="alert alert-danger" role="alert">
                {loadError}
                <button type="button" className="btn btn-sm btn-outline-danger ms-3" onClick={reload}>Retry</button>
                <Link className="ms-3" to={returnTo}>Back to Prospects</Link>
            </div>
        );
    }

    if (!prospect) {
        return <LoadingState />;
    }

    const { summary, conversion, provenance } = prospect;
    const converted = !!conversion;

    return (

        <>

            <DetailHeader
                backTo={returnTo}
                backLabel="Back to Prospects"
                title={summary.fullName}
                subtitle={[summary.jobTitle, summary.companyName].filter(Boolean).join(" at ")}
                status={converted ? "CONVERTED" : summary.outreachStatus}
                meta={`Imported ${formatDateTime(summary.createdAt)}`}
                primaryAction={converted
                    ? (conversion.leadId ? {
                        label: "View Lead", icon: "bi-person-lines-fill", variant: "btn-outline-success",
                        onClick: () => navigate(`/leads/${conversion.leadId}`)
                    } : null)
                    : {
                        label: "Convert to Lead", icon: "bi-arrow-right-circle",
                        onClick: () => navigate(`/prospects/${id}/convert`, { state: returnState })
                    }}
                onEdit={converted || draft ? undefined : () => setDraft(Object.fromEntries(
                    Object.entries(prospect.fields).map(([k, v]) => [k, v || ""])))}
            />

            {converted && (
                <div className="alert alert-success">
                    Converted to a Lead on {formatDateTime(conversion.convertedAt)}
                    {conversion.convertedByName ? ` by ${conversion.convertedByName}` : ""}.{" "}
                    {conversion.leadId
                        ? <Link to={`/leads/${conversion.leadId}`}>Open Lead #{conversion.leadId} ({conversion.leadCompany})</Link>
                        : "That Lead has since been deleted."}
                    {" "}The prospect is kept as a record; continue the work on the Lead.
                </div>
            )}

            {error && (
                <div className="alert alert-danger" role="alert">
                    {error}
                    <button type="button" className="btn btn-sm btn-outline-danger ms-3" onClick={reload}>Reload</button>
                </div>
            )}

            <div className="row">

                <div className="col-lg-8">

                    <form onSubmit={saveDetails}>
                        {GROUPS.map(([title, fields]) => (
                            <SectionCard title={title} key={title}>
                                <div className="row">
                                    {fields.map(([key, label, kind]) => (
                                        <div className={kind === "long" ? "col-12" : "col-md-4"} key={key}>
                                            {draft ? (
                                                <div className="mb-3">
                                                    <label className="form-label small" htmlFor={`field-${key}`}>{label}</label>
                                                    {kind === "long" ? (
                                                        <textarea
                                                            id={`field-${key}`} className="form-control" rows={3}
                                                            value={draft[key]}
                                                            onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                                                        />
                                                    ) : (
                                                        <input
                                                            id={`field-${key}`} className="form-control"
                                                            type={kind === "email" ? "email" : "text"}
                                                            required={key === "fullName"}
                                                            value={draft[key]}
                                                            onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                                                        />
                                                    )}
                                                </div>
                                            ) : (
                                                <DetailField label={label} value={show(prospect.fields[key], kind)} />
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </SectionCard>
                        ))}
                        {draft && (
                            <div className="d-flex gap-2 justify-content-end mb-4">
                                <button type="button" className="btn btn-outline-secondary" onClick={() => setDraft(null)}>
                                    Cancel
                                </button>
                                <button type="submit" className="btn btn-primary" disabled={saving}>
                                    {saving ? "Saving..." : "Save details"}
                                </button>
                            </div>
                        )}
                    </form>

                    <SectionCard title="Notes and outreach history">

                        <form onSubmit={saveEntry} className="mb-3">
                            <div className="row g-2">
                                <div className="col-md-3">
                                    <select
                                        className="form-select" aria-label="Entry type" value={entry.type}
                                        onChange={(e) => setEntry({ ...EMPTY_ENTRY, type: e.target.value, details: entry.details })}
                                    >
                                        <option value="NOTE">Note</option>
                                        {!converted && <option value="OUTREACH">Outreach / response</option>}
                                    </select>
                                </div>
                                {entry.type === "OUTREACH" && (
                                    <>
                                        <div className="col-md-3">
                                            <select
                                                className="form-select" aria-label="Channel" required value={entry.channel}
                                                onChange={(e) => setEntry({ ...entry, channel: e.target.value })}
                                            >
                                                <option value="">Channel</option>
                                                {OUTREACH_CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                                            </select>
                                        </div>
                                        <div className="col-md-6">
                                            <BritishDateTimeInput
                                                aria-label="When (blank = now)" value={entry.occurredAt}
                                                onChange={(e) => setEntry({ ...entry, occurredAt: e.target.value })}
                                            />
                                        </div>
                                    </>
                                )}
                                {!converted && (
                                    <div className="col-md-4">
                                        <select
                                            className="form-select" aria-label="Change status" value={entry.outreachStatus}
                                            onChange={(e) => setEntry({ ...entry, outreachStatus: e.target.value })}
                                        >
                                            <option value="">Keep status</option>
                                            {OUTREACH_STATUSES.filter((s) => s.value !== "UNCONTACTED")
                                                .map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                        </select>
                                    </div>
                                )}
                                <div className="col-12">
                                    <textarea
                                        className="form-control" rows={2} maxLength={4000} required
                                        aria-label="Details"
                                        placeholder="What was said or noted, including any response or UPS requirement"
                                        value={entry.details}
                                        onChange={(e) => setEntry({ ...entry, details: e.target.value })}
                                    />
                                </div>
                                <div className="col-12 text-end">
                                    <button type="submit" className="btn btn-outline-primary" disabled={saving}>
                                        Add entry
                                    </button>
                                </div>
                            </div>
                        </form>

                        {prospect.activities.length === 0 && <p className="text-muted mb-0">No history yet.</p>}

                        <ul className="list-group list-group-flush">
                            {prospect.activities.map((a) => (
                                <li className="list-group-item px-0" key={a.id}>
                                    <div className="small text-muted">
                                        {formatDateTime(a.occurredAt)} · {a.employeeName} · {a.type.replaceAll("_", " ")}
                                        {a.channel ? ` (${a.channel})` : ""}
                                    </div>
                                    <div style={{ whiteSpace: "pre-wrap" }}>{a.details}</div>
                                </li>
                            ))}
                        </ul>

                    </SectionCard>

                </div>

                <div className="col-lg-4">

                    <SectionCard title="Status and assignment">
                        {converted ? (
                            <>
                                <DetailField label="Outreach status at conversion" status={summary.outreachStatus} />
                                <DetailField label="Assigned employee" value={summary.assignedEmployeeName} />
                                <DetailField label="Next action" value={summary.nextAction} />
                                <DetailField label="Last contacted" value={formatDateTime(summary.lastContactedAt)} />
                            </>
                        ) : (
                            <form onSubmit={saveManage}>
                                <label className="form-label small" htmlFor="status">Outreach status</label>
                                <select
                                    id="status" className="form-select mb-2" value={manage.outreachStatus}
                                    onChange={(e) => setManage({ ...manage, outreachStatus: e.target.value })}
                                >
                                    {OUTREACH_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
                                <label className="form-label small" htmlFor="owner">Assigned employee</label>
                                <select
                                    id="owner" className="form-select mb-2" value={manage.assignedEmployeeId}
                                    onChange={(e) => setManage({ ...manage, assignedEmployeeId: e.target.value })}
                                >
                                    <option value="">Unassigned</option>
                                    {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                                </select>
                                <label className="form-label small" htmlFor="next-action">Next action (note only)</label>
                                <input
                                    id="next-action" className="form-control mb-1" maxLength={500} value={manage.nextAction}
                                    onChange={(e) => setManage({ ...manage, nextAction: e.target.value })}
                                />
                                <div className="form-text mb-2">No reminder is created.</div>
                                <DetailField label="Last contacted" value={formatDateTime(summary.lastContactedAt)} />
                                <button type="submit" className="btn btn-primary w-100" disabled={saving || !!draft}>
                                    Save status
                                </button>
                            </form>
                        )}
                    </SectionCard>

                    {prospect.relatedRecords.length > 0 && (
                        <SectionCard title="Possible related records">
                            <ul className="list-unstyled small mb-0">
                                {prospect.relatedRecords.map((m) => (
                                    <li className="mb-2" key={`${m.source}-${m.id}`}>
                                        <Link to={recordPath(m)}>{matchLabel(m)}</Link>
                                        {" "}- {[m.name, m.company].filter(Boolean).join(", ")}
                                        <div className="text-muted">{m.reason}</div>
                                    </li>
                                ))}
                            </ul>
                        </SectionCard>
                    )}

                    <SectionCard title="Source">
                        <DetailField label="Provider" value={provenance.provider} />
                        {provenance.importBatchId && (
                            <DetailField
                                label="Import"
                                value={<Link to={`/prospects/imports/${provenance.importBatchId}`}>
                                    #{provenance.importBatchId} {provenance.fileName}
                                </Link>}
                            />
                        )}
                        <DetailField label="Imported by" value={provenance.importedByName} />
                        <DetailField label="Imported on" value={formatDateTime(provenance.importedAt)} />
                        <DetailField label="Last updated" value={formatDateTime(prospect.updatedAt)} />
                        {Object.keys(provenance.otherSourceColumns).length > 0 && (
                            <details>
                                <summary className="small">Other columns from the file</summary>
                                <dl className="small mt-2 mb-0">
                                    {Object.entries(provenance.otherSourceColumns).map(([key, value]) => (
                                        <div key={key}>
                                            <dt>{key}</dt>
                                            <dd className="text-break">{value}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </details>
                        )}
                    </SectionCard>

                </div>

            </div>

        </>

    );

}
