// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

// Editing an Opportunity is ADMIN only. The backend is the real guard (403);
// these check the UI offers the edit action, and serves the edit page, to
// ADMIN only - while viewing and listing keep working for every role.

const svc = vi.hoisted(() => ({
    getAllOpportunities: vi.fn(),
    bulkDeleteOpportunities: vi.fn(),
    exportOpportunities: vi.fn(),
    backupOpportunities: vi.fn(),
    getOpportunityById: vi.fn(),
    deleteOpportunity: vi.fn(),
    getOpportunityDeleteImpact: vi.fn(),
    acknowledgePostponedReminder: vi.fn(),
    returnToInProgress: vi.fn(),
}));

vi.mock("../../services/opportunityService", () => svc);
vi.mock("../../services/salesStageService", () => ({ getAllSalesStages: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/industryService", () => ({ getAllIndustries: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/productService", () => ({ getAllProducts: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/batteryService", () => ({ getAllBatteries: vi.fn().mockResolvedValue([]) }));
vi.mock("../../services/employeeService", () => ({ getAllEmployees: vi.fn().mockResolvedValue([]) }));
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

// Route-level check against the real App: heavy pages / layout are stubbed,
// the route table (and its guards) is the real one.
vi.mock("../Dashboard", () => ({ default: () => <div>DASHBOARD PAGE</div> }));
vi.mock("../EditOpportunity", () => ({ default: () => <div>EDIT OPPORTUNITY PAGE</div> }));
vi.mock("../Login", () => ({ default: () => <div>LOGIN PAGE</div> }));
vi.mock("../../layouts/MainLayout", async () => {
    const { Outlet } = await import("react-router-dom");
    return { default: () => <Outlet /> };
});

import Opportunities from "../Opportunities";
import OpportunityDetails from "../OpportunityDetails";
import App from "../../App";

const ROLES = ["ADMIN", "MANAGER", "EMPLOYEE"];
const expectedEdit = (role) => role === "ADMIN";

const opportunity = {
    id: 5,
    title: "Deal",
    lead: { id: 7, companyName: "Acme" },
    salesStage: { id: 1, name: "IN PROGRESS", stageType: "IN_PROGRESS" },
    opportunityProducts: [],
    opportunityBatteries: [],
    noNextAction: true,
    closingDateExpired: true,
};

beforeEach(() => {
    vi.clearAllMocks();
    svc.getAllOpportunities.mockResolvedValue({
        content: [{ id: 5, title: "Deal", lead: { companyName: "Acme" } }],
        totalPages: 1,
        totalElements: 1,
    });
    svc.getOpportunityById.mockResolvedValue(opportunity);
    window.alert = vi.fn();
});

afterEach(() => {
    cleanup();
    localStorage.clear();
    window.history.pushState({}, "", "/");
});

describe.each(ROLES)("Opportunity edit access as %s", (role) => {

    beforeEach(() => localStorage.setItem("role", role));

    it("list: the row Edit action is offered to ADMIN only, and the list itself still shows", async () => {
        render(<MemoryRouter initialEntries={["/opportunities"]}>
            <Routes><Route path="*" element={<Opportunities />} /></Routes>
        </MemoryRouter>);

        expect((await screen.findAllByText("Acme")).length).toBeGreaterThan(0);

        expect(screen.queryAllByRole("button", { name: "More actions" }).length > 0).toBe(expectedEdit(role));
    });

    it("details: Edit buttons are shown to ADMIN only, and the record itself still shows", async () => {
        render(<MemoryRouter initialEntries={["/opportunities/5"]}>
            <Routes><Route path="/opportunities/:id" element={<OpportunityDetails />} /></Routes>
        </MemoryRouter>);

        await screen.findAllByText("Acme");

        expect(screen.queryByRole("button", { name: /^Edit$/ }) !== null).toBe(expectedEdit(role));
        expect(screen.queryByRole("button", { name: "Edit opportunity" }) !== null).toBe(expectedEdit(role));
        // Unrelated follow-up action is untouched for everyone.
        expect(screen.queryAllByRole("button", { name: "Schedule follow-up" }).length).toBeGreaterThan(0);
    });

    it("direct URL to the edit page: ADMIN gets the page, others go to the dashboard", async () => {
        // A live (unexpired) token, so ProtectedRoute lets the session through.
        const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
        localStorage.setItem("token", `${b64({ alg: "none" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.x`);

        window.history.pushState({}, "", "/opportunities/edit/5");
        render(<App />);

        if (expectedEdit(role)) {
            expect(await screen.findByText("EDIT OPPORTUNITY PAGE")).toBeTruthy();
        } else {
            expect(await screen.findByText("DASHBOARD PAGE")).toBeTruthy();
            expect(screen.queryByText("EDIT OPPORTUNITY PAGE")).toBeNull();
        }
    });
});
