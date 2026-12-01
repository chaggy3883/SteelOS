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
//   stock          SteelOS's standard version
//   stock_edit     SteelOS's standard version, which the company can change
//   company        the company's own data or settings
// path — the screen it's done on (opened inside the company's instance).
//   'super-admin' means the Super Admin dashboard itself (no impersonation).
// codeWork — Hancock-only in code today: this item can't be fully set up for
//   another company until that part is made a per-company setting.

export const OWNER_LABELS = {
  steelos: 'SteelOS team',
  steelos_admin: 'SteelOS sets up, admin edits',
  admin: 'Company admin',
  admin_assist: 'Company admin, SteelOS assists',
  either: 'SteelOS or company admin',
};

export const KIND_LABELS = {
  custom: 'Custom',
  stock: 'Stock',
  stock_edit: 'Stock, editable',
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
        how: 'Fill this out with the customer at kickoff: legal name, address, phone, main contacts, the states/counties they bid in (sales tax), their payroll system, and the software they use today. Tax zones and the payroll integration are set up from it.',
        provides: 'Company details, tax jurisdictions, payroll provider',
      },
      {
        key: 'module_pack',
        label: 'Module pack for their subscription',
        owner: 'steelos', kind: 'company', path: 'super-admin',
        how: 'On the Super Admin dashboard, set the plan (Shop Fab, Full Fabrication, Erection Only or Enterprise Connect) and the extra modules they bought.',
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
        how: 'Upload their logo (also on the Super Admin dashboard row) and set the company name, colors and contact details.',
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
        label: 'Bill of lading',
        owner: 'steelos', kind: 'custom', path: '/admin?tab=letterhead',
        how: 'Build their BOL to match the one they use today.',
        provides: 'A current BOL',
      },
      {
        key: 'internal_docs',
        label: 'Internal documents (internal breakdown, reports)',
        owner: 'steelos', kind: 'stock', path: '/admin?tab=letterhead',
        how: 'Stock layout. Just check that their logo shows.',
      },
      {
        key: 'certified_payroll',
        label: 'Certified payroll (WH-347)',
        owner: 'steelos', kind: 'stock', path: '/certified-payroll',
        how: 'Add their logo. Ask whether they do prevailing-wage work and need a particular format.',
        codeWork: 'The reports tab is labeled "Hancock Reports" and follows Hancock\'s format.',
      },
      {
        key: 'stock_forms',
        label: 'Turnover review, scope review, customer statements, accounting reports',
        owner: 'steelos', kind: 'stock', path: '/admin?tab=letterhead',
        how: 'Stock forms. Check that their logo and company details show on each.',
      },
      {
        key: 'form_report_settings',
        label: 'Form & report settings',
        owner: 'steelos', kind: 'stock', path: '/admin?tab=form-report-settings',
        how: 'Leave the stock settings unless the customer asks for a change.',
      },
      {
        key: 'piece_labels',
        label: 'Piece QR labels',
        owner: 'steelos_admin', kind: 'custom', path: '/admin?tab=piece-labels',
        how: 'Set the label stock size their printer uses and what prints on each sticker. Print a test label with them.',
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
        how: 'Load their job cost codes.',
        provides: 'Their cost code list (Excel)',
        codeWork: 'The BID Worksheet line categories, their cost codes and default markups come from Hancock\'s estimate in code.',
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
        how: 'Stock catalog comes with every company. Show the admin how to add shapes, sizes and grades they carry.',
      },
      {
        key: 'spec_review',
        label: 'Spec review checklist',
        owner: 'either', kind: 'stock_edit', path: '/settings?tab=review-checklist',
        how: 'Load their spec review questions, or show the admin how to upload or edit them.',
        provides: 'Their spec/front-end review checklist, if they have one',
      },
    ],
  },
  {
    key: 'shop',
    title: 'Shop',
    fabOnly: true,
    items: [
      {
        key: 'shop_stations',
        label: 'Shop stations and routes',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin?tab=shop-stations',
        how: 'Set up their stations, the order pieces move through them, and which stations need a certification. The admin can add, change or delete them after.',
        provides: 'Their station list and normal piece route',
      },
      {
        key: 'shop_layout',
        label: '3D shop floor layout',
        owner: 'steelos_admin', kind: 'custom', path: '/admin?tab=shopfloor',
        how: 'Lay out their shop floor. The admin can edit it after.',
        provides: 'Shop floor drawing or photos with dimensions',
      },
      {
        key: 'service_schedules',
        label: 'Equipment service schedules',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin/service-schedules',
        how: 'Load the stock schedules. The admin can fully change them.',
        provides: 'Equipment list',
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
        owner: 'steelos_admin', kind: 'stock_edit', path: '/documents',
        how: 'Give them the stock folder set. They can change it.',
        codeWork: 'The folder list is Hancock\'s and is in code.',
      },
      {
        key: 'turnover_meeting',
        label: 'Turnover meeting (attendees and checklist)',
        owner: 'steelos_admin', kind: 'stock_edit', path: '/admin?tab=turnover-meeting',
        how: 'Load the stock attendees and checklist. They can change them.',
        codeWork: 'The default turnover checklist is Hancock\'s list in code.',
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
        label: 'PTO policies',
        owner: 'steelos', kind: 'company', path: '/admin/pto-policies',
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
        label: 'Sales commissions',
        owner: 'admin', kind: 'company', path: '/admin/commission-setup',
        how: 'The company admin sets commission rules and salesman rates.',
      },
      {
        key: 'tax_zones',
        label: 'Sales tax zones',
        owner: 'steelos', kind: 'company', path: '/admin?tab=tax',
        how: 'Set up from the jurisdictions in the company basic information file.',
        codeWork: 'The quarterly tax exposure report is labeled and calculated as "Hancock County Tax".',
      },
    ],
  },
  {
    key: 'integrations',
    title: 'Accounting & integrations',
    items: [
      {
        key: 'ach',
        label: 'ACH and bank setup',
        owner: 'admin_assist', kind: 'company', path: '/admin?tab=integrations',
        how: 'The company admin enters their own bank details. SteelOS staff never type bank or routing numbers. Help them through the screen if needed.',
      },
      {
        key: 'payroll_integration',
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

export const ALL_ONBOARDING_ITEMS = ONBOARDING_SECTIONS.flatMap((s) => s.items.map((i) => ({ ...i, section: s.key, fabOnly: !!s.fabOnly })));

export const itemState = (company, key) => company?.onboarding?.items?.[key] || { status: 'todo' };

// Done / total, where "Not needed" items drop out of the total.
export const onboardingProgress = (company) => {
  let done = 0;
  let total = 0;
  ALL_ONBOARDING_ITEMS.forEach((item) => {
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
