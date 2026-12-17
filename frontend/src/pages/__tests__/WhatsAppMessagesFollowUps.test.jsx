// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import WhatsAppMessages from "../WhatsAppMessages";
import api from "../../services/api";
import { FOLLOWUP_TEMPLATE, buildFollowUpSheet, greetingFor } from "../../utils/clickToChat/followups";

// Mocked at the HTTP client: the real services run, and nothing leaves the test.
vi.mock("../../services/api", () => ({ default: { post: vi.fn(), get: vi.fn() } }));

const fu = (id, over = {}) => ({
    id, companyName: `Customer ${id} Ltd`, contactName: `Person ${id}`,
    contactPhone: `98000000${String(id).padStart(2, "0")}`,
    scheduledDate: "2026-12-20T10:30:00", status: "PENDING", activityType: "Call",
    remarks: `internal note ${id}`, opportunityId: 100 + id, opportunityTitle: `UPS job ${id}`,
    opportunityStage: "IN PROGRESS", eligible: true, ineligibleReason: null, ...over,
});

const page = (content, over = {}) => ({
    data: { content, missingIds: [], page: 0, size: 25, totalElements: content.length, totalPages: 1, ...over },
});

let consent;
let list;
let lookup;
let open;

function respond() {
    api.get.mockImplementation((url, options) => {
        if (url === "/whatsapp-messages/config") {
            return Promise.resolve({ data: { surveyUrl: "", surveyUrlProblem: null, amcSourceName: "" } });
        }
        if (url === "/whatsapp-messages/followups") return list(options?.params);
        return Promise.reject(new Error(`unexpected GET ${url}`));
    });
    api.post.mockImplementation((url, body) => {
        if (url === "/whatsapp-consent/lookup") {
            return Promise.resolve({ data: { results: body.phones.map((phone) => ({ phone, status: consent(phone) })) } });
        }
        if (url === "/whatsapp-messages/followups/lookup") return lookup(body.ids);
        return Promise.reject(new Error(`unexpected POST ${url}`));
    });
}

const ALL = [fu(1), fu(2)];

