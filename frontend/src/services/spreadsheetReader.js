// Reads .xlsx / .xls / .csv entirely in the browser (SheetJS). Nothing here
// talks to the network. The library is loaded on first use so the rest of the
// CRM doesn't download it.

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5000;
export const MAX_COLUMNS = 200;
// Parsing stops here, so an oversized sheet costs little. Higher than MAX_ROWS
// because blank rows don't count towards that limit.
export const MAX_SCANNED_ROWS = 50000;
// An .xlsx is a zip: a small file can expand to something that freezes the tab.
// Checked against the size the zip declares, so it stops oversized workbooks but
// not a file deliberately built to understate it.
export const MAX_UNZIPPED_BYTES = 60 * 1024 * 1024;

export class SpreadsheetError extends Error {}

const pad = (n) => String(n).padStart(2, "0");

const UNREADABLE = "The file could not be read. It may be damaged or password-protected.";

function readBytes(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = () => reject(new SpreadsheetError(UNREADABLE));
        reader.readAsArrayBuffer(file);
    });
}

// UTF-8 or UTF-16, falling back to the Windows code page Excel uses for a
// plain "CSV" save.
function decodeCsv(bytes) {

    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        return new TextDecoder("utf-16le").decode(bytes);
    }

    let text;

    try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        text = new TextDecoder("windows-1252").decode(bytes);
    }

    if (text.includes("\0") || text.startsWith("PK")) {
        throw new SpreadsheetError("This is not a CSV text file.");
    }

    return text;
}

// SheetJS will happily "parse" almost any bytes as text, so check that an
// Excel file really is one.
function checkSignature(bytes, extension) {

    const signature = extension === "xlsx" ? [0x50, 0x4b, 0x03, 0x04] : [0xd0, 0xcf, 0x11, 0xe0];

    if (!signature.every((byte, i) => bytes[i] === byte)) {
        throw new SpreadsheetError(
            `This is not a real .${extension} file (it may be password-protected, or a web page saved with an Excel name). `
            + "Open it in Excel, use Save As > Excel Workbook (.xlsx), and upload that.");
    }
}

// The expanded size the zip's own directory declares, read without unzipping.
// null if there is no readable directory.
function unzippedSize(bytes) {

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;

    // the directory's end record is last, followed only by an optional comment
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) return null;

    const entries = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    let total = 0;

    for (let i = 0; i < entries; i++) {
        if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
        total += view.getUint32(at + 24, true);
        at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }

    return total;
}

function checkUnzippedSize(bytes) {

    const size = unzippedSize(bytes);

    if (size === null) throw new SpreadsheetError(UNREADABLE);

    if (size > MAX_UNZIPPED_BYTES) {
        throw new SpreadsheetError(
            "The file is too large once unpacked. Copy just the rows you need into a new workbook, or save it as CSV.");
    }
}

// Excel serial number -> calendar parts. Done with SheetJS's calendar
// arithmetic, never through a JavaScript Date, so no time zone can move it.
function serialParts(XLSX, value, date1904) {

    const parsed = value >= 0 ? XLSX.SSF.parse_date_code(value, { date1904 }) : null;

    if (!parsed) return { date: null, time: null };

    const date = value >= 1 && parsed.y >= 1950 && parsed.y <= 2100
        ? `${pad(parsed.d)}/${pad(parsed.m)}/${parsed.y}`
        : null;

    // A whole number of days (1 or more) carries no time of day.
    const time = value < 1 || value % 1 !== 0 ? `${pad(parsed.H)}:${pad(parsed.M)}` : null;

    return { date, time };
}

function toCell(XLSX, cell, date1904) {

    if (cell.t === "e" || cell.v === undefined || cell.v === null) return null;

    if (cell.t === "b") return { text: cell.v ? "TRUE" : "FALSE" };

    if (cell.t !== "n") {
        const text = String(cell.v).trim();
        return text ? { text } : null;
    }

    const parts = serialParts(XLSX, cell.v, date1904);
    let text;

    if (cell.z && XLSX.SSF.is_date(cell.z)) {
        // Excel's own display text is often US month-first; use dd/MM/yyyy.
        text = [parts.date, parts.time !== "00:00" || cell.v < 1 ? parts.time : null].filter(Boolean).join(" ");
    } else if (!cell.z || cell.z === "General") {
        text = String(cell.v);
    } else {
        text = String(cell.w ?? cell.v).trim();
    }

    return { text, number: cell.v, ...parts };
}

