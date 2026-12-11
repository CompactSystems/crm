// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cwd } from "node:process";

import WhatsAppMessages from "../WhatsAppMessages";
import Sidebar from "../../components/Sidebar";
import { lookupWhatsAppConsent } from "../../services/whatsappConsentService";

// These tests are about everything except consent, so every number is opted in.
// Consent behaviour is in WhatsAppMessagesConsent.test.jsx.
vi.mock("../../services/whatsappConsentService", () => ({ lookupWhatsAppConsent: vi.fn() }));

const CSV = [
    "Contact Person,Mobile,Complaint No,Complaint Date,Complaint Time",
    "Asha,9876543210,C-1,04/05/2026,14:30",
    "Ravi,12345,C-2,04/05/2026,15:00",
    "Meena,+91 91234 56789,C-3,05/05/2026,09:00",
].join("\n");

let open;

beforeEach(() => {
    open = vi.spyOn(window, "open").mockImplementation(() => ({ opener: window }));
    lookupWhatsAppConsent.mockImplementation(async (phones) => ({
        results: phones.map((phone) => ({ phone, status: "OPTED_IN" })),
    }));
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

async function upload(content = CSV, name = "complaints.csv") {
    render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Spreadsheet file"), { target: { files: [new File([content], name)] } });
    await screen.findByText(name);
}

async function confirmColumns() {
    fireEvent.click(screen.getByRole("button", { name: "Confirm columns and prepare messages" }));
    await waitFor(() => expect(screen.queryByText("Checking for opt-outs...")).toBeNull());
}

async function prepare() {
    await upload();
    await confirmColumns();
}

const count = (title) => within(screen.getByTestId(`count-${title}`)).getByRole("heading").textContent;
const openButton = (row) => screen.getByRole("button", { name: `Open WhatsApp for row ${row}` });

describe("WhatsApp Messages page", () => {

    it("suggests columns and waits for confirmation before preparing anything", async () => {
        await upload();
        expect(screen.getByLabelText("Column for Mobile number").value).toBe("1");
        expect(screen.getByRole("table", { name: "Data preview" }).textContent).toContain("Asha");
        expect(screen.queryByRole("table", { name: "Messages" })).toBeNull();
    });

    it("counts valid and invalid rows and shows why a row is invalid", async () => {
        await prepare();
        expect(count("Total rows")).toBe("3");
        expect(count("Valid rows")).toBe("2");
        expect(count("Invalid rows")).toBe("1");
        expect(screen.getByText(/Not a 10-digit Indian mobile/)).toBeTruthy();
        expect(openButton(3).disabled).toBe(true);
    });

    it("opens one chat per click and records only that it was opened", async () => {
        await prepare();
        fireEvent.click(screen.getByRole("button", { name: /Open next chat/ }));

        expect(open).toHaveBeenCalledTimes(1);
        const url = new URL(open.mock.calls[0][0]);
        expect(url.origin + url.pathname).toBe("https://wa.me/919876543210");
        expect(url.searchParams.get("text")).toBe(
            "Dear Asha, your service complaint C-1 was registered on 04/05/2026 at 14:30. Regards, Compact Systems.");
        expect(open.mock.results[0].value.opener).toBeNull();
        expect(count("Opened in WhatsApp")).toBe("1");
        expect(screen.getByRole("status").textContent).toContain("Opened in WhatsApp — send manually");
        // moves on to the next VALID row, skipping the invalid one
        expect(screen.getByTestId("next-row").textContent).toContain("row 4");
        expect(document.body.textContent).not.toMatch(/\b(sent successfully|delivered)\b/i);
    });

    it("explains a blocked pop-up and does not mark the row opened", async () => {
        open.mockImplementation(() => null);
        await prepare();
        fireEvent.click(openButton(2));
        expect(screen.getByText(/blocked the WhatsApp window/)).toBeTruthy();
        expect(count("Opened in WhatsApp")).toBe("0");
    });

    it("lets the employee edit one message before opening it", async () => {
        await prepare();
        fireEvent.click(screen.getByRole("button", { name: "View or edit message for row 2" }));
        fireEvent.change(screen.getByLabelText("Message for this row"), { target: { value: "Custom text\nfor Asha" } });
        fireEvent.click(screen.getByRole("button", { name: "Save message" }));
        fireEvent.click(openButton(2));
        expect(new URL(open.mock.calls[0][0]).searchParams.get("text")).toBe("Custom text\nfor Asha");

        fireEvent.click(openButton(4));
        expect(new URL(open.mock.calls[1][0]).searchParams.get("text")).toContain("Dear Meena");
    });

    it("gives each row its own recipient and text, and an edit changes only that row", async () => {
        await upload([
            "Contact Person,Mobile",
            "Asha & Co,9800000001",
            "Ravi #2 100%,9800000002",
            "Meena ?x=1+2,9800000003",
        ].join("\n"));
        fireEvent.change(screen.getByLabelText("Message type"), { target: { value: "custom" } });
        fireEvent.change(screen.getByLabelText("Template"), { target: { value: "Hello {{name}},\nthank you 🙏" } });
        await confirmColumns();
        // preparing the messages opens nothing by itself
        expect(open).not.toHaveBeenCalled();

        const chats = () => open.mock.calls.map(([link]) => {
            const url = new URL(link);
            expect([...url.searchParams.keys()]).toEqual(["text"]);
            return [url.pathname.slice(1), url.searchParams.get("text")];
        });

        for (const row of [2, 3, 4]) fireEvent.click(openButton(row));
        expect(chats()).toEqual([
            ["919800000001", "Hello Asha & Co,\nthank you 🙏"],
            ["919800000002", "Hello Ravi #2 100%,\nthank you 🙏"],
            ["919800000003", "Hello Meena ?x=1+2,\nthank you 🙏"],
        ]);
        expect(count("Opened in WhatsApp")).toBe("3");

        fireEvent.click(screen.getByRole("button", { name: "View or edit message for row 3" }));
        fireEvent.change(screen.getByLabelText("Message for this row"), { target: { value: "Only for Ravi" } });
        fireEvent.click(screen.getByRole("button", { name: "Save message" }));
        // the edited row no longer counts as opened; the others still do
        expect(count("Opened in WhatsApp")).toBe("2");

        open.mockClear();
        for (const row of [2, 3, 4]) fireEvent.click(openButton(row));
        expect(chats()).toEqual([
            ["919800000001", "Hello Asha & Co,\nthank you 🙏"],
            ["919800000002", "Only for Ravi"],
            ["919800000003", "Hello Meena ?x=1+2,\nthank you 🙏"],
        ]);
    });

    it("changing the template updates other rows and leaves an edited row alone", async () => {
        await prepare();
        fireEvent.click(screen.getByRole("button", { name: "View or edit message for row 2" }));
        expect(screen.getByRole("dialog").textContent).toContain("finished message for this customer");
        fireEvent.change(screen.getByLabelText("Message for this row"), { target: { value: "Just for Asha" } });
        fireEvent.click(screen.getByRole("button", { name: "Save message" }));

        fireEvent.change(screen.getByLabelText("Template"), { target: { value: "New wording for {{name}}" } });
        fireEvent.click(openButton(2));
        fireEvent.click(openButton(4));
        expect(open.mock.calls.map(([url]) => new URL(url).searchParams.get("text")))
            .toEqual(["Just for Asha", "New wording for Meena"]);

        fireEvent.click(screen.getByRole("button", { name: "View or edit message for row 2" }));
        fireEvent.click(screen.getByRole("button", { name: "Revert to template" }));
        fireEvent.click(openButton(2));
        expect(new URL(open.mock.calls[2][0]).searchParams.get("text")).toBe("New wording for Asha");
    });

    it("switching message type keeps opened status and edits with their own type", async () => {
        await prepare();
        fireEvent.click(openButton(2));
        fireEvent.change(screen.getByLabelText("Message type"), { target: { value: "closed" } });
        // no closure columns in this file: nothing may be opened
        expect(count("Valid rows")).toBe("0");
        expect(count("Opened in WhatsApp")).toBe("0");
        expect(screen.getByText(/No column is mapped for/)).toBeTruthy();
        fireEvent.change(screen.getByLabelText("Message type"), { target: { value: "registered" } });
        expect(count("Opened in WhatsApp")).toBe("1");
    });

    it("searches, filters and skips rows", async () => {
        await prepare();
        const body = () => screen.getByRole("table", { name: "Messages" }).querySelector("tbody");

        fireEvent.change(screen.getByLabelText("Search rows"), { target: { value: "91234 56789" } });
        expect(body().rows).toHaveLength(1);
        fireEvent.change(screen.getByLabelText("Search rows"), { target: { value: "c-2" } });
        expect(body().textContent).toContain("Ravi");
        fireEvent.change(screen.getByLabelText("Search rows"), { target: { value: "" } });

        fireEvent.change(screen.getByLabelText("Filter rows"), { target: { value: "invalid" } });
        expect(body().rows).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: "Skip row 3" }));
        expect(body().textContent).toContain("No rows match");

        fireEvent.change(screen.getByLabelText("Filter rows"), { target: { value: "all" } });
        fireEvent.click(screen.getByRole("button", { name: "Skip row 2" }));
        expect(screen.getByTestId("next-row").textContent).toContain("row 4");
    });

    it("shows spreadsheet text as text, never as HTML", async () => {
        await upload('Contact Person,Mobile\n"<img src=x onerror=alert(1)>",9876543210');
        await confirmColumns();
        expect(document.querySelector("img")).toBeNull();
        expect(screen.getByRole("table", { name: "Messages" }).textContent).toContain("<img src=x");
    });

    it("stores and logs nothing", async () => {
        const setItem = vi.spyOn(Storage.prototype, "setItem");
        const logs = ["log", "info", "warn", "error", "debug"].map((m) => vi.spyOn(console, m));
        await prepare();
        fireEvent.click(openButton(2));
        expect(setItem).not.toHaveBeenCalled();
        logs.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    });

    it("Clear / Reset removes the file, rows and settings", async () => {
        await prepare();
        fireEvent.change(screen.getByLabelText("Default country code"), { target: { value: "971" } });
        fireEvent.click(screen.getByRole("button", { name: "Clear / Reset" }));
        expect(screen.getByText("No file loaded")).toBeTruthy();
        expect(document.body.textContent).not.toContain("Asha");
        fireEvent.change(screen.getByLabelText("Spreadsheet file"), {
            target: { files: [new File([CSV], "again.csv")] },
        });
        await screen.findByText("again.csv");
        expect(screen.getByLabelText("Default country code").value).toBe("91");
        expect(screen.queryByRole("table", { name: "Messages" })).toBeNull();
    });

    it("shows a clear error for a bad file and recovers", async () => {
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
        const input = screen.getByLabelText("Spreadsheet file");
        fireEvent.change(input, { target: { files: [new File(["nope"], "bad.xlsx")] } });
        await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("not a real .xlsx"));
        fireEvent.change(input, { target: { files: [new File([CSV], "ok.csv")] } });
        await screen.findByText("ok.csv");
        expect(screen.queryByRole("alert")?.textContent ?? "").not.toContain("not a real");
    });
});

