// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

import { amcRangeError, formatAmcPeriod, AMC_RANGE_MESSAGE } from "../../utils/amc";

const leadService = vi.hoisted(() => ({
    createLead: vi.fn(),
    updateLead: vi.fn(),
    getLeadById: vi.fn(),
    deleteLead: vi.fn(),
    getLeadDeleteImpact: vi.fn(),
    getPossibleDuplicates: vi.fn(),
}));
const oppService = vi.hoisted(() => ({
    getOpportunityById: vi.fn(),
    deleteOpportunity: vi.fn(),
    getOpportunityDeleteImpact: vi.fn(),
    acknowledgePostponedReminder: vi.fn(),
    returnToInProgress: vi.fn(),
}));
const customerService = vi.hoisted(() => ({
    getCustomerById: vi.fn(),
    deleteCustomer: vi.fn(),
    getCustomerDeleteImpact: vi.fn(),
}));

vi.mock("../../services/leadService", () => leadService);
vi.mock("../../services/opportunityService", () => oppService);
vi.mock("../../services/customerService", () => customerService);
vi.mock("../../services/employeeService", () => ({ getAllEmployees: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/industryService", () => ({
    getAllIndustries: vi.fn().mockResolvedValue([]), getAllIndustriesAdmin: vi.fn(),
    createIndustry: vi.fn(), deleteIndustry: vi.fn(), activateIndustry: vi.fn(),
}));
vi.mock("../../services/leadSourceService", () => ({
    getAllLeadSources: vi.fn().mockResolvedValue([]), getAllLeadSourcesAdmin: vi.fn(),
    createLeadSource: vi.fn(), deleteLeadSource: vi.fn(), activateLeadSource: vi.fn(),
}));
vi.mock("../../services/productService", () => ({
    getAllProducts: vi.fn().mockResolvedValue([{ id: 1, name: "Online UPS" }]), getAllProductsAdmin: vi.fn(),
    createProduct: vi.fn(), deleteProduct: vi.fn(), activateProduct: vi.fn(),
}));
vi.mock("../../services/batteryService", () => ({
    getAllBatteries: vi.fn().mockResolvedValue([{ id: 2, name: "SMF 12V" }]), getAllBatteriesAdmin: vi.fn(),
    createBattery: vi.fn(), deleteBattery: vi.fn(), activateBattery: vi.fn(),
}));
vi.mock("../../services/activityTypeService", () => ({ getAllActivityTypes: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/bulkEmailService", async (importActual) => ({
    ...(await importActual()),
    getEmailAccess: vi.fn().mockResolvedValue({ canSend: false }),
}));
vi.mock("../../services/bulkWhatsAppService", async (importActual) => ({
    ...(await importActual()),
    getWhatsAppAccessCached: vi.fn().mockResolvedValue({ canSend: false }),
}));
vi.mock("../../components/FollowUpSection", () => ({ default: () => null }));
vi.mock("../../components/detail/LeadActivityHistory", () => ({ default: () => null }));
vi.mock("../../components/whatsapp/WhatsAppConsentPanel", () => ({ default: () => null }));

import AddLead from "../AddLead";
import EditLead from "../EditLead";
import LeadDetails from "../LeadDetails";
import OpportunityDetails from "../OpportunityDetails";
import CustomerDetails from "../CustomerDetails";
import { ALL_OPPORTUNITY_COLUMNS } from "../Opportunities";

const savedLead = {
    id: 9,
    companyName: "Acme", contactPerson: "Asha", designation: "Mgr", phone: "9876543210",
    city: "Pune", state: "MH",
    industry: { id: 1, name: "Mfg" }, leadSource: { id: 1, name: "Ref" },
    assignedEmployee: { id: 3, name: "E" },
    leadStatus: "VALID",
    leadProducts: [{ product: { id: 1, name: "Online UPS" }, quantity: 1 }],
    leadBatteries: [],
    amcFromDate: "2026-04-01",
    amcToDate: "2027-03-31",
};