// -> [{ rowNumber (as shown in Excel), cells: [cell | undefined, ...] }]
// Blank rows are left out; the others keep their real row numbers.
function sheetRows(XLSX, sheet, date1904) {

    const rows = new Map();
    // "!fullref" (Excel files) is the size before parsing stopped; a CSV only has "!ref".
    const range = sheet["!fullref"] || sheet["!ref"];

    if (range && XLSX.utils.decode_range(range).e.r >= MAX_SCANNED_ROWS) {
        throw new SpreadsheetError(
            `A sheet extends past row ${MAX_SCANNED_ROWS}. Delete the rows below your data, or split the export.`);
    }

    for (const address of Object.keys(sheet)) {

        if (address.startsWith("!")) continue;

        const cell = toCell(XLSX, sheet[address], date1904);
        if (!cell) continue;

        const { r, c } = XLSX.utils.decode_cell(address);

        if (c >= MAX_COLUMNS) {
            throw new SpreadsheetError(`A sheet has more than ${MAX_COLUMNS} columns.`);
        }

        if (!rows.has(r)) rows.set(r, []);
        rows.get(r)[c] = cell;
    }

    // + 1 for the header row
    if (rows.size > MAX_ROWS + 1) {
        throw new SpreadsheetError(`A sheet has more than ${MAX_ROWS} rows. Split the export into smaller files.`);
    }

    return [...rows.keys()].sort((a, b) => a - b).map((r) => ({ rowNumber: r + 1, cells: rows.get(r) }));
}

// -> { sheets: [{ name, rows }], skippedSheets: [reason], isCsv }
// A sheet over the limits (say, a big lookup tab) is left out rather than
// rejecting a workbook whose other sheets are fine.
export async function readSpreadsheet(file) {

    const extension = /\.(xlsx|xls|csv)$/i.exec(file.name)?.[1].toLowerCase();

    if (!extension) {
        throw new SpreadsheetError("Unsupported file type. Choose an .xlsx, .xls or .csv file.");
    }
    if (file.size === 0) {
        throw new SpreadsheetError("The file is empty.");
    }
    if (file.size > MAX_FILE_BYTES) {
        throw new SpreadsheetError("The file is larger than the 5 MB limit.");
    }

    const bytes = await readBytes(file);
    const isCsv = extension === "csv";

    if (!isCsv) checkSignature(bytes, extension);
    if (extension === "xlsx") checkUnzippedSize(bytes);

    const XLSX = await import("xlsx");
    let workbook;

    try {
        // raw: true keeps every CSV value as typed (leading zeros, 03/04/2026).
        // One row past the scan limit, so that overrunning it can be seen.
        const sheetRows = MAX_SCANNED_ROWS + 1;
        workbook = isCsv
            ? XLSX.read(decodeCsv(bytes), { type: "string", raw: true, sheetRows })
            : XLSX.read(bytes, { type: "array", cellNF: true, sheetRows });
    } catch (e) {
        throw e instanceof SpreadsheetError ? e : new SpreadsheetError(UNREADABLE);
    }

    const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904);
    const sheets = [];
    const skippedSheets = [];

    for (const name of workbook.SheetNames) {
        try {
            const rows = sheetRows(XLSX, workbook.Sheets[name], date1904);
            if (rows.length > 0) sheets.push({ name, rows });
        } catch (e) {
            if (!(e instanceof SpreadsheetError)) throw new SpreadsheetError(UNREADABLE);
            skippedSheets.push(`${name}: ${e.message}`);
        }
    }

    if (sheets.length === 0) {
        throw new SpreadsheetError(skippedSheets[0] || "The file has no data.");
    }

    return { sheets, skippedSheets, isCsv };
}
