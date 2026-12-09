// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const svc = vi.hoisted(() => ({
    getOpportunityById: vi.fn(),
    updateOpportunity: vi.fn(),
}));
vi.mock("../../services/opportunityService", () => svc);
vi.mock("../../services/leadService", () => ({
    getLeadById: vi.fn().mockResolvedValue({ id: 7, companyName: "Acme Pvt Lt", hasNextAction: true }),
}));
vi.mock("../../services/activityTypeService", () => ({
    getAllActivityTypes: vi.fn().mockResolvedValue([]),
    getAllActivityTypesAdmin: vi.fn().mockResolvedValue([]),
    createActivityType: vi.fn(), deleteActivityType: vi.fn(),
    activateActivityType: vi.fn(), updateActivityType: vi.fn(),
}));
vi.mock("../../services/salesStageService", () => ({
    getAllSalesStages: vi.fn().mockResolvedValue([
        { id: 1, name: "IN PROGRESS", stageType: "IN_PROGRESS", workflowActive: true, mainStage: true },
    ]),
    getAllSalesStagesAdmin: vi.fn(), createSalesStage: vi.fn(),
    deleteSalesStage: vi.fn(), activateSalesStage: vi.fn(), updateSalesStage: vi.fn(),
}));
const employeesSvc = vi.hoisted(() => ({ getAllEmployees: vi.fn() }));
vi.mock("../../services/employeeService", () => employeesSvc);
vi.mock("../../components/ProductBatteryFields", () => ({ default: () => null }));
vi.mock("../../services/api", () => ({ default: { get: vi.fn(), post: vi.fn() }, toListParams: (x) => x }));

import EditOpportunity from "../EditOpportunity";
import { ALL_OPPORTUNITY_COLUMNS } from "../Opportunities";

const opportunity = {
    id: 5,
    title: "Deal",
    productValue: 1000,
    expectedClosingDate: "2030-05-04",
    salesStage: { id: 1, name: "IN PROGRESS", stageType: "IN_PROGRESS" },
    leadValidity: "VALID",
    hasNextAction: true,
    lead: { id: 7, companyName: "Acme Pvt Lt", assignedEmployee: { id: 9, name: "Lead Owner" } },
    assignedEmployee: { id: 1, name: "Alice" },
    contactPerson: "Old Person",
    contactPhone: "1234567890",
    contactEmail: "old@acme.com",
    opportunityProducts: [],
    opportunityBatteries: [],
};

