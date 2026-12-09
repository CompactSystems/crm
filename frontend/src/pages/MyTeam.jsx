import { useEffect, useState } from "react";
import DataTable from "../components/DataTable";
import PageHeader from "../components/PageHeader";
import { getAllEmployees } from "../services/employeeService";

// Read-only view of a Manager's own team: themselves plus the employees an
// Admin has assigned to them. The list comes from GET /api/employees, which
// the backend scopes to the caller's team (EMPLOYEE_VIEW = TEAM). There is
// deliberately no add / edit / delete here - teams are built by an Admin
// (Employees page); a Manager's job is distributing Leads within the team.
export default function MyTeam() {

    const loggedInEmployeeId = Number(localStorage.getItem("employeeId"));

    const [employees, setEmployees] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {

        (async () => {

            try {

                setEmployees(await getAllEmployees());

            } catch (err) {

                console.error(err);
                alert(err.response?.data?.message || "Unable to load your team.");

            } finally {

                setLoading(false);
            }

        })();

    }, []);

    const columns = [

        {
            key: "name",
            label: "Name",
            render: (employee) => (
                <>
                    {employee.name}
                    {employee.id === loggedInEmployeeId && (
                        <span className="badge bg-light text-dark border ms-2">You</span>
                    )}
                </>
            ),
        },

        { key: "email", label: "Email" },

        { key: "phone", label: "Phone" },

        { key: "role", label: "Role" },

        {
            key: "isActive",
            label: "Status",
            render: (employee) => (
                <span className={`badge bg-${employee.isActive === false ? "secondary" : "success"}`}>
                    {employee.isActive === false ? "Inactive" : "Active"}
                </span>
            ),
        },

    ];

    const reports = employees.filter(employee => employee.id !== loggedInEmployeeId);

    return (

        <>

            <PageHeader
                title="My Team"
                subtitle="Employees you can assign Leads to"
            />

            {!loading && reports.length === 0 && (
                <div className="alert alert-info">
                    No employees have been assigned to you yet. Ask an Administrator to
                    add employees to your team; until then you can only keep Leads for yourself.
                </div>
            )}

            <DataTable
                columns={columns}
                data={employees}
                loading={loading}
            />

        </>

    );
}
