// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

const prospects = vi.hoisted(() => ({
    getProspects: vi.fn(), getProspect: vi.fn(), updateProspect: vi.fn(), addProspectActivity: vi.fn(),
    bulkAssignProspects: vi.fn(), getProspectSummary: vi.fn(), getProspectFilterOptions: vi.fn(),
    getConversionDraft: vi.fn(), convertProspect: vi.fn(), exportProspects: vi.fn(),
    analyzeImport: vi.fn(), previewImport: vi.fn(), confirmImport: vi.fn(),
    getImportBatches: vi.fn(), getImportBatch: vi.fn(),
}));
vi.mock("../../services/prospectService", () => prospects);

const leadService = vi.hoisted(() => ({ createLead: vi.fn(), getPossibleDuplicates: vi.fn() }));
vi.mock("../../services/leadService", () => leadService);
vi.mock("../../services/employeeService", () => ({
    getAllEmployees: vi.fn().mockResolvedValue([{ id: 1, name: "Admin One" }, { id: 5, name: "Staff Five" }])
}));
vi.mock("../../services/industryService", () => ({
    getAllIndustries: vi.fn().mockResolvedValue([{ id: 3, name: "Manufacturing" }]), getAllIndustriesAdmin: vi.fn(),
    createIndustry: vi.fn(), deleteIndustry: vi.fn(), activateIndustry: vi.fn(),
}));
vi.mock("../../services/leadSourceService", () => ({
    getAllLeadSources: vi.fn().mockResolvedValue([{ id: 4, name: "Apollo" }]), getAllLeadSourcesAdmin: vi.fn(),
    createLeadSource: vi.fn(), deleteLeadSource: vi.fn(), activateLeadSource: vi.fn(),
}));
vi.mock("../../services/productService", () => ({
    getAllProducts: vi.fn().mockResolvedValue([{ id: 1, name: "Online UPS" }]), getAllProductsAdmin: vi.fn(),
    createProduct: vi.fn(), deleteProduct: vi.fn(), activateProduct: vi.fn(),
}));
vi.mock("../../services/batteryService", () => ({
    getAllBatteries: vi.fn().mockResolvedValue([]), getAllBatteriesAdmin: vi.fn(),
    createBattery: vi.fn(), deleteBattery: vi.fn(), activateBattery: vi.fn(),
}));

import Prospects from "../Prospects";
import ProspectImport from "../ProspectImport";
import ProspectDetails from "../ProspectDetails";
import ConvertProspect from "../ConvertProspect";
import Sidebar from "../../components/Sidebar";
import ProspectsRoute from "../../routes/ProspectsRoute";
import { safeExternalUrl } from "../../utils/prospects";

beforeEach(() => {
    localStorage.setItem("role", "ADMIN");
    localStorage.setItem("employeeId", "1");
    Object.values(prospects).forEach((f) => f.mockReset());
    prospects.getProspectFilterOptions.mockResolvedValue(
        { providers: ["Apollo"], emailStatuses: [], seniorities: [], importBatches: [] });
    leadService.createLead.mockReset();
    leadService.getPossibleDuplicates.mockResolvedValue({ matches: [], hiddenCount: 0 });
    vi.spyOn(window, "alert").mockImplementation(() => {});
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

function Where() {
    const location = useLocation();
    return <div data-testid="location">{location.pathname}</div>;
}

function at(path, pattern, element) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path={pattern} element={element} />
                <Route path="*" element={<Where />} />
            </Routes>
        </MemoryRouter>
    );
}

const row = (over = {}) => ({
    id: 7, fullName: "Asha Rao", jobTitle: "Facility Manager", companyName: "Acme", email: "asha@acme.test",
    emailStatus: "Verified", phone: "9876500101", linkedinUrl: "https://linkedin.com/in/asha",
    outreachStatus: "UNCONTACTED", converted: false, convertedLeadId: null, assignedEmployeeId: 1,
    assignedEmployeeName: "Admin One", lastContactedAt: null, nextAction: "Send brochure",
    createdAt: "2026-11-30T10:00:00", ...over,
});

