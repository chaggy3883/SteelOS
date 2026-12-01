import { ListChecks, Calculator, TrendingUp, History, Plus, FolderKanban, FileEdit, Factory, Truck, DollarSign, Activity, PackageCheck, CalendarClock, AlertTriangle, Clock, Users } from 'lucide-react';
import { db } from '@/api/apiClient';

export const ALL_MODULES = [
  { path: '/', label: 'Dashboard' },
  { path: '/estimating', label: 'Estimating' },
  { path: '/estimating/analytics', label: 'Historical Analytics' },
  { path: '/estimating/spec-review', label: 'Front-End Spec Review' },
  { path: '/projects', label: 'Projects' },
  { path: '/intelligence', label: 'Intelligence' },
  { path: '/intelligence-signals', label: 'Intelligence Signals' },
  { path: '/crm', label: 'CRM' },
  { path: '/purchasing', label: 'Purchasing' },
  { path: '/purchasing/module', label: 'Procurement Module' },
  { path: '/purchasing/receiving-kiosk', label: 'Receiving Kiosk' },
  { path: '/inventory', label: 'Inventory' },
  { path: '/production', label: 'Production' },
  { path: '/shop-fabrication', label: 'Shop Fabrication' },
  { path: '/shop-operations', label: 'Shop Operations' },
  { path: '/detailer-imports', label: 'Detailer Imports' },
  { path: '/material-optimization', label: 'Material Optimization' },
  { path: '/shop-floor-command-center', label: 'Shop Floor Command Center' },
  { path: '/shipping', label: 'Shipping' },
  { path: '/quality', label: 'Quality' },
  { path: '/quality/kpi-builder', label: 'KPI Builder' },
  { path: '/safety', label: 'Safety' },
  { path: '/documents', label: 'Documents' },
  { path: '/rfis', label: 'RFIs' },
  { path: '/submittals', label: 'Submittals' },
  { path: '/accounting', label: 'Accounting' },
  { path: '/reports', label: 'Reports' },
  { path: '/legal', label: 'Legal & Contracts' },
  { path: '/portal/login', label: 'External Gateways (Portal)' },
  { path: '/users', label: 'Users' },
  { path: '/settings', label: 'Settings' },
  { path: '/admin', label: 'Admin Panel' },
  { path: '/audit-trail', label: 'Audit Trail' },
  { path: '/admin/commission-setup', label: 'Sales Commission Setup' },
  { path: '/admin/salesman-rates', label: 'Salesman Commission Rates' },
  { path: '/admin/pto-policies', label: 'PTO Policies' },
  { path: '/admin/work-schedules', label: 'Work Schedules' },
  { path: '/human-resources', label: 'Human Resources' },
  { path: '/payroll/hours', label: 'Hours at a Glance' },
  { path: '/executive-analytics', label: 'Executive Analytics' },
  { path: '/employee-center', label: 'Employee Center' },
  { path: '/super-admin/dashboard', label: 'Super Admin Dashboard' },
  { path: '/system-integrations', label: 'System Integrations' },
  { path: '/field-operations', label: 'Field Operations' },
  { path: '/field-operations/rigging-inspection', label: 'Rigging Inspection' },
  { path: '/field-operations/equipment-service', label: 'Equipment Service' },
  { path: '/meeting-mode', label: 'Meeting Mode' },
  { path: '/sales/dashboard', label: 'Salesman Dashboard' },
];

// Every widget shares the same minW/minH floor (2x2) so the resize handle
// behaves identically no matter which tile a user is dragging — no widget
// gets a smaller minimum than any other.
const WIDGET_MIN_W = 2;
const WIDGET_MIN_H = 2;

