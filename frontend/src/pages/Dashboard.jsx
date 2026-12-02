import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import PageHeader from "../components/PageHeader";
import QuickActionCard from "../components/QuickActionCard";
import StatCard from "../components/StatCard";
import { getStatusColor } from "../components/ui/StatusBadge";
import LoadingState from "../components/ui/LoadingState";
import EmptyState from "../components/ui/EmptyState";
import { formatDateTime } from "../utils/formatDate";

import { getDashboardStats } from "../services/dashboardService";
import OpportunityAlerts from "../components/OpportunityAlerts";
import ProspectSummary from "../components/prospects/ProspectSummary";

export default function Dashboard() {

    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);

    const [stats, setStats] = useState({
        leads: 0,
        customers: 0,
        opportunities: 0,
        followups: 0
    });

    const [recentLeads, setRecentLeads] = useState([]);
    const [upcomingFollowUps, setUpcomingFollowUps] = useState([]);

    // Pending follow-ups dated before today: the five oldest and the exact
    // count (both absent from an older backend - treated as none).
    const [overdueFollowUps, setOverdueFollowUps] = useState([]);
    const [overdueFollowUpCount, setOverdueFollowUpCount] = useState(0);

    // The five main stages (NEW is retired - its opportunities count as
    // IN_PROGRESS).
    const [pipeline, setPipeline] = useState({
        IN_PROGRESS: 0,
        POSTPONED: 0,
        WON: 0,
        LOST: 0,
        DROPPED: 0
    });

    // Opportunities still in a stage that is not a main stage (historical
    // Unresponsive / Invalid, or a custom stage) - shown as a note, never as
    // extra pipeline stages, so no opportunity is left out.
    const [otherStages, setOtherStages] = useState({});

    // Of the IN_PROGRESS count: how many are at each sub-status. A
    // breakdown of that one card, not extra opportunities.
    const [inProgressBreakdown, setInProgressBreakdown] = useState({});

    const greeting = useMemo(() => {

        const hour = new Date().getHours();

        if (hour < 12) return "Good Morning";
        if (hour < 18) return "Good Afternoon";

        return "Good Evening";

    }, []);

    
