// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cwd } from "node:process";

vi.mock("../../services/employeeService", () => ({
    getAllEmployees: vi.fn(),
}));

import { getAllEmployees } from "../../services/employeeService";
import MyTeam from "../MyTeam";
import ManagerRoute from "../../routes/ManagerRoute";
import Sidebar from "../../components/Sidebar";

const TEAM = [
    { id: 2, name: "Manager M", email: "m@t.test", phone: "9330000002", role: "MANAGER", isActive: true },
    { id: 3, name: "Report A", email: "a@t.test", phone: "9330000003", role: "EMPLOYEE", isActive: true },
    { id: 5, name: "Report Gone", email: "g@t.test", phone: "9330000005", role: "EMPLOYEE", isActive: false },
];

beforeEach(() => {
    localStorage.setItem("role", "MANAGER");
    localStorage.setItem("employeeId", "2");
    getAllEmployees.mockResolvedValue(TEAM);
});

afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.clearAllMocks();
});

describe("My Team page", () => {

    it("lists the Manager's team read-only - no add, edit or delete controls", async () => {
        render(<MemoryRouter><MyTeam /></MemoryRouter>);

        expect(await screen.findByText("Report A")).toBeTruthy();
        expect(screen.getByText("Report Gone")).toBeTruthy();
        expect(screen.getByText("You")).toBeTruthy();
        expect(screen.getByText("Inactive")).toBeTruthy();

        expect(screen.queryByRole("button", { name: /add employee/i })).toBeNull();
        expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
        expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
    });

    it("explains an empty team (only the Manager themselves)", async () => {
        getAllEmployees.mockResolvedValue([TEAM[0]]);
        render(<MemoryRouter><MyTeam /></MemoryRouter>);

        expect(await screen.findByText(/No employees have been assigned to you yet/)).toBeTruthy();
    });
});

describe("Manager-only access", () => {

    function renderRoute(role) {
        localStorage.setItem("role", role);
        render(
            <MemoryRouter initialEntries={["/my-team"]}>
                <Routes>
                    <Route path="/my-team" element={<ManagerRoute><div>TEAM PAGE</div></ManagerRoute>} />
                    <Route path="/dashboard" element={<div>DASHBOARD</div>} />
                </Routes>
            </MemoryRouter>
        );
    }

    it("lets a Manager in", async () => {
        renderRoute("MANAGER");
        await waitFor(() => expect(screen.getByText("TEAM PAGE")).toBeTruthy());
    });

    for (const role of ["EMPLOYEE", "ADMIN"]) {
        it(`sends ${role} to the dashboard`, async () => {
            renderRoute(role);
            await waitFor(() => expect(screen.getByText("DASHBOARD")).toBeTruthy());
        });
    }

    it("shows the My Team link only to Managers and keeps /employees admin-only", () => {
        for (const [role, expected] of [["MANAGER", true], ["EMPLOYEE", false], ["ADMIN", false]]) {
            localStorage.setItem("role", role);
            const { unmount } = render(<MemoryRouter><Sidebar /></MemoryRouter>);
            expect(!!screen.queryByRole("link", { name: /My Team/ })).toBe(expected);
            expect(!!screen.queryByRole("link", { name: /^\s*Employees/ })).toBe(role === "ADMIN");
            unmount();
        }

        const app = readFileSync(resolve(cwd(), "src/App.jsx"), "utf8");
        expect(app).toMatch(/path="\/employees\/edit\/:id"\s*element=\{<AdminRoute>/);
        expect(app).toMatch(/path="\/employees\/add"\s*element=\{<AdminRoute>/);
    });
});
