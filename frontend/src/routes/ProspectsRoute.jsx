import { Navigate } from "react-router-dom";

// Prospects / Enrichment is open to ADMIN and EMPLOYEE (the backend enforces
// the same rule in SecurityConfig and ProspectController); a Manager is sent
// back to the dashboard rather than onto a page whose calls would 403.
export default function ProspectsRoute({ children }) {

    const role = localStorage.getItem("role");

    if (role !== "ADMIN" && role !== "EMPLOYEE") {
        return <Navigate to="/dashboard" replace />;
    }

    return children;
}