beforeEach(() => {
    open = vi.spyOn(window, "open").mockImplementation(() => ({}));
    consent = () => "UNKNOWN";
    list = () => Promise.resolve(page(ALL));
    lookup = (ids) => Promise.resolve(page(ALL.filter((f) => ids.includes(f.id))));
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
const openTab = () => fireEvent.click(screen.getByRole("button", { name: "Follow-up Reminders from CRM" }));
const checked = () => waitFor(() => expect(screen.queryByText("Checking for opt-outs...")).toBeNull());
const reads = () => api.post.mock.calls.filter(([url]) => url === "/whatsapp-messages/followups/lookup").length;

async function prepared(labels = ["Select Customer 1 Ltd (1)", "Select Customer 2 Ltd (2)"]) {
    renderPage();
    openTab();
    for (const label of labels) fireEvent.click(await screen.findByLabelText(label));
    fireEvent.click(screen.getByRole("button", { name: /^Prepare/ }));
    await screen.findByTestId("followup-source-summary");
    await checked();
}

describe("Follow-up Reminders from CRM: the picker", () => {

    it("adds a third tab and lists the follow-ups without opening or sending anything", async () => {
        renderPage();
        expect(screen.getAllByRole("button", { pressed: false }).map((b) => b.textContent)).toContain("Follow-up Reminders from CRM");
        openTab();

        expect(await screen.findByText("Customer 1 Ltd")).toBeTruthy();
        expect(screen.getByText("Person 2")).toBeTruthy();
        expect(screen.getByText("internal note 1")).toBeTruthy();
        expect(screen.getAllByText("20/12/2026 10:30").length).toBe(2);
        expect(open).not.toHaveBeenCalled();
        expect(api.post).not.toHaveBeenCalled();
    });

    it("does not call the follow-up API until the tab is chosen", () => {
        renderPage();
        expect(api.get).not.toHaveBeenCalledWith("/whatsapp-messages/followups", expect.anything());
    });

    const params = (over = {}) => ({
        params: { search: undefined, status: undefined, dueFrom: undefined, dueTo: undefined, page: 0, size: 25, ...over },
    });

    it("lists every status by default, with the real status shown, and needs no extra option", async () => {
        list = () => Promise.resolve(page([
            fu(1), fu(2, { status: "COMPLETED", eligible: false, ineligibleReason: "Follow-up is completed" }),
            fu(3, { status: "MISSED", eligible: false, ineligibleReason: "Follow-up is missed" }),
            fu(4, { status: "CANCELLED", eligible: false, ineligibleReason: "Follow-up is cancelled" }),
        ]));
        renderPage();
        openTab();
        await screen.findByText("Customer 1 Ltd");

        expect(api.get).toHaveBeenCalledWith("/whatsapp-messages/followups", params());
        const table = within(screen.getByRole("table", { name: "Follow-ups" }));
        for (const label of ["Pending", "Completed", "Missed", "Cancelled"]) expect(table.getByText(label)).toBeTruthy();
        expect(screen.getByLabelText("Filter by status").value).toBe("");
        expect(screen.queryByLabelText(/Also show completed/)).toBeNull();
        // only the pending one can be ticked
        expect(screen.getByLabelText("Select Customer 1 Ltd (1)").disabled).toBe(false);
        for (const id of [2, 3, 4]) expect(screen.getByLabelText(`Select Customer ${id} Ltd (${id})`).disabled).toBe(true);
        expect(screen.getByTestId("fu-total").textContent).toContain("1 of 4 shown can be selected");
    });

    it("filters by each status and returns to All statuses", async () => {
        renderPage();
        openTab();
        await screen.findByText("Customer 1 Ltd");

        for (const status of ["PENDING", "COMPLETED", "MISSED", "CANCELLED"]) {
            fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: status } });
            await waitFor(() => expect(api.get).toHaveBeenLastCalledWith("/whatsapp-messages/followups", params({ status })));
        }

        fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "" } });
        await waitFor(() => expect(api.get).toHaveBeenLastCalledWith("/whatsapp-messages/followups", params()));
    });

    it("combines search with the status filter, and sends the due-date range", async () => {
        renderPage();
        openTab();
        await screen.findByText("Customer 1 Ltd");

        fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "COMPLETED" } });
        fireEvent.change(screen.getByLabelText("Search follow-ups"), { target: { value: "acme" } });
        await waitFor(() => expect(api.get).toHaveBeenLastCalledWith("/whatsapp-messages/followups",
            params({ search: "acme", status: "COMPLETED" })));

        fireEvent.change(screen.getByLabelText("Due from"), { target: { value: "01/12/2026" } });
        fireEvent.change(screen.getByLabelText("Due to"), { target: { value: "31/12/2026" } });
        await waitFor(() => expect(api.get).toHaveBeenLastCalledWith("/whatsapp-messages/followups",
            params({ search: "acme", status: "COMPLETED", dueFrom: "2026-12-01", dueTo: "2026-12-31" })));

        fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
        await waitFor(() => expect(api.get).toHaveBeenLastCalledWith("/whatsapp-messages/followups",
            params({ search: "acme" })));
    });

    it("never queries with a due-to date before the due-from date", async () => {
        renderPage();
        openTab();
        await screen.findByText("Customer 1 Ltd");

        fireEvent.change(screen.getByLabelText("Due from"), { target: { value: "31/12/2026" } });
        await waitFor(() => expect(api.get).toHaveBeenLastCalledWith("/whatsapp-messages/followups", params({ dueFrom: "2026-12-31" })));
        fireEvent.change(screen.getByLabelText("Due to"), { target: { value: "01/12/2026" } });
        await new Promise((r) => setTimeout(r, 400));

        const inverted = api.get.mock.calls.filter(([, o]) => o?.params?.dueTo && o.params.dueTo < o.params.dueFrom);
        expect(inverted).toEqual([]);
    });

    it("searches on the server after typing stops, phone formatting included", async () => {
        renderPage();
        openTab();
        await screen.findByText("Customer 1 Ltd");

        fireEvent.change(screen.getByLabelText("Search follow-ups"), { target: { value: "+91 98000-00001" } });

        await waitFor(() => expect(api.get).toHaveBeenCalledWith("/whatsapp-messages/followups",
            params({ search: "+91 98000-00001" })));
    });

    it("selects several, with select-all for the shown rows", async () => {
        renderPage();
        openTab();
        await screen.findByText("Customer 1 Ltd");

        fireEvent.click(screen.getByLabelText("Select all shown"));
        expect(screen.getByTestId("fu-selected-count").textContent).toContain("2 selected");

        fireEvent.click(screen.getByLabelText("Select all shown"));
        expect(screen.getByTestId("fu-selected-count").textContent).toContain("0 selected");

        const box = screen.getByLabelText("Select Customer 1 Ltd (1)");
        fireEvent.click(box);
        fireEvent.click(box);
        fireEvent.click(box);
        expect(screen.getByTestId("fu-selected-count").textContent).toContain("1 selected");
    });

    it("pages through a large result set and shows the real total", async () => {
        list = vi.fn((params) => Promise.resolve(page(params.page === 0 ? [fu(1)] : [fu(2)],
            { page: params.page, totalElements: 30, totalPages: 2 })));
        renderPage();
        openTab();

        expect(await screen.findByText("Customer 1 Ltd")).toBeTruthy();
        expect(screen.getByTestId("fu-total").textContent).toContain("30 follow-ups in total");
        expect(screen.getByText("Page 1 of 2")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        expect(await screen.findByText("Customer 2 Ltd")).toBeTruthy();
    });

    it("lists ineligible follow-ups with the reason, and cannot select them", async () => {
        list = () => Promise.resolve(page([
            fu(1, { status: "COMPLETED", eligible: false, ineligibleReason: "Follow-up is completed - only pending follow-ups can be sent a reminder" }),
            fu(2, { contactPhone: null, eligible: false, ineligibleReason: "No phone number on the contact" }),
        ]));
        renderPage();
        openTab();

        expect(await screen.findByText(/Follow-up is completed/)).toBeTruthy();
        expect(screen.getByText("No phone number on the contact")).toBeTruthy();
        expect(screen.getByLabelText("Select Customer 1 Ltd (1)").disabled).toBe(true);
        expect(screen.getByLabelText("Select Customer 2 Ltd (2)").disabled).toBe(true);
        expect(screen.getByLabelText("Select all shown").disabled).toBe(true);
        expect(screen.getByRole("button", { name: /^Prepare/ }).disabled).toBe(true);
    });

    it("flags several follow-ups for the same number, listed and selected", async () => {
        list = () => Promise.resolve(page([fu(1), fu(2, { contactPhone: "98000 00001", opportunityTitle: "Second job" })]));
        renderPage();
        openTab();

        expect((await screen.findAllByText(/other follow-up for this number are listed/)).length).toBe(2);
        fireEvent.click(screen.getByLabelText("Select Customer 1 Ltd (1)"));
        fireEvent.click(screen.getByLabelText("Select Customer 2 Ltd (2)"));
        expect(screen.getByText(/phone number is on more than one selected/)).toBeTruthy();
    });

    it("shows the empty states", async () => {
        list = () => Promise.resolve(page([]));
        renderPage();
        openTab();
        expect(await screen.findByText("You have no follow-ups yet.")).toBeTruthy();

        fireEvent.change(screen.getByLabelText("Search follow-ups"), { target: { value: "zzz" } });
        expect(await screen.findByText("No follow-ups match these filters.")).toBeTruthy();
    });

    it("shows a retry when the CRM request fails, and recovers", async () => {
        list = vi.fn().mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValue(page([fu(1)]));
        renderPage();
        openTab();

        expect(await screen.findByText(/could not be loaded from the CRM/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(await screen.findByText("Customer 1 Ltd")).toBeTruthy();
    });

    it("tells an expired sign-in and a missing permission apart", async () => {
        list = () => Promise.reject({ response: { status: 401 } });
        renderPage();
        openTab();
        expect(await screen.findByText(/session has expired/)).toBeTruthy();
        cleanup();

        list = () => Promise.reject({ response: { status: 403 } });
        renderPage();
        openTab();
        expect(await screen.findByText(/need permission to view follow-ups/)).toBeTruthy();
    });
});

describe("Follow-up Reminders from CRM: messages", () => {

    it("fills each message from its own record, and matches recipient to message", async () => {
        await prepared();

        const next = screen.getByTestId("next-row");
        expect(next.textContent).toContain("Person 1");
        expect(next.textContent).toContain("+919800000001");
        expect(next.textContent).toContain("Hello Person 1, I hope you're doing well.");
        expect(next.textContent).toContain("I'm following up on our previous interaction with Compact Systems.");
        // the internal Opportunity title is not in the message
        expect(next.textContent).not.toContain("UPS job");
        expect(next.textContent).not.toMatch(/\{\{/);
        // the employee's own note is never put into a customer message
        expect(next.textContent).not.toContain("internal note");
        expect(open).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 3" }));

        expect(open).toHaveBeenCalledTimes(1);
        const url = open.mock.calls[0][0];
        expect(url.startsWith("https://wa.me/919800000002?text=")).toBe(true);
        const text = decodeURIComponent(url.split("text=")[1]);
        expect(text).toContain("Hello Person 2");
        expect(text).not.toContain("UPS job");
        expect(text).not.toContain("Person 1");
    });

    it("uses a plain greeting when the CRM has no name, and the neutral wording from the business", () => {
        expect(greetingFor("")).toBe("Hello");
        expect(greetingFor("  Ravi  ")).toBe("Hello Ravi");
        expect(FOLLOWUP_TEMPLATE).toBe([
            "{{greeting}}, I hope you're doing well.", "",
            "I'm following up on our previous interaction with Compact Systems. Please let us know if you have any questions or need any further information.",
            "", "Thank you.",
        ].join("\n"));
        // nothing about brochures, calls or quotes is ever made up
        expect(FOLLOWUP_TEMPLATE).not.toMatch(/brochure|call|quote|promised|\{\{context/i);
    });

    it("builds the message for a follow-up with no contact name or opportunity", async () => {
        list = () => Promise.resolve(page([fu(1, { contactName: null, opportunityTitle: null })]));
        lookup = () => list();
        await prepared(["Select Customer 1 Ltd (1)"]);

        const next = screen.getByTestId("next-row");
        expect(next.textContent).toContain("Hello, I hope you're doing well.");
        expect(next.textContent).toContain("previous interaction with Compact Systems.");
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(false);
    });

    it("shows recipient, number and the whole message before anything is opened", async () => {
        await prepared();
        const next = screen.getByTestId("next-row");
        expect(next.textContent).toContain("need any further information.");
        expect(next.textContent).toContain("Thank you.");
        expect(open).not.toHaveBeenCalled();
    });

    it("lets the employee edit one message, and the edit is what is opened", async () => {
        await prepared();

        fireEvent.click(screen.getByLabelText("View or edit message for row 2"));
        fireEvent.change(within(await screen.findByRole("dialog")).getByRole("textbox"), { target: { value: "Hello Person 1, my own words" } });
        fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));
        expect(decodeURIComponent(open.mock.calls[0][0])).toContain("my own words");
    });

    it("skips a record: it cannot be opened and is not offered next", async () => {
        await prepared();

        fireEvent.click(screen.getByRole("button", { name: "Skip row 2" }));
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);
        expect(screen.getByTestId("next-row").textContent).toContain("Person 2");
        expect(open).not.toHaveBeenCalled();
    });

    it("opens one chat per click and marks it opened, never sending anything", async () => {
        await prepared();

        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));
        expect(open).toHaveBeenCalledTimes(1);
        expect(screen.getByText("Opened in WhatsApp — send manually")).toBeTruthy();
        // the only requests made are reads
        expect(api.post.mock.calls.every(([url]) => url === "/whatsapp-consent/lookup" || url.endsWith("/followups/lookup"))).toBe(true);
    });

    it("locks the message type to Follow-up Reminder", async () => {
        await prepared();
        const select = screen.getByLabelText("Message type");
        expect(select.disabled).toBe(true);
        expect(select.value).toBe("followup");
    });

    it("sends only phone numbers for the opt-out check", async () => {
        await prepared();
        const calls = api.post.mock.calls.filter(([url]) => url === "/whatsapp-consent/lookup");
        expect(calls.length).toBeGreaterThan(0);
        for (const [, body] of calls) expect(Object.keys(body)).toEqual(["phones"]);
    });
});

