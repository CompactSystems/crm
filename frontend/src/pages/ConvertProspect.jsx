import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import PageHeader from "../components/PageHeader";
import LeadForm from "../components/LeadForm";
import { amcRangeError } from "../utils/amc";
import LoadingState from "../components/ui/LoadingState";
import useListReturn from "../hooks/useListReturn";
import { convertProspect, getConversionDraft } from "../services/prospectService";
import { hasPickedItem, lineItemErrors, toRequestItems } from "../utils/lineItems";
import { errorMessage } from "../utils/prospects";

// The Lead form's fields in the same shape AddLead starts with, filled from the
// prospect where it has a value.
function toForm(draft) {

    const value = (key) => draft[key] ?? "";

    return {
        companyName: value("companyName"),
        contactPerson: value("contactPerson"),
        designation: value("designation"),
        phone: value("phone"),
        alternatePhone: value("alternatePhone"),
        email: value("email"),
        secondaryEmail: value("secondaryEmail"),
        city: value("city"),
        state: value("state"),
        pincode: value("pincode"),
        industryId: value("industryId"),
        industryName: value("industryName"),
        leadSourceId: value("leadSourceId"),
        leadSourceName: value("leadSourceName"),
        products: [{ itemId: "", itemName: "", quantity: 1 }],
        batteries: [{ itemId: "", itemName: "", quantity: 1 }],
        description: value("description"),
        finalRemarks: "",
        leadStatus: draft.leadStatus || "NEW",
        invalidReason: "",
        contactDeadline: "",
        amcFromDate: "",
        amcToDate: "",
        assignedEmployeeId: value("assignedEmployeeId"),
    };

}

const REQUIRED = [
    ["companyName", "Company Name"], ["contactPerson", "Contact Person"], ["designation", "Designation"],
    ["phone", "Phone (10 digits)"], ["city", "City"], ["state", "State"], ["industryId", "Industry"],
    ["leadSourceId", "Lead Source"], ["leadStatus", "Lead Status"], ["assignedEmployeeId", "Assigned Employee"],
];

function missingFields(form) {

    const missing = REQUIRED
        .filter(([key]) => key === "phone"
            ? !/^\d{10}$/.test(String(form.phone))
            : !String(form[key] ?? "").trim())
        .map(([, label]) => label);

    if (!hasPickedItem(form.products)) {
        missing.push("Product");
    }

    if (form.leadStatus === "INVALID" && !String(form.invalidReason || "").trim()) {
        missing.push("Invalid reason");
    }

    return missing;

}

// Convert to Lead: the ordinary Lead form, prefilled. Opening this page creates
// nothing; the Lead is created only when the completed form is saved.
// Keyed by id: another prospect never starts with this one's form.
export default function ConvertProspect() {

    const { id } = useParams();

    return <ConvertProspectForm key={id} id={id} />;

}

function ConvertProspectForm({ id }) {

    const navigate = useNavigate();
    const { returnState } = useListReturn("/prospects");

    const [draft, setDraft] = useState(null);
    const [form, setForm] = useState(null);
    const [loadError, setLoadError] = useState("");
    const [saveError, setSaveError] = useState("");
    const [triedToSave, setTriedToSave] = useState(false);
    const [saving, setSaving] = useState(false);
    // one submission at a time (the server also refuses a second Lead)
    const savingRef = useRef(false);

    const load = useCallback(() => {
        getConversionDraft(id)
            .then((result) => {
                setDraft(result);
                setForm(result.draft ? toForm(result.draft) : null);
            })
            .catch((e) => setLoadError(errorMessage(e, "Unable to prepare the conversion.")));
    }, [id]);

    useEffect(() => {
        load();
    }, [load]);

    const back = () => navigate(`/prospects/${id}`, { state: returnState });

    const handleChange = (e) => {
        const { name, value } = e.target;
        setForm((previous) => ({ ...previous, [name]: value }));
    };

    async function handleSubmit(e) {

        e.preventDefault();
        setTriedToSave(true);

        if (savingRef.current
            || Object.keys(lineItemErrors(form, { productRequired: true })).length > 0
            || amcRangeError(form.amcFromDate, form.amcToDate)) {
            return;
        }

        savingRef.current = true;
        setSaving(true);
        setSaveError("");

        try {

            const result = await convertProspect(id, {
                ...form,
                amcFromDate: form.amcFromDate || null,
                amcToDate: form.amcToDate || null,
                assignedEmployeeId: Number(form.assignedEmployeeId),
                products: toRequestItems(form.products, "productId"),
                batteries: toRequestItems(form.batteries, "batteryId")
            });

            alert(result.alreadyConverted
                ? "This prospect had already been converted. No new Lead was created."
                : "Lead Created Successfully");

            navigate(result.leadId ? `/leads/${result.leadId}` : `/prospects/${id}`, { replace: true });

        } catch (error) {

            console.error(error);

            // Retrying is safe: a prospect can only ever become one Lead.
            const message = errorMessage(error,
                "Unable to create the lead. You can try again - a second Lead will not be created.");

            setSaveError(message);
            alert(message);

        } finally {

            savingRef.current = false;
            setSaving(false);

        }

    }

    if (loadError) {
        return (
            <div className="alert alert-danger" role="alert">
                {loadError}
                <button type="button" className="btn btn-sm btn-outline-danger ms-3" onClick={() => { setLoadError(""); load(); }}>Retry</button>
                <Link className="ms-3" to="/prospects">Back to Prospects</Link>
            </div>
        );
    }

    if (!draft) {
        return <LoadingState />;
    }

    if (draft.alreadyConverted) {
        return (
            <>
                <PageHeader title="Already converted" subtitle={draft.prospectName} />
                <div className="alert alert-info">
                    This prospect has already been converted, so no new Lead can be created from it.{" "}
                    {draft.leadId
                        ? <Link to={`/leads/${draft.leadId}`}>Open the Lead</Link>
                        : "The Lead created from it has since been deleted."}
                    <div className="mt-2">
                        <Link to={`/prospects/${id}`}>Back to the prospect</Link>
                    </div>
                </div>
            </>
        );
    }

    const missing = missingFields(form);

    return (

        <>

            <PageHeader
                title="Convert to Lead"
                subtitle={`${draft.prospectName} - review, complete and save. No Lead exists until you save.`}
            />

            {missing.length > 0 ? (
                <div className="alert alert-warning" role="status" data-testid="missing-fields">
                    <strong>Still required:</strong> {missing.join(", ")}.
                </div>
            ) : (
                <div className="alert alert-success" role="status" data-testid="missing-fields">
                    All required fields are filled in.
                </div>
            )}

            {draft.notes.length > 0 && (
                <ul className="alert alert-info small ps-4">
                    {draft.notes.map((note) => <li key={note}>{note}</li>)}
                </ul>
            )}

            {saveError && <div className="alert alert-danger" role="alert">{saveError}</div>}

            <div className="card shadow-sm border-0">
                <div className="card-body">
                    <LeadForm
                        form={form}
                        handleChange={handleChange}
                        handleSubmit={handleSubmit}
                        loading={saving}
                        submitText="Save Lead"
                        onCancel={back}
                        productRequired
                        lineItemErrors={triedToSave ? lineItemErrors(form, { productRequired: true }) : {}}
                    />
                </div>
            </div>

        </>

    );

}