function renderPage() {
    return render(
        <MemoryRouter initialEntries={["/opportunities/edit/5"]}>
            <Routes>
                <Route path="/opportunities/edit/:id" element={<EditOpportunity />} />
                <Route path="/opportunities" element={<div>list page</div>} />
            </Routes>
        </MemoryRouter>
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("role", "ADMIN");
    svc.getOpportunityById.mockResolvedValue(opportunity);
    employeesSvc.getAllEmployees.mockResolvedValue([
        { id: 1, name: "Alice", isActive: true }, { id: 2, name: "Bob", isActive: true },
        { id: 3, name: "Gone", isActive: false },
    ]);
    svc.updateOpportunity.mockResolvedValue({ ...opportunity, salesStage: opportunity.salesStage });
    vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(cleanup);

async function companyInput() {
    const input = await screen.findByDisplayValue("Acme Pvt Lt");
    return input;
}

describe("editing an Opportunity's company name and contact details", () => {

    it("shows the company name as an editable field", async () => {
        renderPage();
        const input = await companyInput();
        expect(input.disabled).toBe(false);
        expect(input.name).toBe("companyName");
    });

    it("sends the corrected company name and contact details, and returns to the list", async () => {
        renderPage();

        fireEvent.change(await companyInput(), { target: { name: "companyName", value: "Acme Pvt Ltd" } });
        fireEvent.change(screen.getByDisplayValue("Old Person"), { target: { name: "contactPerson", value: "New Person" } });
        fireEvent.change(screen.getByDisplayValue("1234567890"), { target: { name: "contactPhone", value: "9876543210" } });
        fireEvent.change(screen.getByDisplayValue("old@acme.com"), { target: { name: "contactEmail", value: "new@acme.com" } });

        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(svc.updateOpportunity).toHaveBeenCalledTimes(1));

        const [id, payload] = svc.updateOpportunity.mock.calls[0];
        expect(id).toBe("5");
        expect(payload).toMatchObject({
            companyName: "Acme Pvt Ltd",
            contactPerson: "New Person",
            contactPhone: "9876543210",
            contactEmail: "new@acme.com",
            leadId: 7,
            title: "Deal",
            productValue: 1000,
        });

        expect(await screen.findByText("list page")).toBeTruthy();
    });

    it("sends the unchanged company name when only another field is edited (never blanks it)", async () => {
        renderPage();
        await companyInput();
        fireEvent.change(screen.getByDisplayValue("Old Person"), { target: { name: "contactPerson", value: "Other" } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(svc.updateOpportunity).toHaveBeenCalledTimes(1));
        expect(svc.updateOpportunity.mock.calls[0][1].companyName).toBe("Acme Pvt Lt");
    });

    it("does not save a cleared company name", async () => {
        renderPage();
        fireEvent.change(await companyInput(), { target: { name: "companyName", value: "  " } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        expect(await screen.findByText("Company Name is required.")).toBeTruthy();
        expect(svc.updateOpportunity).not.toHaveBeenCalled();
    });
});

describe("non-admin editing", () => {

    it.each(["EMPLOYEE", "MANAGER"])("%s sees the company name read-only and never sends it", async (role) => {
        localStorage.setItem("role", role);
        renderPage();
        const input = await companyInput();
        expect(input.readOnly).toBe(true);

        fireEvent.change(screen.getByDisplayValue("Old Person"), { target: { name: "contactPerson", value: "Other" } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(svc.updateOpportunity).toHaveBeenCalledTimes(1));
        const payload = svc.updateOpportunity.mock.calls[0][1];
        expect(payload).not.toHaveProperty("companyName");
        expect(payload.contactPerson).toBe("Other");
    });
});

describe("Opportunity assignment on the edit form", () => {

    it("ADMIN sees the Opportunity's own assignee preselected, changes it, and it is saved", async () => {
        renderPage();

        const select = await screen.findByLabelText("Assigned Employee");
        await waitFor(() => expect([...select.options].map((o) => o.text)).toEqual(["Alice", "Bob"]));
        expect(select.value).toBe("1");   // the Opportunity's own, not the Lead's (9)

        fireEvent.change(select, { target: { name: "assignedEmployeeId", value: "2" } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(svc.updateOpportunity).toHaveBeenCalledTimes(1));
        expect(svc.updateOpportunity.mock.calls[0][1].assignedEmployeeId).toBe(2);
    });

    it("ADMIN keeps the current assignee when only another field is edited", async () => {
        renderPage();
        await screen.findByLabelText("Assigned Employee");

        fireEvent.change(screen.getByDisplayValue("Old Person"), { target: { name: "contactPerson", value: "Other" } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(svc.updateOpportunity).toHaveBeenCalledTimes(1));
        expect(svc.updateOpportunity.mock.calls[0][1].assignedEmployeeId).toBe(1);
    });

    it("MANAGER sees the roster the backend scopes to their team, keeps the company name read-only, and saves a new assignee", async () => {
        localStorage.setItem("role", "MANAGER");
        renderPage();

        const select = await screen.findByLabelText("Assigned Employee");
        await waitFor(() => expect([...select.options].map((o) => o.text)).toEqual(["Alice", "Bob"]));
        expect(select.value).toBe("1");
        expect((await companyInput()).readOnly).toBe(true);

        fireEvent.change(select, { target: { name: "assignedEmployeeId", value: "2" } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(svc.updateOpportunity).toHaveBeenCalledTimes(1));
        const payload = svc.updateOpportunity.mock.calls[0][1];
        expect(payload.assignedEmployeeId).toBe(2);
        expect(payload).not.toHaveProperty("companyName");
    });

    it("MANAGER sees the server's message when an assignment is refused", async () => {
        localStorage.setItem("role", "MANAGER");
        svc.updateOpportunity.mockRejectedValue({
            response: { data: { message: "You can only assign Opportunities to yourself or employees in your own team." } },
        });
        const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        renderPage();

        const select = await screen.findByLabelText("Assigned Employee");
        fireEvent.change(select, { target: { name: "assignedEmployeeId", value: "2" } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
            "You can only assign Opportunities to yourself or employees in your own team."));
    });

    it("EMPLOYEE gets no assignee control and never sends one", async () => {
        const role = "EMPLOYEE";
        localStorage.setItem("role", role);
        renderPage();
        await companyInput();

        expect(screen.queryByLabelText("Assigned Employee")).toBeNull();
        expect(employeesSvc.getAllEmployees).not.toHaveBeenCalled();

        fireEvent.change(screen.getByDisplayValue("Old Person"), { target: { name: "contactPerson", value: "Other" } });
        fireEvent.click(screen.getByRole("button", { name: "Update Opportunity" }));

        await waitFor(() => expect(svc.updateOpportunity).toHaveBeenCalledTimes(1));
        expect(svc.updateOpportunity.mock.calls[0][1]).not.toHaveProperty("assignedEmployeeId");
    });

    it("the Opportunities list shows the Opportunity's own assignee, not the Lead's", () => {
        const col = ALL_OPPORTUNITY_COLUMNS.find((c) => c.key === "assignedEmployee");
        expect(col.render({ assignedEmployee: { name: "Alice" }, lead: { assignedEmployee: { name: "Lead Owner" } } }))
            .toBe("Alice");
    });
});

describe("where the corrected values are displayed", () => {

    it("the Opportunities table shows the Lead's (corrected) company name", () => {
        const col = ALL_OPPORTUNITY_COLUMNS.find((c) => c.key === "company");
        expect(col.render({ lead: { companyName: "Acme Pvt Ltd" } })).toBe("Acme Pvt Ltd");
    });
});
