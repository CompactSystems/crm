import { Navigate } from "react-router-dom";

// UX guard for the Manager-only "My Team" page. The backend is the source of
// truth: GET /api/employees is scoped to the caller's own team by
// AccessControlService (EMPLOYEE_VIEW), so this page can never show more than
// the Manager is authorized to see even if the guard were bypassed.
export default function ManagerRoute({ children }) {

    const role = localStorage.getItem("role");

    if (role !== "MANAGER") {
        return <Navigate to="/dashboard" replace />;
    }

    return children;
}
