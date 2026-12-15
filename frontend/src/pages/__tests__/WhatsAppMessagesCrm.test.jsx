// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import WhatsAppMessages from "../WhatsAppMessages";
import api from "../../services/api";

// Mocked at the HTTP client: the real services run, and nothing leaves the test.
vi.mock("../../services/api", () => ({ default: { post: vi.fn(), get: vi.fn() } }));

const opp = (id, over = {}) => ({
    id, reference: `AMC - Customer ${id}`, companyName: `Customer ${id} Ltd`, contactName: `Person ${id}`,
    contactPhone: `98000000${String(id).padStart(2, "0")}`, contactEmail: null,
    amcFrom: "2026-04-01", amcTo: "2027-03-31", products: ["Online UPS 10kVA"], stage: "IN PROGRESS", ...over,
});

const page = (content, over = {}) => ({
    data: {
        sourceAvailable: true, sourceName: "hyd amc - support", sourceMessage: null, content, missingIds: [],
        page: 0, size: 25, totalElements: content.length, totalPages: 1, ...over,
    },
});

let consent;
let list;
let lookup;
let open;
let survey;

function respond() {
    api.get.mockImplementation((url, options) => {
        if (url === "/whatsapp-messages/config") return survey();
        if (url === "/whatsapp-messages/amc-opportunities") return list(options?.params);
        return Promise.reject(new Error(`unexpected GET ${url}`));
    });
    api.post.mockImplementation((url, body) => {
        if (url === "/whatsapp-consent/lookup") {
            return Promise.resolve({ data: { results: body.phones.map((phone) => ({ phone, status: consent(phone) })) } });
        }
        if (url === "/whatsapp-messages/amc-opportunities/lookup") return lookup(body.ids);
        return Promise.reject(new Error(`unexpected POST ${url}`));
    });
}

