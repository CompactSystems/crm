import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import PageHeader from "../components/PageHeader";
import DataTable from "../components/DataTable";
import StatusBadge from "../components/ui/StatusBadge";
import FilterPanel from "../components/list/FilterPanel";
import ManageColumnsMenu from "../components/list/ManageColumnsMenu";
import BulkActionBar from "../components/list/BulkActionBar";
import RecordLink from "../components/list/RecordLink";
import ListPagination from "../components/list/ListPagination";
import RowActionsMenu from "../components/list/RowActionsMenu";
import DeleteModal from "../components/DeleteModal";
import EmailComposerModal from "../components/email/EmailComposerModal";
import BulkKeepInTouchModal from "../components/email/BulkKeepInTouchModal";
import BulkEmailModal from "../components/email/BulkEmailModal";
import BulkEmailResumeBanner from "../components/email/BulkEmailResumeBanner";
import BulkWhatsAppModal from "../components/whatsapp/BulkWhatsAppModal";
import BulkWhatsAppResumeBanner from "../components/whatsapp/BulkWhatsAppResumeBanner";

import { BULK_EMAIL_MAX_RECORDS } from "../services/bulkEmailService";
import { BULK_WHATSAPP_MAX_RECORDS } from "../services/bulkWhatsAppService";
import useServerList from "../hooks/useServerList";
import usePersistedColumns from "../hooks/usePersistedColumns";
import { formatDate } from "../utils/formatDate";
import { downloadBlob, exportCountNotice, exportErrorMessage } from "../utils/downloadFile";
import { describeDeleteImpact } from "../utils/deleteImpact";

import {
    getAllLeads,
    bulkDeleteLeads,
    exportLeads,
    deleteLead,
    getLeadDeleteImpact
} from "../services/leadService";
import { getAllIndustries } from "../services/industryService";
import { getAllLeadSources } from "../services/leadSourceService";
import { getAllProducts } from "../services/productService";
import { getAllBatteries } from "../services/batteryService";
import { getAllEmployees } from "../services/employeeService";
import useEmailAccess from "../hooks/useEmailAccess";
import useWhatsAppAccess from "../hooks/useWhatsAppAccess";

// The Lead Status shown to users is exactly NEW / VALID / INVALID. A lead
// saved with an older opportunity-style status (WON, LOST, QUOTATION SENT,
// DROPPED...) is shown under the group it maps to (see the backend's
// LeadWorkflow.effectiveStatus) with its original value as a small tag, and
// is found by the same group in this filter.
const LEAD_STATUS_OPTIONS = [
    { value: "NEW", label: "New" },
    { value: "VALID", label: "Valid" },
    { value: "INVALID", label: "Invalid" },
];

// The normal Leads page lists only NEW leads and VALID leads that have not
// been converted yet - INVALID and converted leads are not on it (they stay
// available under Lead Categories) - so offering "Invalid" here would only
// ever give an empty list.
const ACTIVE_LEAD_STATUS_OPTIONS = [
    { value: "NEW", label: "New" },
    { value: "VALID", label: "Valid (not yet converted)" },
];

// The stored status of leads created before the NEW / VALID / INVALID workflow
// (they are shown under the group they map to, with this value as a tag).
const LEGACY_STATUS_OPTIONS = [
    "CONTACTED", "QUOTATION_SENT", "NEGOTIATION", "WON", "LOST", "DROPPED", "UNRESPONSIVE", "INACTIVE",
].map((value) => ({ value, label: value.replaceAll("_", " ") }));

const LEAD_VALIDITY_OPTIONS = [
    { value: "VALID", label: "Valid" },
    { value: "INVALID", label: "Invalid" },
];

