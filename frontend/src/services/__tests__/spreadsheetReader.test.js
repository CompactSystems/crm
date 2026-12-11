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

    // A compressed workbook whose sheet is padded out to the given size.
    function paddedXlsx(padding) {
        const plain = XLSX.write({ SheetNames: ["S"], Sheets: { S: XLSX.utils.aoa_to_sheet([["Name"], ["Asha"]]) } },
            { type: "buffer", bookType: "xlsx" });
        const zip = XLSX.CFB.read(plain, { type: "buffer" });
        const entry = zip.FileIndex[zip.FullPaths.findIndex((p) => p.endsWith("sheet1.xml"))];
        const xml = new TextDecoder().decode(new Uint8Array(entry.content));
        entry.content = new TextEncoder().encode(xml.replace("<sheetData>", "<sheetData>" + " ".repeat(padding)));
        entry.size = entry.content.length;
        return new Uint8Array(XLSX.CFB.write(zip, { fileType: "zip", type: "array", compression: true }));
    }

    it("reads a normal compressed .xlsx", async () => {
        const { sheets } = await readSpreadsheet(new File([paddedXlsx(1000)], "ok.xlsx"));
        expect(sheets[0].rows[1].cells[0].text).toBe("Asha");
    });

    // Rewrites a zip the way some export tools do: each entry's header says
    // 0xffffffff and gives the real sizes in a ZIP64 extra field.
    function asZip64(zip) {
        const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
        let end = zip.length - 22;
        while (view.getUint32(end, true) !== 0x06054b50) end--;

        const locals = [];
        const directory = [];
        let at = view.getUint32(end + 16, true);
        let offset = 0;

        for (let i = view.getUint16(end + 8, true); i > 0; i--) {
            const compressed = view.getUint32(at + 20, true);
            const size = view.getUint32(at + 24, true);
            const entryLength = 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true)
                + view.getUint16(at + 32, true);
            const old = view.getUint32(at + 42, true);
            const nameLength = view.getUint16(old + 26, true);
            const start = old + 30 + nameLength + view.getUint16(old + 28, true);

            const local = new Uint8Array(30 + nameLength + 20 + compressed);
            local.set(zip.subarray(old, old + 30 + nameLength));
            local.set(zip.subarray(start, start + compressed), 30 + nameLength + 20);
            const header = new DataView(local.buffer);
            header.setUint16(6, 0, true); // no data descriptor
            header.setUint32(18, 0xffffffff, true);
            header.setUint32(22, 0xffffffff, true);
            header.setUint16(28, 20, true);
            header.setUint16(30 + nameLength, 1, true);
            header.setUint16(32 + nameLength, 16, true);
            header.setBigUint64(34 + nameLength, BigInt(size), true);
            header.setBigUint64(42 + nameLength, BigInt(compressed), true);

            const record = zip.slice(at, at + entryLength);
            new DataView(record.buffer).setUint16(8, 0, true);
            new DataView(record.buffer).setUint32(42, offset, true);

            locals.push(local);
            directory.push(record);
            offset += local.length;
            at += entryLength;
        }

        const tail = zip.slice(end);
        new DataView(tail.buffer).setUint32(16, offset, true);
        return new Blob([...locals, ...directory, tail]);
    }

    it("reads a workbook whose sizes are in ZIP64 fields", async () => {
        const blob = asZip64(paddedXlsx(1000));
        const bytes = await new Promise((done) => {
            const reader = new FileReader();
            reader.onload = () => done(reader.result);
            reader.readAsArrayBuffer(new File([blob], "z.xlsx"));
        });
        expect(new DataView(bytes).getUint32(22, true)).toBe(0xffffffff);

        const { sheets } = await readSpreadsheet(new File([bytes], "zip64.xlsx"));
        expect(sheets[0].rows[1].cells[0].text).toBe("Asha");
    });

    it("refuses an .xlsx that understates how far it expands", async () => {
        const bytes = paddedXlsx(MAX_UNZIPPED_BYTES + 1024);
        expect(bytes.length).toBeLessThan(MAX_FILE_BYTES);

        // claim 1,000 bytes in both places the size is written
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let patched = 0;
        for (let at = 0; at < bytes.length - 46; at++) {
            const signature = view.getUint32(at, true);
            const field = signature === 0x02014b50 ? 24 : signature === 0x04034b50 ? 22 : 0;
            if (field && view.getUint32(at + field, true) > MAX_UNZIPPED_BYTES) {
                view.setUint32(at + field, 1000, true);
                patched++;
            }
        }
        expect(patched).toBe(2);

        await expect(readSpreadsheet(new File([bytes], "liar.xlsx"))).rejects.toThrow(/too large once unpacked/);
    }, 30000);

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
