import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import PageHeader from "../components/PageHeader";
import DataTable from "../components/DataTable";
import ListPagination from "../components/list/ListPagination";
import LoadingState from "../components/ui/LoadingState";
import ImportReport from "../components/prospects/ImportReport";
import { getImportBatch, getImportBatches } from "../services/prospectService";
import { formatDateTime } from "../utils/formatDate";
import { errorMessage } from "../utils/prospects";

const COLUMNS = [
    { key: "id", label: "#" },
    {
        key: "fileName", label: "File",
        render: (r) => <Link to={`/prospects/imports/${r.id}`}>{r.fileName}</Link>
    },
    { key: "provider", label: "Source" },
    { key: "importedByName", label: "Imported By" },
    { key: "createdAt", label: "Date", render: (r) => formatDateTime(r.createdAt) },
    { key: "status", label: "Status", render: (r) => r.status.replaceAll("_", " ") },
    { key: "rowsRead", label: "Rows" },
    { key: "createdCount", label: "Created" },
    {
        key: "skipped", label: "Not Imported",
        render: (r) => r.duplicateCount + r.reviewSkippedCount + r.invalidCount + r.failedCount
    },
];

// Past imports; with an :id, that import's full report.
export default function ProspectImports() {

    const { id } = useParams();

    return <Imports key={id || "list"} id={id} />;

}

function Imports({ id }) {

    const navigate = useNavigate();

    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [page, setPage] = useState(0);
    const [size, setSize] = useState(25);

    const load = useCallback(() => {
        (id ? getImportBatch(id) : getImportBatches(page, size))
            .then((result) => { setError(""); setData(result); })
            .catch((e) => setError(errorMessage(e, "Unable to load the import history.")));
    }, [id, page, size]);

    useEffect(() => {
        load();
    }, [load]);

    const result = data;

    return (

        <>

            <PageHeader
                title={id ? `Import #${id}` : "Import History"}
                subtitle={id ? "What happened to each row" : "Prospect imports, newest first"}
                buttonText="Import Prospects"
                onButtonClick={() => navigate("/prospects/import")}
            />

            <div className="mb-3">
                <Link to={id ? "/prospects/imports" : "/prospects"}>
                    <i className="bi bi-arrow-left me-1"></i>{id ? "All imports" : "Prospects"}
                </Link>
            </div>

            {error && (
                <div className="alert alert-danger" role="alert">
                    {error}
                    <button type="button" className="btn btn-sm btn-outline-danger ms-3" onClick={() => { setError(""); setData(null); load(); }}>Retry</button>
                </div>
            )}

            {!result && !error && <LoadingState />}

            {result && id && (
                <>
                    <ImportReport report={result} />
                    <Link className="btn btn-outline-primary mt-3" to={`/prospects?filters=${
                        encodeURIComponent(JSON.stringify({ importBatchId: [String(result.batch.id)] }))}`}>
                        Show the {result.recordsPresent} prospect(s) from this import
                    </Link>
                </>
            )}

            {result && !id && (
                <>
                    <DataTable columns={COLUMNS} data={result.content} loading={false} />
                    <ListPagination
                        page={result.page} pageSize={size} totalPages={result.totalPages}
                        totalElements={result.totalElements} onPageChange={setPage}
                        onPageSizeChange={(next) => { setSize(next); setPage(0); }}
                    />
                </>
            )}

        </>

    );

}