beforeEach(() => {
    open = vi.spyOn(window, "open").mockImplementation(() => ({}));
    consent = () => "UNKNOWN";
    survey = () => Promise.resolve({ data: { surveyUrl: "", surveyUrlProblem: null, amcSourceName: "hyd amc - support" } });
    list = () => Promise.resolve(page([opp(1), opp(2, { products: ["Online UPS 10kVA", "Servo Stabilizer"] })]));
    lookup = (ids) => Promise.resolve(page([opp(1), opp(2, { products: ["Online UPS 10kVA", "Servo Stabilizer"] })]
        .filter((o) => ids.includes(o.id))));
    api.get.mockReset();
    api.post.mockReset();
    respond();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const renderPage = () => render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
const openCrm = () => fireEvent.click(screen.getByRole("button", { name: "AMC Reminders from CRM" }));
const checked = () => waitFor(() => expect(screen.queryByText("Checking for opt-outs...")).toBeNull());

async function prepared(ids = ["Select AMC - Customer 1", "Select AMC - Customer 2"]) {
    renderPage();
    openCrm();
    for (const label of ids) fireEvent.click(await screen.findByLabelText(label));
    fireEvent.click(screen.getByRole("button", { name: /^Prepare/ }));
    await screen.findByTestId("amc-source-summary");
    await checked();
}

describe("AMC reminders from the CRM", () => {

    it("lists the AMC Opportunities and sends or opens nothing by itself", async () => {
        renderPage();
        openCrm();

        expect(await screen.findByText("Customer 1 Ltd")).toBeTruthy();
        expect(screen.getByText("Online UPS 10kVA and Servo Stabilizer")).toBeTruthy();
        expect(screen.getAllByText("1 April 2026 to 31 March 2027").length).toBe(2);
        expect(open).not.toHaveBeenCalled();
        expect(api.post).not.toHaveBeenCalled();
    });

    it("keeps the spreadsheet flow as the default", () => {
        renderPage();
        expect(screen.getByLabelText("Spreadsheet file")).toBeTruthy();
        expect(api.get).not.toHaveBeenCalledWith("/whatsapp-messages/amc-opportunities", expect.anything());
    });

    it("previews each personalized message and opens only on a click", async () => {
        await prepared();

        const next = screen.getByTestId("next-row");
        expect(next.textContent).toContain("Person 1");
        expect(next.textContent).toContain("+919800000001");
        expect(next.textContent).toContain("Your AMC is valid from 1 April 2026 to 31 March 2027.");
        expect(next.textContent).not.toMatch(/\{\{/);
        expect(open).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 3" }));

        expect(open).toHaveBeenCalledTimes(1);
        const url = open.mock.calls[0][0];
        expect(url.startsWith("https://wa.me/919800000002?text=")).toBe(true);
        expect(decodeURIComponent(url)).toContain("Online UPS 10kVA and Servo Stabilizer");
    });

    it("sends only phone numbers for the opt-out check, never names or messages", async () => {
        await prepared();

        const calls = api.post.mock.calls.filter(([url]) => url === "/whatsapp-consent/lookup");
        expect(calls.length).toBeGreaterThan(0);
        for (const [, body] of calls) expect(Object.keys(body)).toEqual(["phones"]);
    });

    it("blocks an opted-out recipient and says why", async () => {
        consent = (phone) => (phone === "+919800000001" ? "OPTED_OUT" : "OPTED_IN");
        await prepared();

        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 3" }).disabled).toBe(false);
        expect(screen.getByText("Opted out - blocked")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));
        expect(open).not.toHaveBeenCalled();
    });

    it("blocks a number whose consent could not be checked", async () => {
        const original = api.post.getMockImplementation();
        api.post.mockImplementation((url, body) => (url === "/whatsapp-consent/lookup"
            ? Promise.reject({ response: { status: 500 } })
            : original(url, body)));
        await prepared();

        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);
    });

    it("does not make an Opportunity with missing data sendable", async () => {
        list = () => Promise.resolve(page([opp(1, { contactPhone: "", amcTo: null, products: [] })]));
        lookup = () => list();
        await prepared(["Select AMC - Customer 1"]);

        const row = screen.getByRole("button", { name: "Open WhatsApp for row 2" }).closest("tr");
        expect(row.textContent).toContain("Mobile number is missing");
        expect(row.textContent).toContain("AMC products is missing");
        expect(row.textContent).toContain("AMC end date is missing");
        expect(row.querySelector("button[aria-label='Open WhatsApp for row 2']").disabled).toBe(true);
    });

    it("shows the empty state", async () => {
        list = () => Promise.resolve(page([]));
        renderPage();
        openCrm();
        expect(await screen.findByText(/no AMC Opportunities assigned to hyd amc - support/i)).toBeTruthy();
        expect(screen.getByRole("button", { name: /^Prepare/ }).disabled).toBe(true);
    });

    it("explains an unavailable source employee", async () => {
        list = () => Promise.resolve(page([], {
            sourceAvailable: false, sourceMessage: "No employee named \"hyd amc - support\" exists in the CRM.",
        }));
        renderPage();
        openCrm();
        expect(await screen.findByText(/No employee named "hyd amc - support" exists/)).toBeTruthy();
    });

    it("shows a retry when the CRM request fails, and recovers", async () => {
        list = vi.fn()
            .mockRejectedValueOnce({ response: { status: 500 } })
            .mockResolvedValue(page([opp(1)]));
        renderPage();
        openCrm();

        expect(await screen.findByText(/could not be loaded from the CRM/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(await screen.findByText("Customer 1 Ltd")).toBeTruthy();
    });

    it("tells an expired sign-in apart from other failures", async () => {
        list = () => Promise.reject({ response: { status: 401 } });
        renderPage();
        openCrm();
        expect(await screen.findByText(/session has expired/)).toBeTruthy();
    });

    it("explains a missing permission", async () => {
        list = () => Promise.reject({ response: { status: 403 } });
        renderPage();
        openCrm();
        expect(await screen.findByText(/don't have permission/)).toBeTruthy();
    });

    it("searches on the server after typing stops", async () => {
        renderPage();
        openCrm();
        await screen.findByText("Customer 1 Ltd");

        fireEvent.change(screen.getByLabelText("Search AMC Opportunities"), { target: { value: "servo" } });

        await waitFor(() => expect(api.get).toHaveBeenCalledWith(
            "/whatsapp-messages/amc-opportunities", { params: { search: "servo", page: 0, size: 25 } }));
    });

    it("warns when two selected Opportunities share a phone number", async () => {
        list = () => Promise.resolve(page([opp(1), opp(2, { contactPhone: "98000000 01" })]));
        renderPage();
        openCrm();
        fireEvent.click(await screen.findByLabelText("Select AMC - Customer 1"));
        fireEvent.click(screen.getByLabelText("Select AMC - Customer 2"));
        expect(screen.getByText(/phone number is on more than one selected/)).toBeTruthy();
    });

    it("selects an Opportunity once, however often it is toggled", async () => {
        renderPage();
        openCrm();
        const box = await screen.findByLabelText("Select AMC - Customer 1");
        fireEvent.click(box);
        fireEvent.click(box);
        fireEvent.click(box);
        expect(screen.getByTestId("amc-selected-count").textContent).toContain("1 selected");
    });

    it("keeps Opportunities that vanished from the CRM visible but not sendable", async () => {
        lookup = () => Promise.resolve(page([opp(1)], { missingIds: [2] }));
        await prepared();

        expect(screen.getByText(/1 selected Opportunity is no longer in the AMC list/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 3" }).disabled).toBe(true);
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(false);
    });

    const reads = () => api.post.mock.calls.filter(([url]) => url === "/whatsapp-messages/amc-opportunities/lookup").length;

    it("re-reads the chosen records by itself before they go stale, so Open works first time", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await prepared(["Select AMC - Customer 1"]);
        expect(reads()).toBe(1);

        await act(async () => { vi.advanceTimersByTime(9 * 60 * 1000); });

        await waitFor(() => expect(reads()).toBe(2), { timeout: 8000 });
        expect(await screen.findByText(/Refreshed from the CRM/)).toBeTruthy();
        expect(open).not.toHaveBeenCalled();

        await screen.findByTestId("next-row");
        // the opt-out answer is asked for again too, then Open is usable at once
        const asked = () => api.post.mock.calls.filter(([url]) => url === "/whatsapp-consent/lookup").length;
        await waitFor(() => expect(asked()).toBeGreaterThanOrEqual(2), { timeout: 8000 });
        await waitFor(() => expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(false), { timeout: 8000 });
        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));
        expect(open).toHaveBeenCalledTimes(1);
    }, 20000);

    it("shows changed CRM data after the re-read, and says which messages were rebuilt", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await prepared(["Select AMC - Customer 1"]);

        // an edit made before the CRM record changes
        fireEvent.click(screen.getByLabelText("View or edit message for row 2"));
        fireEvent.change(within(await screen.findByRole("dialog")).getByRole("textbox"), { target: { value: "Dear Person 1, my own words" } });
        fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

        lookup = () => Promise.resolve(page([opp(1, { amcTo: "2028-03-31" })]));
        await act(async () => { vi.advanceTimersByTime(9 * 60 * 1000); });
        await waitFor(() => expect(reads()).toBe(2), { timeout: 8000 });

        expect(await screen.findByText(/1 message was rebuilt because the CRM data changed/)).toBeTruthy();
        expect((await screen.findByTestId("next-row")).textContent).toContain("31 March 2028");
    }, 20000);

    it("keeps an edit when the Opportunity did not change", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await prepared(["Select AMC - Customer 1"]);

        fireEvent.click(screen.getByLabelText("View or edit message for row 2"));
        fireEvent.change(within(await screen.findByRole("dialog")).getByRole("textbox"), { target: { value: "Dear Person 1, my own words" } });
        fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

        await act(async () => { vi.advanceTimersByTime(9 * 60 * 1000); });
        await waitFor(() => expect(reads()).toBe(2), { timeout: 8000 });

        expect(await screen.findByText(/Refreshed from the CRM/)).toBeTruthy();
        expect((await screen.findByTestId("next-row")).textContent).toContain("my own words");
    }, 20000);

    it("never opens a chat from stale data: a hidden tab is refreshed on the click instead", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        await prepared(["Select AMC - Customer 1"]);

        await act(async () => { vi.advanceTimersByTime(11 * 60 * 1000); });
        expect(reads()).toBe(1);

        visibility.mockReturnValue("visible");
        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));

        expect(open).not.toHaveBeenCalled();
        await waitFor(() => expect(reads()).toBe(2), { timeout: 8000 });
    }, 20000);

    it("locks the message type to AMC Reminder", async () => {
        await prepared();
        const select = screen.getByLabelText("Message type");
        expect(select.disabled).toBe(true);
        expect(select.value).toBe("amc");
    });
});

