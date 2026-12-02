import { hasModule } from '@/lib/moduleEntitlement';

// The SteelOS onboarding checklist: everything that's company-specific when
// a new customer comes on board, who owns it, and where in the app it's done.
// Progress is stored on the Company record itself (Company.onboarding), which
// only the Super Admin dashboard edits. It's also the training guide for
// SteelOS staff, so each item says what to do, not just what it is.
//
// owner — who does it:
//   steelos        SteelOS team loads it (part of the onboarding fee)
//   steelos_admin  SteelOS sets it up, the company admin can fully edit it after
//   admin          the company admin's own job (SteelOS only trains them)
//   admin_assist   the company admin, SteelOS assists if needed
//   either         SteelOS or the company admin, whichever the customer prefers
// kind — what gets loaded:
//   custom         built for this company
//   stock          what SteelOS already has, kept as-is (nothing to build —
//                  just check it's there and shows their logo/name)
//   stock_edit     what SteelOS already has, which the company can change
//   company        the company's own data or settings
// path — the screen it's done on (opened inside the company's instance).
//   'super-admin' means the Super Admin dashboard itself (no impersonation).
// action — a button that does the step from the checklist ('stock_setup').
// modules — the plan modules the item needs (hasModule keys; all must be in
//   the company's plan). A section's modules apply to all its items. Items
//   outside the plan aren't shown or counted; when the plan is upgraded they
//   appear, flagged "Added with upgrade" (Company.onboarding.added_by_upgrade,
//   written by the Super Admin dashboard's plan change — recordPlanChange).
// codeWork — this item can't be fully set up for another company until that
//   part of the software is built.

export const OWNER_LABELS = {
  steelos: 'SteelOS team',
  steelos_admin: 'SteelOS sets up, admin edits',
  admin: 'Company admin',
  admin_assist: 'Company admin, SteelOS assists',
  either: 'SteelOS or company admin',
};

export const KIND_LABELS = {
  custom: 'Custom',
  stock: 'Stock — keep as-is',
  stock_edit: 'Stock — they can edit',
  company: 'Company data',
};

