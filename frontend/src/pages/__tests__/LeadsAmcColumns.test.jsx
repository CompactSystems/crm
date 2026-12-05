// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const leadService = vi.hoisted(() => ({
    getAllLeads: vi.fn(), bulkDeleteLeads: vi.fn(), exportLeads: vi.fn(), deleteLead: vi.fn(),
    getLeadDeleteImpact: vi.fn(), getLeadsByCategory: vi.fn(), getLeadCategoryCounts: vi.fn(),
}));

vi.mock("../../services/leadService", () => leadService);
vi.mock("../../services/industryService", () => ({ getAllIndustries: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/leadSourceService", () => ({ getAllLeadSources: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/productService", () => ({ getAllProducts: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/batteryService", () => ({ getAllBatteries: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/employeeService", () => ({ getAllEmployees: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/bulkEmailService", async (importActual) => ({
    ...(await importActual()),
    getEmailAccess: vi.fn().mockResolvedValue({ canSend: false }),
}));

import Leads, { ALL_LEAD_COLUMNS, DEFAULT_VISIBLE_LEAD_COLUMNS } from "../Leads";

const lead = (id, name, from, to) => ({
    id, companyName: name, contactPerson: "P", phone: "9876543210", leadStatus: "VALID",
    amcFromDate: from, amcToDate: to, leadProducts: [], leadBatteries: [],
});

beforeEach(() => {
    localStorage.setItem("role", "ADMIN");
    leadService.getAllLeads.mockResolvedValue({
        content: [lead(1, "Dated Co", "2026-04-01", "2027-03-31"), lead(2, "Legacy Co", null, null)],
        totalPages: 1, totalElements: 2,
    });
});

afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

describe("Leads table AMC columns", () => {

    it("are known columns, visible by default", () => {
        const keys = ALL_LEAD_COLUMNS.map((c) => c.key);
        expect(keys).toContain("amcFromDate");
        expect(keys).toContain("amcToDate");
        expect(DEFAULT_VISIBLE_LEAD_COLUMNS).toEqual(expect.arrayContaining(["amcFromDate", "amcToDate"]));
    });

    it("render dd/MM/yyyy, and '-' for a missing date", () => {
        const col = (k) => ALL_LEAD_COLUMNS.find((c) => c.key === k);
        expect(col("amcFromDate").label).toBe("AMC From Date");
        expect(col("amcToDate").label).toBe("AMC To Date");
        expect(col("amcFromDate").render({ amcFromDate: "2026-04-01" })).toBe("01/04/2026");
        expect(col("amcToDate").render({ amcToDate: "2027-03-31" })).toBe("31/03/2027");
        expect(col("amcFromDate").render({ amcFromDate: null })).toBe("-");
        expect(col("amcToDate").render({})).toBe("-");
    });

    it("show in the rendered table with no raw ISO dates, and rows still link to the lead", async () => {
        render(<MemoryRouter><Leads /></MemoryRouter>);

        const row = (await screen.findByText("Dated Co")).closest("tr");
        const table = row.closest("table");

        expect(within(table).getByText("AMC From Date")).toBeTruthy();
        expect(within(table).getByText("AMC To Date")).toBeTruthy();
        expect(within(row).getByText("01/04/2026")).toBeTruthy();
        expect(within(row).getByText("31/03/2027")).toBeTruthy();
        expect(table.textContent).not.toMatch(/2026-04-01|2027-03-31/);

        const legacy = screen.getByText("Legacy Co").closest("tr");
        expect(within(legacy).getAllByText("-").length).toBeGreaterThanOrEqual(2);
        expect(screen.getByText("Dated Co").closest("a")?.getAttribute("href")).toBe("/leads/1");
    });

    it("can be hidden and re-shown from Manage Columns (saved choice honoured)", async () => {
        localStorage.setItem("crm.columns.leads", JSON.stringify(["companyName", "amcToDate"]));
        render(<MemoryRouter><Leads /></MemoryRouter>);

        const row = (await screen.findByText("Dated Co")).closest("tr");
        const table = row.closest("table");
        expect(within(table).queryByText("AMC From Date")).toBeNull();
        expect(within(table).getByText("AMC To Date")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: /columns/i }));
        fireEvent.click(await screen.findByLabelText("AMC From Date"));

        expect(within(table).getByText("AMC From Date")).toBeTruthy();
    });
});