const page = (content, total = content.length) => ({ content, totalElements: total, totalPages: total ? 1 : 0 });

describe("Prospects is for administrators and employees", () => {

    it.each(["MANAGER"])("hides the menu entry from %s and redirects the page", (role) => {
        localStorage.setItem("role", role);
        render(<MemoryRouter><Sidebar /></MemoryRouter>);
        expect(screen.queryByText("Prospects")).toBeNull();
        cleanup();

        at("/prospects", "/prospects", <ProspectsRoute><Prospects /></ProspectsRoute>);
        expect(screen.getByTestId("location").textContent).toBe("/dashboard");
        expect(prospects.getProspects).not.toHaveBeenCalled();
    });

    it("shows the menu entry and the page to an employee", () => {
        localStorage.setItem("role", "EMPLOYEE");
        render(<MemoryRouter><Sidebar /></MemoryRouter>);
        expect(screen.getByText("Prospects")).toBeTruthy();
        cleanup();
        prospects.getProspects.mockResolvedValue(page([]));
        at("/prospects", "/prospects", <ProspectsRoute><Prospects /></ProspectsRoute>);
        expect(screen.queryByTestId("location")).toBeNull();
        expect(prospects.getProspects).toHaveBeenCalled();
    });

    it("shows the menu entry to an administrator", () => {
        render(<MemoryRouter><Sidebar /></MemoryRouter>);
        expect(screen.getByText("Prospects")).toBeTruthy();
    });
});

describe("Prospects list", () => {

    it("takes page, search, sort and filters from the URL to the server, and resets them", async () => {
        prospects.getProspects.mockResolvedValue(page([row()], 120));
        const filters = encodeURIComponent(JSON.stringify({ outreachStatus: ["CONTACTED"], hasEmail: "YES" }));

        at(`/prospects?q=asha&page=2&size=25&sort=company:asc&filters=${filters}`, "/prospects", <Prospects />);

        expect(await screen.findByText("Asha Rao")).toBeTruthy();
        expect(prospects.getProspects).toHaveBeenCalledWith({
            page: 1, size: 25, search: "asha", sort: { field: "company", dir: "asc" },
            filters: { outreachStatus: ["CONTACTED"], hasEmail: "YES" },
        });
        expect(screen.getByText("120 Prospect(s) Found")).toBeTruthy();

        fireEvent.click(screen.getByText("Reset"));
        await waitFor(() => expect(prospects.getProspects).toHaveBeenLastCalledWith(
            expect.objectContaining({ search: "", filters: {} })));
    });

    it("shows an error with Retry, then the data", async () => {
        prospects.getProspects.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(page([row()]));
        vi.spyOn(console, "error").mockImplementation(() => {});

        at("/prospects", "/prospects", <Prospects />);

        fireEvent.click(await screen.findByText("Retry"));
        expect(await screen.findByText("Asha Rao")).toBeTruthy();
    });

    it("has a clear empty state", async () => {
        prospects.getProspects.mockResolvedValue(page([]));
        at("/prospects", "/prospects", <Prospects />);
        expect(await screen.findByText(/No prospects yet/)).toBeTruthy();
    });

    it("offers Convert to Lead only for unconverted rows, and opening it creates nothing", async () => {
        prospects.getProspects.mockResolvedValue(page([
            row(), row({ id: 8, fullName: "Done Person", converted: true, convertedLeadId: 3 })]));

        at("/prospects", "/prospects", <Prospects />);
        await screen.findByText("Done Person");

        const buttons = screen.getAllByRole("button", { name: "Convert to Lead" });
        expect(buttons).toHaveLength(1);
        fireEvent.click(buttons[0]);

        expect(screen.getByTestId("location").textContent).toBe("/prospects/7/convert");
        expect(prospects.convertProspect).not.toHaveBeenCalled();
    });

    it("assigns the ticked rows", async () => {
        prospects.getProspects.mockResolvedValue(page([row()]));
        prospects.bulkAssignProspects.mockResolvedValue({ succeededIds: [7], skippedIds: [] });

        at("/prospects", "/prospects", <Prospects />);
        await screen.findByText("Asha Rao");

        fireEvent.click(screen.getByLabelText("Select row 7"));
        fireEvent.click(screen.getByRole("button", { name: "Assign" }));
        await waitFor(() => expect(screen.getByLabelText(/Assign 1 prospect/).options.length).toBe(3));
        fireEvent.change(screen.getByLabelText(/Assign 1 prospect/), { target: { value: "5" } });
        fireEvent.click(screen.getByText("Confirm assignment"));

        await waitFor(() => expect(prospects.bulkAssignProspects).toHaveBeenCalledWith([7], 5));
    });

    it("never makes an unsafe imported link clickable", () => {
        expect(safeExternalUrl("javascript:alert(1)")).toBeNull();
        expect(safeExternalUrl("data:text/html,x")).toBeNull();
        expect(safeExternalUrl("linkedin.com/in/a")).toBe("https://linkedin.com/in/a");
        expect(safeExternalUrl("http://acme.test")).toBe("http://acme.test");
    });
});

