import React, { useEffect, useState } from "react";
import { getAllEmployees } from "../services/employeeService";
import {
    getAllProducts,
    getAllProductsAdmin,
    createProduct,
    deleteProduct,
    activateProduct
} from "../services/productService";

import {
    getAllIndustries,
    getAllIndustriesAdmin,
    createIndustry,
    deleteIndustry,
    activateIndustry
} from "../services/industryService";

import {
    getAllLeadSources,
    getAllLeadSourcesAdmin,
    createLeadSource,
    deleteLeadSource,
    activateLeadSource
} from "../services/leadSourceService";

import {
    getAllBatteries,
    getAllBatteriesAdmin,
    createBattery,
    deleteBattery,
    activateBattery
} from "../services/batteryService";

import DropdownAddManage from "./DropdownAddManage";
import MultiItemQuantitySelector from "./MultiItemQuantitySelector";
import DuplicateLeadWarning from "./DuplicateLeadWarning";
import BritishDateInput from "./inputs/BritishDateInput";
import { amcRangeError } from "../utils/amc";

export default function LeadForm({

    form,
    handleChange,
    handleSubmit,
    loading,
    submitText,
    onCancel,
    leadId = null,
    // Product / Battery: marked required (new leads, and existing leads that
    // already have one) and the messages to show under them - see
    // utils/lineItems.lineItemErrors. The backend enforces the same rule.
    productRequired = false,
    batteryRequired = false,
    lineItemErrors = {}

}) {

    const [products, setProducts] = useState([]);
    const [industries, setIndustries] = useState([]);
    const [leadSources, setLeadSources] = useState([]);
    const [batteries, setBatteries] = useState([]);
    const role = localStorage.getItem("role");

    const [employees, setEmployees] = useState([]);

    // Whether this user can reassign the lead's Assigned Employee is
    // determined by whether the employee roster actually loads, not by a
    // hardcoded role check: the backend already scopes GET /api/employees
    // to ADMIN (everyone) / MANAGER (their own team) / EMPLOYEE (403), so
    // trying the fetch and reacting to success/failure automatically
    // matches the caller's real permissions and team.
    const [canAssignEmployee, setCanAssignEmployee] = useState(false);

    useEffect(() => {

    loadProducts();
    loadIndustries();
    loadLeadSources();
    loadBatteries();
    loadEmployees();

}, []);

    async function loadProducts() {

        try {

            const data = await getAllProducts();
            setProducts(data);

        } catch (err) {

            console.error(err);

        }

    }

    async function loadIndustries() {

        try {

            const data = await getAllIndustries();
            setIndustries(data);

        } catch (err) {

            console.error(err);

        }

    }

    async function loadLeadSources() {

        try {

            const data = await getAllLeadSources();
            setLeadSources(data);

        } catch (err) {

            console.error(err);

        }

    }

    async function loadBatteries() {

        try {

            const data = await getAllBatteries();
            setBatteries(data);

        } catch (err) {

            console.error(err);

        }

    }

    async function loadEmployees() {

    try {

        const data = await getAllEmployees();
        setEmployees(data);
        setCanAssignEmployee(true);

    } catch (err) {

        // A 403 here just means this user has no reassignment permission
        // (a plain Employee) - expected, not an error worth logging. Any
        // other failure (network, 5xx) is still surfaced.
        if (err.response?.status !== 403) {
            console.error(err);
        }

        setCanAssignEmployee(false);

    }

}

    return (

        <form onSubmit={handleSubmit}>

            <DuplicateLeadWarning
                phone={form.phone}
                email={form.email}
                company={form.companyName}
                excludeId={leadId}
            />
            <h5 className="mb-4">
    Company Information
</h5>

<div className="row">

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Company Name *
        </label>

        <input
            type="text"
            className="form-control"
            name="companyName"
            value={form.companyName}
            onChange={handleChange}
            required
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Industry *
        </label>

        <DropdownAddManage
            title="Industry"
            name="industryId"
            value={form.industryId}
            onChange={handleChange}
            options={industries}
            required
            isAdmin={role === "ADMIN"}
            create={createIndustry}
            getAllIncludingInactive={getAllIndustriesAdmin}
            deactivate={deleteIndustry}
            activate={activateIndustry}
            onRefresh={loadIndustries}
            currentLabel={form.industryName}
            placeholder="Select Industry"
        />

    </div>

</div>

<div className="mb-3">

    <label className="form-label">
        Products{productRequired ? " *" : ""}
    </label>

    <MultiItemQuantitySelector
        label="Product"
        items={form.products || []}
        onItemsChange={(items) =>
            handleChange({ target: { name: "products", value: items } })
        }
        options={products}
        isAdmin={role === "ADMIN"}
        create={createProduct}
        getAllIncludingInactive={getAllProductsAdmin}
        deactivate={deleteProduct}
        activate={activateProduct}
        onRefresh={loadProducts}
        placeholder="Select Product"
    />

    {lineItemErrors.products && (
        <div className="invalid-feedback d-block" role="alert">{lineItemErrors.products}</div>
    )}

</div>

<div className="mb-3">

    <label className="form-label">
        Battery{batteryRequired ? " *" : ""}
    </label>

    <MultiItemQuantitySelector
        label="Battery"
        items={form.batteries || []}
        onItemsChange={(items) =>
            handleChange({ target: { name: "batteries", value: items } })
        }
        options={batteries}
        isAdmin={role === "ADMIN"}
        create={createBattery}
        getAllIncludingInactive={getAllBatteriesAdmin}
        deactivate={deleteBattery}
        activate={activateBattery}
        onRefresh={loadBatteries}
        placeholder="Select Battery"
    />

    {lineItemErrors.batteries && (
        <div className="invalid-feedback d-block" role="alert">{lineItemErrors.batteries}</div>
    )}

</div>

<div className="mb-3">

    <label className="form-label">
        AMC Details
    </label>

    <div className="row g-2">

        <div className="col-md-6">

            <label className="form-label small text-muted mb-1" htmlFor="amcFromDate">
                AMC From Date
            </label>

            <BritishDateInput
                id="amcFromDate"
                className="form-control"
                name="amcFromDate"
                aria-label="AMC From Date"
                value={form.amcFromDate || ""}
                onChange={handleChange}
            />

        </div>

        <div className="col-md-6">

            <label className="form-label small text-muted mb-1" htmlFor="amcToDate">
                AMC To Date
            </label>

            <BritishDateInput
                id="amcToDate"
                className="form-control"
                name="amcToDate"
                aria-label="AMC To Date"
                value={form.amcToDate || ""}
                onChange={handleChange}
            />

        </div>

    </div>

    {amcRangeError(form.amcFromDate, form.amcToDate) && (
        <div className="invalid-feedback d-block" role="alert">
            {amcRangeError(form.amcFromDate, form.amcToDate)}
        </div>
    )}

</div>

<hr className="my-4" />

<h5 className="mb-4">
    Contact Information
</h5>

<div className="row">

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Contact Person *
        </label>

        <input
            type="text"
            className="form-control"
            name="contactPerson"
            value={form.contactPerson}
            onChange={handleChange}
            required
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Designation *
        </label>

        <input
            type="text"
            className="form-control"
            name="designation"
            value={form.designation}
            onChange={handleChange}
            required
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Phone *
        </label>

        <input
            type="tel"
            className="form-control"
            name="phone"
            value={form.phone}
            onChange={handleChange}
            required
            maxLength={10}
            pattern="[0-9]{10}"
            title="Phone number must be exactly 10 digits"
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Alternate Phone
        </label>

        <input
            type="text"
            className="form-control"
            name="alternatePhone"
            value={form.alternatePhone}
            onChange={handleChange}
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Email
        </label>

        <input
            type="email"
            className="form-control"
            name="email"
            value={form.email}
            onChange={handleChange}
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Secondary Email
        </label>

        <input
            type="email"
            className="form-control"
            name="secondaryEmail"
            value={form.secondaryEmail}
            onChange={handleChange}
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            City *
        </label>

        <input
            type="text"
            className="form-control"
            name="city"
            value={form.city}
            onChange={handleChange}
            required
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            State *
        </label>

        <input
            type="text"
            className="form-control"
            name="state"
            value={form.state}
            onChange={handleChange}
            required
        />

    </div>

    <div className="col-md-6 mb-3">

        <label className="form-label">
            Pincode
        </label>

        <input
            type="text"
            className="form-control"
            name="pincode"
            value={form.pincode}
            onChange={handleChange}
            maxLength={6}
            pattern="[0-9]{6}"
            title="Pincode must be exactly 6 digits"
        />

    </div>

</div>

<hr className="my-4" />

<h5 className="mb-4">
    Lead Details
</h5>

{canAssignEmployee && (

    <div className="mb-3">

        <label className="form-label">
            Assigned Employee *
        </label>

        <select
            className="form-select"
            name="assignedEmployeeId"
            value={form.assignedEmployeeId}
            onChange={handleChange}
            required
        >

            <option value="">
                Select Employee
            </option>

            {/* The roster is already scoped by the backend (Admin: everyone,
                Manager: their own team). Deactivated employees are not offered
                as a new owner - except the one who already owns this lead. */}
            {employees
                .filter(emp => emp.isActive !== false
                    || String(emp.id) === String(form.assignedEmployeeId))
                .map(emp => (

                <option
                    key={emp.id}
                    value={emp.id}
                >
                    {emp.name}
                </option>

            ))}

        </select>

    </div>

)}

<div className="row">

    <div className="col-md-4 mb-3">

        <label className="form-label">
            Lead Status *
        </label>

        <select
            className="form-select"
            name="leadStatus"
            value={form.leadStatus}
            onChange={handleChange}
            required
        >

            <option value="NEW">NEW</option>
            <option value="VALID">VALID</option>
            <option value="INVALID">INVALID</option>
            {/* A lead saved before the simplified statuses may still carry an
                older value (CONTACTED, WON, DROPPED, INACTIVE...). It is kept
                as it is - shown here so editing the lead does not silently
                change it - but it can no longer be chosen for any other
                lead; pick NEW / VALID / INVALID to move it on. */}
            {form.legacyStatus && (
                <option value={form.legacyStatus}>
                    {form.legacyStatus.replaceAll("_", " ")} (older status - kept as is)
                </option>
            )}

        </select>

    </div>

    <div className="col-md-4 mb-3">

        <label className="form-label">
            Contact By
        </label>

        <BritishDateInput
            className="form-control"
            name="contactDeadline"
            aria-label="Contact by"
            value={form.contactDeadline || ""}
            onChange={handleChange}
        />

        <div className="form-text">
            When this lead should be contacted by. Left blank, it defaults to a couple of days after the lead is created.
        </div>

    </div>

    {form.leadStatus === "INVALID" && (

        <div className="col-12 mb-3">

            <label className="form-label">
                Reason this lead is invalid{form.legacyInvalidNoReason ? "" : " *"}
            </label>

            <textarea
                className="form-control"
                name="invalidReason"
                rows={2}
                value={form.invalidReason || ""}
                onChange={handleChange}
                placeholder="e.g. Wrong number, not our product range, duplicate of an existing customer, spam"
                required={!form.legacyInvalidNoReason}
            />

            {form.legacyInvalidNoReason && (
                <div className="form-text">
                    This older invalid lead has no reason recorded - you may add one.
                </div>
            )}

        </div>

    )}

    <div className="col-md-4 mb-3">

        <label className="form-label">
            Lead Source *
        </label>

        <DropdownAddManage
            title="Lead Source"
            name="leadSourceId"
            value={form.leadSourceId}
            onChange={handleChange}
            options={leadSources}
            required
            isAdmin={role === "ADMIN"}
            create={createLeadSource}
            getAllIncludingInactive={getAllLeadSourcesAdmin}
            deactivate={deleteLeadSource}
            activate={activateLeadSource}
            onRefresh={loadLeadSources}
            currentLabel={form.leadSourceName}
            placeholder="Select Lead Source"
        />

    </div>

</div>

<hr className="my-4" />

<div className="mb-3">

    <label className="form-label">
        Description
    </label>

    <textarea
        className="form-control"
        rows="5"
        name="description"
        value={form.description}
        onChange={handleChange}
    />

</div>

<hr className="my-4" />

<div className="mb-3">

    <label className="form-label fw-bold">
        Final Remarks
    </label>

    <textarea
        className="form-control"
        rows={3}
        name="finalRemarks"
        value={form.finalRemarks}
        onChange={handleChange}
        placeholder="Example: Closed, No Response, Casual Browser, Not Under Our Scope..."
    />

</div>

<div className="d-flex justify-content-end gap-2 mt-4">

    <button
        type="button"
        className="btn btn-outline-secondary"
        onClick={onCancel}
    >

        Cancel

    </button>

    <button
        type="submit"
        className="btn btn-primary"
        disabled={loading}
    >

        {loading ? "Saving..." : submitText}

    </button>

</div>


</form>

    );

}