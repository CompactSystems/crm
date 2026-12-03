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
import ExternalLink from "../components/prospects/ExternalLink";

import useServerList, { isActiveFilterValue } from "../hooks/useServerList";
import usePersistedColumns from "../hooks/usePersistedColumns";
import { formatDate } from "../utils/formatDate";
import { downloadBlob, exportCountNotice, exportErrorMessage } from "../utils/downloadFile";
import { OUTREACH_STATUSES, errorMessage } from "../utils/prospects";
import {
    bulkAssignProspects,
    exportProspects,
    getProspectFilterOptions,
    getProspects
} from "../services/prospectService";
import { getAllEmployees } from "../services/employeeService";

const ASSIGN_LIMIT = 1000;

const YES_NO = [{ value: "YES", label: "Yes" }, { value: "NO", label: "No" }];

const options = (values) => values.map((v) => ({ value: v, label: v }));

const ALL_COLUMNS = [
    {
        key: "name", label: "Name", sortable: true,
        render: (row) => <RecordLink to={`/prospects/${row.id}`} className="record-link">{row.fullName}</RecordLink>
    },
    { key: "jobTitle", label: "Job Title", sortable: true },
    { key: "company", label: "Company", sortable: true, render: (row) => row.companyName || "-" },
    {
        key: "email", label: "Email", sortable: true,
        render: (row) => row.email ? (
            <>
                <a href={`mailto:${row.email}`}>{row.email}</a>
                {row.emailStatus && (
                    <span className="badge bg-light text-dark border ms-1" title="Email status as given by the source">
                        {row.emailStatus}
                    </span>
                )}
            </>
        ) : "-"
    },
    { key: "phone", label: "Phone" },
    {
        key: "linkedin", label: "LinkedIn",
        render: (row) => row.linkedinUrl
            ? <ExternalLink value={row.linkedinUrl}><i className="bi bi-linkedin me-1"></i>Profile</ExternalLink>
            : "-"
    },
    {
        key: "status", label: "Status", sortable: true,
        render: (row) => (
            <>
                <StatusBadge status={row.outreachStatus} />
                {row.converted && <StatusBadge status="CONVERTED" className="ms-1" />}
            </>
        )
    },
    {
        key: "assignedEmployee", label: "Assigned Employee", sortable: true,
        render: (row) => row.assignedEmployeeName || "-"
    },
    {
        key: "lastContacted", label: "Last Contacted", sortable: true,
        render: (row) => formatDate(row.lastContactedAt)
    },
    { key: "nextAction", label: "Next Action", render: (row) => row.nextAction || "-" },
    { key: "provider", label: "Source" },
    { key: "seniority", label: "Seniority" },
    { key: "department", label: "Department" },
    { key: "industry", label: "Industry" },
    { key: "city", label: "City" },
    { key: "state", label: "State" },
    { key: "country", label: "Country" },
    {
        key: "createdAt", label: "Imported Date", sortable: true, sortKey: "createdDate",
        render: (row) => formatDate(row.createdAt)
    },
];

const DEFAULT_COLUMNS = [
    "name", "jobTitle", "company", "email", "phone", "linkedin", "status", "assignedEmployee",
    "lastContacted", "nextAction"
];