// Exported only so the column tests can check each renderer.
// eslint-disable-next-line react-refresh/only-export-components
export const ALL_LEAD_COLUMNS = [
    {
        key: "companyName", label: "Company", sortable: true, sortKey: "company",
        render: (row) => (
            <RecordLink to={`/leads/${row.id}`} className="record-link">
                {row.companyName}
            </RecordLink>
        )
    },
    { key: "contactPerson", label: "Contact Person", sortable: true },
    { key: "phone", label: "Phone" },
    { key: "email", label: "Email" },
    {
        key: "leadStatus",
        label: "Lead Status",
        sortable: true,
        sortKey: "status",
        render: (row) => (
            <>
                <StatusBadge status={row.effectiveLeadStatus || row.leadStatus} />
                {row.legacyStatus && (
                    <span
                        className="badge bg-light text-dark border ms-1"
                        title="Older status kept from before the simplified lead statuses"
                    >
                        was {row.legacyStatus.replaceAll("_", " ")}
                    </span>
                )}
                {row.stale && (
                    <span
                        className="badge bg-warning-subtle text-warning-emphasis border ms-1"
                        title="No edit or follow-up for 6+ months. This is only a flag - the lead's status has not been changed."
                    >
                        stale 6+ months
                    </span>
                )}
                {row.contactOverdue && (
                    <i
                        className="bi bi-telephone-x-fill text-danger ms-2"
                        title={`Contact deadline (${formatDate(row.contactDeadline)}) has passed and the lead has not been contacted`}
                    ></i>
                )}
            </>
        )
    },
    { key: "leadSource", label: "Lead Source", render: (row) => row.leadSource?.name || "-" },
    { key: "industry", label: "Industry", render: (row) => row.industry?.name || "-" },
    {
        key: "products",
        label: "Product",
        render: (row) =>
            (row.leadProducts || []).map((lp) => lp.product?.name).filter(Boolean).join(", ") || "-"
    },
    {
        key: "batteries",
        label: "Battery",
        render: (row) =>
            (row.leadBatteries || []).map((lb) => lb.battery?.name).filter(Boolean).join(", ") || "-"
    },
    // Calendar dates (ISO yyyy-MM-dd from the API) shown as dd/MM/yyyy, "-" when unset.
    { key: "amcFromDate", label: "AMC From Date", render: (row) => formatDate(row.amcFromDate) },
    { key: "amcToDate", label: "AMC To Date", render: (row) => formatDate(row.amcToDate) },
    {
        key: "assignedEmployee",
        label: "Assigned Employee",
        sortable: true,
        render: (row) => row.assignedEmployee?.name || "-"
    },
    { key: "city", label: "City" },
    {
        key: "createdAt",
        label: "Created Date",
        sortable: true,
        sortKey: "createdDate",
        render: (row) => formatDate(row.createdAt)
    },
];

// Product/Battery are core business fields on Lead, so they stay visible
// by default alongside contact/status/ownership info. The rest (email,
// lead source, industry, city) stay one click away via Manage Columns
// instead of crowding the table on first load.
// eslint-disable-next-line react-refresh/only-export-components
export const DEFAULT_VISIBLE_LEAD_COLUMNS = [
    "companyName", "contactPerson", "phone", "leadStatus", "products", "batteries", "amcFromDate", "amcToDate",
    "assignedEmployee", "createdAt"
];