describe("Excel/CSV format guide", () => {

    const guide = () => screen.getByRole("table", { name: "Format guide", hidden: true });

    it("is there before any file is chosen, with all five message types", () => {
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
        expect(screen.getByText(/Excel\/CSV Format Guide/)).toBeTruthy();
        for (const type of ["Complaint Registered", "Complaint Closed", "AMC Reminder",
            "Customer Feedback Survey", "Custom Message"]) {
            expect(within(guide()).getByText(type)).toBeTruthy();
        }
    });

    it("says who the page may be used for", () => {
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
        expect(screen.getByText(/only for existing service customers/)).toBeTruthy();
    });

    it("lists each message's columns", () => {
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
        const headers = (type) => screen.getByTestId(`example-${type}`).textContent;
        expect(headers("registered")).toBe("Mobile,Contact Person,Complaint No,Complaint Date,Complaint Time");
        expect(headers("closed")).toBe("Mobile,Contact Person,Complaint No,Closed Date,Closed Time");
        expect(headers("amc")).toBe("Mobile,Contact Person,AMC Expiry");
        expect(headers("survey")).toBe("Mobile,Contact Person,Survey URL");
        expect(headers("custom")).toBe("Mobile,Contact Person");
    });

    // The guide's promise: a file with exactly these headers works as it is.
    it.each([
        ["registered", ["9800000001", "Asha", "C-1", "04/05/2026", "14:30"]],
        ["closed", ["9800000001", "Asha", "C-1", "06/05/2026", "10:00"]],
        ["amc", ["9800000001", "Asha", "31/12/2026"]],
        ["survey", ["9800000001", "Asha", "https://example.com/s"]],
        ["custom", ["9800000001", "Asha"]],
    ])("its example headers for %s are mapped automatically and give a valid row", async (type, values) => {
        render(<MemoryRouter><WhatsAppMessages /></MemoryRouter>);
        const header = screen.getByTestId(`example-${type}`).textContent;
        fireEvent.change(screen.getByLabelText("Spreadsheet file"),
            { target: { files: [new File([`${header}\n${values.join(",")}`], "x.csv")] } });
        await screen.findByText("x.csv");
        fireEvent.change(screen.getByLabelText("Message type"), { target: { value: type } });
        await confirmColumns();

        expect(count("Valid rows")).toBe("1");
        fireEvent.click(openButton(2));
        expect(new URL(open.mock.calls[0][0]).searchParams.get("text")).not.toContain("{{");
    });
});

describe("WhatsApp Messages navigation", () => {

    it.each(["ADMIN", "MANAGER", "EMPLOYEE"])("is in the sidebar for %s", (role) => {
        localStorage.setItem("role", role);
        render(<MemoryRouter><Sidebar /></MemoryRouter>);
        expect(screen.getByRole("link", { name: /WhatsApp Messages/ }).getAttribute("href")).toBe("/whatsapp-messages");
    });

    it("is routed inside the login-protected layout", () => {
        const app = readFileSync(resolve(cwd(), "src/App.jsx"), "utf8");
        const layout = app.indexOf("<ProtectedRoute>");
        const route = app.indexOf('path="/whatsapp-messages"');
        expect(layout).toBeGreaterThan(-1);
        expect(route).toBeGreaterThan(layout);
        expect(app).toMatch(/path="\/whatsapp-messages"\s*element=\{<WhatsAppMessages \/>\}/);
    });
});