describe("Follow-up Reminders from CRM: safeguards", () => {

    it("blocks an opted-out recipient and says why", async () => {
        consent = (phone) => (phone === "+919800000001" ? "OPTED_OUT" : "OPTED_IN");
        await prepared();

        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 3" }).disabled).toBe(false);
        expect(screen.getByText("Opted out - blocked")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));
        expect(open).not.toHaveBeenCalled();
    });

    it("blocks a number whose opt-out status could not be checked", async () => {
        const original = api.post.getMockImplementation();
        api.post.mockImplementation((url, body) => (url === "/whatsapp-consent/lookup"
            ? Promise.reject({ response: { status: 500 } })
            : original(url, body)));
        await prepared();

        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);
    });

    it("does not make a follow-up without a usable phone number sendable", async () => {
        lookup = () => Promise.resolve(page([
            fu(1, { contactPhone: "12345" }),
            fu(2, { contactPhone: null, eligible: false, ineligibleReason: "No phone number on the contact" }),
        ]));
        renderPage();
        openTab();
        fireEvent.click(await screen.findByLabelText("Select Customer 1 Ltd (1)"));
        fireEvent.click(screen.getByLabelText("Select Customer 2 Ltd (2)"));
        fireEvent.click(screen.getByRole("button", { name: /^Prepare/ }));
        await screen.findByTestId("followup-source-summary");

        const bad = screen.getByRole("button", { name: "Open WhatsApp for row 2" }).closest("tr");
        expect(bad.textContent).toContain("Not a 10-digit Indian mobile");
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);

        const none = screen.getByRole("button", { name: "Open WhatsApp for row 3" }).closest("tr");
        expect(none.textContent).toContain("No phone number on the contact");
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 3" }).disabled).toBe(true);
    });

    it("blocks a follow-up that was completed after it was selected", async () => {
        lookup = () => Promise.resolve(page([
            fu(1, { status: "COMPLETED", eligible: false, ineligibleReason: "Follow-up is completed - only pending follow-ups can be sent a reminder" }),
        ]));
        await prepared(["Select Customer 1 Ltd (1)"]);

        const row = screen.getByRole("button", { name: "Open WhatsApp for row 2" }).closest("tr");
        expect(row.textContent).toContain("Follow-up is completed");
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));
        expect(open).not.toHaveBeenCalled();
    });

    it("keeps records that vanished (deleted or out of scope) visible but not sendable", async () => {
        lookup = () => Promise.resolve(page([fu(1)], { missingIds: [2] }));
        await prepared();

        expect(screen.getByText(/1 selected follow-up is no longer available to you/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 3" }).disabled).toBe(true);
        expect(screen.getByRole("button", { name: "Open WhatsApp for row 2" }).disabled).toBe(false);
    });

    it("flags two selected follow-ups of one contact that would get the same message", async () => {
        lookup = () => Promise.resolve(page([fu(1), fu(2, { contactPhone: "9800000001", contactName: "Person 1" })]));
        await prepared();
        expect(screen.getByText("Same message as row 2")).toBeTruthy();
    });

    it("explains a failed re-read without opening anything", async () => {
        lookup = () => Promise.reject({ response: { status: 403 } });
        renderPage();
        openTab();
        fireEvent.click(await screen.findByLabelText("Select Customer 1 Ltd (1)"));
        fireEvent.click(screen.getByRole("button", { name: /^Prepare/ }));

        expect(await screen.findByText(/need permission to view follow-ups/)).toBeTruthy();
        expect(open).not.toHaveBeenCalled();
    });
});

