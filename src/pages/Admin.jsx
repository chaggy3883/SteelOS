import React, { useState, useEffect } from 'react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useSearchParams, Link, useLocation } from 'react-router-dom';
import { db } from '@/api/apiClient';
import { ShieldCheck, Users, ScrollText, Calculator, MapPin, Database, Plug, Loader2, Boxes, Palette, LayoutTemplate, Layers, Tags, Truck, Radar, Wrench, CalendarClock, Percent, DollarSign, UserCog, HardHat, Presentation, ClipboardCheck, Package, FileImage, Factory, Clock, FolderTree } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getEffectiveCompany, isAdminUser, isSuperAdmin, isImpersonating } from '@/lib/tenantContext';
import { hasModule } from '@/lib/moduleEntitlement';
import PageHeader from '@/components/ui/PageHeader';
import UserManagement from '@/components/admin/UserManagement';
import CostVariables from '@/components/admin/CostVariables';
import TaxZoneLookup from '@/components/admin/TaxZoneLookup';
import CRMSync from '@/components/admin/CRMSync';
import IntegrationsGateway from '@/components/admin/IntegrationsGateway';
import RoleManager from '@/components/admin/RoleManager';
import ShopFloorLayoutEditor from '@/components/admin/ShopFloorLayoutEditor';
import CompanyBrandingPanel from '@/components/admin/CompanyBrandingPanel';
import LetterheadManager from '@/components/admin/LetterheadManager';
import FormReportSettingsPanel from '@/components/admin/FormReportSettingsPanel';
import SteelCatalogPanel from '@/components/settings/SteelCatalogPanel';
import MeetingModeSettingsPanel from '@/components/admin/MeetingModeSettingsPanel';
import TurnoverMeetingSettingsPanel from '@/components/admin/TurnoverMeetingSettingsPanel';
import ProjectFoldersSettingsPanel from '@/components/admin/ProjectFoldersSettingsPanel';
import ShopStationsPanel from '@/components/admin/ShopStationsPanel';
import PieceLabelSettingsPanel from '@/components/admin/PieceLabelSettingsPanel';

const TABS = [
  { id: 'users', label: 'User Management', icon: Users, Component: UserManagement },
  { id: 'cost', label: 'Cost Variables', icon: Calculator, Component: CostVariables },
  { id: 'tax', label: 'Tax Zone Lookup', icon: MapPin, Component: TaxZoneLookup },
  { id: 'crm', label: 'CRM Sync', icon: Database, Component: CRMSync },
  { id: 'integrations', label: 'Integrations', icon: Plug, Component: IntegrationsGateway },
  { id: 'roles', label: 'Roles & Permissions', icon: ShieldCheck, Component: RoleManager, roles: ['admin', 'super_admin', 'hr_admin'] },
  // Fab-pack only — a shop floor to lay out only exists for a company whose
  // plan includes shop fabrication (see modulePacks.js).
  { id: 'shopfloor', label: '3D Shop Floor Layout', icon: Boxes, Component: ShopFloorLayoutEditor, modulePath: '/shop-fabrication' },
  // Fab-pack only, same gate as the floor layout — configurable stations +
  // per-piece routes (src/lib/shopStations.js) only mean something to a
  // company that runs shop stations.
  { id: 'shop-stations', label: 'Shop Stations & Routes', icon: Factory, Component: ShopStationsPanel, modulePath: '/shop-fabrication' },
  // Label stock size + fields for piece stickers (Project → Pieces → Print
  // labels). Full admin only.
  { id: 'piece-labels', label: 'Piece Labels', icon: Tags, Component: PieceLabelSettingsPanel },
  // hr_admin needs this alongside full admin — it's also where the default
  // new-hire equipment kit policy lives (issuedAssetsApi.js), an HR-owned
  // setting, not just branding.
  { id: 'branding', label: 'Company Settings', icon: Palette, Component: CompanyBrandingPanel, roles: ['admin', 'super_admin', 'hr_admin'] },
  { id: 'letterhead', label: 'Company Letterhead', icon: FileImage, Component: LetterheadManager },
  { id: 'form-report-settings', label: 'Form & Report Settings', icon: LayoutTemplate, Component: FormReportSettingsPanel },
  { id: 'meeting-mode', label: 'Meeting Mode', icon: Presentation, Component: MeetingModeSettingsPanel, modulePath: '/meeting-mode' },
  { id: 'turnover-meeting', label: 'Turnover Meeting', icon: ClipboardCheck, Component: TurnoverMeetingSettingsPanel },
  // Standard job folders every project starts with (stock list, editable).
  { id: 'project-folders', label: 'Project Folders', icon: FolderTree, Component: ProjectFoldersSettingsPanel },
  // Fab-pack only — steel stock inventory categories don't apply to an
  // Erector-only company with no shop material to catalog.
  { id: 'steel-catalog', label: 'Steel Inventory Catalog', icon: Layers, Component: SteelCatalogPanel, modulePath: '/inventory' },
];

