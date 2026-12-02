import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { getProspectSummary } from "../../services/prospectService";

const link = (filters) => `/prospects?filters=${encodeURIComponent(JSON.stringify(filters))}`;

const open = (status) => link({ outreachStatus: [status], conversion: "NOT_CONVERTED" });

// The ADMIN / EMPLOYEE Prospects section of the dashboard. It loads on its own, so it
// never affects the CRM's other dashboard numbers. The Dashboard renders it for
// administrators only, and the backend refuses everyone else.
export default function ProspectSummary() {

    const [summary, setSummary] = useState(null);
    const [failed, setFailed] = useState(false);

    const load = useCallback(() => {
        getProspectSummary().then(setSummary).catch(() => setFailed(true));
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const tiles = summary ? [
        ["Total", summary.total, "/prospects"],
        ["Uncontacted", summary.uncontacted, open("UNCONTACTED")],
        ["Contacted", summary.contacted, open("CONTACTED")],
        ["Interested", summary.interested, open("INTERESTED")],
        ["Not interested", summary.notInterested, open("NOT_INTERESTED")],
        ["Unresponsive", summary.unresponsive, open("UNRESPONSIVE")],
        ["Converted", summary.converted, link({ conversion: "CONVERTED" })],
        ["Conversion rate", `${summary.conversionRate}%`, null],
    ] : [];

    return (

        <div className="card shadow-sm border-0 mt-4" data-testid="prospect-summary">

            <div className="card-header bg-white d-flex justify-content-between align-items-center">
                <h5 className="fw-bold mb-0">Prospects</h5>
                <Link className="btn btn-sm btn-outline-primary" to="/prospects">View All</Link>
            </div>

            <div className="card-body">

                {failed && (
                    <div className="text-muted">
                        Prospect figures could not be loaded.
                        <button type="button" className="btn btn-sm btn-link" onClick={() => { setFailed(false); load(); }}>Retry</button>
                    </div>
                )}

                {!failed && !summary && <span className="text-muted">Loading...</span>}

                {!failed && summary && (
                    <div className="row g-2">
                        {tiles.map(([label, value, to]) => (
                            <div className="col-6 col-md-3" key={label}>
                                <div className="border rounded p-2 text-center h-100">
                                    <div className="fs-4 fw-bold">{value}</div>
                                    {to
                                        ? <Link className="small" to={to}>{label}</Link>
                                        : <span className="small text-muted">{label}</span>}
                                </div>
                            </div>
                        ))}
                        <div className="col-12 small text-muted">
                            Status figures count prospects that have not been converted.
                        </div>
                    </div>
                )}

            </div>

        </div>

    );

}
