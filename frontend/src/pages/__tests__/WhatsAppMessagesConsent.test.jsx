// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import WhatsAppMessages from "../WhatsAppMessages";
import api from "../../services/api";

// Mocked at the HTTP client, so the real service function runs too.
vi.mock("../../services/api", () => ({ default: { post: vi.fn(), get: vi.fn() } }));

// Made-up numbers. Row numbers are 2..7.
const CSV = [
    "Contact Person,Mobile,Alternate",
    "Ina,9800000001,9800000011",       // 2 opted in
    "Omar,9800000002,9800000012",      // 3 opted out
    "Una,9800000003,9800000013",       // 4 no record
    "Sam,+6581234567,9800000014",      // 5 unsupported
    "Mia,9800000005,9800000015",       // 6 no record
    "Ina Again,+91 98000 00001,9800000016", // 7 same number as row 2
].join("\n");

const ANSWERS = {
    "+919800000001": "OPTED_IN",
    "+919800000002": "OPTED_OUT",
    "+919800000003": "UNKNOWN",
    "+6581234567": "UNSUPPORTED",
    "+919800000005": "UNKNOWN",
};

const reply = (phones, answers = ANSWERS) => ({
    data: { results: phones.filter((p) => answers[p]).map((phone) => ({ phone, status: answers[phone] })) },
});

const allOptedIn = (url, { phones }) =>
    Promise.resolve({ data: { results: phones.map((phone) => ({ phone, status: "OPTED_IN" })) } });

let open;