// Standalone routed pages (not query-param tabs) that still belong in the
// Admin nav — rendered as Link items alongside the tab buttons above. Most
// require full admin (see hasLinkAccess), but a link can opt into a narrower
// `roles` allowlist the same way TABS above can — PTO Policies also admits
// hr_admin/payroll_admin, since it's an HR-owned configuration, not a
// platform-admin one.
const NAV_LINKS = [
  { path: '/audit-trail', label: 'Audit Trail', icon: ScrollText },
  { path: '/admin/employees', label: 'Employees', icon: UserCog },
  { path: '/admin/cost-codes', label: 'Cost Codes', icon: Tags },
  // Bid Worksheet reference data — hourly rate defaults (feeds TakeoffEngine's
  // rate pre-fill and LEED surcharge) plus the Delivery Pricing tiers (feeds
  // its freight mileage calculator), merged into one page that took over
  // Delivery Pricing's old slot. Admitted alongside full admin the same way
  // Material Catalog admits estimator below; tier editing itself stays
  // admin-only inside the page.
  { path: '/admin/bid-worksheet-rates', label: 'Bid Worksheet Default Rates', icon: Truck, roles: ['estimator'] },
  { path: '/admin/intelligence-rules', label: 'Intelligence Rules', icon: Radar },
  { path: '/admin/service-schedules', label: 'Equipment Service Schedules', icon: Wrench },
  { path: '/admin/pto-policies', label: 'PTO Policies', icon: CalendarClock, roles: ['hr_admin', 'payroll_admin'] },
  // Shift times + lunch per employee, and the late / long-lunch report.
  { path: '/admin/work-schedules', label: 'Work Schedules', icon: Clock, roles: ['hr_admin', 'shop_manager'] },
  { path: '/admin/commission-setup', label: 'Sales Commission Setup', icon: DollarSign },
  { path: '/admin/salesman-rates', label: 'Salesman Commission Rates', icon: Percent, roles: ['hr_admin', 'payroll_admin'] },
  { path: '/admin/tm-labor-rates', label: 'T&M Labor Rates', icon: HardHat, roles: ['hr_admin', 'payroll_admin'] },
  // Material catalog (shapes, sizes + saved weights, grades, IRONSIGHT steel
  // catalog) — admin / super_admin only. Estimators add sizes and first
  // weights from the takeoffs instead (materialCatalogAccess.js).
  { path: '/admin/material-catalog', label: 'Material Catalog', icon: Package },
];

export default function Admin() {
  useDocumentTitle('SteelOS — Admin Panel');
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const requestedTab = searchParams.get('tab') || 'users';
  const setActiveTab = (id) => setSearchParams({ tab: id });
  const [currentUser, setCurrentUser] = useState(null);
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    db.auth.me().then(u => { setCurrentUser(u); setLoading(false); }).catch(() => setLoading(false));
    getEffectiveCompany().then(setCompany).catch(() => setCompany(null));
  }, []);

  if (loading) return (
    <div className="flex items-center justify-center h-96">
      <Loader2 className="w-8 h-8 text-primary animate-spin" />
    </div>
  );

  const userRoles = currentUser?.roles || [];
  const normalizedRoles = userRoles.map(r => String(r).toLowerCase());
  const isAdmin = isAdminUser(currentUser);

  const isPlatformOperatorView = isSuperAdmin(currentUser) && !isImpersonating();

  // Most tabs require full admin access. A tab can opt into a narrower
  // `roles` allowlist (case-insensitive) to also admit users who aren't
  // full admins — e.g. hr_admin viewing only "Roles & Permissions". A tab
  // can additionally opt into a `modulePath` — a fab/erect-pack-only tab
  // stays hidden even from a full admin whose company's plan doesn't
  // include that module (see modulePacks.js).
  const hasTabAccess = (tab) => {
    const roleOk = isAdmin || (tab.roles || []).some(r => normalizedRoles.includes(r.toLowerCase()));
    if (!roleOk) return false;
    if (!tab.modulePath) return true;
    return hasModule(company, tab.modulePath) || isPlatformOperatorView;
  };
  const visibleTabs = TABS.filter(hasTabAccess);
  const visibleNavLinks = NAV_LINKS.filter(hasTabAccess);

  if (visibleTabs.length === 0 && visibleNavLinks.length === 0) return (
    <div className="flex flex-col items-center justify-center h-96 gap-3">
      <ShieldCheck className="w-12 h-12 text-muted-foreground" />
      <h2 className="text-lg font-semibold">Admin Access Required</h2>
      <p className="text-sm text-muted-foreground">You need administrator privileges to access this module.</p>
    </div>
  );

  const activeTabObj = visibleTabs.find(t => t.id === requestedTab) || visibleTabs[0];
  const Active = activeTabObj?.Component;

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <PageHeader title="Admin & System Configuration" subtitle="Centralized master control panel for SteelOS" />
      <div className="flex gap-1 border-b border-border mb-6 overflow-x-auto scrollbar-thin">
        {visibleTabs.map(tab => {
          const Icon = tab.icon;
          return (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className={cn('flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap',
                activeTabObj?.id === tab.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              <Icon className="w-4 h-4" />{tab.label}
            </button>
          );
        })}
        {visibleNavLinks.map(link => {
          const Icon = link.icon;
          return (
            <Link key={link.path} to={link.path}
              className={cn('flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap',
                location.pathname === link.path ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              <Icon className="w-4 h-4" />{link.label}
            </Link>
          );
        })}
      </div>
      {Active && <Active />}
    </div>
  );
}