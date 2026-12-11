// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import {
    MAX_FILE_BYTES, MAX_ROWS, MAX_SCANNED_ROWS, MAX_UNZIPPED_BYTES, readSpreadsheet,
} from "../spreadsheetReader";
import { fieldValue } from "../../utils/clickToChat/rows";

function workbookFile(sheets, { bookType = "xlsx", date1904 = false } = {}) {
    const book = XLSX.utils.book_new();
    for (const [name, sheet] of Object.entries(sheets)) {
        XLSX.utils.book_append_sheet(book, Array.isArray(sheet) ? XLSX.utils.aoa_to_sheet(sheet) : sheet, name);
    }
    if (date1904) book.Workbook = { WBProps: { date1904: true } };
    return new File([XLSX.write(book, { type: "array", bookType })], `export.${bookType}`);
}

const num = (v, z) => ({ t: "n", v, z });

describe("reading spreadsheets", () => {

    it.each(["xlsx", "xls"])("reads every worksheet of an .%s file", async (bookType) => {
        const { sheets } = await readSpreadsheet(workbookFile({
            Complaints: [["Name", "Mobile"], ["Asha", 9876543210]],
            AMC: [["Name"], ["Ravi"]],
        }, { bookType }));
        expect(sheets.map((s) => s.name)).toEqual(["Complaints", "AMC"]);
        expect(sheets[0].rows[1].cells[0].text).toBe("Asha");
        expect(sheets[0].rows[1].cells[1]).toMatchObject({ text: "9876543210", number: 9876543210 });
    });

    it("converts Excel date and time serials to dd/MM/yyyy and 24-hour time", async () => {
        // 46146 = 4 May 2026
        const sheet = XLSX.utils.aoa_to_sheet([["Date", "Time", "Both"]]);
        sheet.A2 = num(46146, "m/d/yy");
        sheet.B2 = num(14.5 / 24, "h:mm AM/PM");
        sheet.C2 = num(46146 + (23 * 60 + 59) / 1440, "m/d/yy h:mm");
        sheet["!ref"] = "A1:C2";
        const { sheets } = await readSpreadsheet(workbookFile({ S: sheet }));
        const [date, time, both] = sheets[0].rows[1].cells;

        expect(fieldValue(date, "date").value).toBe("04/05/2026");
        expect(date.text).toBe("04/05/2026");
        expect(fieldValue(time, "time").value).toBe("14:30");
        expect(fieldValue(both, "date").value).toBe("04/05/2026");
        expect(fieldValue(both, "time").value).toBe("23:59");
        expect(both.text).toBe("04/05/2026 23:59");
        // a date with no time of day is not turned into midnight
        expect(fieldValue(date, "time")).toEqual({ value: "", invalid: true });
        // and a bare time is not a date
        expect(fieldValue(time, "date")).toEqual({ value: "", invalid: true });
    });

    it("honours the 1904 date system", async () => {
        const sheet = XLSX.utils.aoa_to_sheet([["Date"]]);
        sheet.A2 = num(46146 - 1462, "dd/mm/yyyy");
        sheet["!ref"] = "A1:A2";
        const { sheets } = await readSpreadsheet(workbookFile({ S: sheet }, { date1904: true }));
        expect(sheets[0].rows[1].cells[0].date).toBe("04/05/2026");
    });

    it("keeps CSV values exactly as typed", async () => {
        const csv = '﻿Name,Mobile,Date,Note\n"Rao, Asha",09876543210,03/04/2026,"line one\nline two"\n';
        const { sheets, isCsv } = await readSpreadsheet(new File([csv], "export.csv"));
        expect(isCsv).toBe(true);
        expect(sheets[0].rows[0].cells[0].text).toBe("Name");
        expect(sheets[0].rows[1].cells.map((c) => c.text))
            .toEqual(["Rao, Asha", "09876543210", "03/04/2026", "line one\nline two"]);
        expect(sheets[0].rows[1].cells[1].number).toBeUndefined();
    });

    it("reads a Windows-1252 CSV", async () => {
        const bytes = new Uint8Array([...new TextEncoder().encode("Name\nJos"), 0xe9, 0x0a]);
        const { sheets } = await readSpreadsheet(new File([bytes], "export.csv"));
        expect(sheets[0].rows[1].cells[0].text).toBe("José");
    });

    it("keeps real Excel row numbers when there are blank rows", async () => {
        const { sheets } = await readSpreadsheet(workbookFile({
            S: [[], ["Report"], [], ["Name"], ["Asha"], [], ["Ravi"]],
        }));
        expect(sheets[0].rows.map((r) => r.rowNumber)).toEqual([2, 4, 5, 7]);
    });

    it.each([
        ["notes.txt", "hello", /Unsupported file type/],
        ["empty.xlsx", "", /empty/],
        ["garbage.xlsx", "this is not a workbook", /not a real \.xlsx/],
        ["page.xls", "<html><table></table></html>", /not a real \.xls/],
        ["broken.xlsx", "PK\u0003\u0004 broken zip", /could not be read/],
        ["binary.csv", "a\0b", /not a CSV/],
        ["blank.csv", "\n\n", /no data/],
    ])("rejects %s with a clear error", async (name, content, message) => {
        await expect(readSpreadsheet(new File([content], name))).rejects.toThrow(message);
    });

    it("leaves out an oversized worksheet but loads the others", async () => {
        const huge = [["Code"], ...Array.from({ length: MAX_ROWS + 1 }, () => ["x"])];
        const result = await readSpreadsheet(workbookFile({ Complaints: [["Name"], ["Asha"]], Lookup: huge }));
        expect(result.sheets.map((s) => s.name)).toEqual(["Complaints"]);
        expect(result.skippedSheets[0]).toMatch(/^Lookup: .*more than 5000 rows/);
    });

    // Parsing stops at the scan limit, so nothing beyond it may be dropped quietly.
    it("refuses a CSV with data past the scan limit instead of cutting it off", async () => {
        const csv = "Name\nAsha\n" + "\n".repeat(MAX_SCANNED_ROWS) + "Ravi\n";
        await expect(readSpreadsheet(new File([csv], "gap.csv"))).rejects.toThrow(/extends past row 50000/);
    });

    it.each(["xlsx", "xls"])("does the same for an .%s sheet", async (bookType) => {
        const sheet = XLSX.utils.aoa_to_sheet([["Name"], ["Asha"]]);
        sheet[`A${MAX_SCANNED_ROWS + 10}`] = { t: "s", v: "Ravi" };
        sheet["!ref"] = `A1:A${MAX_SCANNED_ROWS + 10}`;
        await expect(readSpreadsheet(workbookFile({ S: sheet }, { bookType })))
            .rejects.toThrow(/extends past row 50000/);
    });

    it("refuses an .xlsx that would expand too far, without unzipping it", async () => {
        const bytes = new Uint8Array(await workbookFile({ S: [["Name"], ["Asha"]] }).arrayBuffer());
        // rewrite the size the zip directory declares for its first entry
        const view = new DataView(bytes.buffer);
        let at = 0;
        while (view.getUint32(at, true) !== 0x02014b50) at++;
        view.setUint32(at + 24, MAX_UNZIPPED_BYTES + 1, true);
        await expect(readSpreadsheet(new File([bytes], "bomb.xlsx"))).rejects.toThrow(/too large once unpacked/);
    });

    it("enforces the size and row limits", async () => {
        await expect(readSpreadsheet(new File([new Uint8Array(MAX_FILE_BYTES + 1)], "big.csv")))
            .rejects.toThrow(/5 MB/);
        const tooMany = "Name\n" + "x\n".repeat(MAX_ROWS + 1);
        await expect(readSpreadsheet(new File([tooMany], "long.csv"))).rejects.toThrow(/more than 5000 rows/);
    });
});
