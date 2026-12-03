import api, { requestExport, toListParams, withRowCount } from "./api";

// Prospects / Enrichment - every endpoint is ADMIN / EMPLOYEE only on the backend.

// An import reads and checks thousands of rows; it needs longer than the
// default request timeout.
const IMPORT_TIMEOUT_MS = 5 * 60 * 1000;

export const getProspects = async (listArgs) => {
    const response = await api.get("/prospects", { params: toListParams(listArgs) });
    return response.data;
};

export const getProspect = async (id) => (await api.get(`/prospects/${id}`)).data;

export const updateProspect = async (id, change) => (await api.put(`/prospects/${id}`, change)).data;

export const addProspectActivity = async (id, activity) =>
    (await api.post(`/prospects/${id}/activities`, activity)).data;

export const bulkAssignProspects = async (ids, assignedEmployeeId) =>
    (await api.post("/prospects/bulk-assign", { ids, assignedEmployeeId })).data;

export const getProspectSummary = async () => (await api.get("/prospects/summary")).data;

export const getProspectFilterOptions = async () => (await api.get("/prospects/filter-options")).data;

export const getConversionDraft = async (id) => (await api.get(`/prospects/${id}/conversion-draft`)).data;

// `lead` is the completed Lead form, in the same shape POST /leads takes.
export const convertProspect = async (id, lead) => (await api.post(`/prospects/${id}/convert`, lead)).data;

// columns: the table's visible column keys, in displayed order - the file
// contains exactly those columns. Left out, the server writes its full default set.
export const exportProspects = async ({ sort = null, filters = {}, selection = null, columns = null } = {}) => {
    const response = await requestExport("/prospects/export", {
        sortBy: sort?.field || undefined,
        sortDir: sort?.dir || undefined,
        ...filters,
        columns: columns && columns.length > 0 ? columns.join(",") : undefined,
    }, selection);
    return withRowCount(response);
};

const importStep = (step) => async (request) =>
    (await api.post(`/prospects/import/${step}`, request, { timeout: IMPORT_TIMEOUT_MS })).data;

export const analyzeImport = importStep("analyze");
export const previewImport = importStep("preview");
export const confirmImport = importStep("confirm");

export const getImportBatches = async (page = 0, size = 25) =>
    (await api.get("/prospects/import-batches", { params: { page, size } })).data;

export const getImportBatch = async (id) => (await api.get(`/prospects/import-batches/${id}`)).data;