export default function Leads({
    title = "Leads",
    fetchLeads = getAllLeads,
    addLeadPath = "/leads/add",
    // Optional explanatory text shown under the page header (Inactive page).
    notice = null,
    // Which lead category the Export button exports (backend default: ACTIVE,
    // the normal Leads page) and any extra export parameters that mirror a
    // status page's forced server-side filter (e.g. { status: "DROPPED" }).
    exportCategory = undefined,
    exportParams = {},
    showAddLead = true,
    // Prefix for this list's URL state (see useServerList) - set when the
    // page shows a second list, so the two never share paging or search.
    listParamPrefix = ""
}) {

    const navigate = useNavigate();
    const location = useLocation();

    // Backend is the source of truth (LEAD_DELETE/LEAD_EXPORT are
    // ADMIN-only permissions - see LeadService) - this only controls
    // whether the checkbox/bulk-delete/export affordances are shown at all,
    // same "UX/defense-in-depth guard" rationale as AdminRoute.
    const isAdmin = localStorage.getItem("role") === "ADMIN";

    // Whether the user's role grants EMAIL_SEND (see useEmailAccess). This
    // only controls whether the email actions are shown at all; the backend
    // re-checks the real scope on every call regardless.
    const canSendEmail = useEmailAccess();
    // Whether the role grants WHATSAPP_SEND (provider readiness is checked in the dialog).
    const canSendWhatsApp = useWhatsAppAccess();

    // Every employee can export leads (LEAD_EXPORT is granted to every role by
    // migration V11); the backend limits the file to the records the caller
    // may already view and answers 403 otherwise (shown by handleExport).

    // The default list (GET /leads) is the operational one: NEW + VALID not yet converted.
    const isActiveList = fetchLeads === getAllLeads;

    const list = useServerList({
        fetchFn: fetchLeads,
        initialSort: { field: "createdDate", dir: "desc" },
        paramPrefix: listParamPrefix
    });

    const columns = usePersistedColumns("crm.columns.leads", ALL_LEAD_COLUMNS, DEFAULT_VISIBLE_LEAD_COLUMNS);

    const [industries, setIndustries] = useState([]);
    const [leadSources, setLeadSources] = useState([]);
    const [products, setProducts] = useState([]);
    const [batteries, setBatteries] = useState([]);
    const [employees, setEmployees] = useState([]);

    useEffect(() => {

        getAllIndustries().then(setIndustries).catch(() => {});
        getAllLeadSources().then(setLeadSources).catch(() => {});
        getAllProducts().then(setProducts).catch(() => {});
        getAllBatteries().then(setBatteries).catch(() => {});

        // A plain Employee has no grant to list the roster (403) - that's
        // expected, not an error; the Assigned Employee filter just won't
        // offer options for them (their own scope is OWN anyway).
        getAllEmployees().then(setEmployees).catch(() => {});

    }, []);

    // Categorical filters are multi-select: any of the chosen values within a
    // filter (e.g. status New OR Valid), and every filter must match (AND).
    const filterDefs = useMemo(() => {

        const defs = [
            {
                key: "statusGroup", label: "Lead Status", type: "multiselect",
                options: isActiveList ? ACTIVE_LEAD_STATUS_OPTIONS : LEAD_STATUS_OPTIONS
            },
            {
                key: "leadSourceId", label: "Lead Source", type: "multiselect",
                options: leadSources.map((s) => ({ value: s.id, label: s.name }))
            },
            {
                key: "industryId", label: "Industry", type: "multiselect",
                options: industries.map((i) => ({ value: i.id, label: i.name }))
            },
            {
                key: "productId", label: "Product", type: "multiselect",
                options: products.map((p) => ({ value: p.id, label: p.name }))
            },
            {
                key: "batteryId", label: "Battery", type: "multiselect",
                options: batteries.map((b) => ({ value: b.id, label: b.name }))
            },
        ];

        if (employees.length > 0) {
            defs.push({
                key: "assignedEmployeeId", label: "Assigned Employee", type: "multiselect",
                options: employees.map((e) => ({ value: e.id, label: e.name }))
            });
        }

        defs.push(
            { key: "city", label: "City", type: "text" },
            { key: "state", label: "State", type: "text" },
            { key: "status", label: "Original (older) status", type: "multiselect", options: LEGACY_STATUS_OPTIONS },
            ...(isActiveList ? [] : [
                { key: "leadValidity", label: "Lead Validity", type: "multiselect", options: LEAD_VALIDITY_OPTIONS }
            ]),
            { key: "created", label: "Created Date", type: "daterange", fromKey: "createdFrom", toKey: "createdTo" }
        );

        return defs;

    }, [industries, leadSources, products, batteries, employees, isActiveList]);

    const [bulkDeleting, setBulkDeleting] = useState(false);
    const [exporting, setExporting] = useState(false);

    // Individual Send Email (row menu) - the target lead being composed to.
    const [composerLead, setComposerLead] = useState(null);

    // Bulk Send Keep in Touch (bulk action bar).
    const [showBulkEmailModal, setShowBulkEmailModal] = useState(false);

    // Bulk Email (template-based, personalised per lead) - see BulkEmailModal.
    const [showBulkEmail, setShowBulkEmail] = useState(false);
    // Re-opening an unfinished batch (no selection needed) - see BulkEmailResumeBanner.
    const [resumeBulkEmail, setResumeBulkEmail] = useState(false);
    // Bulk WhatsApp (admin-made template, opted-in numbers only) - see BulkWhatsAppModal.
    const [showBulkWhatsApp, setShowBulkWhatsApp] = useState(false);
    const [resumeBulkWhatsApp, setResumeBulkWhatsApp] = useState(false);

    // Row-level Delete Lead (row menu) - same delete-impact-preview flow
    // LeadDetails.jsx already uses, now also reachable directly from the list.
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleteImpact, setDeleteImpact] = useState(null);
    const [showDeleteModal, setShowDeleteModal] = useState(false);

    async function openDeleteModal(lead) {

        setDeleteTarget(lead);

        try {

            const impact = await getLeadDeleteImpact(lead.id);
            setDeleteImpact(impact);

        } catch (error) {

            console.error(error);
            setDeleteImpact(null);

        }

        setShowDeleteModal(true);

    }

    async function confirmDelete() {

        try {

            await deleteLead(deleteTarget.id);

            setShowDeleteModal(false);
            setDeleteTarget(null);

            await list.reload();

        } catch (error) {

            console.error(error);
            alert(error.response?.data?.message || "Unable to delete lead.");
            setShowDeleteModal(false);

        }

    }

    function buildRowActions(row) {

        const items = [];

        if (canSendEmail) {
            items.push({
                label: "Send Email",
                icon: "bi-envelope",
                onClick: () => setComposerLead(row),
            });
        }

        if (isAdmin) {
            items.push({
                label: "Delete Lead",
                icon: "bi-trash",
                danger: true,
                onClick: () => openDeleteModal(row),
            });
        }

        return items;

    }

    async function handleBulkDelete() {

        if (!window.confirm(
            `Delete ${list.selectedIds.length} selected lead(s)? ` +
            "Any Opportunity, Won Customer record and Follow-Ups belonging to them will also be deleted."
        )) {
            return;
        }

        setBulkDeleting(true);

        try {

            const result = await bulkDeleteLeads(list.selectedIds);

            if (result.skippedIds && result.skippedIds.length > 0) {
                alert(
                    `Deleted ${result.succeededIds.length} lead(s). ` +
                    `Skipped ${result.skippedIds.length} you're not authorized to delete or that no longer exist - they are still selected.`
                );
            }

            // Deleted records leave the selection; skipped ones stay ticked.
            list.removeFromSelection(result.succeededIds || []);
            await list.reload();

        } catch (error) {

            console.error(error);
            alert("Unable to delete the selected leads.");

        } finally {

            setBulkDeleting(false);

        }

    }

    async function handleExport(selectedOnly) {

        setExporting(true);

        try {

            const blob = await exportLeads({
                sort: list.sort,
                filters: { search: list.search || undefined, ...list.filters, ...exportParams },
                selection: selectedOnly ? list.selection : null,
                category: exportCategory,
            });

            downloadBlob(blob, "leads.xlsx");

            const notice = exportCountNotice(
                blob, selectedOnly ? list.selectedCount : list.totalElements, "leads");

            if (notice) {
                alert(notice);
            }

        } catch (error) {

            console.error(error);
            alert(await exportErrorMessage(error, "leads"));

        } finally {

            setExporting(false);

        }

    }

    return (

        <>

            {notice}

            <PageHeader
                title={title}
                subtitle={`${list.totalElements} Lead(s) Found`}
                buttonText={showAddLead ? "Add Lead" : undefined}
                onButtonClick={() => navigate(addLeadPath)}
            />

            {!showBulkEmail && !resumeBulkEmail && (
                <BulkEmailResumeBanner target="LEAD" onResume={() => setResumeBulkEmail(true)} />
            )}

            {canSendWhatsApp && !showBulkWhatsApp && !resumeBulkWhatsApp && (
                <BulkWhatsAppResumeBanner target="LEAD" onResume={() => setResumeBulkWhatsApp(true)} />
            )}

            <div className="card shadow-sm border-0 mb-3">

                <div className="card-body">

                    <div className="d-flex flex-wrap gap-2 align-items-center">

                        <div className="flex-grow-1" style={{ minWidth: "240px" }}>

                            <div className="input-group">

                                <span className="input-group-text bg-white">
                                    <i className="bi bi-search"></i>
                                </span>

                                <input
                                    type="text"
                                    className="form-control border-start-0"
                                    placeholder="Search by company, contact, phone or email..."
                                    value={list.search}
                                    onChange={(e) => list.setSearch(e.target.value)}
                                />

                            </div>

                        </div>

                        <FilterPanel
                            filterDefs={filterDefs}
                            filters={list.filters}
                            onChange={list.setFilters}
                            onClear={list.clearFilters}
                        />

                        <ManageColumnsMenu
                            allColumns={columns.allColumns}
                            visibleKeys={columns.visibleKeys}
                            onToggle={columns.toggleColumn}
                            onReset={columns.resetColumns}
                        />

                        {(
                            <div className="dropdown">

                                <button
                                    className="btn btn-outline-secondary dropdown-toggle"
                                    type="button"
                                    data-bs-toggle="dropdown"
                                    disabled={exporting}
                                >
                                    <i className="bi bi-download me-2"></i>
                                    Export
                                </button>

                                <ul className="dropdown-menu dropdown-menu-end">
                                    <li>
                                        <button className="dropdown-item" onClick={() => handleExport(false)}>
                                            Export all matching
                                        </button>
                                    </li>
                                    <li>
                                        <button
                                            className="dropdown-item"
                                            disabled={list.selectedCount === 0}
                                            onClick={() => handleExport(true)}
                                        >
                                            Export selected ({list.selectedCount})
                                        </button>
                                    </li>
                                </ul>

                            </div>
                        )}

                    </div>

                </div>

            </div>

            {(
                <BulkActionBar
                    count={list.selectedCount}
                    onClear={list.clearSelection}
                    allMatching={list.allMatching}
                    excludedCount={list.excludedIds.length}
                    pageFullySelected={list.pageFullySelected}
                    pageRowCount={list.data.length}
                    totalElements={list.totalElements}
                    onSelectAllMatching={list.selectAllMatching}
                    pageSelectedCount={list.pageSelectedCount}
                    notice={list.selectionNotice}
                    onDismissNotice={list.dismissSelectionNotice}
                    actions={[
                        {
                            key: "export", label: "Export Selected", icon: "bi-download",
                            variant: "btn-outline-secondary", onClick: () => handleExport(true), disabled: exporting
                        },
                        ...(isAdmin ? [
                            {
                                key: "delete", label: "Delete", icon: "bi-trash",
                                variant: "btn-outline-danger", onClick: handleBulkDelete, disabled: bulkDeleting,
                                unavailableForAllMatching:
                                    "Delete only works on records you tick individually, so nothing is deleted by accident."
                            },
                        ] : []),
                        ...(canSendWhatsApp ? [{
                            key: "bulkWhatsApp", label: "Bulk WhatsApp", icon: "bi-whatsapp",
                            variant: "btn-outline-success", onClick: () => setShowBulkWhatsApp(true),
                            maxCount: BULK_WHATSAPP_MAX_RECORDS,
                            unavailableForAllMatching:
                                "Bulk WhatsApp sends to records you tick individually (at most 100 per batch). " +
                                "Clear the selection and tick the records instead."
                        }] : []),
                        ...(canSendEmail ? [
                            {
                                key: "bulkEmail", label: "Bulk Email", icon: "bi-envelope-paper",
                                variant: "btn-outline-primary", onClick: () => setShowBulkEmail(true),
                                maxCount: BULK_EMAIL_MAX_RECORDS,
                                unavailableForAllMatching:
                                    "Bulk Email sends to records you tick individually (at most 100 per batch). " +
                                    "Clear the selection and tick the records instead."
                            },
                            {
                                key: "keepInTouch", label: "Send Keep in Touch", icon: "bi-envelope",
                                variant: "btn-outline-primary", onClick: () => setShowBulkEmailModal(true),
                                // Same per-batch limit as Bulk Email (its eligibility
                                // check sends the ids in the request URL).
                                maxCount: BULK_EMAIL_MAX_RECORDS,
                                unavailableForAllMatching:
                                    "Keep in Touch sends to records you tick individually. " +
                                    "Clear the selection and tick the records instead."
                            },
                        ] : []),
                    ]}
                />
            )}

            <DataTable
                columns={columns.visibleColumns}
                data={list.data}
                loading={list.loading}
                selectable
                selectedIds={list.selectedIds}
                isRowSelected={list.isSelected}
                onToggleSelect={list.toggleSelect}
                onToggleSelectAll={list.toggleSelectAll}
                sort={list.sort}
                onSortChange={list.toggleSort}
                onRowClick={(row) => navigate(`/leads/${row.id}`, { state: { from: location.pathname + location.search } })}
                renderActions={(row) => <RowActionsMenu items={buildRowActions(row)} />}
            />

            <ListPagination
                page={list.page}
                pageSize={list.pageSize}
                totalPages={list.totalPages}
                totalElements={list.totalElements}
                onPageChange={list.setPage}
                onPageSizeChange={list.setPageSize}
            />

            {!list.loading && list.data.length === 0 && (
                <div className="alert alert-light border text-center mt-3">
                    <i className="bi bi-search me-2"></i>
                        No matching leads found.
                </div>
            )}

            {list.error && !list.loading && (
                <div className="alert alert-danger text-center mt-3">
                    <i className="bi bi-exclamation-triangle me-2"></i>
                    Unable to load leads. Please try again.
                </div>
            )}

            <EmailComposerModal
                show={!!composerLead}
                lead={composerLead}
                onClose={() => setComposerLead(null)}
                onSent={() => list.reload()}
            />

            <BulkWhatsAppModal
                show={showBulkWhatsApp || resumeBulkWhatsApp}
                target="LEAD"
                ids={resumeBulkWhatsApp ? [] : list.selectedIds}
                resumeOnly={resumeBulkWhatsApp}
                onClose={() => {
                    setShowBulkWhatsApp(false);
                    setResumeBulkWhatsApp(false);
                }}
                onSent={async () => {
                    await list.reload();
                    list.clearSelection();
                }}
            />

            <BulkEmailModal
                show={showBulkEmail || resumeBulkEmail}
                target="LEAD"
                ids={resumeBulkEmail ? [] : list.selectedIds}
                resumeOnly={resumeBulkEmail}
                onClose={() => {
                    setShowBulkEmail(false);
                    setResumeBulkEmail(false);
                }}
                onSent={() => {
                    list.clearSelection();
                    list.reload();
                }}
            />

            <BulkKeepInTouchModal
                show={showBulkEmailModal}
                leads={list.selectedRows}
                onClose={() => setShowBulkEmailModal(false)}
                onSent={() => {
                    list.clearSelection();
                    list.reload();
                }}
            />

            <DeleteModal
                show={showDeleteModal}
                title="Delete Lead"
                message={deleteTarget ? `Are you sure you want to delete "${deleteTarget.companyName}"?` : ""}
                {...describeDeleteImpact(deleteImpact, "Lead")}
                onClose={() => { setShowDeleteModal(false); setDeleteTarget(null); }}
                onConfirm={confirmDelete}
            />

        </>

    );

}