describe("Customer Feedback Survey default link", () => {

    const CSV = "Contact Person,Mobile\nAsha,9800000001";

    async function surveyPage() {
        renderPage();
        fireEvent.change(screen.getByLabelText("Spreadsheet file"), { target: { files: [new File([CSV], "c.csv")] } });
        await screen.findByText("c.csv");
        fireEvent.change(screen.getByLabelText("Message type"), { target: { value: "survey" } });
    }

    it("prefills the configured link and builds the message with it", async () => {
        survey = () => Promise.resolve({ data: { surveyUrl: "https://forms.gle/ConfiguredOne", surveyUrlProblem: null } });
        await surveyPage();

        await waitFor(() => expect(screen.getByLabelText("Survey URL").value).toBe("https://forms.gle/ConfiguredOne"));
        fireEvent.click(screen.getByRole("button", { name: "Confirm columns and prepare messages" }));
        await checked();

        const next = await screen.findByTestId("next-row");
        expect(next.textContent).toContain("Dear Asha");
        expect(next.textContent).toContain("https://forms.gle/ConfiguredOne");
        expect(open).not.toHaveBeenCalled();
    });

    it("explains that nothing is configured, and blocks the message until a link is given", async () => {
        await surveyPage();

        expect(await screen.findByTestId("survey-default-missing")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Confirm columns and prepare messages" }));
        await checked();

        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);
    });

    it("reports a configured link that cannot be used", async () => {
        survey = () => Promise.resolve({ data: { surveyUrl: "", surveyUrlProblem: "This is the form's editor link." } });
        await surveyPage();

        expect((await screen.findByTestId("survey-default-missing")).textContent).toContain("editor link");
    });

    it("does not overwrite a link the employee typed", async () => {
        let release;
        survey = () => new Promise((resolve) => { release = resolve; });
        await surveyPage();

        fireEvent.change(screen.getByLabelText("Survey URL"), { target: { value: "https://forms.gle/Mine" } });
        await act(async () => { release({ data: { surveyUrl: "https://forms.gle/Default", surveyUrlProblem: null } }); });

        expect(screen.getByLabelText("Survey URL").value).toBe("https://forms.gle/Mine");
    });

    it("still works when the configuration cannot be read", async () => {
        survey = () => Promise.reject({ response: { status: 500 } });
        await surveyPage();
        expect(await screen.findByTestId("survey-default-missing")).toBeTruthy();
    });
});