describe("Follow-up Reminders from CRM: stale data", () => {

    it("re-reads the chosen follow-ups by itself before they go stale, opening nothing", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await prepared(["Select Customer 1 Ltd (1)"]);
        expect(reads()).toBe(1);

        await act(async () => { vi.advanceTimersByTime(9 * 60 * 1000); });

        await waitFor(() => expect(reads()).toBe(2), { timeout: 8000 });
        expect(await screen.findByText(/Refreshed from the CRM/)).toBeTruthy();
        expect(open).not.toHaveBeenCalled();
    }, 20000);

    it("rebuilds a message whose phone number changed, and says so", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        await prepared(["Select Customer 1 Ltd (1)"]);

        fireEvent.click(screen.getByLabelText("View or edit message for row 2"));
        fireEvent.change(within(await screen.findByRole("dialog")).getByRole("textbox"), { target: { value: "Hello Person 1, my own words" } });
        fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

        lookup = () => Promise.resolve(page([fu(1, { contactPhone: "9811111111" })]));
        await act(async () => { vi.advanceTimersByTime(9 * 60 * 1000); });
        await waitFor(() => expect(reads()).toBe(2), { timeout: 8000 });

        expect(await screen.findByText(/1 message was rebuilt because the CRM data changed/)).toBeTruthy();
        const next = await screen.findByTestId("next-row");
        expect(next.textContent).toContain("+919811111111");
        expect(next.textContent).not.toContain("my own words");
    }, 20000);

    it("never opens a chat from stale data: a hidden tab is refreshed on the click instead", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        await prepared(["Select Customer 1 Ltd (1)"]);

        await act(async () => { vi.advanceTimersByTime(11 * 60 * 1000); });
        expect(reads()).toBe(1);

        visibility.mockReturnValue("visible");
        fireEvent.click(screen.getByRole("button", { name: "Open WhatsApp for row 2" }));

        expect(open).not.toHaveBeenCalled();
        await waitFor(() => expect(reads()).toBe(2), { timeout: 8000 });
    }, 20000);
});

describe("buildFollowUpSheet", () => {

    it("turns the server's reason into a row problem and keeps record ids", () => {
        const { file, mapping } = buildFollowUpSheet(
            [fu(7, { eligible: false, ineligibleReason: "No phone number on the contact" })], [9]);
        const [, row, gone] = file.sheets[0].rows;

        expect(mapping).toEqual({ name: 0, phone: 1, complaint_number: 2, company: 3 });
        expect(row.followUpId).toBe(7);
        expect(row.problems).toEqual(["No phone number on the contact"]);
        expect(gone.followUpId).toBe(9);
        expect(gone.problems[0]).toMatch(/No longer available/);
    });
});
