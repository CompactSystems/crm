// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const svc = vi.hoisted(() => ({
    getOpportunityById: vi.fn(),
    deleteOpportunity: vi.fn(),
    getOpportunityDeleteImpact: vi.fn(),
    acknowledgePostponedReminder: vi.fn(),
    returnToInProgress: vi.fn(),
    reassignOpportunity: vi.fn(),
}));
const employeesSvc = vi.hoisted(() => ({ getAllEmployees: vi.fn() }));

vi.mock("../../services/opportunityService", () => svc);
vi.mock("../../services/employeeService", () => employeesSvc);
vi.mock("../../services/activityTypeService", () => ({ getAllActivityTypes: vi.fn().mockResolvedValue([]) }));
vi.mock("../../components/FollowUpSection", () => ({ default: () => null }));
vi.mock("../../components/detail/LeadActivityHistory", () => ({ default: () => null }));

import OpportunityDetails from "../OpportunityDetails";

const opp = (assignee) => ({
    id: 5, title: "Deal",
    lead: { id: 7, companyName: "Acme", assignedEmployee: assignee },
    salesStage: { id: 1, name: "IN PROGRESS", stageType: "IN_PROGRESS" },
    opportunityProducts: [], opportunityBatteries: [],
});
const alice = { id: 1, name: "Alice", isActive: true };
const bob = { id: 2, name: "Bob", isActive: true };

function renderPage() {
    return render(<MemoryRouter initialEntries={["/opportunities/5"]}>
        <Routes><Route path="/opportunities/:id" element={<OpportunityDetails />} /></Routes>
    </MemoryRouter>);
}

beforeEach(() => {
    vi.clearAllMocks();
    svc.getOpportunityById.mockResolvedValue(opp(alice));
    employeesSvc.getAllEmployees.mockResolvedValue([alice, bob, { id: 3, name: "Gone", isActive: false }]);
    window.alert = vi.fn();
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe("reassigning an opportunity", () => {

    it("ADMIN picks an active employee, saves, and the detail reloads", async () => {
        localStorage.setItem("role", "ADMIN");
        svc.reassignOpportunity.mockResolvedValue({});
        renderPage();

        const select = await screen.findByLabelText("Reassign to");
        expect([...select.options].map((o) => o.text)).toEqual(["Select employee", "Bob"]);

        svc.getOpportunityById.mockResolvedValue(opp(bob));
        fireEvent.change(select, { target: { value: "2" } });
        fireEvent.click(screen.getByRole("button", { name: "Reassign" }));

        await waitFor(() => expect(svc.reassignOpportunity).toHaveBeenCalledWith("5", 2));
        await waitFor(() => expect(svc.getOpportunityById).toHaveBeenCalledTimes(2));
    });

    it("shows the server's error when reassignment fails", async () => {
        localStorage.setItem("role", "ADMIN");
        svc.reassignOpportunity.mockRejectedValue({ response: { data: { message: "The selected employee is inactive." } } });
        renderPage();

        fireEvent.change(await screen.findByLabelText("Reassign to"), { target: { value: "2" } });
        fireEvent.click(screen.getByRole("button", { name: "Reassign" }));

        expect(await screen.findByText("The selected employee is inactive.")).toBeTruthy();
    });

    it.each(["MANAGER", "EMPLOYEE"])("%s gets no reassign control and no employee fetch", async (role) => {
        localStorage.setItem("role", role);
        renderPage();

        await screen.findAllByText("Acme");
        expect(screen.queryByLabelText("Reassign to")).toBeNull();
        expect(employeesSvc.getAllEmployees).not.toHaveBeenCalled();
    });
});