const role = localStorage.getItem("role");
const employeeName =
    role === "ADMIN"
        ? "Administrator"
        : localStorage.getItem("employeeName") || "Employee";

    useEffect(() => {

        loadDashboard();

    }, []);

    async function loadDashboard() {

        try {

            const data = await getDashboardStats();

            setStats({
                leads: data.leads,
                customers: data.customers,
                opportunities: data.opportunities,
                followups: data.followUps
            });

            setRecentLeads(data.recentLeads || []);
            setUpcomingFollowUps(data.upcomingFollowUps || []);
            setOverdueFollowUps(data.overdueFollowUps || []);
            setOverdueFollowUpCount(data.overdueFollowUpCount || 0);
            setPipeline(data.pipeline || {});
            setOtherStages(data.otherStages || {});
            setInProgressBreakdown(data.inProgressBreakdown || {});

        }

        catch (err) {

            console.log(err);

        }

        finally {

            setLoading(false);

        }

    }

    function openFollowUp(item) {

        if (item.opportunityId) {

            navigate(`/opportunities/${item.opportunityId}`);

            return;

        }

        if (item.leadId) {

            navigate(`/leads/${item.leadId}`);

        }

    }

    if (loading) {

        return (

            <LoadingState
                className="text-center mt-5"
                message="Loading Dashboard..."
                size="3rem"
            />

        );

    }

    return (

    <>

        <PageHeader
            title={`${greeting}, ${employeeName}`}
            subtitle="Here's a quick overview of your CRM."
        />

        <OpportunityAlerts />

        <div className="row g-4">

            <div className="col-lg-3 col-md-6">

                <StatCard
                    title="Active Leads"
                    value={stats.leads}
                    icon="bi-person-lines-fill"
                    color="#2563eb"
                />

            </div>

            <div className="col-lg-3 col-md-6">

                <StatCard
                    title="Customers"
                    value={stats.customers}
                    icon="bi-people-fill"
                    color="#10b981"
                />

            </div>

            <div className="col-lg-3 col-md-6">

                <StatCard
                    title="Opportunities"
                    value={stats.opportunities}
                    icon="bi-briefcase-fill"
                    color="#f59e0b"
                />

            </div>

            <div className="col-lg-3 col-md-6">

                <StatCard
                    title="Follow Ups"
                    value={stats.followups}
                    icon="bi-calendar-check-fill"
                    color="#ef4444"
                />

            </div>

        </div>

        {(role === "ADMIN" || role === "EMPLOYEE") && <ProspectSummary />}

                {/* Quick Actions */}

<div className="card shadow-sm border-0 mt-4">

    <div className="card-header bg-white d-flex justify-content-between align-items-center">

        <h5 className="fw-bold mb-0">
            Quick Actions
        </h5>

        <span className="text-muted small">
            Frequently Used
        </span>

    </div>

    <div className="card-body">

        <div className="row g-3">

            <div className={role === "ADMIN" ? "col-lg-4 col-md-6" : "col-md-6"}>

                <QuickActionCard
                    icon="bi-person-plus-fill"
                    title="Add Lead"
                    onClick={() => navigate("/leads/add")}
                />

            </div>

            <div className={role === "ADMIN" ? "col-lg-4 col-md-6" : "col-md-6"}>

                <QuickActionCard
                    icon="bi-calendar-plus-fill"
                    title="Add Follow Up"
                    onClick={() => navigate("/followups/add")}
                />

            </div>

            {role === "ADMIN" && (

                <div className="col-lg-4 col-md-6">

                    <QuickActionCard
                        icon="bi-people-fill"
                        title="Employees"
                        onClick={() => navigate("/employees")}
                    />

                </div>

            )}

        </div>

    </div>

</div>

        {/* Recent Leads + Upcoming Follow Ups */}

        <div className="row mt-4">

            <div className="col-lg-7">

                <div className="card shadow-sm border-0 h-100">

                    <div className="card-header bg-white d-flex justify-content-between align-items-center">

                        <h5 className="fw-bold mb-0">

                            Recent Leads

                        </h5>

                        <button
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => navigate("/leads")}
                        >

                            View All

                        </button>

                    </div>

                    <div className="card-body">

                        <table className="table table-hover align-middle">

                            <thead>

                            <tr>

                                <th>Company</th>

                                <th>Contact</th>

                                <th>Status</th>

                            </tr>

                            </thead>

                            <tbody>

                            {

                                recentLeads.length === 0 ?

                                    <tr>

                                        <td colSpan="3">

                                            <EmptyState
                                                icon="bi-inbox"
                                                title="No Recent Leads"
                                                message="Start by creating your first lead."
                                                action={
                                                    <button
                                                        className="btn btn-primary"
                                                        onClick={() => navigate("/leads/add")}
                                                    >
                                                        Add Lead
                                                    </button>
                                                }
                                            />

                                        </td>

                                    </tr>

                                    :

                                    recentLeads.map((lead) => (

                                        <tr
                                            key={lead.id}
                                            style={{
                                                cursor: "pointer"
                                            }}
                                            onClick={() =>
                                                navigate(`/leads/${lead.id}`)
                                            }
                                        >

                                            <td className="fw-semibold">

                                                {lead.companyName}

                                            </td>

                                            <td>

                                                {lead.contactPerson}

                                            </td>

                                            <td>

                                                <span className="badge bg-primary">

                                                    {lead.leadStatus}

                                                </span>

                                            </td>

                                        </tr>

                                    ))

                            }

                            </tbody>

                        </table>

                    </div>

                </div>

            </div>

            <div className="col-lg-5">

                <div className="card shadow-sm border-0 h-100">

                    <div className="card-header bg-white d-flex justify-content-between align-items-center">

                        <h5 className="fw-bold mb-0">

                            Upcoming Follow Ups

                        </h5>

                        <button
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => navigate("/followups")}
                        >

                            View All

                        </button>

                    </div>

                    <div className="card-body">

                        {

                            upcomingFollowUps.length === 0 ?

                                <EmptyState
                                    icon="bi-calendar-x"
                                    title="No Upcoming Follow Ups"
                                    message="Everything is up to date."
                                />

                                :

                                upcomingFollowUps.map((item) => (

                                    <div
                                        key={item.id}
                                        className="border rounded p-3 mb-3 shadow-sm"
                                        style={{
                                            cursor: "pointer",
                                            transition: "0.2s"
                                        }}
                                        onClick={() => openFollowUp(item)}
                                    >

                                        <div className="fw-bold">

                                            {

                                                item.companyName ||

                                                "Unknown"

                                            }

                                        </div>

                                        <div className="text-muted small">

                                            {

                                                item.activityTypeName ||

                                                "Follow Up"

                                            }

                                        </div>

                                        <div className="mt-2">

                                            <span className="badge bg-light text-dark">

                                                {formatDateTime(item.scheduledDate)}

                                            </span>

                                        </div>

                                    </div>

                                ))

                        }

                    </div>

                </div>

            </div>

        </div>

        {/* Overdue Follow Ups - pending follow-ups dated before today (any
            opportunity stage), oldest first. A separate list, so they never
            take a place in Upcoming Follow Ups above. */}

        <div className="card shadow-sm border-0 mt-4" data-testid="overdue-followups">

            <div className="card-header bg-white d-flex justify-content-between align-items-center">

                <h5 className="fw-bold mb-0">

                    Overdue Follow Ups

                    {overdueFollowUpCount > 0 && (
                        <span className="badge bg-danger ms-2" data-testid="overdue-followups-count">
                            {overdueFollowUpCount}
                        </span>
                    )}

                </h5>

                <button
                    className="btn btn-sm btn-outline-primary"
                    onClick={() => navigate("/followups")}
                >

                    View All

                </button>

            </div>

            <div className="card-body">

                {

                    overdueFollowUps.length === 0 ?

                        <EmptyState
                            icon="bi-check2-circle"
                            title="No Overdue Follow Ups"
                            message="No pending follow-up is past its date."
                        />

                        :

                        <>

                            {overdueFollowUps.map((item) => (

                                <div
                                    key={item.id}
                                    className="border border-danger-subtle rounded p-3 mb-3 shadow-sm"
                                    style={{
                                        cursor: "pointer",
                                        transition: "0.2s"
                                    }}
                                    onClick={() => openFollowUp(item)}
                                    data-testid="overdue-followup"
                                >

                                    <div className="fw-bold">

                                        {item.companyName || "Unknown"}

                                    </div>

                                    <div className="text-muted small">

                                        {item.activityTypeName || "Follow Up"}

                                    </div>

                                    <div className="mt-2">

                                        <span className="badge bg-danger-subtle text-danger-emphasis">

                                            <i className="bi bi-exclamation-circle me-1"></i>

                                            Was due {formatDateTime(item.scheduledDate)}

                                        </span>

                                    </div>

                                </div>

                            ))}

                            {overdueFollowUpCount > overdueFollowUps.length && (

                                <div className="text-muted small" data-testid="overdue-followups-more">

                                    and {overdueFollowUpCount - overdueFollowUps.length} more - see View All

                                </div>

                            )}

                        </>

                }

            </div>

        </div>

                {/* Opportunity Pipeline */}

        <div className="card shadow-sm border-0 mt-4">

            <div className="card-header bg-white d-flex justify-content-between align-items-center">

                <h5 className="fw-bold mb-0">

                    Opportunity Pipeline

                </h5>

                <span className="text-muted small">

                    Current Sales Stages

                </span>

            </div>

            <div className="card-body">

                <div className="row g-3">

                    {

                        Object.entries(pipeline).map(([stage, count]) => (

                            <div
                                key={stage}
                                className="col-lg-4 col-md-6"
                            >

                                <div
                                    className="border rounded-4 p-3 h-100 shadow-sm"
                                    style={{
                                        transition: "0.25s",
                                        cursor: "default"
                                    }}
                                >

                                    <div className="d-flex justify-content-between align-items-center">

                                        <div>

                                            <div
                                                className="fw-semibold"
                                                style={{ fontSize: "0.95rem" }}
                                            >

                                                {stage.replaceAll("_", " ")}

                                            </div>

                                            <small className="text-muted">

                                                Opportunities

                                            </small>

                                            {stage === "IN_PROGRESS" && count > 0 && (

                                                <div className="small text-muted mt-1">

                                                    Quotation Sent: {inProgressBreakdown.QUOTATION_SENT || 0}
                                                    {" · "}
                                                    Negotiation: {inProgressBreakdown.NEGOTIATION || 0}
                                                    {" · "}
                                                    No sub-status: {inProgressBreakdown.NO_SUB_STATUS || 0}

                                                </div>

                                            )}

                                        </div>

                                        <span className={`badge bg-${getStatusColor(stage)} fs-6 px-3 py-2`}>

                                            {count}

                                        </span>

                                    </div>

                                </div>

                            </div>

                        ))

                    }

                </div>

                {Object.values(otherStages).some((count) => count > 0) && (

                    <div className="small text-muted mt-3" data-testid="other-stages-note">

                        Not in a main stage:{" "}
                        {[
                            ["UNRESPONSIVE", "Unresponsive"],
                            ["INVALID", "Invalid"],
                            ["CUSTOM", "Other (older custom stages)"],
                        ]
                            .filter(([key]) => (otherStages[key] || 0) > 0)
                            .map(([key, label]) => `${label}: ${otherStages[key]}`)
                            .join(" · ")}

                    </div>

                )}

            </div>

        </div>

    </>

    );

}