export default function Prospects() {

    const navigate = useNavigate();
    const location = useLocation();
    const listState = { from: location.pathname + location.search };

    const list = useServerList({ fetchFn: getProspects, initialSort: { field: "createdDate", dir: "desc" } });
    const columns = usePersistedColumns("crm.columns.prospects", ALL_COLUMNS, DEFAULT_COLUMNS);

    const [employees, setEmployees] = useState([]);
    const [filterOptions, setFilterOptions] = useState(null);
    const [exporting, setExporting] = useState(false);

    const [showAssign, setShowAssign] = useState(false);
    const [assignee, setAssignee] = useState("");
    const [assigning, setAssigning] = useState(false);

    useEffect(() => {
        getAllEmployees().then(setEmployees).catch(() => {});
        getProspectFilterOptions().then(setFilterOptions).catch(() => {});
    }, []);

    const filterDefs = useMemo(() => [
        { key: "outreachStatus", label: "Outreach Status", type: "multiselect", options: OUTREACH_STATUSES },
        {
            key: "conversion", label: "Conversion", type: "select",
            options: [{ value: "NOT_CONVERTED", label: "Not converted" }, { value: "CONVERTED", label: "Converted" }]
        },
        {
            key: "assignedEmployeeId", label: "Assigned Employee", type: "multiselect",
            options: employees.map((e) => ({ value: e.id, label: e.name }))
        },
        { key: "provider", label: "Source", type: "multiselect", options: options(filterOptions?.providers || []) },
        {
            key: "importBatchId", label: "Import", type: "multiselect",
            options: (filterOptions?.importBatches || []).map((b) => (
                { value: b.id, label: `#${b.id} ${b.fileName} (${formatDate(b.createdAt)})` }
            ))
        },
        { key: "hasEmail", label: "Has Email", type: "select", options: YES_NO },
        {
            key: "emailStatus", label: "Email Status", type: "multiselect",
            options: options(filterOptions?.emailStatuses || [])
        },
        { key: "hasLinkedin", label: "Has LinkedIn", type: "select", options: YES_NO },
        { key: "company", label: "Company", type: "text" },
        { key: "jobTitle", label: "Job Title", type: "text" },
        {
            key: "seniority", label: "Seniority", type: "multiselect",
            options: options(filterOptions?.seniorities || [])
        },
        { key: "department", label: "Department", type: "text" },
        { key: "location", label: "Location (city, state or country)", type: "text" },
        { key: "industry", label: "Industry / Sector", type: "text" },
        { key: "created", label: "Imported Date", type: "daterange", fromKey: "createdFrom", toKey: "createdTo" },
        {
            key: "lastContacted", label: "Last Contacted", type: "daterange",
            fromKey: "lastContactedFrom", toKey: "lastContactedTo"
        },
    ], [employees, filterOptions]);

    const narrowed = !!list.search || Object.values(list.filters).some(isActiveFilterValue);

    function reset() {
        list.setSearch("");
        list.clearFilters();
    }

    // The file holds exactly the columns the table shows (Columns menu).
    const noColumns = columns.visibleColumns.length === 0;

    async function handleExport(selectedOnly) {

        if (noColumns) {
            alert("Select at least one column to export.");
            return;
        }

        setExporting(true);

        try {

            const blob = await exportProspects({
                sort: list.sort,
                filters: { search: list.search || undefined, ...list.filters },
                selection: selectedOnly ? list.selection : null,
                columns: columns.visibleColumns.map((c) => c.key),
            });

            downloadBlob(blob, "prospects.xlsx");

            const notice = exportCountNotice(
                blob, selectedOnly ? list.selectedCount : list.totalElements, "prospects");
            if (notice) {
                alert(notice);
            }

        } catch (error) {

            console.error(error);
            alert(await exportErrorMessage(error, "prospects"));

        } finally {

            setExporting(false);

        }

    }

    async function handleAssign(e) {

        e.preventDefault();

        if (!assignee || assigning) {
            return;
        }

        setAssigning(true);

        try {

            const result = await bulkAssignProspects(list.selectedIds, Number(assignee));
            const skipped = result.skippedIds?.length || 0;

            setShowAssign(false);
            setAssignee("");
            list.removeFromSelection(result.succeededIds || []);
            await list.reload();

            alert(`Assigned ${result.succeededIds.length} prospect(s).`
                + (skipped ? ` Skipped ${skipped} that are converted or no longer exist - they are still selected.` : ""));

        } catch (error) {

            console.error(error);
            alert(errorMessage(error, "Unable to assign the selected prospects."));

        } finally {

            setAssigning(false);

        }

    }

    const open = (path) => navigate(path, { state: listState });

    function rowActions(row) {

        const items = [{ label: "View / Edit", icon: "bi-eye", onClick: () => open(`/prospects/${row.id}`) }];

        if (!row.converted) {
            items.push({
                label: "Convert to Lead", icon: "bi-arrow-right-circle",
                onClick: () => open(`/prospects/${row.id}/convert`)
            });
        } else if (row.convertedLeadId) {
            items.push({
                label: "View Lead", icon: "bi-person-lines-fill",
                onClick: () => navigate(`/leads/${row.convertedLeadId}`)
            });
        }

        return items;

    }

    return (

        <>

            <PageHeader
                title="Prospects"
                subtitle={`${list.totalElements} Prospect(s) Found`}
                buttonText="Import Prospects"
                onButtonClick={() => navigate("/prospects/import")}
            />

            <div className="card shadow-sm border-0 mb-3">

                <div className="card-body">

                    <div className="d-flex flex-wrap gap-2 align-items-center">

                        <div className="flex-grow-1" style={{ minWidth: "240px" }}>
                            <div className="input-group">
                                <span className="input-group-text bg-white"><i className="bi bi-search"></i></span>
                                <input
                                    type="text"
                                    className="form-control border-start-0"
                                    aria-label="Search prospects"
                                    placeholder="Search by name, company, job title, email, phone or LinkedIn..."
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

                        {narrowed && (
                            <button type="button" className="btn btn-link" onClick={reset}>Reset</button>
                        )}

                        <ManageColumnsMenu
                            allColumns={columns.allColumns}
                            visibleKeys={columns.visibleKeys}
                            onToggle={columns.toggleColumn}
                            onReset={columns.resetColumns}
                            onSelectAll={columns.selectAllColumns}
                            onDeselectAll={columns.deselectAllColumns}
                        />

                        <button
                            type="button" className="btn btn-outline-secondary" onClick={list.reload}
                            disabled={list.loading} aria-label="Refresh" title="Refresh"
                        >
                            <i className="bi bi-arrow-clockwise"></i>
                        </button>

                        <div className="dropdown">
                            <button
                                className="btn btn-outline-secondary dropdown-toggle" type="button"
                                data-bs-toggle="dropdown" disabled={exporting}
                                title={noColumns ? "Select at least one column first" : undefined}
                            >
                                <i className="bi bi-download me-2"></i>Export
                            </button>
                            <ul className="dropdown-menu dropdown-menu-end">
                                <li className="dropdown-item-text small text-muted">
                                    {noColumns
                                        ? "No columns selected - choose columns first"
                                        : `Exports the ${columns.visibleColumns.length} visible column(s)`}
                                </li>
                                <li>
                                    <button
                                        className="dropdown-item" disabled={noColumns}
                                        onClick={() => handleExport(false)}
                                    >
                                        Export all matching
                                    </button>
                                </li>
                                <li>
                                    <button
                                        className="dropdown-item" disabled={noColumns || list.selectedCount === 0}
                                        onClick={() => handleExport(true)}
                                    >
                                        Export selected ({list.selectedCount})
                                    </button>
                                </li>
                            </ul>
                        </div>

                        <button
                            type="button" className="btn btn-outline-secondary"
                            onClick={() => navigate("/prospects/imports")}
                        >
                            <i className="bi bi-clock-history me-2"></i>Import History
                        </button>

                    </div>

                </div>

            </div>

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
                        variant: "btn-outline-secondary", onClick: () => handleExport(true), disabled: exporting || noColumns
                    },
                    {
                        key: "assign", label: "Assign", icon: "bi-person-check",
                        variant: "btn-outline-primary", onClick: () => setShowAssign(true),
                        maxCount: ASSIGN_LIMIT,
                        unavailableForAllMatching:
                            "Assign works on records you tick, so nothing is reassigned by accident."
                    },
                ]}
            />

            {showAssign && (
                <form className="card shadow-sm border-0 mb-3" onSubmit={handleAssign}>
                    <div className="card-body d-flex flex-wrap gap-2 align-items-center">
                        <label className="form-label mb-0" htmlFor="bulk-assignee">
                            Assign {list.selectedIds.length} prospect(s) to
                        </label>
                        <select
                            id="bulk-assignee" className="form-select" style={{ maxWidth: "280px" }}
                            value={assignee} onChange={(e) => setAssignee(e.target.value)}
                        >
                            <option value="">Select Employee</option>
                            {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                        </select>
                        <button type="submit" className="btn btn-primary" disabled={!assignee || assigning}>
                            {assigning ? "Assigning..." : "Confirm assignment"}
                        </button>
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setShowAssign(false)}>
                            Cancel
                        </button>
                    </div>
                </form>
            )}

            {list.error && !list.loading ? (

                <div className="alert alert-danger text-center" role="alert">
                    <i className="bi bi-exclamation-triangle me-2"></i>
                    {errorMessage(list.error, "Unable to load prospects. Please try again.")}
                    <button type="button" className="btn btn-sm btn-outline-danger ms-3" onClick={list.reload}>
                        Retry
                    </button>
                </div>

            ) : (

                <>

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
                        onRowClick={(row) => open(`/prospects/${row.id}`)}
                        renderActions={(row) => (
                            <div className="d-flex gap-1 justify-content-center">
                                {!row.converted && (
                                    <button
                                        type="button" className="btn btn-sm btn-outline-success text-nowrap"
                                        onClick={() => open(`/prospects/${row.id}/convert`)}
                                    >
                                        Convert to Lead
                                    </button>
                                )}
                                <RowActionsMenu items={rowActions(row)} />
                            </div>
                        )}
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
                            {narrowed
                                ? "No prospects match your search and filters."
                                : "No prospects yet. Import an .xlsx or .csv file to get started."}
                        </div>
                    )}

                </>

            )}

        </>

    );

}