describe("Import wizard", () => {

    const analysis = {
        fileSha256: "abc", suggestedSheet: "CSV", suggestedCompanySheet: null, suggestedProvider: "Apollo",
        previousImports: [],
        fields: [{ key: "fullName", label: "Full name" }, { key: "email", label: "Email" }],
        sheets: [{
            name: "CSV", headers: ["Name", "Mail"], rowCount: 2, sampleRows: [["Asha Rao", "a@x.test"]],
            suggestedMapping: { fullName: 0 }, suggestedCompanyMapping: {},
        }],
    };

    const previewRow = (rowNumber, classification, over = {}) => ({
        rowNumber, classification, name: `Person ${rowNumber}`, errors: [], warnings: [], matches: [], ...over,
    });

    const preview = {
        fileSha256: "abc", reviewToken: "tok", submissionId: "11111111-1111-1111-1111-111111111111",
        previousImports: [], companyJoin: null,
        counts: { rowsRead: 3, newRows: 1, possibleMatches: 1, confirmedDuplicates: 0, invalid: 1 },
        rows: [
            previewRow(2, "NEW"),
            previewRow(3, "POSSIBLE_MATCH", {
                matches: [{ source: "LEAD", id: 9, reason: "Same name and company", name: "Person 3" }]
            }),
            previewRow(4, "INVALID", { errors: ["No person name."] }),
        ],
    };

    function upload(name = "people.csv", body = "Name,Mail\nAsha Rao,a@x.test\n") {
        fireEvent.change(screen.getByLabelText("Prospect file"),
            { target: { files: [new File([body], name)] } });
    }

    it("rejects an unsupported type before uploading", () => {
        at("/prospects/import", "/prospects/import", <ProspectImport />);
        upload("people.pdf");
        expect(screen.getByRole("alert").textContent).toMatch(/Unsupported file type/);
        expect(prospects.analyzeImport).not.toHaveBeenCalled();
    });

    it("shows the server's reason for a bad file", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prospects.analyzeImport.mockRejectedValue(
            { response: { status: 400, data: { message: "The CSV file is malformed." } } });
        at("/prospects/import", "/prospects/import", <ProspectImport />);
        upload();
        expect(await screen.findByText("The CSV file is malformed.")).toBeTruthy();
    });

    it("maps, previews, resolves a possible match, imports and reports", async () => {
        prospects.analyzeImport.mockResolvedValue(analysis);
        prospects.previewImport.mockResolvedValue(preview);
        prospects.confirmImport.mockResolvedValue({
            batch: {
                id: 1, fileName: "people.csv", provider: "Apollo", status: "COMPLETED_WITH_ERRORS",
                importedByName: "Admin One", rowsRead: 3, createdCount: 2, duplicateCount: 0,
                reviewSkippedCount: 0, invalidCount: 1, failedCount: 0,
            },
            recordsPresent: 2,
            rows: [{ rowNumber: 4, outcome: "INVALID", reason: "No person name." }],
        });

        at("/prospects/import", "/prospects/import", <ProspectImport />);
        upload();

        fireEvent.click(await screen.findByText("Map columns", { selector: "button" }));
        fireEvent.change(screen.getByLabelText("Contact columns: Email"), { target: { value: "1" } });
        fireEvent.click(screen.getByText("Preview", { selector: "button" }));

        expect(await screen.findByText("Nothing has been imported yet.")).toBeTruthy();
        expect(prospects.confirmImport).not.toHaveBeenCalled();
        expect(prospects.previewImport.mock.calls[0][0]).toMatchObject(
            { fileName: "people.csv", sheetName: "CSV", provider: "Apollo", mapping: { fullName: 0, email: 1 } });
        // the file itself goes as base64
        expect(atob(prospects.previewImport.mock.calls[0][0].content)).toContain("Asha Rao");
        expect(within(screen.getByTestId("preview-row-4")).getByText("No person name.")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Import 1 prospect(s)" })).toBeTruthy();

        fireEvent.click(screen.getByLabelText("Import as new"));
        fireEvent.click(screen.getByRole("button", { name: "Import 2 prospect(s)" }));

        expect(await screen.findByText(/some rows were not imported/)).toBeTruthy();
        expect(prospects.confirmImport.mock.calls[0][0]).toMatchObject(
            { approvedRows: [3], reviewToken: "tok", fileSha256: "abc", assignedEmployeeId: 1 });
        expect(screen.getByTestId("report-Created").textContent).toBe("2");
    });

    it("requires an explicit tick to import the same file again", async () => {
        prospects.analyzeImport.mockResolvedValue(analysis);
        prospects.previewImport.mockResolvedValue({
            ...preview, previousImports: [{ id: 1, createdAt: "2026-11-30T10:00:00", importedByName: "A" }]
        });

        at("/prospects/import", "/prospects/import", <ProspectImport />);
        upload();
        fireEvent.click(await screen.findByText("Map columns", { selector: "button" }));
        fireEvent.click(screen.getByText("Preview", { selector: "button" }));

        const button = await screen.findByRole("button", { name: "Import 1 prospect(s)" });
        expect(button.disabled).toBe(true);
        fireEvent.click(screen.getByLabelText(/Import it again anyway/));
        expect(button.disabled).toBe(false);
    });

    it("warns that a lost connection may not mean a failed import", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prospects.analyzeImport.mockResolvedValue(analysis);
        prospects.previewImport.mockResolvedValue(preview);
        prospects.confirmImport.mockRejectedValue(new Error("timeout"));

        at("/prospects/import", "/prospects/import", <ProspectImport />);
        upload();
        fireEvent.click(await screen.findByText("Map columns", { selector: "button" }));
        fireEvent.click(screen.getByText("Preview", { selector: "button" }));
        fireEvent.click(await screen.findByRole("button", { name: "Import 1 prospect(s)" }));

        expect(await screen.findByText(/check Import History before trying again/)).toBeTruthy();
    });
});

