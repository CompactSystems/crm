import { BrowserRouter, Routes, Route } from "react-router-dom";

import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import PublicLeadForm from "./pages/PublicLeadForm";

import Leads from "./pages/Leads";
import AddLead from "./pages/AddLead";
import EditLead from "./pages/EditLead";
import LeadDetails from "./pages/LeadDetails";

import Customers from "./pages/Customers";
import AddCustomer from "./pages/AddCustomer";
import EditCustomer from "./pages/EditCustomer";
import CustomerDetails from "./pages/CustomerDetails";

import Opportunities from "./pages/Opportunities";
import AddOpportunity from "./pages/AddOpportunity";
import EditOpportunity from "./pages/EditOpportunity";
import OpportunityDetails from "./pages/OpportunityDetails";

import FollowUps from "./pages/FollowUps";
import AddFollowUp from "./pages/AddFollowUp";
import EditFollowUp from "./pages/EditFollowUp";
import FollowUpDetails from "./pages/FollowUpDetails";

import MainLayout from "./layouts/MainLayout";
import ProtectedRoute from "./routes/ProtectedRoute";
import AdminRoute from "./routes/AdminRoute";
import ProspectsRoute from "./routes/ProspectsRoute";
import ManagerOrAdminRoute from "./routes/ManagerOrAdminRoute";
import ManagerRoute from "./routes/ManagerRoute";
import MyTeam from "./pages/MyTeam";
import ConvertCustomer from "./pages/ConvertCustomer";

import Employees from "./pages/Employees";
import AddEmployee from "./pages/AddEmployee";
import EditEmployee from "./pages/EditEmployee";
import ImportLeads from "./pages/ImportLeads";
import Reports from "./pages/Reports";
import FullReport from "./pages/FullReport";
import Backups from "./pages/Backups";
import ManagementSummary from "./pages/ManagementSummary";
import EmployeeActivity from "./pages/EmployeeActivity";
import EmailTemplates from "./pages/EmailTemplates";
import EmailSuppressions from "./pages/EmailSuppressions";
import EmailAccount from "./pages/EmailAccount";
import WhatsAppTemplates from "./pages/WhatsAppTemplates";
import WhatsAppConsent from "./pages/WhatsAppConsent";
import WhatsAppMessages from "./pages/WhatsAppMessages";
import Documents from "./pages/Documents";

import InProgress from "./pages/InProgress";
import Postponed from "./pages/Postponed";
import Dropped from "./pages/Dropped";
import Lost from "./pages/Lost";
import Unresponsive from "./pages/Unresponsive";
import Invalid from "./pages/Invalid";
import Inactive from "./pages/Inactive";
import LeadCategories from "./pages/LeadCategories";
import Prospects from "./pages/Prospects";
import ProspectDetails from "./pages/ProspectDetails";
import ProspectImport from "./pages/ProspectImport";
import ProspectImports from "./pages/ProspectImports";
import ConvertProspect from "./pages/ConvertProspect";


