// Reads .xlsx / .xls / .csv entirely in the browser (SheetJS). Nothing here
// talks to the network. The library is loaded on first use so the rest of the
// CRM doesn't download it.

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5000;
export const MAX_COLUMNS = 200;
// Parsing stops here, so an oversized sheet costs little. Higher than MAX_ROWS
// because blank rows don't count towards that limit.
export const MAX_SCANNED_ROWS = 50000;
// An .xlsx is a zip: a small file can expand to something that crashes the tab.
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

// The zip's entries, found the same way SheetJS finds them: end record, then
// directory, then each entry's own header. null if it can't be followed.
function zipEntries(bytes) {

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (at) => view.getUint16(at, true);
    const u32 = (at) => view.getUint32(at, true);
    let end = bytes.length - 4;

    // the directory's end record is last, followed only by an optional comment
    while (end >= 0 && u32(end) !== 0x06054b50) end--;
    if (end < 0 || end + 20 > bytes.length) return null;

    // [size, compressed size] from a ZIP64 extra field, if there is one. Some
    // tools put these there and write 0xffffffff in the usual places.
    const zip64 = (from, length) => {
        const stop = Math.min(from + length, bytes.length);
        for (let p = from; p + 4 <= stop; p += 4 + u16(p + 2)) {
            if (u16(p) !== 1) continue;
            const sizes = [];
            for (let q = p + 4; q + 8 <= Math.min(p + 4 + u16(p + 2), stop); q += 8) {
                sizes.push(Number(view.getBigUint64(q, true)));
            }
            return sizes;
        }
        return [];
    };

    const entries = [];
    let at = u32(end + 16);

    for (let i = u16(end + 8); i > 0; i--) {

        if (at + 46 > bytes.length || u32(at) !== 0x02014b50) return null;

        const header = u32(at + 42);
        if (header + 30 > bytes.length) return null;

        const wide = zip64(at + 46 + u16(at + 28), u16(at + 30));
        const full = (value) => (value === 0xffffffff ? wide.shift() ?? value : value);
        const size = full(u32(at + 24)); // read in this order: size, then compressed
        const compressed = full(u32(at + 20));

        // in the entry's own header, SheetJS prefers the ZIP64 sizes when present
        const local = zip64(header + 30 + u16(header + 26), u16(header + 28));
        const localSize = local[0] ?? u32(header + 22);
        const localCompressed = local[1] ?? u32(header + 18);

        const method = u16(header + 8);
        const declared = Math.max(size, localSize);

        if (method === 8) {
            const start = header + 30 + u16(header + 26) + u16(header + 28);
            entries.push({ declared, deflated: bytes.subarray(start, start + compressed) });
        } else if (method === 0) {
            // stored as is: SheetJS copies the "compressed" length
            entries.push({ declared: Math.max(declared, compressed, localCompressed), deflated: null });
        } else {
            return null;
        }

        at += 46 + u16(at + 28) + u16(at + 30) + u16(at + 32);
    }

    return entries;
}

// How big a compressed entry really is, giving up once it passes the limit.
async function inflatedSize(data, limit) {

    const stream = new DecompressionStream("deflate-raw");
    const writer = stream.writable.getWriter();

    // fed in small pieces so that output is counted as it appears
    (async () => {
        for (let i = 0; i < data.length; i += 4096) await writer.write(data.subarray(i, i + 4096));
        await writer.close();
    })().catch(() => { /* the reader below reports it */ });

    const reader = stream.readable.getReader();
    let size = 0;

    try {
        while (size <= limit) {
            const { done, value } = await reader.read();
            if (done) return size;
            size += value.length;
        }
    } catch {
        throw new SpreadsheetError(UNREADABLE);
    }

    reader.cancel().catch(() => {});
    return size;
}

function canInflate() {
    try {
        return Boolean(new DecompressionStream("deflate-raw"));
    } catch {
        return false; // an older browser
    }
}

// SheetJS unpacks whatever is really there, whatever size the zip claims, so
// measure it first. Older browsers can only check the claimed size.
async function checkUnzippedSize(bytes) {

    const entries = zipEntries(bytes);

    if (!entries) throw new SpreadsheetError(UNREADABLE);

    const tooLarge = new SpreadsheetError(
        "The file is too large once unpacked. Copy just the rows you need into a new workbook, or save it as CSV.");

    // SheetJS reserves memory for the claimed size, so that matters as well
    if (entries.reduce((sum, e) => sum + e.declared, 0) > MAX_UNZIPPED_BYTES) throw tooLarge;

    if (!canInflate()) return;

    let total = 0;

    for (const entry of entries) {
        total += entry.deflated
            ? await inflatedSize(entry.deflated, MAX_UNZIPPED_BYTES - total)
            : entry.declared;
        if (total > MAX_UNZIPPED_BYTES) throw tooLarge;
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
    if (extension === "xlsx") await checkUnzippedSize(bytes);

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
