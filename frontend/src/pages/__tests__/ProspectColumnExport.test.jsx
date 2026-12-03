// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const prospects = vi.hoisted(() => ({
    getProspects: vi.fn(), getProspectFilterOptions: vi.fn(), bulkAssignProspects: vi.fn(),
    exportProspects: vi.fn(),
}));
vi.mock("../../services/prospectService", () => prospects);
vi.mock("../../services/employeeService", () => ({
    getAllEmployees: vi.fn().mockResolvedValue([{ id: 1, name: "Admin One" }])
}));
const download = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock("../../utils/downloadFile", async (orig) => ({ ...(await orig()), downloadBlob: download.downloadBlob }));

import Prospects from "../Prospects";

const row = (over = {}) => ({
    id: 7, fullName: "Asha Rao", jobTitle: "Facility Manager", companyName: "Acme", email: "asha@acme.test",
    phone: "9876500101", outreachStatus: "UNCONTACTED", converted: false, assignedEmployeeName: "Admin One",
    createdAt: "2026-11-30T10:00:00", ...over,
});

const DEFAULT_ORDER = ["name", "jobTitle", "company", "email", "phone", "linkedin", "status",
    "assignedEmployee", "lastContacted", "nextAction"];

function open() {
    return render(<MemoryRouter initialEntries={["/prospects"]}>
        <Routes><Route path="/prospects" element={<Prospects />} /></Routes>
    </MemoryRouter>);
}

beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("role", "EMPLOYEE");
    Object.values(prospects).forEach((f) => f.mockReset());
    download.downloadBlob.mockReset();
    prospects.getProspectFilterOptions.mockResolvedValue({ providers: [], emailStatuses: [], seniorities: [], importBatches: [] });
    prospects.getProspects.mockResolvedValue({ content: [row()], totalElements: 1, totalPages: 1 });
    prospects.exportProspects.mockResolvedValue(new Blob(["x"]));
    vi.spyOn(window, "alert").mockImplementation(() => {});
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

const columnsMenu = () => fireEvent.click(screen.getByRole("button", { name: /Columns/ }));
const exportAll = () => fireEvent.click(screen.getByText("Export all matching"));
const lastColumns = () => prospects.exportProspects.mock.calls.at(-1)[0].columns;

describe("Prospects export uses the table's column state", () => {

    it("exports exactly the visible columns, in displayed order, and nothing else", async () => {
        open();
        await screen.findByText("Asha Rao");
        exportAll();
        await waitFor(() => expect(prospects.exportProspects).toHaveBeenCalledTimes(1));
        expect(lastColumns()).toEqual(DEFAULT_ORDER);
    });

    it("leaves a hidden column out, and adds a newly shown one in table order", async () => {
        open();
        await screen.findByText("Asha Rao");
        columnsMenu();
        fireEvent.click(screen.getByLabelText("Status"));
        fireEvent.click(screen.getByLabelText("City"));
        exportAll();
        await waitFor(() => expect(prospects.exportProspects).toHaveBeenCalled());
        const cols = lastColumns();
        expect(cols).not.toContain("status");
        expect(cols).toContain("city");
        // city comes after nextAction in the table, so after it in the file
        expect(cols.indexOf("city")).toBeGreaterThan(cols.indexOf("nextAction"));
    });

    it("Deselect All then one tick exports a single column; Select All exports every column", async () => {
        open();
        await screen.findByText("Asha Rao");
        columnsMenu();
        fireEvent.click(screen.getByText("Deselect All"));
        fireEvent.click(screen.getByLabelText("Email"));
        exportAll();
        await waitFor(() => expect(prospects.exportProspects).toHaveBeenCalledTimes(1));
        expect(lastColumns()).toEqual(["email"]);

        fireEvent.click(screen.getByText("Select All"));
        exportAll();
        await waitFor(() => expect(prospects.exportProspects).toHaveBeenCalledTimes(2));
        expect(lastColumns()).toHaveLength(18);
    });

    it("two chosen columns export exactly two", async () => {
        open();
        await screen.findByText("Asha Rao");
        columnsMenu();
        fireEvent.click(screen.getByText("Deselect All"));
        fireEvent.click(screen.getByLabelText("Company"));
        fireEvent.click(screen.getByLabelText("Email"));
        exportAll();
        await waitFor(() => expect(prospects.exportProspects).toHaveBeenCalled());
        expect(lastColumns()).toEqual(["company", "email"]);
    });

    it("refuses to export with no columns: items disabled, nothing requested", async () => {
        open();
        await screen.findByText("Asha Rao");
        columnsMenu();
        fireEvent.click(screen.getByText("Deselect All"));
        expect(screen.getByText(/No columns selected/)).toBeTruthy();
        expect(screen.getByText("Export all matching").disabled).toBe(true);
        expect(screen.getByText(/Export selected \(0\)/).disabled).toBe(true);
        fireEvent.click(screen.getByText("Export all matching"));
        expect(prospects.exportProspects).not.toHaveBeenCalled();
    });

    it("keeps row selection, search, filters and sort exactly as before", async () => {
        open();
        await screen.findByText("Asha Rao");
        fireEvent.change(screen.getByLabelText("Search prospects"), { target: { value: "asha" } });
        await waitFor(() => expect(prospects.getProspects).toHaveBeenLastCalledWith(
            expect.objectContaining({ search: "asha" })));
        fireEvent.click(screen.getByLabelText("Select row 7"));
        fireEvent.click(screen.getByText(/Export selected \(1\)/));
        await waitFor(() => expect(prospects.exportProspects).toHaveBeenCalled());
        const arg = prospects.exportProspects.mock.calls[0][0];
        expect(arg.filters.search).toBe("asha");
        expect(arg.selection).toBeTruthy();
        expect(arg.sort).toEqual({ field: "createdDate", dir: "desc" });
        expect(arg.columns).toEqual(DEFAULT_ORDER);
    });
});