beforeEach(() => {
    open = vi.spyOn(window, "open").mockImplementation(() => ({}));
    api.post.mockReset();
    api.post.mockImplementation((url, body) => Promise.resolve(reply(body.phones)));
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const messageType = (value) => fireEvent.change(screen.getByLabelText("Message type"), { target: { value } });

// Custom Message ("Dear {{name}}, ") so the spreadsheet check passes and only
// consent decides whether a row can be opened.
async function upload(csv = CSV, name = "list.csv") {
    fireEvent.change(screen.getByLabelText("Spreadsheet file"), { target: { files: [new File([csv], name)] } });
    await screen.findByText(name);
    messageType("custom");
}

const confirm = () => fireEvent.click(screen.getByRole("button", { name: "Confirm columns and prepare messages" }));

const checked = () => waitFor(() => expect(screen.queryByText("Checking for opt-outs...")).toBeNull());

async function prepare(csv) {
    render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
    await upload(csv);
    confirm();
    await checked();
}

const openButton = (row) => screen.getByRole("button", { name: `Open WhatsApp for row ${row}` });
const tableRow = (row) => openButton(row).closest("tr");
const enabledRows = () => screen.queryAllByRole("button", { name: /^Open WhatsApp for row/ })
    .filter((b) => !b.disabled)
    .map((b) => Number(b.getAttribute("aria-label").split(" ").pop()));
const sent = (call) => api.post.mock.calls[call][1].phones;

describe("consent lookup", () => {

    it("asks only after the columns are confirmed, and sends nothing but + numbers", async () => {
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
        await upload();
        expect(api.post).not.toHaveBeenCalled();
        confirm();
        await checked();

        expect(api.post).toHaveBeenCalledTimes(1);
        const [url, body] = api.post.mock.calls[0];
        expect(url).toBe("/whatsapp-consent/lookup");
        expect(Object.keys(body)).toEqual(["phones"]);
        expect(body.phones).toEqual(
            ["+6581234567", "+919800000001", "+919800000002", "+919800000003", "+919800000005"]);
        expect(JSON.stringify(body)).not.toMatch(/Ina|Omar|list\.csv/);
    });

    it("shows each row's own status and enables opted-in and no-record rows", async () => {
        await prepare();
        expect(within(tableRow(2)).getByText("Opted in")).toBeTruthy();
        expect(within(tableRow(3)).getByText("Opted out - blocked")).toBeTruthy();
        expect(within(tableRow(4)).getByText("No consent on record")).toBeTruthy();
        expect(within(tableRow(5)).getByText("Unsupported number - cannot be checked")).toBeTruthy();
        expect(within(tableRow(6)).getByText("No consent on record")).toBeTruthy();
        expect(within(tableRow(7)).getByText("Opted in")).toBeTruthy();
        expect(enabledRows()).toEqual([2, 4, 6, 7]);
        // "Valid" is about the spreadsheet only: blocked rows still say it
        expect(within(tableRow(3)).getByText("Valid")).toBeTruthy();
    });

    it("never offers a blocked row as the next chat, and opens only on a click", async () => {
        await prepare();
        expect(open).not.toHaveBeenCalled();

        for (const row of [2, 4, 6, 7]) {
            expect(screen.getByTestId("next-row").textContent).toContain(`row ${row} `);
            fireEvent.click(screen.getByRole("button", { name: /Open next chat/ }));
        }
        expect(screen.queryByTestId("next-row")).toBeNull();

        expect(open.mock.calls.map(([url]) => new URL(url).pathname.slice(1)))
            .toEqual(["919800000001", "919800000003", "919800000005", "919800000001"]);
        expect(document.body.textContent).not.toMatch(/\b(message sent|delivered)\b/i);
    });

    it("lets a number with no record be opened, without calling it opted in", async () => {
        await prepare();
        const row = tableRow(4);
        expect(within(row).getByText("No consent on record")).toBeTruthy();
        expect(within(row).getByText("Allowed under the existing-customer policy")).toBeTruthy();
        expect(row.textContent).not.toMatch(/opted in/i);

        fireEvent.click(openButton(4));
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/919800000003\?text=/);
        // checking consent is the only request made: nothing is recorded
        expect(api.post.mock.calls.map(([url]) => url)).toEqual(["/whatsapp-consent/lookup"]);
    });

    it("blocks a no-record number once it opts out", async () => {
        await prepare();
        fireEvent.click(openButton(4));
        api.post.mockImplementation((url, { phones }) =>
            Promise.resolve(reply(phones, { ...ANSWERS, "+919800000003": "OPTED_OUT" })));
        fireEvent.click(screen.getByRole("button", { name: "Re-check opt-outs" }));
        await checked();

        expect(openButton(4).disabled).toBe(true);
        expect(within(tableRow(4)).getByText("Opted out - blocked")).toBeTruthy();
    });

    it("keeps buttons disabled while the check is running", async () => {
        let finish;
        api.post.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
        await upload();
        confirm();

        expect(screen.getByRole("status").textContent).toContain("Checking for opt-outs");
        expect(enabledRows()).toEqual([]);
        expect(screen.queryByTestId("next-row")).toBeNull();

        await waitFor(() => expect(finish).toBeTruthy());
        await act(async () => finish(reply(sent(0))));
        expect(enabledRows()).toEqual([2, 4, 6, 7]);
    });

    it("blocks everything when the request fails, and recovers on retry", async () => {
        api.post.mockRejectedValueOnce(new Error("timeout of 30000ms exceeded"));
        await prepare();

        expect(screen.getByRole("alert").textContent).toContain("could not be checked");
        expect(enabledRows()).toEqual([]);
        // a failed check is not reported as "no record"
        expect(screen.queryByText("No consent on record")).toBeNull();
        expect(screen.getAllByText("Check failed - opt-out not ruled out")).toHaveLength(6);

        fireEvent.click(screen.getByRole("button", { name: "Re-check opt-outs" }));
        await checked();
        expect(enabledRows()).toEqual([2, 4, 6, 7]);
        expect(api.post).toHaveBeenCalledTimes(2);
    });

    it("explains a permission refusal", async () => {
        api.post.mockRejectedValue({ response: { status: 403 } });
        await prepare();
        expect(screen.getByRole("alert").textContent).toContain("don't have permission");
        expect(enabledRows()).toEqual([]);
    });

    it.each([
        ["an empty body", {}],
        ["a non-list", { results: "OPTED_IN" }],
        ["a web page", "<html></html>"],
        ["null entries", { results: [null] }],
        ["an unknown status", { results: [{ phone: "+919800000001", status: "ALLOWED" }] }],
        ["a different number", { results: [{ phone: "+919999999999", status: "OPTED_IN" }] }],
        ["a number without +", { results: [{ phone: "919800000001", status: "OPTED_IN" }] }],
    ])("fails closed on %s", async (name, data) => {
        api.post.mockResolvedValue({ data });
        await prepare();
        expect(enabledRows()).toEqual([]);
        expect(screen.getByRole("alert")).toBeTruthy();
    });

    // Each of these starts from a complete answer in which everyone is opted in.
    it.each([
        ["one number missing", (results) => results.slice(1)],
        ["an extra number", (results) => [...results, { phone: "+919999999999", status: "OPTED_IN" }]],
        ["a number answered twice", (results) => [...results, results[0]]],
        ["a number answered twice instead of another", (results) => [results[0], ...results.slice(0, -1)]],
        ["one unknown status", (results) => [{ ...results[0], status: "ALLOWED" }, ...results.slice(1)]],
    ])("blocks every row when the answer has %s", async (name, spoil) => {
        api.post.mockImplementation((url, { phones }) => Promise.resolve(
            { data: { results: spoil(phones.map((phone) => ({ phone, status: "OPTED_IN" }))) } }));
        await prepare();
        expect(enabledRows()).toEqual([]);
        expect(screen.queryByText("Opted in")).toBeNull();
        expect(screen.getByRole("alert").textContent).toContain("incomplete answer");
    });

    it("drops an earlier approval when a re-check fails", async () => {
        await prepare();
        expect(enabledRows()).toEqual([2, 4, 6, 7]);

        api.post.mockRejectedValue(new Error("Network Error"));
        fireEvent.click(screen.getByRole("button", { name: "Re-check opt-outs" }));
        expect(enabledRows()).toEqual([]);
        await checked();

        expect(enabledRows()).toEqual([]);
        expect(screen.queryByText("Opted in")).toBeNull();
        expect(screen.queryByTestId("next-row")).toBeNull();
    });

    it("blocks 'Open again' once an opened number has opted out", async () => {
        await prepare();
        fireEvent.click(openButton(2));
        expect(openButton(2).textContent).toContain("Open again");

        api.post.mockImplementation((url, { phones }) =>
            Promise.resolve(reply(phones, { ...ANSWERS, "+919800000001": "OPTED_OUT" })));
        fireEvent.click(screen.getByRole("button", { name: "Re-check opt-outs" }));
        await checked();

        expect(openButton(2).disabled).toBe(true);
        expect(open).toHaveBeenCalledTimes(1);
    });

    it("cannot be got round by editing, changing the message type or the country code", async () => {
        await prepare();
        fireEvent.click(screen.getByRole("button", { name: "View or edit message for row 3" }));
        fireEvent.change(screen.getByLabelText("Message for this row"), { target: { value: "Hello" } });
        fireEvent.click(screen.getByRole("button", { name: "Save message" }));
        expect(openButton(3).disabled).toBe(true);

        messageType("registered");
        expect(openButton(3).disabled).toBe(true);
        messageType("custom");
        expect(openButton(3).disabled).toBe(true);
        expect(openButton(2).disabled).toBe(false);

        fireEvent.click(screen.getByRole("button", { name: "Change columns" }));
        confirm();
        await checked();
        expect(openButton(3).disabled).toBe(true);

        fireEvent.change(screen.getByLabelText("Default country code"), { target: { value: "" } });
        fireEvent.change(screen.getByLabelText("Default country code"), { target: { value: "91" } });
        await checked();
        expect(openButton(3).disabled).toBe(true);
        expect(open).not.toHaveBeenCalled();
    });

    it("does not re-ask when only the message changes", async () => {
        await prepare();
        messageType("amc");
        messageType("custom");
        fireEvent.change(screen.getByLabelText("Template"), { target: { value: "Hi {{name}}" } });
        expect(enabledRows()).toEqual([2, 4, 6, 7]);
        await new Promise((r) => setTimeout(r, 450));
        expect(api.post).toHaveBeenCalledTimes(1);
    });
});

describe("the Opened marker", () => {

    const opened = () => screen.getByTestId("count-Opened in WhatsApp").textContent;

    it("goes when the message text changes", async () => {
        await prepare();
        fireEvent.click(openButton(2));
        expect(opened()).toContain("1");

        fireEvent.change(screen.getByLabelText("Template"), { target: { value: "Different text" } });
        expect(opened()).toContain("0");
        expect(openButton(2).textContent).not.toContain("Open again");
        expect(screen.queryByText(/Row 2: Opened in WhatsApp/)).toBeNull();
    });

    it("goes when the country code changes the number", async () => {
        api.post.mockImplementation(allOptedIn);
        await prepare("Mobile\n501234567");
        fireEvent.change(screen.getByLabelText("Template"), { target: { value: "Hi" } });
        fireEvent.change(screen.getByLabelText("Default country code"), { target: { value: "971" } });
        await checked();
        fireEvent.click(openButton(2));
        expect(opened()).toContain("1");

        fireEvent.change(screen.getByLabelText("Default country code"), { target: { value: "972" } });
        await checked();
        expect(opened()).toContain("0");
        expect(openButton(2).textContent).not.toContain("Open again");
    });
});

describe("stale consent results", () => {

    it("re-checks when the country code changes the numbers", async () => {
        api.post.mockImplementation(allOptedIn);
        await prepare("Mobile\n501234567\n+919800000001");
        fireEvent.change(screen.getByLabelText("Template"), { target: { value: "Hi" } });
        expect(enabledRows()).toEqual([3]);

        api.post.mockImplementation((url, { phones }) =>
            Promise.resolve(reply(phones, { "+919800000001": "OPTED_IN", "+971501234567": "UNSUPPORTED" })));
        fireEvent.change(screen.getByLabelText("Default country code"), { target: { value: "971" } });
        // the old answer stops counting at once
        expect(enabledRows()).toEqual([]);
        await checked();
        expect(sent(api.post.mock.calls.length - 1)).toEqual(["+919800000001", "+971501234567"]);
        expect(enabledRows()).toEqual([3]);
        expect(openButton(2).disabled).toBe(true);
    });

    it("re-checks after the phone column is remapped", async () => {
        await prepare();
        fireEvent.click(screen.getByRole("button", { name: "Change columns" }));
        fireEvent.change(screen.getByLabelText("Column for Mobile number"), { target: { value: "2" } });
        confirm();
        expect(enabledRows()).toEqual([]);
        await checked();
        expect(sent(1)).toContain("+919800000011");
        expect(sent(1)).not.toContain("+919800000001");
        expect(enabledRows()).toEqual([]);
    });

    it("ignores a late answer for an earlier file", async () => {
        const pending = [];
        api.post.mockImplementation((url, body) => new Promise((resolve) => pending.push({ body, resolve })));
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);

        await upload("Contact Person,Mobile\nOld,9800000001", "old.csv");
        confirm();
        await waitFor(() => expect(pending).toHaveLength(1));

        // the same number again, in a new file: it must be asked about afresh
        await upload("Contact Person,Mobile\nNew,9800000001", "new.csv");
        confirm();
        await waitFor(() => expect(pending).toHaveLength(2));

        const answer = (status) => ({ data: { results: [{ phone: "+919800000001", status }] } });
        await act(async () => pending[1].resolve(answer("OPTED_OUT")));
        await act(async () => pending[0].resolve(answer("OPTED_IN")));

        expect(within(tableRow(2)).getByText("Opted out - blocked")).toBeTruthy();
        expect(openButton(2).disabled).toBe(true);
    });

    it("re-checks instead of opening when the answer is over 5 minutes old", async () => {
        await prepare();
        const later = Date.now() + 6 * 60 * 1000;
        vi.spyOn(Date, "now").mockReturnValue(later);
        // the number has opted out since the first check
        api.post.mockImplementation((url, { phones }) =>
            Promise.resolve(reply(phones, { ...ANSWERS, "+919800000001": "OPTED_OUT" })));

        fireEvent.click(openButton(2));
        expect(open).not.toHaveBeenCalled();
        expect(screen.getByText(/more than 5 minutes ago/)).toBeTruthy();
        await checked();
        expect(openButton(2).disabled).toBe(true);
    });

    it("re-checks from the Next card too when the answer is old", async () => {
        await prepare();
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6 * 60 * 1000);
        api.post.mockRejectedValue(new Error("Network Error"));

        fireEvent.click(screen.getByRole("button", { name: /Open next chat/ }));
        await checked();

        expect(open).not.toHaveBeenCalled();
        expect(api.post).toHaveBeenCalledTimes(2);
        expect(enabledRows()).toEqual([]);
    });

    it("treats a clock set backwards as expired", async () => {
        await prepare();
        vi.spyOn(Date, "now").mockReturnValue(Date.now() - 60 * 60 * 1000);
        fireEvent.click(openButton(2));
        expect(open).not.toHaveBeenCalled();
    });

    it("asks again after Change columns, even for the same numbers", async () => {
        await prepare();
        fireEvent.click(screen.getByRole("button", { name: "Change columns" }));
        confirm();
        expect(enabledRows()).toEqual([]);
        await checked();
        expect(api.post).toHaveBeenCalledTimes(2);
        expect(sent(1)).toEqual(sent(0));
    });

    it("drops the rows on screen as soon as another file is chosen", async () => {
        await prepare();
        fireEvent.change(screen.getByLabelText("Spreadsheet file"),
            { target: { files: [new File(["x"], "notes.txt")] } });
        expect(screen.queryAllByRole("button", { name: /^Open WhatsApp for row/ })).toEqual([]);
    });

    it("keeps track of opened rows when another file is refused", async () => {
        await prepare();
        fireEvent.click(openButton(2));

        fireEvent.change(screen.getByLabelText("Spreadsheet file"),
            { target: { files: [new File(["x"], "notes.txt")] } });
        expect(await screen.findByText(/Unsupported file type/)).toBeTruthy();
        confirm();
        await checked();

        expect(openButton(2).textContent).toContain("Open again");
        expect(screen.getByTestId("count-Opened in WhatsApp").textContent).toContain("1");
        expect(api.post).toHaveBeenCalledTimes(2);
    });

    it("Clear / Reset drops the rows and their consent results", async () => {
        await prepare();
        fireEvent.click(screen.getByRole("button", { name: "Clear / Reset" }));
        expect(screen.queryByTestId("consent-summary")).toBeNull();
        expect(document.body.textContent).not.toMatch(/Ina|Opted out|9800000/);
        expect(api.post).toHaveBeenCalledTimes(1);
    });
});
