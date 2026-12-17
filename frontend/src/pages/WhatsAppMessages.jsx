import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import PageHeader from "../components/PageHeader";
import SectionCard from "../components/ui/SectionCard";
import SummaryCard from "../components/ui/SummaryCard";
import EmptyState from "../components/ui/EmptyState";
import AmcOpportunityPicker from "../components/whatsappMessages/AmcOpportunityPicker";
import FollowUpPicker from "../components/whatsappMessages/FollowUpPicker";
import ColumnMapping from "../components/whatsappMessages/ColumnMapping";
import FormatGuide from "../components/whatsappMessages/FormatGuide";
import MessageTable from "../components/whatsappMessages/MessageTable";
import MessageModal from "../components/whatsappMessages/MessageModal";
import useWhatsAppConsent from "../hooks/useWhatsAppConsent";
import { SpreadsheetError, readSpreadsheet } from "../services/spreadsheetReader";
import {
    getWhatsAppMessagesConfig, lookupAmcOpportunities, lookupFollowUpReminders,
} from "../services/whatsappMessagesService";
import {
    AMC_AUTO_REFRESH_MS, AMC_CRM_TEMPLATE, AMC_DATA_MAX_AGE_MS, buildAmcSheet, carryOver,
} from "../utils/clickToChat/amc";
import { CONSENT, mayOpen } from "../utils/clickToChat/consent";
import { FOLLOWUP_TEMPLATE, FOLLOWUP_TYPE, buildFollowUpSheet } from "../utils/clickToChat/followups";
import { FIELDS, extraVariables, suggestMapping } from "../utils/clickToChat/fields";
import { buildWhatsAppUrl, cleanCountryCode } from "../utils/clickToChat/phone";
import { buildRows, templateNeeds, unavailablePlaceholders } from "../utils/clickToChat/rows";
import { MESSAGE_TYPES, defaultTemplates } from "../utils/clickToChat/templates";

const HEADER_CHOICES = 20;

function headersOf(headerRow) {
    return Array.from({ length: headerRow?.cells.length || 0 }, (_, i) => headerRow.cells[i]?.text || "");
}

// The columns may extend past the last header cell.
function allHeaders(sheet, headerIndex) {
    const headers = headersOf(sheet.rows[headerIndex]);
    const width = sheet.rows.reduce((max, row) => Math.max(max, row.cells.length), headers.length);
    return Array.from({ length: width }, (_, i) => headers[i] || "");
}

const chatKey = (row) => `${row.phone}\n${row.message}`;

// "crm": AMC reminders from the CRM's AMC Opportunities instead of a file.
// "followups": reminders from the caller's own CRM follow-ups.
const templatesFor = (source) => {
    if (source === "crm") return { ...defaultTemplates(), amc: AMC_CRM_TEMPLATE };
    if (source === "followups") return { ...defaultTemplates(), [FOLLOWUP_TYPE.key]: FOLLOWUP_TEMPLATE };
    return defaultTemplates();
};

// Everything that differs between the two CRM-backed sources; the flow around it
// (preview, opt-out check, edits, refresh, opening chats) is shared.
const CRM_SOURCES = {
    crm: {
        type: "amc", idKey: "opportunityId", plural: "AMC Opportunities", summaryId: "amc-source-summary",
        title: "1. Choose AMC Opportunities",
        lookup: lookupAmcOpportunities,
        build: (result) => buildAmcSheet(result.content, result.missingIds || []),
        problem: (result) => (result.sourceAvailable ? "" : `The AMC list is not available: ${result.sourceMessage}`),
        denied: "You don't have permission to load AMC Opportunities.",
        gone: (n) => `${n} selected Opportunit${n === 1 ? "y is" : "ies are"} no longer in the AMC list.`,
        provenance: "Phone numbers, names, dates and products come from the CRM records; correct them there, then refresh.",
        noun: (n) => `AMC Opportunit${n === 1 ? "y" : "ies"}`,
    },
    followups: {
        type: FOLLOWUP_TYPE.key, idKey: "followUpId", plural: "follow-ups", summaryId: "followup-source-summary",
        title: "1. Choose follow-ups",
        lookup: lookupFollowUpReminders,
        build: (result) => buildFollowUpSheet(result.content, result.missingIds || []),
        problem: () => "",
        denied: "You need permission to view follow-ups and to send WhatsApp messages to load them.",
        gone: (n) => `${n} selected follow-up${n === 1 ? " is" : "s are"} no longer available to you.`,
        provenance: "Names, phone numbers and status come from the CRM records; correct them there, then refresh. Your follow-up notes are never put into a message.",
        noun: (n) => `follow-up${n === 1 ? "" : "s"}`,
    },
};

