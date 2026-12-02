// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const dashboardService = vi.hoisted(() => ({ getDashboardStats: vi.fn() }));
vi.mock("../../services/dashboardService", () => dashboardService);
const prospects = vi.hoisted(() => ({ getProspectSummary: vi.fn() }));
vi.mock("../../services/prospectService", () => prospects);
vi.mock("../../components/OpportunityAlerts", () => ({ default: () => null }));

import Dashboard from "../Dashboard";

beforeEach(() => {
    dashboardService.getDashboardStats.mockResolvedValue({
        leads: 0, customers: 0, opportunities: 0, followUps: 0, pipeline: {}, otherStages: {},
        inProgressBreakdown: {}, recentLeads: [], upcomingFollowUps: [],
    });
    prospects.getProspectSummary.mockReset();
    prospects.getProspectSummary.mockResolvedValue({
        total: 12, uncontacted: 6, contacted: 3, interested: 1, notInterested: 0, unresponsive: 0,
        converted: 2, conversionRate: 16.7,
    });
});

afterEach(() => {
    cleanup();
    localStorage.clear();
});

describe("Dashboard prospect summary", () => {

    it("is shown to an administrator", async () => {
        localStorage.setItem("role", "ADMIN");
        render(<MemoryRouter><Dashboard /></MemoryRouter>);
        expect(await screen.findByText("16.7%")).toBeTruthy();
    });

    it("is shown to an employee", async () => {
        localStorage.setItem("role", "EMPLOYEE");
        render(<MemoryRouter><Dashboard /></MemoryRouter>);
        expect(await screen.findByText("16.7%")).toBeTruthy();
    });

    it.each(["MANAGER"])("is neither shown to nor requested for %s", async (role) => {
        localStorage.setItem("role", role);
        render(<MemoryRouter><Dashboard /></MemoryRouter>);
        await screen.findByText("Quick Actions");
        expect(screen.queryByTestId("prospect-summary")).toBeNull();
        expect(prospects.getProspectSummary).not.toHaveBeenCalled();
    });
});