beforeEach(() => {
    localStorage.setItem("role", "ADMIN");
    localStorage.setItem("employeeId", "3");
    Object.values(leadService).forEach((f) => f.mockReset());
    leadService.getPossibleDuplicates.mockResolvedValue({ matches: [], hiddenCount: 0 });
    leadService.getLeadById.mockResolvedValue(savedLead);
    leadService.updateLead.mockResolvedValue({});
    vi.spyOn(window, "alert").mockImplementation(() => {});
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

const field = (id) => document.getElementById(id);
const typeDate = (id, text) => fireEvent.change(field(id), { target: { value: text } });

describe("AMC helpers", () => {

    it("formats in DD/MM/YYYY without inventing a missing date", () => {
        expect(formatAmcPeriod("2026-04-01", "2027-03-31")).toBe("01/04/2026 – 31/03/2027");
        expect(formatAmcPeriod("2026-04-01", null)).toBe("From 01/04/2026");
        expect(formatAmcPeriod(null, "2027-03-31")).toBe("Until 31/03/2027");
        expect(formatAmcPeriod(null, null)).toBe("-");
        expect(formatAmcPeriod("", undefined)).toBe("-");
    });

    it("flags only an end date before the start date", () => {
        expect(amcRangeError("2026-04-01", "2026-03-31")).toBe(AMC_RANGE_MESSAGE);
        expect(amcRangeError("2026-04-01", "2026-04-01")).toBe("");
        expect(amcRangeError("2026-04-01", "")).toBe("");
        expect(amcRangeError("", "")).toBe("");
    });
});

describe("Lead form", () => {

    it("edit pre-populates saved dates, and saving an unrelated change re-sends them as ISO", async () => {
        render(<MemoryRouter initialEntries={["/e/9"]}>
            <Routes><Route path="/e/:id" element={<EditLead />} /></Routes>
        </MemoryRouter>);

        await waitFor(() => expect(field("amcFromDate")).toBeTruthy());
        expect(field("amcFromDate").value).toBe("01/04/2026");
        expect(field("amcToDate").value).toBe("31/03/2027");
        expect(screen.getByText("AMC Details")).toBeTruthy();

        fireEvent.submit(document.querySelector("form"));

        await waitFor(() => expect(leadService.updateLead).toHaveBeenCalled());
        const [id, body] = leadService.updateLead.mock.calls[0];
        expect(id).toBe("9");
        expect(body.amcFromDate).toBe("2026-04-01");
        expect(body.amcToDate).toBe("2027-03-31");
    });

    it("a lead with no AMC dates edits normally and sends explicit nulls", async () => {
        leadService.getLeadById.mockResolvedValue({ ...savedLead, amcFromDate: null, amcToDate: null });

        render(<MemoryRouter initialEntries={["/e/9"]}>
            <Routes><Route path="/e/:id" element={<EditLead />} /></Routes>
        </MemoryRouter>);

        await waitFor(() => expect(field("amcFromDate")).toBeTruthy());
        expect(field("amcFromDate").value).toBe("");

        fireEvent.submit(document.querySelector("form"));

        await waitFor(() => expect(leadService.updateLead).toHaveBeenCalled());
        const body = leadService.updateLead.mock.calls[0][1];
        expect(body.amcFromDate).toBeNull();
        expect(body.amcToDate).toBeNull();
    });

    it("rejects an end date before the start date with a clear message and does not save", async () => {
        render(<MemoryRouter><AddLead /></MemoryRouter>);
        await waitFor(() => expect(field("amcFromDate")).toBeTruthy());

        typeDate("amcFromDate", "01/04/2026");
        typeDate("amcToDate", "31/03/2026");

        expect(await screen.findByText(AMC_RANGE_MESSAGE)).toBeTruthy();

        fireEvent.submit(document.querySelector("form"));
        await new Promise((r) => setTimeout(r, 0));
        expect(leadService.createLead).not.toHaveBeenCalled();
    });
});

describe("Read-only views", () => {

    it("Lead details shows the AMC period in DD/MM/YYYY", async () => {
        render(<MemoryRouter initialEntries={["/l/9"]}>
            <Routes><Route path="/l/:id" element={<LeadDetails />} /></Routes>
        </MemoryRouter>);

        expect(await screen.findByText("AMC Period")).toBeTruthy();
        expect(screen.getByText("01/04/2026 – 31/03/2027")).toBeTruthy();
    });

    it("Lead details of an older lead without dates shows a dash, not an error", async () => {
        leadService.getLeadById.mockResolvedValue({ ...savedLead, amcFromDate: null, amcToDate: null });

        render(<MemoryRouter initialEntries={["/l/9"]}>
            <Routes><Route path="/l/:id" element={<LeadDetails />} /></Routes>
        </MemoryRouter>);

        const label = await screen.findByText("AMC Period");
        expect(label.closest(".mb-3").textContent).toContain("-");
    });

    it("Opportunity details shows the dates of its own linked Lead", async () => {
        oppService.getOpportunityById.mockResolvedValue({
            id: 5, title: "Deal",
            lead: { id: 9, companyName: "Acme", amcFromDate: "2026-04-01", amcToDate: "2027-03-31" },
            salesStage: { id: 1, name: "IN PROGRESS", stageType: "IN_PROGRESS" },
            opportunityProducts: [], opportunityBatteries: [],
        });

        render(<MemoryRouter initialEntries={["/o/5"]}>
            <Routes><Route path="/o/:id" element={<OpportunityDetails />} /></Routes>
        </MemoryRouter>);

        expect(await screen.findByText("AMC Period")).toBeTruthy();
        expect(screen.getByText("01/04/2026 – 31/03/2027")).toBeTruthy();
    });

    it("Customer details reads the dates through Opportunity -> Lead", async () => {
        customerService.getCustomerById.mockResolvedValue({
            id: 4, companyName: "Acme", contactPerson: "Asha",
            opportunity: {
                id: 5, title: "Deal",
                lead: { id: 9, amcFromDate: "2026-04-01", amcToDate: "2027-03-31" },
            },
        });

        render(<MemoryRouter initialEntries={["/c/4"]}>
            <Routes><Route path="/c/:id" element={<CustomerDetails />} /></Routes>
        </MemoryRouter>);

        expect(await screen.findByText("AMC Period")).toBeTruthy();
        expect(screen.getByText("01/04/2026 – 31/03/2027")).toBeTruthy();
    });

    it("Opportunity list columns (export keys) render DD/MM/YYYY from the linked Lead", () => {
        const row = { lead: { amcFromDate: "2026-04-01", amcToDate: null } };
        const from = ALL_OPPORTUNITY_COLUMNS.find((c) => c.key === "amcFromDate");
        const to = ALL_OPPORTUNITY_COLUMNS.find((c) => c.key === "amcToDate");

        expect(from.render(row)).toBe("01/04/2026");
        expect(to.render(row)).toBe("-");
    });
});