export const STATUS_OPTIONS = [
  { value: 'todo', label: 'Not started' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
  { value: 'na', label: 'Not needed' },
];

export const ONBOARDING_SECTIONS = [
  {
    key: 'account',
    title: 'Account & company basics',
    items: [
      {
        key: 'basic_info',
        label: 'Company basic information file',
        owner: 'steelos', kind: 'company', path: '/settings?tab=company',
        how: 'Fill this out with the customer at kickoff: legal name, address, phone, main contacts, home county sales tax, the states/counties they bid in, their payroll system, and the software they use today. Enter the company details and home county sales tax on Settings → Company; tax zones and the payroll integration are set up from it.',
        provides: 'Company details, home county tax rate, tax jurisdictions, payroll provider',
      },
      {
        key: 'module_pack',
        label: 'Module pack for their subscription',
        owner: 'steelos', kind: 'company', path: 'super-admin',
        how: 'On the Super Admin dashboard, set the plan (Shop Fab, Full Fabrication, Erection Only or Enterprise Connect) and the extra modules they bought.',
      },
      {
        key: 'stock_setup',
        label: 'Load the SteelOS stock setup',
        owner: 'steelos', kind: 'stock', path: null, action: 'stock_setup',
        how: 'Gives the company everything SteelOS already has, as-is: stock forms and reports, project folders, Project Handoff checklist, shop stations, BID Worksheet categories and markups, material catalog, roles, and the stock equipment service schedules. New companies get this automatically when created; press the button to load anything missing.',
      },
      {
        key: 'devices',
        label: 'Devices (shop tablets, kiosks)',
        owner: 'steelos_admin', kind: 'company', path: '/settings?tab=devices',
        how: 'Register each shop tablet and kiosk. After go-live the company admin manages them.',
        provides: 'How many tablets/kiosks and where they go',
      },
      {
        key: 'demo_data',
        label: 'Remove demo data',
        owner: 'steelos', kind: 'company', path: '/settings?tab=demo-data',
        how: 'Clear all demo data before go-live. Only the Sales Demo account keeps demo data.',
      },
    ],
  },
  {
    key: 'forms',
    title: 'Forms & branding',
    items: [
      {
        key: 'logo_branding',
        label: 'Logo and branding',
        owner: 'steelos', kind: 'custom', path: '/admin?tab=branding',
        how: 'Upload their logo (also on the Super Admin dashboard row) and set the company name, colors and contact details. Every stock form picks these up.',
        provides: 'Logo file (PNG or SVG), brand colors',
      },
      {
        key: 'proposal',
        label: 'Proposal layout and terms & conditions',
        owner: 'steelos', kind: 'custom', path: '/settings?tab=proposal-terms',
        how: 'Load their terms & conditions, exclusions and clarifications, and match the proposal to their current one.',
        provides: 'A current proposal and their T&Cs',
        codeWork: 'The proposal PDF layout is built to Hancock\'s proposal. Another company\'s layout needs its own template.',
      },
      {
        key: 'bol',
        modules: ['/shipping'],
        label: 'Bill of lading',
        owner: 'steelos', kind: 'custom', path: '/admin?tab=letterhead',
        how: 'Build their BOL to match the one they use today.',
        provides: 'A current BOL',
      },
      {
        key: 'internal_docs',
        label: 'Internal documents (internal breakdown, reports)',
        owner: 'steelos', kind: 'stock', path: '/admin?tab=letterhead',
        how: 'Stock — keep the SteelOS layout. Just check their logo shows.',
      },
      {
        key: 'certified_payroll',
        modules: ['/certified-payroll'],
        label: 'Certified payroll (WH-347)',
        owner: 'steelos', kind: 'stock', path: '/certified-payroll',
        how: 'Stock — keep the SteelOS WH-347 format (Certified Payroll → Our Reports). Just check their logo shows.',
      },
      {
        key: 'stock_forms',
        label: 'Turnover review and scope review',
        owner: 'steelos', kind: 'stock', path: '/admin?tab=letterhead',
        how: 'Stock — keep as-is. Check that their logo and company details show on each.',
      },
      {
        key: 'accounting_forms',
        modules: ['/accounting'],
        label: 'Customer statements and accounting reports',
        owner: 'steelos', kind: 'stock', path: '/admin?tab=letterhead',
        how: 'Stock — keep as-is. Check that their logo and company details show on each.',
      },
      {
        key: 'form_report_settings',
        label: 'Form & report settings',
        owner: 'steelos', kind: 'stock', path: '/admin?tab=form-report-settings',
        how: 'Stock — keep the SteelOS settings unless the customer asks for a change.',
      },
      {
        key: 'piece_labels',
        modules: ['/shop-fabrication'],
        label: 'Piece QR labels',
        owner: 'steelos_admin', kind: 'custom', path: '/admin?tab=piece-labels',
        how: 'Set the label stock size their printer uses and what prints on each sticker. Print a test label with them. The admin can change it later.',
        provides: 'Label printer model and label size',
      },
    ],
  },
  {
    key: 'estimating',
    title: 'Estimating',
    items: [
      {
        key: 'cost_codes',
        label: 'Cost codes',
        owner: 'steelos', kind: 'custom', path: '/admin/cost-codes',
        how: 'Load their job cost codes. The BID Worksheet categories and default markups are stock and stay as-is.',
        provides: 'Their cost code list (Excel)',
      },
      {
        key: 'shop_rates',
        label: 'Shop rates, field rates and delivery pricing',
        owner: 'admin', kind: 'company', path: '/admin/bid-worksheet-rates',
        how: 'The company admin keeps these up to date because they change often. Show them where they are.',
      },
      {
        key: 'cost_variables',
        label: 'Cost variables',
        owner: 'admin', kind: 'company', path: '/admin?tab=cost',
        how: 'The company admin sets and maintains these. Walk them through it.',
      },
      {
        key: 'vendors_customers',
        label: 'Vendor and customer list',
        owner: 'steelos', kind: 'custom', path: '/crm/directory',
        how: 'Load their current vendors and customers. They add more as they go.',
        provides: 'Vendor and customer list (Excel)',
      },
      {
        key: 'material_catalog',
        label: 'Material catalog',
        owner: 'admin', kind: 'stock_edit', path: '/admin/material-catalog',
        how: 'Stock — every company already has the SteelOS catalog. Show the admin how to add shapes, sizes and grades they carry.',
      },
      {
        key: 'spec_review',
        label: 'Spec review checklist',
        owner: 'either', kind: 'custom', path: '/settings?tab=review-checklist',
        how: 'Load their spec review questions, or show the admin how to upload or edit them.',
        provides: 'Their spec/front-end review checklist, if they have one',
      },
    ],
  },
  {
    key: 'shop',
    title: 'Shop',
    modules: ['/shop-fabrication'],
    items: [
      {
        key: 'shop_stations',
        label: 'Shop stations and routes',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin?tab=shop-stations',
        how: 'Starts with the six SteelOS stock stations. Adjust them to their shop: station names, the order pieces move through them, and which stations need a certification. The admin can add, change or delete them after.',
        provides: 'Their station list and normal piece route',
      },
      {
        key: 'station_rules',
        label: 'Station rules — inspections and certifications',
        owner: 'steelos', kind: 'custom', path: '/admin?tab=shop-stations',
        how: 'Walk the shop process with their shop manager and confirm, station by station, what a piece must pass before it can start there (stock: Paint needs a passed weld inspection) and which certification a worker needs (stock: Shot Blaster OSHA 10, Iron Worker Rigging). Set them on Admin → Shop Stations, then scan a piece that should be stopped and check the message explains why.',
        provides: 'Their QA hold points and which stations need certified workers',
      },
      {
        key: 'shop_layout',
        label: '3D shop floor layout',
        owner: 'steelos_admin', kind: 'custom', path: '/admin?tab=shopfloor',
        how: 'Lay out their shop floor. The admin can edit it after.',
        provides: 'Shop floor drawing or photos with dimensions',
      },
    ],
  },
  {
    key: 'field',
    title: 'Field & equipment',
    modules: ['/field-operations'],
    items: [
      {
        key: 'service_schedules',
        label: 'Equipment service schedules',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin/service-schedules',
        how: 'Stock — loaded with the stock setup. Check they\'re there; the admin can fully change them.',
      },
      {
        key: 'fleet_rigging',
        label: 'Fleet, cranes and rigging inventory',
        owner: 'admin', kind: 'company', path: '/field-operations',
        how: 'The company admin enters their trucks, cranes and rigging gear so inspections and service schedules can track them. Show them Field Operations.',
        provides: 'Equipment and rigging list',
      },
    ],
  },
  {
    key: 'projects',
    title: 'Project management',
    items: [
      {
        key: 'project_folders',
        label: 'Standard project folders',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin?tab=project-folders',
        how: 'Stock — every project gets the SteelOS folder set. The admin can rename, add or remove folders on Admin → Project Folders.',
      },
      {
        key: 'turnover_meeting',
        label: 'Turnover meeting (attendees and checklist)',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin?tab=turnover-meeting',
        how: 'The Project Handoff checklist is stock. Add their standard attendees; the admin can change the checklist on Admin → Turnover Meeting.',
        provides: 'Who attends their turnover meeting',
      },
      {
        key: 'meeting_mode',
        label: 'Meeting Mode',
        owner: 'admin', kind: 'company', path: '/admin?tab=meeting-mode',
        how: 'The company sets this up. Show them where it is.',
      },
    ],
  },
  {
    key: 'people',
    title: 'People & payroll',
    items: [
      {
        key: 'users_roles',
        label: 'Users, roles and permissions',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin?tab=roles',
        how: 'Start them on the stock roles and create their admin user. They can customize roles from there, down to a custom role per person.',
        provides: 'Who needs access and what they do',
      },
      {
        key: 'employees_certs',
        label: 'Employees and certifications',
        owner: 'admin', kind: 'company', path: '/admin/employees',
        how: 'The company admin enters employees and their certifications (OSHA 10, rigging and so on). Shop stations check these.',
      },
      {
        key: 'shift_times',
        label: 'Work schedules (shifts and lunch)',
        owner: 'admin', kind: 'company', path: '/admin/work-schedules',
        how: 'The company admin (or shop manager / HR admin) adds their schedules (start, end, lunch, grace minutes, lunch deduct), picks the company default and assigns employees. Show them the Late & Lunch Report and how to print it.',
      },
      {
        key: 'pto',
        modules: ['/admin/pto-policies'],
        label: 'PTO policies',
        owner: 'steelos', kind: 'custom', path: '/admin/pto-policies',
        how: 'Load their PTO policy.',
        provides: 'Their PTO policy',
      },
      {
        key: 'tm_rates',
        label: 'T&M labor rates',
        owner: 'admin', kind: 'company', path: '/admin/tm-labor-rates',
        how: 'The company admin sets these.',
      },
      {
        key: 'commissions',
        modules: ['/sales/dashboard'],
        label: 'Sales commissions',
        owner: 'admin', kind: 'company', path: '/admin/commission-setup',
        how: 'The company admin sets commission rules and salesman rates.',
      },
      {
        key: 'tax_zones',
        label: 'Sales tax zones',
        owner: 'steelos', kind: 'company', path: '/admin?tab=tax',
        how: 'Set up the tax zones for the jurisdictions in the company basic information file. Jobs in their home state with no zone use the home county rate from Settings → Company.',
      },
    ],
  },
  {
    key: 'integrations',
    title: 'Accounting & integrations',
    items: [
      {
        key: 'ach',
        modules: ['/accounting'],
        label: 'ACH and bank setup',
        owner: 'admin_assist', kind: 'company', path: '/admin?tab=integrations',
        how: 'The company admin enters their own bank details. SteelOS staff never type bank or routing numbers. Help them through the screen if needed.',
      },
      {
        key: 'payroll_integration',
        modules: ['/payroll/processing'],
        label: 'Payroll and accounting integrations',
        owner: 'admin_assist', kind: 'company', path: '/admin?tab=integrations',
        how: 'Find out which payroll and accounting systems they use (from the basic information file), then help connect them.',
        provides: 'Payroll and accounting system names',
      },
      {
        key: 'crm_import',
        label: 'CRM company list',
        owner: 'steelos', kind: 'custom', path: '/admin?tab=crm',
        how: 'Upload their company list from Excel.',
        provides: 'Company/contact list (Excel)',
      },
    ],
  },
  {
    key: 'previous_system',
    title: 'Bring data over from their previous system',
    items: [
      {
        key: 'prev_system',
        label: 'Which system they are coming from, and how much history',
        owner: 'steelos', kind: 'company', path: null,
        how: 'Find out what they run today (Tekla PowerFab, STRUMIS, FabTrol, spreadsheets or other) and how much history they want brought over — the customer decides; most want everything, open and closed jobs. Get Excel/CSV exports of each item below from that system. Customers and vendors are covered under Estimating and Integrations.',
        provides: 'Old system name and version, and Excel/CSV exports from it',
      },
      {
        key: 'prev_jobs',
        label: 'Jobs — open and closed (history)',
        owner: 'steelos', kind: 'company', path: '/projects',
        how: 'Bring over their jobs with job number, name, customer, contract amount, status and sequences. Open jobs first so work can continue; closed jobs for history if they want them.',
        provides: 'Job list export (open and closed)',
        codeWork: "The Excel import with column matching (saved per source system) isn't built yet — until it is, load this by hand or from the system's own Excel report.",
      },
      {
        key: 'prev_piece_lists',
        label: 'Piece and material lists for open jobs',
        owner: 'steelos', kind: 'company', path: '/detailer-imports',
        how: 'Easiest from the detailer: their KISS (.kss) or Tekla BOM files, which SteelOS already imports (Detailer Imports). Pieces get their own serial numbers and QR codes on import.',
        provides: 'KISS or BOM files for every open job from their detailer',
      },
      {
        key: 'prev_prices',
        label: 'Material price list and stock lengths',
        owner: 'steelos', kind: 'company', path: '/admin/material-catalog',
        how: 'Bring over their current material prices by shape and size, and the stock lengths they buy, so estimates price the same as before.',
        provides: 'Material price list export',
        codeWork: "The Excel import with column matching (saved per source system) isn't built yet — until it is, load this by hand or from the system's own Excel report.",
      },
      {
        key: 'prev_inventory',
        label: 'Inventory on hand',
        modules: ['/inventory'],
        owner: 'steelos', kind: 'company', path: '/inventory',
        how: 'Bring over stock and remnants on hand, with heat numbers for traceability. Count or spot-check against the floor before go-live.',
        provides: 'Inventory / remnant export with heat numbers',
        codeWork: "The Excel import with column matching (saved per source system) isn't built yet — until it is, load this by hand or from the system's own Excel report.",
      },
      {
        key: 'prev_purchase_orders',
        label: 'Open purchase orders',
        modules: ['/purchasing'],
        owner: 'steelos', kind: 'company', path: '/purchasing',
        how: 'Bring over purchase orders not fully received yet, so deliveries already on order can be received in SteelOS.',
        provides: 'Open purchase order export',
        codeWork: "The Excel import with column matching (saved per source system) isn't built yet — until it is, load this by hand or from the system's own Excel report.",
      },
      {
        key: 'prev_estimates',
        label: 'Estimate and bid history',
        owner: 'either', kind: 'company', path: '/estimating',
        how: 'If they want it: past bids with customer, amount, tons and won/lost, so win-rate and pricing history carry over. Ask — some only keep this in the old system.',
        provides: 'Bid / estimate history export',
        codeWork: "The Excel import with column matching (saved per source system) isn't built yet — until it is, load this by hand or from the system's own Excel report.",
      },
    ],
  },
  {
    key: 'golive',
    title: 'Training & go-live',
    items: [
      {
        key: 'admin_training',
        label: 'Train the company admin',
        owner: 'steelos', kind: 'company', path: null,
        how: 'Walk the admin through every item marked "Company admin" on this list so they know where each one lives.',
      },
      {
        key: 'go_live',
        label: 'Go-live sign-off',
        owner: 'steelos', kind: 'company', path: null,
        how: 'Review this list with the customer, confirm demo data is gone, and agree the go-live date.',
      },
    ],
  },
];

export const ALL_ONBOARDING_ITEMS = ONBOARDING_SECTIONS.flatMap((s) => s.items.map((i) => ({
  ...i,
  section: s.key,
  modules: [...(s.modules || []), ...(i.modules || [])],
})));
const ITEM_BY_KEY = new Map(ALL_ONBOARDING_ITEMS.map((i) => [i.key, i]));

// Is this item part of the company's plan? (Every module it needs is in it.)
export const itemInPlan = (company, itemOrKey) => {
  const item = typeof itemOrKey === 'string' ? ITEM_BY_KEY.get(itemOrKey) : ITEM_BY_KEY.get(itemOrKey?.key) || itemOrKey;
  return (item?.modules || []).every((m) => hasModule(company, m));
};

// Keys of every item in the company's plan.
export const planItemKeys = (company) => ALL_ONBOARDING_ITEMS.filter((i) => itemInPlan(company, i)).map((i) => i.key);

export const itemState = (company, key) => company?.onboarding?.items?.[key] || { status: 'todo' };

// Added to the checklist by a plan upgrade (and not done yet)?
export const addedByUpgrade = (company, key) => {
  const added = company?.onboarding?.added_by_upgrade?.[key];
  return added && itemState(company, key).status !== 'done' ? added : null;
};

// The Company.onboarding value after the plan changes from `before` to
// `after` (two copies of the company): items the new plan adds are recorded
// in added_by_upgrade with the plan and date. Items the new plan drops are
// just hidden — their progress is kept in case they come back.
export const recordPlanChange = (before, after, planLabel) => {
  const had = new Set(planItemKeys(before));
  const gained = planItemKeys(after).filter((k) => !had.has(k));
  const prev = before?.onboarding || {};
  if (!gained.length) return { onboarding: prev, gained };
  const at = new Date().toISOString();
  const added = { ...(prev.added_by_upgrade || {}) };
  gained.forEach((k) => { added[k] = { plan: planLabel || after?.subscription_plan || '', at }; });
  return { onboarding: { ...prev, added_by_upgrade: added }, gained };
};

// Done / total for the items in the company's plan, where "Not needed"
// items drop out of the total.
export const onboardingProgress = (company) => {
  let done = 0;
  let total = 0;
  ALL_ONBOARDING_ITEMS.forEach((item) => {
    if (!itemInPlan(company, item)) return;
    const { status } = itemState(company, item.key);
    if (status === 'na') return;
    total += 1;
    if (status === 'done') done += 1;
  });
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
};

// The next Company.onboarding value after one item changes.
export const withItemUpdate = (company, key, patch, userName) => {
  const prev = company?.onboarding || {};
  const before = itemState(company, key);
  const next = { ...before, ...patch };
  if (patch.status && patch.status !== before.status) {
    next.updated_by = userName || null;
    next.updated_at = new Date().toISOString();
    if (patch.status === 'done') { next.done_by = userName || null; next.done_at = next.updated_at; }
    else { delete next.done_by; delete next.done_at; }
  }
  return {
    ...prev,
    started_at: prev.started_at || new Date().toISOString(),
    items: { ...(prev.items || {}), [key]: next },
  };
};