function crmFailure(error, spec) {
    const status = error?.response?.status;
    if (status === 401) return "Your session has expired. Sign in again, then retry.";
    if (status === 403) return spec.denied;
    return `The ${spec.plural} could not be loaded from the CRM. Check your connection, then retry.`;
}

// Everything about one upload. All of it lives in this component's memory:
// nothing is written to browser storage, and only the mobile numbers are sent
// to the server (to check consent). Reset (or leaving the page) discards it.
function Session({ onReset, source = "file" }) {

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [popupBlocked, setPopupBlocked] = useState(false);

    const [file, setFile] = useState(null); // { name, sheets, isCsv }
    const [sheetIndex, setSheetIndex] = useState(0);
    const [headerIndex, setHeaderIndex] = useState(0);
    const [mapping, setMapping] = useState({});
    const [confirmed, setConfirmed] = useState(false);

    const [type, setType] = useState("registered");
    const [templates, setTemplates] = useState(() => templatesFor(source));
    const [countryCode, setCountryCode] = useState("91");
    const [surveyUrl, setSurveyUrl] = useState("");
    // the administrator's default survey link (see the backend's config)
    const [surveyDefault, setSurveyDefault] = useState({ loaded: false, url: "", problem: "" });

    // AMC reminders from the CRM: ids chosen, when the data was read, notices
    const [crmIds, setCrmIds] = useState([]);
    const [crmLoadedAt, setCrmLoadedAt] = useState(0);
    const [crmBusy, setCrmBusy] = useState(false);
    const [crmNotice, setCrmNotice] = useState("");
    const crmSpec = CRM_SOURCES[source];
    const isCrm = Boolean(crmSpec);

    const [edits, setEdits] = useState({}); // { type: { rowNumber: text } }
    const [opened, setOpened] = useState({}); // { "type:rowNumber": what was opened }
    const [skipped, setSkipped] = useState({}); // { rowNumber: true }
    const [cursor, setCursor] = useState(0);
    const [viewing, setViewing] = useState(null);
    const [lastOpened, setLastOpened] = useState(null);
    const [recheckNotice, setRecheckNotice] = useState(false);

    useEffect(() => {

        let live = true;

        getWhatsAppMessagesConfig()
            .then((config) => {
                if (!live) return;
                setSurveyDefault({ loaded: true, url: config?.surveyUrl || "", problem: config?.surveyUrlProblem || "" });
                // typed text is never overwritten
                if (config?.surveyUrl) setSurveyUrl((typed) => typed || config.surveyUrl);
            })
            .catch(() => live && setSurveyDefault({ loaded: true, url: "", problem: "" }));

        return () => { live = false; };

    }, []);

    const sheet = file?.sheets[sheetIndex];
    const headers = useMemo(() => (sheet ? allHeaders(sheet, headerIndex) : []), [sheet, headerIndex]);
    const dataRows = useMemo(() => (sheet ? sheet.rows.slice(headerIndex + 1) : []), [sheet, headerIndex]);
    const suggested = useMemo(() => suggestMapping(headers), [headers]);
    const extras = useMemo(() => extraVariables(headers), [headers]);

    const template = templates[type];
    const typeChoices = source === "followups" ? [FOLLOWUP_TYPE] : MESSAGE_TYPES;
    const typeLabel = typeChoices.find((t) => t.key === type)?.label ?? "";
    const needs = templateNeeds(template, type);
    const needed = new Set(["phone", ...needs.map((n) => n.field)]);
    const unavailable = unavailablePlaceholders({ template, type, mapping, extras, surveyUrl });
    const usesSurvey = needs.some((n) => n.field === "survey_url");

    const built = useMemo(
        () => (confirmed
            ? buildRows(dataRows, {
                mapping, extras, type, template, countryCode, surveyUrl, edits: edits[type] || {},
            })
            : []),
        [confirmed, dataRows, mapping, extras, type, template, countryCode, surveyUrl, edits]);

    // Only the numbers - never names, messages or the file.
    const phones = useMemo(
        () => [...new Set(built.filter((r) => r.phone).map((r) => `+${r.phone}`))].sort(),
        [built]);
    const consent = useWhatsAppConsent(phones);

    // The newest state, for the timer below (which outlives a render).
    const latest = useRef({});
    const crmReading = useRef(false);
    // layout effect: the timer must never see a render that is already on screen
    useLayoutEffect(() => {
        latest.current = { crmBusy, crmLoadedAt, crmIds, viewing, loadCrm, consent, phoneCount: phones.length };
    });
    const crmActive = isCrm && Boolean(file);

    useEffect(() => {

        if (!crmActive) return undefined;

        const timer = setInterval(() => {

            const now = latest.current;

            // never in a hidden tab, nor while a read or a message edit is in progress
            if (document.visibilityState !== "visible" || now.crmBusy || now.viewing !== null) return;

            // The opt-out answer ages too; ask again so Open needs no second click.
            if (now.consent.isExpired() && !now.consent.checking && now.phoneCount > 0) now.consent.recheck();

            if (Date.now() - now.crmLoadedAt > AMC_AUTO_REFRESH_MS) {
                now.loadCrm(now.crmIds, { refreshing: true });
            }
        }, 30 * 1000);

        return () => clearInterval(timer);

    }, [crmActive]);

    const rows = built.map((r) => ({
        ...r,
        consent: r.phone ? consent.statusOf(`+${r.phone}`) : null,
        // only while the number and text are still the ones that were opened
        opened: opened[`${type}:${r.rowNumber}`] === chatKey(r),
        skipped: Boolean(skipped[r.rowNumber]),
    }));

    const valid = rows.filter((r) => r.errors.length === 0).length;
    const openedCount = rows.filter((r) => r.opened).length;
    const openable = rows.filter(mayOpen);
    const pending = openable.filter((r) => !r.opened && !r.skipped);
    const consentCounts = Object.keys(CONSENT)
        .map((status) => [status, rows.filter((r) => r.consent === status).length])
        .filter(([, count]) => count > 0)
        .map(([status, count]) => `${count} ${CONSENT[status].short}`);
    const next = pending.find((r) => r.rowNumber >= cursor) || pending[0];
    const viewed = rows.find((r) => r.rowNumber === viewing);
    const numericPhones = mapping.phone != null
        && dataRows.some((r) => typeof r.cells[mapping.phone]?.number === "number");

    // Anything keyed by row is meaningless once the rows are read differently.
    function clearRowState() {
        setConfirmed(false);
        setEdits({});
        setOpened({});
        setSkipped({});
        setCursor(0);
        setViewing(null);
        setLastOpened(null);
        setPopupBlocked(false);
        setRecheckNotice(false);
    }

    function selectColumns(sheets, nextSheet, nextHeader) {
        clearRowState();
        setSheetIndex(nextSheet);
        setHeaderIndex(nextHeader);
        setMapping(suggestMapping(allHeaders(sheets[nextSheet], nextHeader)));
    }

    // Reads the chosen records (AMC Opportunities or follow-ups) from the CRM again and rebuilds the rows.
    // Anything typed into a message is dropped: it was written for old data.
    async function loadCrm(ids, { refreshing = false } = {}) {

        // one read at a time, whoever asks (button, timer or a stale click)
        if (crmReading.current) return;
        crmReading.current = true;

        setCrmBusy(true);
        setError("");
        setCrmNotice("");

        try {
            const result = await crmSpec.lookup(ids);

            const unavailable = crmSpec.problem(result);

            if (unavailable) {
                setError(unavailable);
                return;
            }

            const { file: crmFile, mapping: crmMapping } = crmSpec.build(result);

            // A re-read keeps what was done to rows whose data did not change.
            const kept = refreshing && file
                ? carryOver(file.sheets[0].rows.slice(1), crmFile.sheets[0].rows.slice(1), edits[crmSpec.type] || {}, opened,
                    crmSpec.type, crmSpec.idKey)
                : { edits: {}, opened: {}, changed: 0 };

            clearRowState();
            setFile(crmFile);
            setSheetIndex(0);
            setHeaderIndex(0);
            setMapping(crmMapping);
            setType(crmSpec.type);
            setCrmIds(ids);
            setCrmLoadedAt(Date.now());
            setConfirmed(true);
            setEdits({ [crmSpec.type]: kept.edits });
            setOpened(kept.opened);

            const gone = (result.missingIds || []).length;
            setCrmNotice(
                (refreshing
                    ? `Refreshed from the CRM. ${kept.changed
                        ? `${kept.changed} message${kept.changed === 1 ? " was" : "s were"} rebuilt because the CRM data changed - review ${kept.changed === 1 ? "it" : "them"} again. `
                        : ""}Nothing was opened or sent. `
                    : "")
                + (gone ? crmSpec.gone(gone) : ""));
        } catch (e) {
            setError(crmFailure(e, crmSpec));
        } finally {
            crmReading.current = false;
            setCrmBusy(false);
        }
    }

    function changeCrmSelection() {
        clearRowState();
        setFile(null);
        setCrmIds([]);
        setCrmNotice("");
    }

    async function chooseFile(picked) {

        if (!picked) return;

        setLoading(true);
        setError("");
        // The rows on screen, and their consent, stop counting at once. What
        // has been opened or edited is kept in case the new file is refused;
        // a file that loads clears it (selectColumns).
        setConfirmed(false);
        setViewing(null);
        setPopupBlocked(false);
        setRecheckNotice(false);

        try {
            const result = await readSpreadsheet(picked);
            setFile({ name: picked.name, ...result });
            selectColumns(result.sheets, 0, 0);
        } catch (e) {
            // No console logging: a parser error can quote the file's contents.
            setError(e instanceof SpreadsheetError ? e.message : "The file could not be read. Check it and try again.");
        } finally {
            setLoading(false);
        }
    }

    function changeMapping(key, value) {
        setMapping((previous) => {
            const updated = { ...previous };
            if (value === "") delete updated[key];
            else updated[key] = Number(value);
            return updated;
        });
    }

    // Runs directly from a click, one chat at a time. The CRM cannot know
    // whether the message is then sent, so "opened" is all that is recorded.
    function openChat(row) {

        // Checked here too, not only by disabling buttons.
        if (!mayOpen(row) || row.skipped) return;

        // CRM data goes stale like consent does: read it again and ask for
        // another click, never wait for the server after the click.
        if (isCrm && !(Date.now() - crmLoadedAt <= AMC_DATA_MAX_AGE_MS)) {
            loadCrm(crmIds, { refreshing: true });
            return;
        }

        // Consent has to be known before window.open: waiting for the server
        // after the click would get the window blocked as a pop-up.
        if (consent.isExpired()) {
            consent.recheck();
            setRecheckNotice(true);
            return;
        }

        setRecheckNotice(false);

        // Not "noopener" in the features string: that makes window.open return
        // null even on success, and a blocked popup could not be detected.
        const chat = window.open(buildWhatsAppUrl(row.phone, row.message), "_blank");

        if (!chat) {
            setPopupBlocked(true);
            return;
        }

        chat.opener = null;
        setPopupBlocked(false);
        setLastOpened(row.rowNumber);
        setOpened((previous) => ({ ...previous, [`${type}:${row.rowNumber}`]: chatKey(row) }));
        setCursor(row.rowNumber + 1);
    }

    function saveEdit(rowNumber, text) {
        setEdits((previous) => {
            const forType = { ...previous[type] };
            if (text === undefined) delete forType[rowNumber];
            else forType[rowNumber] = text;
            return { ...previous, [type]: forType };
        });
        setViewing(null);
    }

    const toggleSkip = (rowNumber) => setSkipped((p) => ({ ...p, [rowNumber]: !p[rowNumber] }));

    return (
        <>
            {error && <div className="alert alert-danger" role="alert">{error}</div>}

            {isCrm && (
                <SectionCard
                    title={crmSpec.title}
                    actions={file && (
                        <>
                            <button
                                type="button" className="btn btn-outline-secondary btn-sm me-2" disabled={crmBusy}
                                onClick={() => loadCrm(crmIds, { refreshing: true })}
                            >
                                Refresh from CRM
                            </button>
                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={changeCrmSelection}>
                                Change selection
                            </button>
                        </>
                    )}
                >
                    {!file ? (
                        source === "followups"
                            ? <FollowUpPicker onUse={(ids) => loadCrm(ids)} busy={crmBusy} />
                            : <AmcOpportunityPicker onUse={(ids) => loadCrm(ids)} busy={crmBusy} />
                    ) : (
                        <div className="small" data-testid={crmSpec.summaryId}>
                            {crmIds.length} {crmSpec.noun(crmIds.length)} read from the CRM at{" "}
                            {new Date(crmLoadedAt).toLocaleTimeString()}. {crmSpec.provenance}
                        </div>
                    )}
                    {crmBusy && <div className="alert alert-info mt-3 mb-0" role="status">Reading the CRM...</div>}
                    {crmNotice && <div className="alert alert-warning mt-3 mb-0" role="status">{crmNotice}</div>}
                </SectionCard>
            )}

            {!isCrm && (<>
            <SectionCard
                title="1. Upload the Excel export"
                actions={file && (
                    <button type="button" className="btn btn-outline-danger btn-sm" onClick={onReset}>
                        Clear / Reset
                    </button>
                )}
            >
                <input
                    type="file" className="form-control" accept=".xlsx,.xls,.csv"
                    aria-label="Spreadsheet file" disabled={loading}
                    onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ""; }}
                />
                <div className="form-text">
                    .xlsx, .xls or .csv, up to 5 MB and 5,000 rows. The file is read in your browser. Only the mobile
                    numbers are sent to the CRM server, to check for opt-outs.
                </div>
                {loading && <div className="alert alert-info mt-3 mb-0" role="status">Reading the file...</div>}

                {file && (
                    <div className="row mt-3">
                        <div className="col-12 mb-2 small">Loaded: <strong>{file.name}</strong></div>
                        {file.skippedSheets.length > 0 && (
                            <div className="col-12">
                                <div className="alert alert-warning py-2">
                                    Worksheets not loaded: {file.skippedSheets.join(" ")}
                                </div>
                            </div>
                        )}
                        {file.sheets.length > 1 && (
                            <div className="col-md-4 mb-2">
                                <label className="form-label" htmlFor="wa-sheet">Worksheet</label>
                                <select
                                    id="wa-sheet" className="form-select" value={sheetIndex}
                                    onChange={(e) => selectColumns(file.sheets, Number(e.target.value), 0)}
                                >
                                    {file.sheets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
                                </select>
                            </div>
                        )}
                        <div className="col-md-8 mb-2">
                            <label className="form-label" htmlFor="wa-header">Header row</label>
                            <select
                                id="wa-header" className="form-select" value={headerIndex}
                                onChange={(e) => selectColumns(file.sheets, sheetIndex, Number(e.target.value))}
                            >
                                {sheet.rows.slice(0, HEADER_CHOICES).map((row, i) => (
                                    <option key={row.rowNumber} value={i}>
                                        Row {row.rowNumber}: {headersOf(row).filter(Boolean).join(", ").slice(0, 80)}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                )}
            </SectionCard>

            <FormatGuide />
            </>)}

            {!isCrm && !file && !loading && (
                <EmptyState
                    icon="bi-file-earmark-spreadsheet"
                    title="No file loaded"
                    message="Choose a complaint, AMC or customer export to begin."
                />
            )}

            {file && (
                <SectionCard title="2. Message">
                    <div className="row">
                        <div className="col-md-5 mb-3">
                            <label className="form-label" htmlFor="wa-type">Message type</label>
                            <select
                                id="wa-type" className="form-select" value={type} disabled={isCrm}
                                onChange={(e) => { setType(e.target.value); setCursor(0); setLastOpened(null); }}
                            >
                                {typeChoices.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                            </select>
                        </div>
                        <div className="col-md-3 mb-3">
                            <label className="form-label" htmlFor="wa-country">Default country code</label>
                            <div className="input-group">
                                <span className="input-group-text">+</span>
                                <input
                                    id="wa-country" className="form-control" inputMode="numeric" maxLength={4}
                                    value={countryCode} onChange={(e) => setCountryCode(e.target.value)}
                                />
                            </div>
                            <div className="form-text">
                                {cleanCountryCode(countryCode)
                                    ? "Added to local numbers only. 91 = India."
                                    : "Not a valid code: only numbers written with + will work."}
                            </div>
                        </div>
                        {usesSurvey && (
                            <div className="col-md-4 mb-3">
                                <label className="form-label" htmlFor="wa-survey">Survey URL</label>
                                <input
                                    id="wa-survey" type="url" className="form-control" placeholder="https://..."
                                    value={surveyUrl} onChange={(e) => setSurveyUrl(e.target.value)}
                                />
                                <div className="form-text">
                                    Used where a row has no survey URL of its own.
                                    {surveyDefault.loaded && surveyDefault.url && surveyUrl === surveyDefault.url
                                        && " This is the default set by your administrator."}
                                </div>
                                {surveyDefault.loaded && !surveyDefault.url && (
                                    <div className="form-text text-warning-emphasis" data-testid="survey-default-missing">
                                        {surveyDefault.problem
                                            ? `The configured default survey link cannot be used: ${surveyDefault.problem}`
                                            : "No default survey link is configured. Paste the Google Forms responder link here, or ask an administrator to set it."}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <label className="form-label" htmlFor="wa-template">Template</label>
                    <textarea
                        id="wa-template" className="form-control" rows={4} value={template}
                        onChange={(e) => setTemplates((p) => ({ ...p, [type]: e.target.value }))}
                    />
                    <div className="form-text">
                        Used for every row you haven&apos;t edited individually. To change one customer&apos;s message,
                        click it in the table. Template changes last until you reset or leave this page.
                    </div>
                    <div className="d-flex justify-content-between flex-wrap gap-2 mt-1">
                        <div className="form-text">
                            Placeholders: {[
                                ...FIELDS.filter((f) => f.key !== "phone" && !(type === "closed" && f.key.startsWith("closed_")))
                                    .map((f) => f.key),
                                // other columns; mapped ones already have a name above
                                ...extras.filter((e) => !Object.values(mapping).includes(e.index)).map((e) => e.key),
                            ].map((key) => `{{${key}}}`).join(" ")}
                        </div>
                        <button
                            type="button" className="btn btn-link btn-sm p-0"
                            onClick={() => setTemplates((p) => ({ ...p, [type]: templatesFor(source)[type] }))}
                        >
                            Restore default wording
                        </button>
                    </div>
                    {type === "closed" && (
                        <div className="alert alert-info py-2 mt-2 mb-0">
                            For this message, {"{{date}}"} and {"{{time}}"} come from the <strong>Closure date</strong> and{" "}
                            <strong>Closure time</strong> columns, not the complaint registration date.
                        </div>
                    )}
                    {unavailable.length > 0 && (
                        <div className="alert alert-warning py-2 mt-2 mb-0" role="alert">
                            No column is mapped for{" "}
                            {unavailable.map(({ placeholder, field }) => {
                                const label = FIELDS.find((f) => f.key === field)?.label;
                                return label ? `{{${placeholder}}} (${label})` : `{{${placeholder}}}`;
                            }).join(", ")}. Map the column below, or remove it from the template.
                        </div>
                    )}
                </SectionCard>
            )}

            {file && !isCrm && (
                <SectionCard
                    title="3. Columns"
                    actions={confirmed && (
                        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={clearRowState}>
                            Change columns
                        </button>
                    )}
                >
                    {dataRows.length === 0 ? (
                        <div className="alert alert-warning mb-0">
                            There are no data rows below this header row. Choose another header row or worksheet.
                        </div>
                    ) : confirmed ? (
                        <div className="small">
                            {FIELDS.filter((f) => mapping[f.key] != null)
                                .map((f) => `${f.label}: ${headers[mapping[f.key]] || `Column ${mapping[f.key] + 1}`}`)
                                .join(" · ")}
                        </div>
                    ) : (
                        <ColumnMapping
                            headers={headers} dataRows={dataRows} mapping={mapping} suggested={suggested}
                            needed={needed} onChange={changeMapping} onConfirm={() => setConfirmed(true)}
                        />
                    )}
                    {numericPhones && !file.isCsv && (
                        <div className="alert alert-warning py-2 mt-3 mb-0">
                            Some mobile numbers are stored as numbers in Excel, so any leading 0 or + has already been
                            lost. Check numbers that look wrong.
                        </div>
                    )}
                </SectionCard>
            )}

            {confirmed && (
                <>
                    <div className="row g-3 mb-4">
                        {[
                            ["Total rows", rows.length],
                            ["Valid rows", valid],
                            ["Invalid rows", rows.length - valid],
                            ["Opened in WhatsApp", openedCount],
                        ].map(([title, value]) => (
                            <div className="col-6 col-md-3" key={title} data-testid={`count-${title}`}>
                                <SummaryCard title={title} value={value} />
                            </div>
                        ))}
                    </div>

                    <SectionCard title="4. Review and open chats">
                        <div className="alert alert-info py-2">
                            Review the message in WhatsApp and press Send. Opening a chat does not send the message.
                        </div>

                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                            <div className="small" data-testid="consent-summary">
                                <strong>Opt-out check:</strong> {consentCounts.join(", ") || "no numbers to check"}.
                                Opted-out numbers are blocked. Numbers with no consent on record are allowed for
                                existing service customers only.
                            </div>
                            <button
                                type="button" className="btn btn-outline-secondary btn-sm"
                                disabled={consent.checking || phones.length === 0}
                                onClick={() => { setRecheckNotice(false); consent.recheck(); }}
                            >
                                Re-check opt-outs
                            </button>
                        </div>

                        {consent.checking && (
                            <div className="alert alert-light border py-2" role="status">
                                Checking for opt-outs...
                            </div>
                        )}

                        {consent.problem && (
                            <div className="alert alert-danger py-2" role="alert">{consent.problem}</div>
                        )}

                        {recheckNotice && (
                            <div className="alert alert-warning py-2" role="alert">
                                Opt-outs were last checked more than 5 minutes ago, so they are being checked again. Nothing
                                was opened - click again when the check finishes.
                            </div>
                        )}

                        {popupBlocked && (
                            <div className="alert alert-danger py-2" role="alert">
                                Your browser blocked the WhatsApp window. Allow pop-ups for this site, then click again.
                            </div>
                        )}

                        {rows.some((r) => r.rowNumber === lastOpened && r.opened) && !popupBlocked && (
                            <div className="alert alert-success py-2" role="status">
                                Row {lastOpened}: Opened in WhatsApp — send manually.
                            </div>
                        )}

                        {next ? (
                            <div className="border rounded p-3 mb-3" data-testid="next-row">
                                <div className="fw-semibold">
                                    Next: row {next.rowNumber} · {next.name || "No name"} · +{next.phone}
                                </div>
                                <div className="small text-muted">{CONSENT[next.consent].label}</div>
                                {next.duplicateOf && (
                                    <div className="small text-warning-emphasis">
                                        Same message to the same number as row {next.duplicateOf}.
                                    </div>
                                )}
                                <div className="my-2 text-break" style={{ whiteSpace: "pre-wrap" }}>{next.message}</div>
                                <button type="button" className="btn btn-success me-2" onClick={() => openChat(next)}>
                                    <i className="bi bi-whatsapp me-2"></i>Open next chat
                                </button>
                                <button
                                    type="button" className="btn btn-outline-secondary me-2"
                                    onClick={() => setViewing(next.rowNumber)}
                                >
                                    Edit message
                                </button>
                                <button
                                    type="button" className="btn btn-outline-secondary" disabled={pending.length < 2}
                                    onClick={() => setCursor(next.rowNumber + 1)}
                                >
                                    Move to next row
                                </button>
                            </div>
                        ) : (
                            <div className="alert alert-light border">
                                {valid === 0 && "No row is ready to open. See the reasons in the table."}
                                {valid > 0 && consent.checking && "Rows can be opened once the opt-out check has finished."}
                                {valid > 0 && !consent.checking && openable.length === 0
                                    && "No row can be opened: the complete rows are opted out, unsupported or could not be checked."}
                                {openable.length > 0 && "Every row that can be opened has been opened or skipped."}
                            </div>
                        )}

                        <MessageTable
                            rows={rows} typeLabel={typeLabel} onOpen={openChat} crm={isCrm}
                            recordLabel={source === "followups" ? "Follow-up" : undefined}
                            onView={setViewing} onSkip={toggleSkip}
                        />
                    </SectionCard>
                </>
            )}

            {viewed && (
                <MessageModal
                    row={viewed} onClose={() => setViewing(null)}
                    onSave={(text) => saveEdit(viewed.rowNumber, text)}
                    onRevert={() => saveEdit(viewed.rowNumber, undefined)}
                />
            )}
        </>
    );
}

export default function WhatsAppMessages() {

    // Reset = a brand new Session, so no piece of the old one can survive.
    const [session, setSession] = useState(0);
    const [source, setSource] = useState("file");

    function chooseSource(next) {
        setSource(next);
        setSession((s) => s + 1);
    }

    return (
        <>
            <PageHeader
                title="WhatsApp Messages"
                subtitle="Upload an Excel export, or pick AMC Opportunities or your follow-ups from the CRM. Review each message and open WhatsApp to send it manually."
            />
            <div className="btn-group mb-3" role="group" aria-label="Where the messages come from">
                {[
                    ["file", "Upload a spreadsheet"],
                    ["crm", "AMC Reminders from CRM"],
                    ["followups", "Follow-up Reminders from CRM"],
                ].map(([key, label]) => (
                    <button
                        key={key} type="button" aria-pressed={source === key}
                        className={`btn btn-sm ${source === key ? "btn-primary" : "btn-outline-primary"}`}
                        onClick={() => source !== key && chooseSource(key)}
                    >
                        {label}
                    </button>
                ))}
            </div>
            <Session key={session} source={source} onReset={() => setSession((s) => s + 1)} />
        </>
    );
}