const detail = (over = {}) => ({
    summary: row(), version: 4, updatedAt: "2026-11-30T10:00:00",
    fields: { fullName: "Asha Rao", jobTitle: "Facility Manager", companyName: "Acme", email: "asha@acme.test" },
    provenance: { provider: "Apollo", importBatchId: 2, fileName: "a.csv", otherSourceColumns: {} },
    conversion: null, activities: [], relatedRecords: [], ...over,
});

describe("Prospect details", () => {

    it("sends only the edited field with the loaded version", async () => {
        prospects.getProspect.mockResolvedValue(detail());
        prospects.updateProspect.mockResolvedValue(detail());

        at("/prospects/7", "/prospects/:id", <ProspectDetails />);
        fireEvent.click(await screen.findByRole("button", { name: /Edit/ }));
        fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "Head" } });
        fireEvent.click(screen.getByText("Save details"));

        await waitFor(() => expect(prospects.updateProspect).toHaveBeenCalledWith(
            "7", { version: 4, fields: { jobTitle: "Head" } }));
    });

    it("unassigns when Unassigned is chosen", async () => {
        prospects.getProspect.mockResolvedValue(detail());
        prospects.updateProspect.mockResolvedValue(detail({
            summary: row({ assignedEmployeeId: null, assignedEmployeeName: null })
        }));

        at("/prospects/7", "/prospects/:id", <ProspectDetails />);
        const select = await screen.findByLabelText("Assigned employee");
        await waitFor(() => expect(select.value).toBe("1"));
        fireEvent.change(select, { target: { value: "" } });
        fireEvent.click(screen.getByText("Save status"));

        await waitFor(() => expect(prospects.updateProspect).toHaveBeenCalledWith(
            "7", { version: 4, unassign: true }));
        await waitFor(() => expect(select.value).toBe(""));
    });

    it("sends neither assignment field when an unassigned prospect stays unassigned", async () => {
        const unassigned = detail({ summary: row({ assignedEmployeeId: null, assignedEmployeeName: null }) });
        prospects.getProspect.mockResolvedValue(unassigned);
        prospects.updateProspect.mockResolvedValue(unassigned);

        at("/prospects/7", "/prospects/:id", <ProspectDetails />);
        fireEvent.change(await screen.findByLabelText("Next action (note only)"), { target: { value: "Call" } });
        fireEvent.click(screen.getByText("Save status"));

        await waitFor(() => expect(prospects.updateProspect).toHaveBeenCalledWith(
            "7", { version: 4, nextAction: "Call" }));
    });

    it("adds a note", async () => {
        prospects.getProspect.mockResolvedValue(detail());
        prospects.addProspectActivity.mockResolvedValue(detail({
            activities: [{ id: 1, type: "NOTE", details: "Met at expo", employeeName: "Admin One" }]
        }));

        at("/prospects/7", "/prospects/:id", <ProspectDetails />);
        fireEvent.change(await screen.findByLabelText("Details"), { target: { value: "Met at expo" } });
        fireEvent.click(screen.getByText("Add entry"));

        expect(await screen.findByText("Met at expo", { selector: "div" })).toBeTruthy();
        expect(prospects.addProspectActivity).toHaveBeenCalledWith("7",
            { type: "NOTE", channel: null, details: "Met at expo", occurredAt: null, outreachStatus: null });
    });

    it("shows the Lead of a converted prospect and offers no edit or conversion", async () => {
        prospects.getProspect.mockResolvedValue(detail({
            summary: row({ converted: true, convertedLeadId: 12 }),
            conversion: { leadId: 12, leadCompany: "Acme", convertedAt: "2026-12-01T10:00:00" },
        }));

        at("/prospects/7", "/prospects/:id", <ProspectDetails />);

        expect(await screen.findByText("Open Lead #12 (Acme)")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Convert to Lead/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
        expect(screen.queryByText("Outreach / response")).toBeNull();
    });
});