export const WIDGET_LIBRARY = [
  { id: 'bid_list', name: 'Bid List', category: 'estimator', icon: ListChecks, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 3, description: 'Recent bids with status', route: '/estimating' },
  { id: 'active_bids_count', name: 'Active Bids', category: 'estimator', icon: Calculator, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Count of in-progress bids', route: '/estimating' },
  { id: 'bid_win_rate', name: 'Bid Win %', category: 'estimator', icon: TrendingUp, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Win rate percentage', route: '/estimating/analytics' },
  { id: 'bid_pricing_hold', name: 'Bid Follow-Up Due', category: 'estimator', icon: AlertTriangle, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Submitted bids approaching or past their 21-day follow-up window with no decision logged', route: '/estimating' },
  { id: 'bid_history', name: 'Bid History', category: 'estimator', icon: History, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Won/lost/submitted trends', route: '/estimating/analytics' },
  { id: 'quick_add_bid', name: 'Quick Add Bid', category: 'estimator', icon: Plus, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Fast bid creation form', route: '/estimating' },
  { id: 'active_projects', name: 'Active Projects', category: 'pm', icon: FolderKanban, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 3, description: 'Project status overview', route: '/projects' },
  { id: 'change_orders', name: 'Change Orders', category: 'pm', icon: FileEdit, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Approval pipeline', route: '/rfis' },
  { id: 'fab_progress', name: 'Fab Progress', category: 'pm', icon: Factory, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 4, defaultH: 2, description: 'Fabrication progress bars', route: '/production' },
  { id: 'shipments_calendar', name: 'Shipments', category: 'pm', icon: Truck, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 3, description: 'Upcoming shipment schedule', route: '/shipping' },
  { id: 'invoiced_vs_remaining', name: 'Invoiced vs Remaining', category: 'pm', icon: DollarSign, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Billing status by project', route: '/accounting' },
  { id: 'project_health_summary', name: 'Active Project Health Summary', category: 'pm', icon: Activity, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Project ID, status, and tonnage health', route: '/projects' },
  { id: 'change_order_pipeline', name: 'Change Order Pipeline', category: 'pm', icon: FileEdit, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'COs grouped by workflow status', route: '/projects' },
  { id: 'shipments_calendar_widget', name: 'Logistics & Shipments Calendar', category: 'pm', icon: Truck, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 3, description: 'Upcoming trailer dispatch dates', route: '/shipping' },
  { id: 'buyout_variance_widget', name: 'Buyout Financial Variance', category: 'pm', icon: DollarSign, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Budgeted vs actual procurement spend', route: '/purchasing/module' },
  { id: 'pending_requisition_approvals_widget', name: 'Pending Requisition Approvals', category: 'pm', icon: Activity, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Requisitions awaiting executive approval', route: '/purchasing/module' },
  { id: 'material_received_tracker_widget', name: 'Material Received Tracker', category: 'pm', icon: PackageCheck, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Recent receiving log status by PO', route: '/purchasing/receiving-kiosk' },
  { id: 'interviews_calendar', name: 'Interviews', category: 'hr', icon: CalendarClock, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 3, description: 'Upcoming candidate interview schedule', route: '/human-resources' },
  { id: 'pto_requests_widget', name: 'Pending Time Off', category: 'hr', icon: Clock, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 3, description: 'Time-off requests awaiting approval', route: '/human-resources' },
  { id: 'employee_headcount_widget', name: 'Employee & Candidate Summary', category: 'hr', icon: Users, minW: WIDGET_MIN_W, minH: WIDGET_MIN_H, defaultW: 2, defaultH: 2, description: 'Active employee count and candidate pipeline by stage', route: '/human-resources' },
];

export const BUILTIN_ROLES = [
  { name: 'admin', label: 'Admin', is_system: true, description: 'Full system access', allowed_modules: ['*'], allowed_widgets: ['*'] },
  { name: 'estimator', label: 'Estimator', is_system: true, description: 'Estimating, BID Worksheet, CRM', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/estimating', '/estimating/analytics', '/estimating/spec-review', '/projects', '/crm', '/intelligence', '/intelligence-signals', '/documents', '/rfis', '/submittals', '/portal/login'], allowed_widgets: ['bid_list', 'active_bids_count', 'bid_win_rate', 'bid_pricing_hold', 'bid_history', 'quick_add_bid'] },
  { name: 'project_manager', label: 'Project Manager', is_system: true, description: 'Job Tracking, Change Orders, Logistics, Billing', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/projects', '/production', '/shipping', '/field-operations', '/field-operations/rigging-inspection', '/field-operations/equipment-service', '/accounting', '/documents', '/rfis', '/submittals', '/reports', '/payroll/hours', '/intelligence-signals', '/meeting-mode', '/portal/login'], allowed_widgets: ['active_projects', 'change_orders', 'fab_progress', 'shipments_calendar', 'invoiced_vs_remaining', 'project_health_summary', 'change_order_pipeline', 'shipments_calendar_widget', 'pending_requisition_approvals_widget', 'material_received_tracker_widget'] },
  { name: 'purchasing_agent', label: 'Purchasing Agent', is_system: true, description: 'Purchasing & vendor management', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/purchasing', '/purchasing/module', '/purchasing/receiving-kiosk', '/crm', '/inventory', '/portal/login'], allowed_widgets: ['buyout_variance_widget', 'pending_requisition_approvals_widget'] },
  { name: 'shop_manager', label: 'Shop Manager', is_system: true, description: 'Production & quality oversight', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/production', '/quality', '/safety', '/inventory', '/shop-operations', '/shop-floor-command-center', '/detailer-imports', '/field-operations', '/field-operations/rigging-inspection', '/field-operations/equipment-service', '/payroll/hours', '/admin/work-schedules', '/intelligence-signals', '/meeting-mode'], allowed_widgets: ['fab_progress'] },
  { name: 'inspector', label: 'Inspector', is_system: true, description: 'Quality inspection', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/quality', '/documents', '/shop-fabrication'], allowed_widgets: [] },
  { name: 'warehouse_clerk', label: 'Warehouse Clerk', is_system: true, description: 'Inventory & shipping', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/inventory', '/shipping'], allowed_widgets: ['shipments_calendar'] },
  // Scope matches the researched HR access model: full master data access
  // (Users, Human Resources), restricted payroll/compensation (Payroll
  // Setup, Garnishments, 401k — not Accounting/GL), recruitment/ATS and
  // time & attendance (both live inside /human-resources), and scoped
  // audit/compliance (the Audit Log tab inside /human-resources — see
  // HumanResources.jsx — not the company-wide /audit-trail page, which
  // stays admin/super_admin only).
  //
  // No /accounting: Accounting.jsx's own TAB_ROLES comment confirms
  // hr_admin/payroll_admin see zero usable tabs there today — pure nav
  // clutter, not a real feature, so cutting it is a bug fix, not a
  // regression. No /quality/kpi-builder: its metric areas (kpiMetrics.js's
  // AREAS) are safety/quality/production/equipment/shipping only — nothing
  // HR-specific — and employee_certifications/training-cert data is already
  // surfaced directly on /human-resources's own Safety Radar tab, so
  // nothing HR-relevant is hidden behind Quality & Safety.
  //
  // '/admin' IS kept, deliberately deviating from the literal researched
  // list (which didn't name it) — ground-truthing against Admin.jsx found
  // it's the load-bearing gateway for several tools Admin.jsx's OWN
  // per-tab `roles` allowlist already scopes to hr_admin specifically, each
  // with its own justifying comment there: the 'roles' tab (Roles &
  // Permissions), the 'branding' tab ("hr_admin needs this alongside full
  // admin — it's also where the default new-hire equipment kit policy
  // lives"), and the Salesman Commission Rates / T&M Labor Rates
  // NAV_LINKS (commissionAccess.js: "payroll_admin and hr_admin both need
  // to maintain compensation records as part of normal HR/payroll
  // duties"). None of those are standalone routes reachable any other way,
  // so dropping '/admin' would have silently broken all of them — unlike
  // /accounting, they ARE real, currently-used hr_admin features.
  // '/admin/pto-policies' is added on top as an explicit direct shortcut
  // (see the new NavBar.jsx Payroll-group entry) — PTO Policies was
  // already reachable via the Admin Panel tile before this change, but the
  // researched model called it out by name, so it also gets a one-click
  // path from the Payroll menu.
  { name: 'hr_admin', label: 'HR Admin', is_system: true, description: 'Employee master data, recruitment, time & attendance, and payroll compensation records', allowed_modules: ['/', '/employee-center', '/users', '/human-resources', '/admin', '/admin/pto-policies', '/admin/work-schedules', '/payroll/setup', '/payroll/garnishments', '/payroll/401k-contributions', '/portal/login'], allowed_widgets: ['interviews_calendar', 'pto_requests_widget', 'employee_headcount_widget'] },
  { name: 'payroll_admin', label: 'Payroll Admin', is_system: true, description: 'Payroll and personnel compensation records', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/accounting', '/human-resources', '/payroll/hours', '/payroll/setup', '/payroll/processing', '/payroll/garnishments', '/payroll/401k-contributions', '/admin/salesman-rates', '/certified-payroll', '/portal/login'], allowed_widgets: ['interviews_calendar'] },
  { name: 'president', label: 'President', is_system: true, description: 'Executive visibility', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/estimating', '/estimating/analytics', '/estimating/spec-review', '/projects', '/crm', '/accounting', '/reports', '/executive-analytics', '/admin', '/legal', '/intelligence-signals', '/meeting-mode', '/portal/login'], allowed_widgets: ['bid_list', 'active_bids_count', 'bid_history', 'active_projects', 'invoiced_vs_remaining', 'pending_requisition_approvals_widget'] },
  { name: 'ceo', label: 'CEO', is_system: true, description: 'Executive visibility', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/estimating', '/estimating/analytics', '/estimating/spec-review', '/projects', '/crm', '/accounting', '/reports', '/executive-analytics', '/admin', '/legal', '/intelligence-signals', '/meeting-mode', '/portal/login'], allowed_widgets: ['bid_list', 'active_bids_count', 'bid_history', 'active_projects', 'invoiced_vs_remaining', 'pending_requisition_approvals_widget'] },
  { name: 'finance_department', label: 'Finance Department', is_system: true, description: 'Financial review access', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/accounting', '/estimating', '/estimating/analytics', '/estimating/spec-review', '/reports', '/executive-analytics', '/intelligence-signals', '/meeting-mode', '/portal/login'], allowed_widgets: ['bid_list', 'active_bids_count', 'bid_history', 'invoiced_vs_remaining'] },
  // No /human-resources: Controller is an accounting role (month-end close,
  // cost accounting) with payroll approve/lock authority (see
  // payrollApprovalAccess.js) — that doesn't extend to editing employee HR
  // records (ATS, employee files, emergency contacts), which stays with
  // hr_admin/payroll_admin.
  { name: 'controller', label: 'Controller', is_system: true, description: 'Month-end close, budgeting, cash management, and cost accounting oversight', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder', '/accounting', '/payroll/hours', '/payroll/setup', '/payroll/processing', '/certified-payroll', '/reports', '/executive-analytics', '/intelligence-signals', '/meeting-mode'], allowed_widgets: ['invoiced_vs_remaining', 'buyout_variance_widget', 'pending_requisition_approvals_widget'] },
  { name: 'user', label: 'General User', is_system: true, description: 'Basic dashboard access', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder','/documents', '/inventory'], allowed_widgets: [] },
  { name: 'super_admin', label: 'Super Admin', is_system: true, description: 'Platform operator — cross-tenant support access, no home tenant', allowed_modules: ['/super-admin/dashboard', '/employee-center', '/audit-trail'], allowed_widgets: [] },
  { name: 'Maintenance_Manager', label: 'Maintenance Manager', is_system: true, description: 'Exclusive write access to the Field Operations fleet, repair, and rigging ledgers', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder', '/field-operations', '/field-operations/rigging-inspection', '/field-operations/equipment-service'], allowed_widgets: [] },
  { name: 'salesman', label: 'Salesman', is_system: true, description: 'Personal sales pipeline, commission tracking, and RFI/CO/addenda visibility on projects they sold', allowed_modules: ['/', '/employee-center', '/quality/kpi-builder', '/sales/dashboard', '/projects', '/crm', '/portal/login'], allowed_widgets: [] },
];

export function isModuleAllowed(path, allowedModules) {
  if (allowedModules.includes('*')) return true;
  return allowedModules.includes(path);
}

export function isWidgetAllowed(widgetId, allowedWidgets) {
  if (allowedWidgets.includes('*')) return true;
  return allowedWidgets.includes(widgetId);
}

export function getWidgetById(id) {
  return WIDGET_LIBRARY.find(w => w.id === id);
}

// Native CSS grid layout (see src/pages/Dashboard.jsx) — every widget starts
// at the baseline 1x1 footprint; users size up to 2x2/3x2 via the per-widget
// size-snap tray in edit mode. No x/y pixel positioning: items just flow in
// array order through a plain `grid-cols-4` container, which is what makes
// this consistent across different machines/screen sizes (the thing
// react-grid-layout's JS-calculated pixel positioning was not).
export function getDefaultLayout(widgetIds) {
  return widgetIds.map((id) => {
    const w = getWidgetById(id);
    if (!w) return null;
    return { i: id, size: '1x1' };
  }).filter(Boolean);
}

export function normalizeRoleName(roleName) {
  if (!roleName) return 'user';
  const normalized = String(roleName).toLowerCase().trim();
  const aliases = {
    'system_administrator': 'admin',
    'demo_admin': 'admin',
    'demo admin': 'admin',
    'demo-admin': 'admin',
    'projectmanager': 'project_manager',
    'project manager': 'project_manager',
    'project-manager': 'project_manager',
    'purchasingagent': 'purchasing_agent',
    'purchasing agent': 'purchasing_agent',
    'purchasing-agent': 'purchasing_agent',
    'shopmanager': 'shop_manager',
    'shop manager': 'shop_manager',
    'shop-manager': 'shop_manager',
    // BUILTIN_ROLES.name for this one is 'Maintenance_Manager' (mixed case,
    // as explicitly specified), but this function always lowercases its
    // input first — this alias maps that lowercased form back to the exact
    // stored casing so getUserPermissions' `r.name === normalizedRole` match
    // actually succeeds instead of silently granting zero permissions.
    'maintenance_manager': 'Maintenance_Manager',
    'maintenance manager': 'Maintenance_Manager',
    'maintenance-manager': 'Maintenance_Manager',
  };
  return aliases[normalized] || normalized;
}

// Accepts a single role name or an array of role names (multi-role users) and
// returns the UNION of every matching role's allowed modules/widgets.
export async function getUserPermissions(roleNames) {
  const names = Array.isArray(roleNames) ? roleNames : [roleNames];
  const modules = new Set();
  const widgets = new Set();

  for (const roleName of names) {
    const normalizedRole = normalizeRoleName(roleName);
    const builtin = BUILTIN_ROLES.find(r => r.name === normalizedRole);
    if (builtin) {
      builtin.allowed_modules.forEach(m => modules.add(m));
      builtin.allowed_widgets.forEach(w => widgets.add(w));
      continue;
    }
    try {
      const custom = await db.entities.CustomRole.filter({ role_name: normalizedRole }, '-created_date', 1);
      if (custom.length > 0) {
        (custom[0].allowed_modules || ['/']).forEach(m => modules.add(m));
        (custom[0].allowed_widgets || []).forEach(w => widgets.add(w));
      }
    } catch (e) {}
  }

  if (modules.size === 0) modules.add('/');
  return { modules: Array.from(modules), widgets: Array.from(widgets) };
}

// Union of every matching CUSTOM role's granular_permissions across all of
// the user's role names (see permissionCatalog.js). Builtin roles never
// contribute anything here — their access is fully expressed by
// allowed_modules/allowed_widgets — so this only surfaces something for a
// role backed by a CustomRole record that has granular_permissions set.
export async function getUserGranularPermissions(roleNames) {
  const names = Array.isArray(roleNames) ? roleNames : [roleNames];
  const permissions = new Set();

  for (const roleName of names) {
    const normalizedRole = normalizeRoleName(roleName);
    if (BUILTIN_ROLES.some(r => r.name === normalizedRole)) continue;
    try {
      const custom = await db.entities.CustomRole.filter({ role_name: normalizedRole }, '-created_date', 1);
      (custom[0]?.granular_permissions || []).forEach(p => permissions.add(p));
    } catch (e) {}
  }

  return Array.from(permissions);
}

export async function getAllRoles() {
  const builtin = BUILTIN_ROLES.map(r => ({ value: r.name, label: r.label, color: 'bg-blue-500/10 text-blue-500' }));
  try {
    const custom = await db.entities.CustomRole.filter({ is_active: true }, '-created_date', 50);
    const customRoles = custom.map(r => ({ value: r.role_name, label: r.label, color: 'bg-indigo-500/10 text-indigo-500' }));
    return [...builtin, ...customRoles];
  } catch (e) {
    return builtin;
  }
}