function App() {

    return (

        <BrowserRouter>

            <Routes>

                <Route
                    path="/"
                    element={<Login />}
                />

                {/* Public lead enquiry form - website "Request/Enquire"
                    button + brochure QR codes. Deliberately outside
                    ProtectedRoute: this is the one page in the app meant to
                    be reached without a CRM login. */}
                <Route
                    path="/request"
                    element={<PublicLeadForm />}
                />

                <Route
                    element={
                        <ProtectedRoute>
                            <MainLayout />
                        </ProtectedRoute>
                    }
                >

                    {/* Dashboard */}
                    <Route
                        path="/dashboard"
                        element={<Dashboard />}
                    />

                    {/* Prospects / Enrichment - administrators and employees only (the
                        backend refuses every other role). */}
                    <Route path="/prospects" element={<ProspectsRoute><Prospects /></ProspectsRoute>} />
                    <Route path="/prospects/import" element={<ProspectsRoute><ProspectImport /></ProspectsRoute>} />
                    <Route path="/prospects/imports" element={<ProspectsRoute><ProspectImports /></ProspectsRoute>} />
                    <Route path="/prospects/imports/:id" element={<ProspectsRoute><ProspectImports /></ProspectsRoute>} />
                    <Route path="/prospects/:id" element={<ProspectsRoute><ProspectDetails /></ProspectsRoute>} />
                    <Route path="/prospects/:id/convert" element={<ProspectsRoute><ConvertProspect /></ProspectsRoute>} />

                    {/* Leads */}
                    <Route
                        path="/leads"
                        element={<Leads />}
                    />

                    <Route
                        path="/leads/add"
                        element={<AddLead />}
                    />

                    <Route
                        path="/leads/:id"
                        element={<LeadDetails />}
                    />

                    <Route
                        path="/leads/edit/:id"
                        element={<EditLead />}
                    />

                    {/* Customers */}
                    <Route
                        path="/customers"
                        element={<Customers />}
                    />

                    <Route
                        path="/customers/add"
                        element={<AddCustomer />}
                    />

                    <Route
                        path="/customers/edit/:id"
                        element={<EditCustomer />}
                    />

                    <Route
                        path="/customers/:id"
                        element={<CustomerDetails />}
                    />

                    {/* Opportunities */}
                    <Route
                        path="/opportunities"
                        element={<Opportunities />}
                    />

                    <Route
                        path="/opportunities/add"
                        element={<AddOpportunity />}
                    />

                    <Route
                        path="/opportunities/edit/:id"
                        element={<EditOpportunity />}
                    />

                    <Route
                        path="/opportunities/:id"
                        element={<OpportunityDetails />}
                    />

                    {/* Follow Ups */}
                    <Route
                        path="/followups"
                        element={<FollowUps />}
                    />

                    <Route
                        path="/followups/add"
                        element={<AddFollowUp />}
                    />

                    <Route
                        path="/followups/edit/:id"
                        element={<EditFollowUp />}
                    />

                    <Route
                        path="/followups/:id"
                        element={<FollowUpDetails />}
                    />
                    <Route
                         path="/customers/convert/:id"
                        element={<ConvertCustomer />}
                    />
                    
                    <Route
                    path="/employees"
                    element={<AdminRoute><Employees /></AdminRoute>}
                    />
                    <Route
                    path="/employees/add"
                    element={<AdminRoute><AddEmployee /></AdminRoute>}
                    />
                    <Route
                    path="/employees/edit/:id"
                    element={<AdminRoute><EditEmployee /></AdminRoute>}
                    />
                    {/* Read-only team roster for Managers (the backend scopes it to their team). */}
                    <Route
                    path="/my-team"
                    element={<ManagerRoute><MyTeam /></ManagerRoute>}
                    />
                    <Route
                        path="/import-leads"
                        element={<AdminRoute><ImportLeads /></AdminRoute>}
                    />
                    <Route
                        path="/reports"
                        element={<AdminRoute><Reports /></AdminRoute>}
                    />
                    <Route
                        path="/full-report"
                        element={<AdminRoute><FullReport /></AdminRoute>}
                    />
                    <Route
                        path="/backups"
                        element={<AdminRoute><Backups /></AdminRoute>}
                    />
                    <Route
                        path="/management"
                        element={<ManagerOrAdminRoute><ManagementSummary /></ManagerOrAdminRoute>}
                    />
                    <Route
                        path="/activity"
                        element={<ManagerOrAdminRoute><EmployeeActivity /></ManagerOrAdminRoute>}
                    />
                    {/* Every user: their own sending mailbox (the OAuth flow returns here). */}
                    <Route
                        path="/email-account"
                        element={<EmailAccount />}
                    />
                    {/* Every user: manual Click to Chat messages from an
                        uploaded spreadsheet. The file stays in the browser; only
                        mobile numbers go to the backend, to check consent. */}
                    <Route
                        path="/whatsapp-messages"
                        element={<WhatsAppMessages />}
                    />
                    <Route
                        path="/email-templates"
                        element={<AdminRoute><EmailTemplates /></AdminRoute>}
                    />
                    <Route
                        path="/email-suppressions"
                        element={<AdminRoute><EmailSuppressions /></AdminRoute>}
                    />
                    <Route
                        path="/whatsapp-templates"
                        element={<AdminRoute><WhatsAppTemplates /></AdminRoute>}
                    />
                    <Route
                        path="/whatsapp-consent"
                        element={<AdminRoute><WhatsAppConsent /></AdminRoute>}
                    />
                    <Route
                        path="/documents"
                        element={<AdminRoute><Documents /></AdminRoute>}
                    />
                    <Route path="/lead-categories" element={<LeadCategories />} />
                    <Route path="/opportunities/in-progress" element={<InProgress />} />

                    <Route path="/opportunities/postponed" element={<Postponed />} />

                    <Route path="/dropped" element={<Dropped />} />

                    <Route path="/lost" element={<Lost />} />

                    <Route path="/unresponsive" element={<Unresponsive />} />

                    <Route path="/invalid" element={<Invalid />} />

                    <Route path="/inactive" element={<Inactive />} />




                </Route>

            </Routes>

        </BrowserRouter>

    );

}

export default App;