describe("Convert to Lead", () => {

    const draft = (over = {}) => ({
        prospectId: 7, prospectName: "Asha Rao", alreadyConverted: false, leadId: null,
        notes: ["This prospect has no direct or mobile number."],
        draft: {
            companyName: "Acme", contactPerson: "Asha Rao", designation: "Facility Manager", phone: null,
            alternatePhone: null, email: "asha@acme.test", secondaryEmail: null, city: "Pune",
            state: "Maharashtra", pincode: null, industryId: 3, industryName: "Manufacturing",
            leadSourceId: 4, leadSourceName: "Apollo", leadStatus: "NEW", assignedEmployeeId: 1,
            description: "Why UPS fits: lines",
        },
        ...over,
    });

    const open = () => at("/prospects/7/convert", "/prospects/:id/convert", <ConvertProspect />);

    const input = (name) => document.querySelector(`[name='${name}']`);

    async function pickProduct() {
        const select = await waitFor(() => {
            const found = Array.from(document.querySelectorAll("select[name='itemId']"))
                .find((s) => s.options.length > 1);
            if (!found) throw new Error("products not loaded");
            return found;
        });
        fireEvent.change(select, { target: { name: "itemId", value: "1" } });
    }

    it("opens the prefilled, editable Lead form, lists what is missing and creates nothing", async () => {
        prospects.getConversionDraft.mockResolvedValue(draft());
        open();

        await screen.findByText("Convert to Lead");
        expect(input("companyName").value).toBe("Acme");
        expect(input("contactPerson").value).toBe("Asha Rao");
        expect(input("designation").value).toBe("Facility Manager");
        expect(input("email").value).toBe("asha@acme.test");
        expect(input("city").value).toBe("Pune");
        expect(input("phone").value).toBe("");
        expect(input("description").value).toBe("Why UPS fits: lines");
        expect(screen.getByTestId("missing-fields").textContent)
            .toContain("Phone (10 digits), Product");
        expect(screen.getByText("This prospect has no direct or mobile number.")).toBeTruthy();

        expect(prospects.convertProspect).not.toHaveBeenCalled();
        expect(leadService.createLead).not.toHaveBeenCalled();
    });

    it("does not submit without a product", async () => {
        prospects.getConversionDraft.mockResolvedValue(draft());
        open();
        await screen.findByText("Convert to Lead");

        fireEvent.submit(document.querySelector("form"));

        expect(await screen.findByText("Please select at least one Product.")).toBeTruthy();
        expect(prospects.convertProspect).not.toHaveBeenCalled();
    });

    it("submits the edited form once, even when submitted twice, and opens the Lead", async () => {
        prospects.getConversionDraft.mockResolvedValue(draft());
        let finish;
        prospects.convertProspect.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
        open();
        await screen.findByText("Convert to Lead");

        fireEvent.change(input("phone"), { target: { name: "phone", value: "9876500101" } });
        fireEvent.change(input("city"), { target: { name: "city", value: "Mumbai" } });
        await pickProduct();
        await waitFor(() => expect(screen.getByTestId("missing-fields").textContent)
            .toBe("All required fields are filled in."));

        fireEvent.submit(document.querySelector("form"));
        fireEvent.submit(document.querySelector("form"));

        expect(prospects.convertProspect).toHaveBeenCalledTimes(1);
        const [id, sent] = prospects.convertProspect.mock.calls[0];
        expect(id).toBe("7");
        expect(sent).toMatchObject({ phone: "9876500101", city: "Mumbai", assignedEmployeeId: 1 });
        expect(sent.products).toEqual([{ productId: 1, quantity: 1 }]);
        expect(sent.batteries).toEqual([]);
        // conversion goes through the prospect endpoint, never a separate lead creation
        expect(leadService.createLead).not.toHaveBeenCalled();

        finish({ alreadyConverted: false, leadId: 42 });
        await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/leads/42"));
        expect(window.alert).toHaveBeenCalledWith("Lead Created Successfully");
    });

    it("keeps the form and shows the reason when saving fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prospects.getConversionDraft.mockResolvedValue(draft());
        prospects.convertProspect.mockRejectedValue(
            { response: { status: 404, data: { message: "Industry not found" } } });
        open();
        await screen.findByText("Convert to Lead");
        await pickProduct();
        fireEvent.change(input("phone"), { target: { name: "phone", value: "9876500101" } });

        fireEvent.submit(document.querySelector("form"));

        expect(await screen.findByText("Industry not found")).toBeTruthy();
        expect(input("phone").value).toBe("9876500101");
    });

    it("shows the converted state with a link instead of a form", async () => {
        prospects.getConversionDraft.mockResolvedValue(
            draft({ alreadyConverted: true, leadId: 42, draft: null }));
        open();

        expect(await screen.findByText("Open the Lead")).toBeTruthy();
        expect(document.querySelector("form")).toBeNull();
    });
});
