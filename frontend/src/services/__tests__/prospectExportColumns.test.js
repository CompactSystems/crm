import { describe, it, expect, vi } from "vitest";

const api = vi.hoisted(() => ({ requestExport: vi.fn() }));
vi.mock("../api", () => ({
    default: {}, toListParams: vi.fn(), withRowCount: (r) => r.data, requestExport: api.requestExport,
}));

import { exportProspects } from "../prospectService";

describe("exportProspects", () => {
    it("sends the chosen columns as one comma-separated list, in order", async () => {
        api.requestExport.mockResolvedValue({ data: new Blob(["x"]), headers: {} });
        await exportProspects({ columns: ["email", "name"], filters: { search: "a" } });
        expect(api.requestExport.mock.calls[0][1]).toMatchObject({ columns: "email,name", search: "a" });
    });

    it("sends no columns parameter when none are given", async () => {
        api.requestExport.mockResolvedValue({ data: new Blob(["x"]), headers: {} });
        await exportProspects({});
        expect(api.requestExport.mock.calls.at(-1)[1].columns).toBeUndefined();
    });
});
