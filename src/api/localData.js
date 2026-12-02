import { stubSignatureHash, verifyPin } from '@/lib/hrSecurity';
import { encodeFormulaPin } from '@/lib/pinFormula';
import { isEmployeeActive, DEACTIVATION_MESSAGE } from '@/lib/employeeAuth';
import { SHAPE_CLASSES } from '@/data/steelShapeSelector';
import { SERVICE_SCHEDULE_SEEDS } from '@/lib/serviceScheduleSeedData';
import { buildShopStationConfig, inspectionGateBlock } from '@/lib/shopStations';
import { weekLockViolation, isDayLocked, DAYS as WEEK_DAYS } from '@/lib/workSchedules';
import { LEGACY_RIGGING_CATEGORY_MAP } from '@/lib/riggingAssetTypes';
import MATERIAL_CATALOG_SEED from '@/data/materialCatalogSeed.json';
import { checkCatalogWrite } from '@/lib/materialCatalogRoles';
import { HANCOCK_PROPOSAL_TERMS_TEXT } from '@/lib/hancockProposalTermsContent';
import { createUploadedFileId, saveUploadedFile, makeUploadedFileRef } from '@/lib/uploadedFileStore';
import { assignPieceIdentity, maxPieceSerialSeq } from '@/lib/pieceIdentity';
import { isDbPersistenceReady, hasIndexedDbBackend, getDbString, setDbString } from '@/api/dbPersistence';

export const STORAGE_KEY = 'steelos_local_db_v1';
// Exported so AuthContext's cross-tab `storage` listener can filter events to
// exactly this key instead of reacting to every unrelated localStorage write
// (dark-mode toggle, etc.) — see AuthContext.jsx.
export const AUTH_STORAGE_KEY = 'steelos_auth_state';
// One-time hand-off for the "you were logged out because your account was
// deactivated" message: db.auth.me() sets this the instant it detects a
// forced logout, then a full-page redirect lands on Login.jsx, which reads
// and clears it. This is a UI message relay ONLY — the actual liveness check
// always re-reads the employees record fresh (see isEmployeeActive callers
// below), so this key is never treated as a source of truth for access.
const DEACTIVATION_MESSAGE_KEY = 'steelos_deactivation_message';

export const getAndClearDeactivationMessage = () => {
  const storage = getStorage();
  const message = storage.getItem(DEACTIVATION_MESSAGE_KEY);
  if (message) storage.removeItem(DEACTIVATION_MESSAGE_KEY);
  return message;
};

// Same one-time hand-off contract as the deactivation message above, but for
// AuthContext's cross-tab session guard: a background tab that detects (via
// the `storage` event) that the browser's session now belongs to a different
// user than what it last rendered flags this before forcing a redirect to
// /login, so Login.jsx can explain why the tab just bounced there.
const SESSION_SWITCHED_MESSAGE_KEY = 'steelos_session_switched_message';

export const flagSessionSwitchedMessage = (message) => {
  getStorage().setItem(SESSION_SWITCHED_MESSAGE_KEY, message);
};

export const getAndClearSessionSwitchedMessage = () => {
  const storage = getStorage();
  const message = storage.getItem(SESSION_SWITCHED_MESSAGE_KEY);
  if (message) storage.removeItem(SESSION_SWITCHED_MESSAGE_KEY);
  return message;
};
const fallbackStorage = (() => {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };
})();

const getStorage = () => {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return fallbackStorage;
};

const createId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const toLowerCase = (value) => String(value || '').toLowerCase();

const slugifyMaterialCode = (code) => String(code || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-');

// One-time load of the cleaned master material catalog (shape types + their
// size/grade options) into the seed store — same "only fills an empty
// collection" contract as every other seeded entity (see migrateStore).
// size_options/grade_options link to their MaterialShapeType via shape_type_id,
// resolved here from the seed file's shared shape_code rather than stored
// redundantly on every child row.
// Seed ids stay exactly as first shipped for Hancock (material-shape-w, …);
// every other company gets the same ids with its own prefix, so a company's
// stored rows and its virtual seed rows (see withCatalogSeed) line up by id.
const catalogIdPrefix = (companyId) => (companyId === 'company-hancock' ? '' : `${slugifyMaterialCode(companyId)}-`);

const buildMaterialCatalogSeedData = (now, companyId = 'company-hancock') => {
  const p = catalogIdPrefix(companyId);
  const shapeTypes = MATERIAL_CATALOG_SEED.shape_types.map((s) => ({
    id: `${p}material-shape-${slugifyMaterialCode(s.shape_code)}`,
    company_id: companyId,
    shape_code: s.shape_code,
    description: s.description,
    category: s.category,
    is_active: s.is_active !== false,
    created_by: 'system-seed',
    created_date: now,
    updated_date: now,
  }));

  const shapeTypeIdByCode = new Map(shapeTypes.map((s) => [s.shape_code, s.id]));

  const sizeOptions = MATERIAL_CATALOG_SEED.size_options
    .filter((s) => shapeTypeIdByCode.has(s.shape_code))
    .map((s) => ({
      id: `${p}material-size-${slugifyMaterialCode(s.shape_code)}-${s.sort_order}`,
      company_id: companyId,
      shape_type_id: shapeTypeIdByCode.get(s.shape_code),
      size_value: s.size_value,
      sort_order: s.sort_order,
      is_active: true,
      created_date: now,
      updated_date: now,
    }));

  const gradeOptions = MATERIAL_CATALOG_SEED.grade_options
    .filter((g) => shapeTypeIdByCode.has(g.shape_code))
    .map((g) => ({
      id: `${p}material-grade-${slugifyMaterialCode(g.shape_code)}-${g.sort_order}`,
      company_id: companyId,
      shape_type_id: shapeTypeIdByCode.get(g.shape_code),
      grade_value: g.grade_value,
      sort_order: g.sort_order,
      is_active: true,
      created_date: now,
      updated_date: now,
    }));

  return { MaterialShapeType: shapeTypes, MaterialSizeOption: sizeOptions, MaterialGradeOption: gradeOptions };
};

const buildSteelCatalogSeedData = (now, companyId = 'company-hancock') => SHAPE_CLASSES.flatMap((cls) =>
  cls.sizes.map((size) => ({
    id: `${catalogIdPrefix(companyId)}steel-catalog-${cls.value}-${size}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
    item_id: `STL-${cls.value.replace(/\s+/g, '').toUpperCase()}-${size.replace(/[^A-Z0-9]/gi, '')}`,
    company_id: companyId,
    shape_class: cls.value,
    size_designation: size,
    is_custom: false,
    created_date: now,
    updated_date: now
  }))
);

const buildSeedData = () => {
  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const certExpiredDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const certExpiringSoonDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const certValidDate = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const scheduleStartThisWeek = new Date(Date.now()).toISOString().slice(0, 10);
  const scheduleEndThisWeek = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const scheduleStartNextMonth = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const scheduleEndNextMonth = new Date(Date.now() + 35 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  return {
    User: [
      {
        id: 'user-admin',
        email: 'admin@steelos.dev',
        password: 'password123',
        roles: ['admin', 'super_admin'],
        full_name: 'Demo Admin',
        is_active: true,
        company_id: 'company-hancock',
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-estimator',
        email: 'estimator@steelos.dev',
        password: 'password123',
        roles: ['estimator'],
        full_name: 'Demo Estimator',
        is_active: true,
        company_id: 'company-hancock',
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-pm',
        email: 'projectmanager@steelos.dev',
        password: 'password123',
        roles: ['project_manager'],
        full_name: 'Demo Project Manager',
        is_active: true,
        company_id: 'company-hancock',
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-purchasing',
        email: 'purchasing@steelos.dev',
        password: 'password123',
        roles: ['purchasing_agent'],
        full_name: 'Demo Purchasing Agent',
        is_active: true,
        company_id: 'company-hancock',
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-super-admin',
        email: 'superadmin@steelos.dev',
        password: 'password123',
        roles: ['super_admin'],
        full_name: 'Platform Super Admin',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-hancock-controller',
        email: 'controller@hancocksteel.com',
        password: 'password123',
        roles: ['finance_department'],
        full_name: 'Hancock Controller',
        company_id: 'company-hancock',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-hancock-estimator',
        email: 'estimator@hancocksteel.com',
        password: 'password123',
        roles: ['estimator'],
        full_name: 'Hancock Estimator',
        company_id: 'company-hancock',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-hancock-pm',
        email: 'pm@hancocksteel.com',
        password: 'password123',
        roles: ['project_manager'],
        full_name: 'Hancock PM',
        company_id: 'company-hancock',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-hancock-hr',
        email: 'hr@hancocksteel.com',
        password: 'password123',
        roles: ['hr_admin'],
        full_name: 'Hancock HR Director',
        company_id: 'company-hancock',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-hancock-shop',
        email: 'shop@hancocksteel.com',
        password: 'password123',
        roles: ['shop_foreman'],
        full_name: 'Hancock Shop Manager',
        company_id: 'company-hancock',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-hancock-salesman',
        email: 'salesman@hancocksteel.com',
        password: 'password123',
        roles: ['salesman'],
        // Ties this login to Casey Nguyen (employee-1, is_salesman: true) so
        // the "mine only" scoping in GlobalSearchPalette/salesDashboardData
        // (Project/Bid.salesman_id === user.employee_id) has real data to
        // filter against — see project-harbor/bid-1001 below.
        employee_id: 'employee-1',
        full_name: 'Casey Nguyen',
        company_id: 'company-hancock',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-steelrise-admin',
        email: 'frank@steelrise.local',
        password: 'password123',
        // Plain 'admin', deliberately NOT 'super_admin' — super_admin's own
        // (non-impersonating) operator session gets the isPlatformOperatorView
        // bypass (see AppLayout.jsx and friends), which would defeat the reason
        // this tenant exists: seeing SteelOS_Erect pack gating apply with
        // nothing else muddying the result. 'admin' still bypasses ROLE-level
        // gating (rbacConfig) the same way admin@steelos.dev does for Hancock,
        // so nav reflects the company's pack only.
        roles: ['admin'],
        full_name: 'Frank Morrison',
        company_id: 'company-steelrise',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'user-ridgeline-admin',
        email: 'morgan@ridgelinefab.local',
        password: 'password123',
        // Plain 'admin', same reasoning as user-steelrise-admin above — a
        // non-impersonating super_admin session bypasses pack gating
        // entirely, which would defeat the reason this tenant exists: seeing
        // SteelOS_ShopFab pack gating apply with nothing else muddying the
        // result.
        roles: ['admin'],
        full_name: 'Morgan Reyes',
        company_id: 'company-ridgeline',
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    Company: [
      {
        id: 'company-hancock',
        name: 'Hancock Steel',
        company_code: 'hancock',
        company_type: 'structural_steel_fabricator',
        address: '813 E Bigelow Avenue',
        city: 'Findlay',
        state: 'OH',
        zip: '45840',
        phone: '419-424-1217',
        // Hancock's home-county sales tax (Settings > Company) — the
        // fallback for a taxed Ohio bid whose ZIP has no tax zone yet.
        home_tax_county: 'Hancock',
        home_tax_state: 'OH',
        home_tax_rate: 0.0675,
        logo_url: '',
        // Real Hancock certification/proposal defaults, from the reference
        // proposal template — not every company using SteelOS is AISC
        // certified, so aisc_certified gates the badge in the PDF header.
        aisc_certified: true,
        aisc_badge_url: '',
        proposal_validity_days: 7,
        terms_last_updated_date: '2025-03-12',
        // Enterprise Connect — Hancock's seed data spans both shop fabrication
        // and field erection (fleet, rigging, jobsite receiving), so it needs
        // every module pack bundles. See src/lib/modulePacks.js.
        subscription_plan: 'Enterprise_Connect',
        subscription_status: 'Active',
        brand_color_hex: '#2563eb',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'company-arlington',
        name: 'Arlington Fab',
        company_code: 'arlington',
        company_type: 'miscellaneous_metals',
        city: 'Arlington',
        state: 'TX',
        logo_url: '',
        // Fabricator pack only — deliberately narrower than Hancock so the two
        // demo tenants exercise different module-pack gates (no Field
        // Operations/rigging/equipment-service; see modulePacks.js).
        subscription_plan: 'SteelOS_Fab',
        subscription_status: 'Active',
        brand_color_hex: '#dc2626',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'company-steelrise',
        name: 'SteelRise Erection',
        company_code: 'steelrise',
        company_type: 'steel_erector',
        city: 'Pittsburgh',
        state: 'PA',
        logo_url: '',
        // Erector pack only — the mirror image of Arlington's Fab-only pack,
        // so Fab-only and Erect-only workflows each have their own demo
        // tenant and testing one never disrupts the other. See modulePacks.js.
        subscription_plan: 'SteelOS_Erect',
        subscription_status: 'Active',
        brand_color_hex: '#ea580c',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'company-ridgeline',
        name: 'Ridgeline Fabricators',
        company_code: 'ridgeline',
        company_type: 'structural_steel_fabricator',
        city: 'Canton',
        state: 'OH',
        logo_url: '',
        // Shop Fab pack — the new, smallest tier: shop-floor + estimating/PM
        // only, none of BACK_OFFICE_MODULES (no Accounting/Legal/Reports/
        // Payroll/HR/Purchasing/Quality/Safety). Its own demo tenant so this
        // pack has a real, testable end-to-end path. See modulePacks.js
        // PACKS.SHOP_FAB.
        subscription_plan: 'SteelOS_ShopFab',
        subscription_status: 'Active',
        brand_color_hex: '#059669',
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    // Hancock's (company-hancock's) OWN real "Standard Terms & Conditions of
    // Sale" (12 articles), seeded as native structured text (see
    // hancockProposalTermsContent.js) directly onto Hancock's specific
    // company_id below rather than left as an empty placeholder waiting for
    // an admin to upload a file. This row is Hancock's actual, proprietary
    // legal content — it must never be treated as shared/default content for
    // any other company_id. Every other tenant (including any newly created
    // one) has zero rows here and starts from ProposalTermsPanel.jsx's empty
    // state, prompting that company's own admin to upload their own terms.
    CompanyProposalTerms: [
      {
        id: 'terms-hancock-standard',
        company_id: 'company-hancock',
        document_name: 'Standard Terms & Conditions of Sale',
        file_url: '',
        body_text: HANCOCK_PROPOSAL_TERMS_TEXT,
        sort_order: 1,
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    // The 5 broad codes are the general-purpose master list a real project
    // would pick from going forward (surfaced in TimeEntryPanel/credit_card_expenses'
    // cost-code pickers). The 7 granular codes below them exist because
    // demoDataSeeder.js's JobCostLedgerEntry/EquipmentUsageLog seed data
    // already posts against those exact strings (see its own comments) —
    // without a matching master row here, Job Cost Detail's cost-code
    // breakdown (src/lib/jobCostEngine.js) would show those real seeded
    // dollars under a description-less orphan code instead of a real,
    // described one. Purely additive — no seeded amount anywhere changes.
    CostCode: [
      { id: 'cost-code-delivery', company_id: 'company-hancock', code_name: 'DELIVERY', description: 'Freight and mileage to jobsite', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-labor', company_id: 'company-hancock', code_name: 'LABOR', description: 'Shop and field labor', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-materials', company_id: 'company-hancock', code_name: 'MATERIALS', description: 'Raw steel and consumables', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-equipment', company_id: 'company-hancock', code_name: 'EQUIPMENT', description: 'Owned/rented equipment usage', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-subcontractor', company_id: 'company-hancock', code_name: 'SUBCONTRACTOR', description: 'Subcontracted scope', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-lab-fab', company_id: 'company-hancock', code_name: 'LAB-FAB', description: 'Shop fabrication labor', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-lab-erect', company_id: 'company-hancock', code_name: 'LAB-ERECT', description: 'Field erection labor', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-lab-001', company_id: 'company-hancock', code_name: 'LAB-001', description: 'Payroll-posted labor (legacy default code)', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-mat-stl', company_id: 'company-hancock', code_name: 'MAT-STL', description: 'Structural steel material draw', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-sub-erect', company_id: 'company-hancock', code_name: 'SUB-ERECT', description: 'Erection subcontractor billing', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-eqp-crane', company_id: 'company-hancock', code_name: 'EQP-CRANE', description: 'Crane and rigging equipment', is_active: true, created_date: now, updated_date: now },
      { id: 'cost-code-eqp-001', company_id: 'company-hancock', code_name: 'EQP-001', description: 'Equipment usage — job-assigned default code', is_active: true, created_date: now, updated_date: now }
    ],
    DeliveryPricingTier: [
      { id: 'delivery-tier-1', company_id: 'company-hancock', min_miles: 0, max_miles: 25, cost_per_trip: 750, created_date: now, updated_date: now },
      { id: 'delivery-tier-2', company_id: 'company-hancock', min_miles: 25, max_miles: 50, cost_per_trip: 1200, created_date: now, updated_date: now },
      { id: 'delivery-tier-3', company_id: 'company-hancock', min_miles: 50, max_miles: 75, cost_per_trip: 1650, created_date: now, updated_date: now },
      { id: 'delivery-tier-4', company_id: 'company-hancock', min_miles: 75, max_miles: 100, cost_per_trip: 2100, created_date: now, updated_date: now },
      { id: 'delivery-tier-5', company_id: 'company-hancock', min_miles: 100, max_miles: 125, cost_per_trip: 2550, created_date: now, updated_date: now }
    ],
    SalesCommissionConfig: [
      {
        id: 'config-1',
        company_id: 'company-hancock',
        commission_enabled: true,
        default_commission_rate: 5,
        default_commission_rate_description: 'Percent (%)',
        commission_calc_method: 'profit_percent',
        flat_rate_amount: null,
        per_salesman_override: true,
        payment_trigger: 'on_payment_received',
        next_payroll_cycle: true,
        allow_salesmen_see_pipeline: true,
        default_dashboard_widgets: ['pipeline', 'my_projects', 'commission', 'recent_rfis', 'change_orders', 'addenda', 'quick_stats'],
        created_by: 'admin',
        created_date: now,
      },
    ],
    SalesmanCommissionRate: [
      {
        id: 'rate-1',
        company_id: 'company-hancock',
        salesman_id: 'employee-1',
        rate: 5,
        effective_date: now.slice(0, 10),
        end_date: null,
        created_date: now,
      },
    ],
    // Seeded as configurable rules, not hardcoded alerts — each mirrors a
    // signal the app already needs (see src/lib/intelligenceRuleEngine.js for
    // the candidate-metric builder each entity_watched value maps to).
    IntelligenceRule: [
      {
        id: 'intel-rule-bid-pricing-hold',
        company_id: 'company-hancock',
        rule_name: 'Bid pricing past hold window',
        description: 'Flags active bids whose quoted pricing has aged past the company’s pricing hold window (default 21 days).',
        entity_watched: 'Bid',
        condition: { field: 'days_old', operator: '>', threshold: 21 },
        severity: 'warning',
        is_active: true,
        notify_roles: ['estimator', 'admin'],
        source: 'manual',
        approval_status: 'approved',
        created_date: now,
        updated_date: now
      },
      {
        id: 'intel-rule-project-health',
        company_id: 'company-hancock',
        rule_name: 'Project health score below threshold',
        description: 'Flags active projects whose health score has dropped below a healthy range.',
        entity_watched: 'Project',
        condition: { field: 'health_score', operator: '<', threshold: 60 },
        severity: 'critical',
        is_active: true,
        notify_roles: ['project_manager', 'admin'],
        source: 'manual',
        approval_status: 'approved',
        created_date: now,
        updated_date: now
      },
      {
        id: 'intel-rule-dwell-time',
        company_id: 'company-hancock',
        rule_name: 'Station dwell time bottleneck',
        description: 'Flags shop stations where average dwell time is running well over the target minutes for that operation.',
        entity_watched: 'Piece',
        condition: { field: 'dwell_variance_pct', operator: '>', threshold: 25 },
        severity: 'warning',
        is_active: true,
        notify_roles: ['shop_manager'],
        source: 'manual',
        approval_status: 'approved',
        created_date: now,
        updated_date: now
      },
      {
        id: 'intel-rule-equipment-inspection',
        company_id: 'company-hancock',
        rule_name: 'Rigging/equipment inspection overdue',
        description: 'Flags heavy equipment and rigging inspections past their expiration date.',
        entity_watched: 'Equipment',
        condition: { field: 'days_until_expiration', operator: '<=', threshold: 0 },
        severity: 'critical',
        is_active: true,
        notify_roles: ['Maintenance_Manager', 'admin'],
        source: 'manual',
        approval_status: 'approved',
        created_date: now,
        updated_date: now
      },
      {
        id: 'intel-rule-job-cost-overrun',
        company_id: 'company-hancock',
        rule_name: 'Job cost exceeding estimate',
        description: 'Flags cost codes where job-to-date hours exceed the winning bid’s estimate by 15% or more.',
        entity_watched: 'JobCost',
        condition: { field: 'overrun_pct', operator: '>=', threshold: 15 },
        severity: 'warning',
        is_active: true,
        notify_roles: ['project_manager', 'controller'],
        source: 'manual',
        approval_status: 'approved',
        created_date: now,
        updated_date: now
      },
      {
        id: 'intel-rule-cert-expiring',
        company_id: 'company-hancock',
        rule_name: 'Certification expiring soon',
        description: 'Flags employee certifications and training expiring within 30 days.',
        entity_watched: 'Certification',
        condition: { field: 'days_until_expiration', operator: '<=', threshold: 30 },
        severity: 'info',
        is_active: true,
        notify_roles: ['hr_admin'],
        source: 'manual',
        approval_status: 'approved',
        created_date: now,
        updated_date: now
      },
      {
        id: 'intel-rule-ai-suggested-example',
        company_id: 'company-hancock',
        rule_name: 'Bid margin trending below plan',
        description: 'Suggested rule watching for bids priced with an unusually thin margin percentage — not yet reviewed.',
        entity_watched: 'Bid',
        condition: { field: 'days_old', operator: '>', threshold: 10 },
        severity: 'info',
        is_active: false,
        notify_roles: [],
        source: 'ai_suggested',
        approval_status: 'pending_review',
        ai_suggestion_rationale: 'Demonstrates the AI-authored review queue — requires explicit admin approval before it can be activated.',
        created_date: now,
        updated_date: now
      }
    ],
    Customer: [
      {
        id: 'customer-acme',
        name: 'Acme Construction',
        customer_type: 'general_contractor',
        primary_contact: 'Jordan Lee',
        email: 'jordan@acme.com',
        city: 'Austin',
        state: 'TX',
        is_active: true,
        portal_enabled: true,
        portal_email: 'portal@acmeconstruction.com',
        portal_password: 'portal123',
        created_date: now,
        updated_date: now
      },
      {
        id: 'customer-peak',
        name: 'Peak Steel',
        customer_type: 'subcontractor',
        primary_contact: 'Mina Patel',
        email: 'mina@peak.com',
        city: 'Denver',
        state: 'CO',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'customer-steelrise-apex',
        company_id: 'company-steelrise',
        name: 'Apex Development Co',
        customer_type: 'general_contractor',
        primary_contact: 'Dana Whitfield',
        email: 'dana@apexdevelopment.example',
        city: 'Pittsburgh',
        state: 'PA',
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    Project: [
      {
        id: 'project-harbor',
        company_id: 'company-hancock',
        name: 'Harbor Tower',
        project_number: 'JOB-26-008',
        customer_id: 'customer-acme',
        customer_name: 'Acme Construction',
        status: 'active',
        execution_status: 'Prefabrication',
        is_archived: false,
        // Kept consistent with the seeded 'co-1' change order below
        // (Approved, cost_impact 18000): change_orders_to_date and
        // contract_value must already reflect it, the same as
        // syncProjectChangeOrderMetrics would compute at runtime.
        original_contract: 1250000,
        change_orders_to_date: 18000,
        contract_value: 1268000,
        total_invoiced_to_date: 420000,
        remaining_project_balance: 848000,
        estimated_tons: 280,
        fabricated_tons: 92,
        drawing_release_date: '2026-07-10',
        detailer_crm_link: 'https://crm.local/detailer/harbor',
        erector_crm_link: 'https://crm.local/erector/harbor',
        field_mobilization_date: '2026-08-01',
        crane_setup_date: '2026-08-05',
        erection_progress: 24,
        salesman_id: 'employee-1',
        created_date: now,
        updated_date: now
      },
      {
        id: 'project-peak',
        company_id: 'company-hancock',
        name: 'Peak Distribution Center',
        project_number: 'JOB-26-014',
        customer_id: 'customer-peak',
        customer_name: 'Peak Steel',
        status: 'active',
        execution_status: 'Prefabrication',
        is_archived: false,
        original_contract: 640000,
        change_orders_to_date: 0,
        contract_value: 640000,
        total_invoiced_to_date: 0,
        remaining_project_balance: 640000,
        estimated_tons: 140,
        fabricated_tons: 0,
        // Deliberately no salesman_id — this is the "not mine" project used to
        // verify a salesman's search is actually scoped (should never surface
        // this one), while admin/PM/estimator searches should see both.
        created_date: now,
        updated_date: now
      },
      {
        id: 'project-steelrise-1',
        company_id: 'company-steelrise',
        name: 'Downtown Office Tower Erection',
        project_number: 'JOB-26-201',
        customer_id: 'customer-steelrise-apex',
        customer_name: 'Apex Development Co',
        status: 'active',
        execution_status: 'Erection',
        is_archived: false,
        original_contract: 2100000,
        change_orders_to_date: 0,
        contract_value: 2100000,
        total_invoiced_to_date: 600000,
        remaining_project_balance: 1500000,
        estimated_tons: 340,
        fabricated_tons: 340,
        field_mobilization_date: '2026-08-01',
        crane_setup_date: '2026-08-05',
        erection_progress: 18,
        created_date: now,
        updated_date: now
      }
    ],
    change_orders: [
      {
        id: 'co-1',
        project_id: 'project-harbor',
        change_order_id: 'CO-001',
        description: 'Added stair tower revisions',
        cost_impact: 18000,
        schedule_impact: 4,
        status: 'Approved',
        attachment_path: '/uploads/co-001.pdf',
        created_date: now,
        updated_date: now
      }
    ],
    shop_sequences: [
      {
        id: 'seq-anchor-bolts',
        project_id: 'project-harbor',
        sequence_name: 'Sequence 1 - Anchor Bolts',
        material_received: true,
        fabrication_started: true,
        qa_inspection_passed: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'seq-columns',
        project_id: 'project-harbor',
        sequence_name: 'Sequence 2 - Columns',
        material_received: true,
        fabrication_started: false,
        qa_inspection_passed: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'seq-beams',
        project_id: 'project-harbor',
        sequence_name: 'Sequence 3 - Beams',
        material_received: false,
        fabrication_started: false,
        qa_inspection_passed: false,
        created_date: now,
        updated_date: now
      }
    ],
    Bid: [
      {
        id: 'bid-1001',
        company_id: 'company-hancock',
        bid_number: 'BID-1001',
        project_id: 'project-harbor',
        customer_id: 'customer-acme',
        customer_name: 'Acme Construction',
        status: 'in_progress',
        bid_due_date: '2026-08-15',
        salesman_id: 'employee-1',
        created_date: now,
        updated_date: now
      },
      {
        id: 'bid-1002',
        company_id: 'company-hancock',
        bid_number: 'BID-1002',
        project_id: 'project-peak',
        customer_id: 'customer-peak',
        customer_name: 'Peak Steel',
        status: 'in_progress',
        bid_due_date: '2026-09-01',
        // No salesman_id — the "not mine" bid for scoping contrast, see project-peak above.
        created_date: now,
        updated_date: now
      }
    ],
    Document: [
      {
        id: 'document-1',
        name: 'Project Overview.pdf',
        project_id: 'project-harbor',
        status: 'approved',
        is_archived: false,
        created_date: now,
        updated_date: now
      }
    ],
    AIFinding: [
      {
        id: 'finding-1',
        project_id: 'project-harbor',
        review_package: 'accounting',
        review_status: 'new',
        title: 'Budget variance detected',
        created_date: now,
        updated_date: now
      }
    ],
    AIReviewSkill: [
      {
        id: 'skill-scope-gap',
        name: 'Scope Gap Finder',
        description: 'Flags scope items mentioned in specs/drawings that are missing from the bid inclusions/exclusions.',
        system_prompt: 'You are a steel estimating reviewer. Compare the attached project documents against this bid\'s scope summary, inclusions, and exclusions. List any scope items referenced in the documents that are not clearly addressed.',
        accepts_attachments: true,
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'skill-spec-compliance',
        name: 'Spec Compliance Check',
        description: 'Checks the bid against attached specification sections for material/coating/testing requirements.',
        system_prompt: 'You are a steel estimating reviewer. Review the attached specification excerpts and flag any material grade, coating, welding, or testing requirements that may not be reflected in this bid.',
        accepts_attachments: true,
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'skill-exclusions-risk',
        name: 'Exclusions Risk Review',
        description: 'Reviews the bid\'s exclusions text for language that could create risk or ambiguity with the GC.',
        system_prompt: 'You are a steel estimating reviewer. Review this bid\'s exclusions text for vague or missing language that could create scope disputes with the general contractor.',
        accepts_attachments: false,
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    RFI: [
      {
        id: 'rfi-1',
        rfi_number: 'RFI-001',
        project_id: 'project-harbor',
        status: 'draft',
        date_submitted: '2026-07-21',
        status_history: [{ from: null, to: 'draft', changed_by: 'System', changed_at: now, note: 'RFI created.' }],
        created_date: now,
        updated_date: now
      }
    ],
    PieceMark: [
      {
        id: 'piece-1',
        piece_mark: 'PM-100',
        project_id: 'project-harbor',
        assembly: 'North Frame',
        weight_lbs: 1840,
        material_shape: 'W12x26',
        length_ft: 32,
        material_grade: 'A572-50',
        drawing_number: 'DWG-1001',
        drawing_path: '/drawings/PM-100.pdf',
        qr_code: 'QR-PM-100',
        station_status: 'Paint',
        qa_layout_status: 'Approved',
        qa_weld_status: 'Approved',
        status: 'painted',
        created_date: now,
        updated_date: now
      }
    ],
    InventoryItem: [
      {
        id: 'inventory-1',
        name: 'W12x26 Beam',
        sku: 'BEAM-001',
        is_active: true,
        unit_cost: 120,
        created_date: now,
        updated_date: now
      }
    ],
    MillPricing: [
      {
        id: 'mill-price-1',
        mill_name: 'North Steel',
        material: 'W12x26',
        effective_date: '2026-07-01',
        price: 875,
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    Vendor: [
      {
        id: 'vendor-peak-steel',
        name: 'Peak Steel',
        vendor_type: 'supplier',
        contact_name: 'Dana Whitfield',
        phone: '419-555-0142',
        email: 'sales@peaksteel.example',
        is_active: true,
        portal_enabled: true,
        portal_email: 'portal@peaksteel.example',
        portal_password: 'portal123',
        created_date: now,
        updated_date: now
      },
      {
        id: 'vendor-hancock-erectors',
        name: 'Hancock County Erectors',
        vendor_type: 'subcontractor',
        contact_name: 'Marcus Reyes',
        phone: '419-555-0198',
        email: 'ops@hancockerectors.example',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'vendor-arrow-logistics',
        name: 'Arrow Logistics',
        vendor_type: 'carrier',
        contact_name: 'Sam Ortega',
        phone: '419-555-0177',
        email: 'dispatch@arrowlogistics.example',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'vendor-buckeye-steel',
        name: 'Buckeye Steel Distributors',
        vendor_type: 'supplier',
        contact_name: 'Leah Farrow',
        phone: '419-555-0163',
        email: 'sales@buckeyesteel.example',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'vendor-midwest-fastener',
        name: 'Midwest Fastener Supply',
        vendor_type: 'supplier',
        contact_name: 'Ray Colton',
        phone: '419-555-0189',
        email: 'orders@midwestfastener.example',
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    VendorPricingLink: [
      {
        id: 'vendor-link-1',
        bid_id: 'bid-1001',
        vendor_id: 'customer-peak',
        vendor_name: 'Peak Steel',
        is_approved: true,
        created_date: now,
        updated_date: now
      }
    ],
    Notification: [
      {
        id: 'notification-1',
        title: 'Welcome to SteelOS',
        message: 'Your local workspace is ready.',
        is_read: false,
        created_date: now,
        updated_date: now
      }
    ],
    CustomRole: [
      {
        id: 'role-admin',
        role_name: 'Estimator',
        company_id: 'company-hancock',
        is_active: true,
        is_system: false,
        created_date: now,
        updated_date: now
      }
    ],
    ApiCredential: [],
    ...buildMaterialCatalogSeedData(now),
    steel_catalog: buildSteelCatalogSeedData(now),
    erection_fleet_assets: [
      {
        id: 'fleet-asset-1',
        company_id: 'company-hancock',
        asset_name: 'Crane 1 — Grove GMK5250L',
        asset_type: 'Crane',
        equipment_type: 'MOBILE_CRANE',
        status: 'Internal_Owned',
        runtime_hours: 4820,
        severe_duty_multiplier: 0.7,
        last_service_by_level: {
          A: { date: yesterday.slice(0, 10), runtime_hours: 4800 },
          B: { date: '2025-06-01', runtime_hours: 4500 }
        },
        project_location_id: 'project-harbor',
        rental_vendor_id: '',
        rental_target_off_rent_date: '',
        is_marked_ready_for_pickup: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'fleet-asset-2',
        company_id: 'company-hancock',
        asset_name: 'Rented Man-Lift — 60ft Boom',
        asset_type: 'Rigging_Equipment',
        equipment_type: 'AERIAL_BOOM_LIFT',
        status: 'Third_Party_Rented',
        runtime_hours: 312,
        severe_duty_multiplier: 1,
        last_service_by_level: {
          A: { date: yesterday.slice(0, 10), runtime_hours: 300 }
        },
        project_location_id: 'project-harbor',
        rental_vendor_id: 'vendor-arrow-logistics',
        rental_target_off_rent_date: yesterday.slice(0, 10),
        is_marked_ready_for_pickup: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'fleet-asset-3',
        company_id: 'company-hancock',
        asset_name: 'Truck 4 — Kenworth T880',
        asset_type: 'Truck',
        equipment_type: 'SEMI_TRACTOR',
        status: 'Internal_Owned',
        runtime_hours: 18320,
        odometer_miles: 162000,
        severe_duty_multiplier: 1,
        last_service_by_level: {
          A: { date: '2025-07-01', odometer_miles: 150000 },
          B: { date: '2026-06-01', odometer_miles: 155000 },
          C: { date: '2026-05-01', odometer_miles: 140000 },
          D: { date: '2026-06-01', odometer_miles: 130000 }
        },
        project_location_id: '',
        rental_vendor_id: '',
        rental_target_off_rent_date: '',
        is_marked_ready_for_pickup: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'fleet-asset-4',
        company_id: 'company-hancock',
        asset_name: 'Crane 2 — Link-Belt 175',
        asset_type: 'Crane',
        equipment_type: 'MOBILE_CRANE',
        status: 'Internal_Owned',
        runtime_hours: 6104,
        severe_duty_multiplier: 1,
        last_service_by_level: {},
        project_location_id: 'project-harbor',
        rental_vendor_id: '',
        rental_target_off_rent_date: '',
        is_marked_ready_for_pickup: false,
        created_date: now,
        updated_date: now
      }
    ],
    ServiceSchedule: SERVICE_SCHEDULE_SEEDS.map((s) => ({
      id: `service-schedule-${s.equipment_type}-${s.service_level}`.toLowerCase(),
      company_id: 'company-hancock',
      is_active: true,
      ...s,
      created_date: now,
      updated_date: now
    })),
    heavy_equipment_inspections: [
      {
        id: 'inspection-1',
        company_id: 'company-hancock',
        asset_id: 'fleet-asset-1',
        inspection_type: 'Crane_Annual',
        executed_date: '2025-08-01',
        expiration_date: certExpiringSoonDate,
        status_passed: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'inspection-2',
        company_id: 'company-hancock',
        asset_id: 'fleet-asset-3',
        inspection_type: 'DOT_Vehicle',
        executed_date: '2025-01-15',
        expiration_date: certValidDate,
        status_passed: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'inspection-3',
        company_id: 'company-hancock',
        asset_id: 'fleet-asset-2',
        inspection_type: 'Rigging_Quarterly',
        executed_date: '2024-11-01',
        expiration_date: certExpiredDate,
        status_passed: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'inspection-4',
        company_id: 'company-hancock',
        asset_id: 'fleet-asset-4',
        inspection_type: 'Crane_Annual',
        executed_date: '2024-06-01',
        expiration_date: certExpiredDate,
        status_passed: true,
        created_date: now,
        updated_date: now
      }
    ],
    field_hook_logs: [
      {
        id: 'hook-log-1',
        company_id: 'company-hancock',
        project_id: 'project-harbor',
        crane_asset_id: 'fleet-asset-1',
        piece_mark_id: 'piece-1',
        hooked_at: yesterday,
        bolted_complete_at: now,
        elapsed_minutes: 42,
        created_date: now,
        updated_date: now
      }
    ],
    fleet_repair_logs: [
      {
        id: 'repair-log-1',
        company_id: 'company-hancock',
        asset_id: 'fleet-asset-1',
        repair_category: 'Routine_PM',
        runtime_hours_at_repair: 4800,
        cost_cents: 32500,
        repair_date: yesterday.slice(0, 10),
        notes: '250-hour service — fluids, filters, boom cable inspection.',
        created_at: now,
        created_date: now,
        updated_date: now
      }
    ],
    rigging_inventory_ledger: [
      {
        id: 'rigging-1',
        company_id: 'company-hancock',
        rigging_id: 'SB-1001',
        rigging_type: 'spreader_bar',
        description: '12ft spreader bar',
        manufacturer: 'Caldwell',
        wll_rated_capacity: '20 tons',
        length_or_size: '12 ft beam',
        in_service_date: '2024-02-01',
        status: 'in_service',
        length_inches: 144,
        capacity_tons: 20,
        beam_width_feet: 12,
        created_at: now,
        created_date: now,
        updated_date: now
      },
      {
        id: 'rigging-2',
        company_id: 'company-hancock',
        rigging_id: 'CS-2004',
        rigging_type: 'wire_rope_sling',
        description: '3/4in wire rope sling, 72in',
        manufacturer: 'Slingmax',
        wll_rated_capacity: '8.5 tons',
        length_or_size: '3/4in x 72in',
        in_service_date: '2023-09-15',
        status: 'removed_from_service',
        removed_date: '2025-07-20',
        removed_reason: 'Corrosion progressed to visible wire wear at end termination — removed per 29 CFR 1926.251(c)(4).',
        length_inches: 72,
        diameter_inches: 0.75,
        created_at: now,
        created_date: now,
        updated_date: now
      },
      {
        id: 'rigging-3',
        company_id: 'company-hancock',
        rigging_id: 'NS-3007',
        rigging_type: 'synthetic_web_sling',
        description: '4in x 96in synthetic web sling, 2-ply',
        manufacturer: 'Lift-All',
        wll_rated_capacity: '6 tons',
        length_or_size: '4in x 96in, 2-ply',
        in_service_date: '2024-11-01',
        status: 'in_service',
        length_inches: 96,
        ply_count: '2-Ply',
        width_inches: 4,
        created_at: now,
        created_date: now,
        updated_date: now
      }
    ],
    RiggingInspection: [
      {
        id: 'rigging-inspection-1',
        company_id: 'company-hancock',
        rigging_asset_id: 'rigging-1',
        inspection_date: '2025-06-01',
        inspector_name: 'Dale Hutchins',
        inspection_type: 'Monthly',
        equipment_id: 'SB-1001',
        equipment_description: '12ft spreader bar',
        tag_legible: true,
        wll_readable: true,
        hardware_findings: [
          { subsection: 'Spreader_Bars', item: 'Structural deformation', checked: false, notes: '' },
          { subsection: 'Spreader_Bars', item: 'Weld integrity', checked: false, notes: '' },
          { subsection: 'Spreader_Bars', item: 'Proof-load test current', checked: false, notes: '' }
        ],
        deficiencies: '',
        disposal_action: 'Pass',
        disposal_notes: '',
        documents: [],
        created_date: now,
        updated_date: now
      },
      {
        id: 'rigging-inspection-2',
        company_id: 'company-hancock',
        rigging_asset_id: 'rigging-1',
        inspection_date: '2025-08-10',
        inspector_name: 'Dale Hutchins',
        inspection_type: 'Monthly',
        equipment_id: 'SB-1001',
        equipment_description: '12ft spreader bar',
        tag_legible: true,
        wll_readable: true,
        hardware_findings: [
          { subsection: 'Spreader_Bars', item: 'Structural deformation', checked: false, notes: '' },
          { subsection: 'Spreader_Bars', item: 'Weld integrity', checked: false, notes: '' },
          { subsection: 'Spreader_Bars', item: 'Proof-load test current', checked: false, notes: '' }
        ],
        deficiencies: '',
        disposal_action: 'Pass',
        disposal_notes: '',
        documents: [],
        created_date: now,
        updated_date: now
      },
      {
        id: 'rigging-inspection-3',
        company_id: 'company-hancock',
        rigging_asset_id: 'rigging-2',
        inspection_date: '2025-03-01',
        inspector_name: 'Maria Ortiz',
        inspection_type: 'Monthly',
        equipment_id: 'CS-2004',
        equipment_description: '3/4in wire rope sling, 72in',
        tag_legible: true,
        wll_readable: true,
        sling_type: 'Wire_Rope',
        sling_findings: [
          { item: 'Broken wires per lay', checked: false, notes: '' },
          { item: 'Kinking', checked: false, notes: '' },
          { item: 'Birdcaging', checked: false, notes: '' },
          { item: 'Core protrusion', checked: false, notes: '' },
          { item: 'Corrosion', checked: true, notes: 'Light surface corrosion near mid-span — monitor.' },
          { item: 'End termination damage', checked: false, notes: '' }
        ],
        deficiencies: 'Light surface corrosion noted near mid-span.',
        disposal_action: 'Pass',
        disposal_notes: '',
        documents: [],
        created_date: now,
        updated_date: now
      },
      {
        id: 'rigging-inspection-4',
        company_id: 'company-hancock',
        rigging_asset_id: 'rigging-2',
        inspection_date: '2025-05-15',
        inspector_name: 'Maria Ortiz',
        inspection_type: 'Monthly',
        equipment_id: 'CS-2004',
        equipment_description: '3/4in wire rope sling, 72in',
        tag_legible: true,
        wll_readable: true,
        sling_type: 'Wire_Rope',
        sling_findings: [
          { item: 'Broken wires per lay', checked: false, notes: '' },
          { item: 'Kinking', checked: false, notes: '' },
          { item: 'Birdcaging', checked: false, notes: '' },
          { item: 'Core protrusion', checked: false, notes: '' },
          { item: 'Corrosion', checked: true, notes: 'Corrosion progressing near mid-span.' },
          { item: 'End termination damage', checked: false, notes: '' }
        ],
        deficiencies: 'Corrosion progressing near mid-span since last inspection.',
        disposal_action: 'Requires_Repair',
        disposal_notes: 'Schedule for closer inspection/cleaning before next use.',
        documents: [],
        created_date: now,
        updated_date: now
      },
      {
        id: 'rigging-inspection-5',
        company_id: 'company-hancock',
        rigging_asset_id: 'rigging-2',
        inspection_date: '2025-07-20',
        inspector_name: 'Maria Ortiz',
        inspection_type: 'Monthly',
        equipment_id: 'CS-2004',
        equipment_description: '3/4in wire rope sling, 72in',
        tag_legible: true,
        wll_readable: true,
        sling_type: 'Wire_Rope',
        sling_findings: [
          { item: 'Broken wires per lay', checked: false, notes: '' },
          { item: 'Kinking', checked: false, notes: '' },
          { item: 'Birdcaging', checked: false, notes: '' },
          { item: 'Core protrusion', checked: false, notes: '' },
          { item: 'Corrosion', checked: true, notes: 'Corrosion has progressed further — visible wire wear at end termination.' },
          { item: 'End termination damage', checked: true, notes: 'Visible wire wear at end termination.' }
        ],
        deficiencies: 'Corrosion has progressed to visible wire wear at the end termination.',
        disposal_action: 'Removed_From_Service',
        disposal_notes: 'Corrosion progressed to visible wire wear at end termination — removed per 29 CFR 1926.251(c)(4).',
        documents: [],
        created_date: now,
        updated_date: now
      }
    ],
    ApiIntegrationLog: [
      {
        id: 'api-log-1',
        company_id: 'company-hancock',
        endpoint_url: 'https://api.procore.com/webhooks/pay',
        payload_direction: 'Incoming',
        payload_json: JSON.stringify({ invoice_receivable_id: 'inv-rec-1', status: 'approved' }),
        response_status: 200,
        latency_ms: 184,
        processed_at: now,
        created_date: now,
        updated_date: now
      },
      {
        id: 'api-log-2',
        company_id: 'company-hancock',
        endpoint_url: 'https://api.texturacorp.com/sov/export',
        payload_direction: 'Outgoing',
        payload_json: JSON.stringify({ sov_status: 'Released', invoice_receivable_id: 'inv-rec-2' }),
        response_status: 200,
        latency_ms: 312,
        processed_at: yesterday,
        created_date: yesterday,
        updated_date: yesterday
      },
      {
        id: 'api-log-3',
        company_id: 'company-hancock',
        endpoint_url: 'https://sage100.internal/gl/export',
        payload_direction: 'Outgoing',
        payload_json: JSON.stringify({ batch_id: 'gl-2026-07-28', line_count: 42 }),
        response_status: 500,
        latency_ms: 2140,
        processed_at: yesterday,
        created_date: yesterday,
        updated_date: yesterday
      }
    ],
    print_label_jobs: [],
    ApiTokenVault: [
      {
        id: 'api-token-1',
        company_id: 'company-hancock',
        token_name: 'Procore Webhook Key',
        partial_key_string: 'st_live_...4a2b',
        encrypted_secret_key: 'c3RfbGl2ZV9wcm9jb3JlXzRhMmI=',
        status: 'Active',
        created_at: now,
        created_date: now,
        updated_date: now
      },
      {
        id: 'api-token-2',
        company_id: 'company-hancock',
        token_name: 'Textura Billing Sync',
        partial_key_string: 'st_live_...9f01',
        encrypted_secret_key: 'c3RfbGl2ZV90ZXh0dXJhXzlmMDE=',
        status: 'Revoked',
        created_at: yesterday,
        created_date: yesterday,
        updated_date: yesterday
      }
    ],
    SystemSetting: [
      {
        id: 'setting-cost-vars',
        setting_group: 'cost_variables',
        value: '{}',
        created_date: now,
        updated_date: now
      }
    ],
    AuditLog: [
      {
        id: 'audit-1',
        action: 'initialized',
        created_date: now,
        updated_date: now
      }
    ],
    UserDashboardConfig: [],
    HistoricalVariance: [
      {
        id: 'variance-1',
        project_id: 'project-harbor',
        completed_date: '2026-06-30',
        variance_amount: 4500,
        created_date: now,
        updated_date: now
      }
    ],
    TakeoffLine: [],
    // Demo default rates for the 5 Bid Worksheet cost categories (see
    // bidWorksheetRateEngine.js / CostCategoryDefaultRate.jsonc) — without
    // these, every new worksheet line for these categories pre-fills at $0,
    // making the auto-populate feature look broken rather than merely
    // unconfigured. Real companies edit these at /admin/bid-worksheet-rates;
    // effective-dated the same as SalesmanCommissionRate above (open-ended,
    // no end_date).
    CostCategoryDefaultRate: [
      {
        id: 'cost-category-rate-field-rigging',
        company_id: 'company-hancock',
        category_key: 'field_rigging',
        hourly_rate: 92,
        effective_date: '2026-01-01',
        end_date: null,
        created_by: 'admin',
        created_date: now,
      },
      {
        id: 'cost-category-rate-erection-labor-hours',
        company_id: 'company-hancock',
        category_key: 'erection_labor_hours',
        hourly_rate: 85,
        effective_date: '2026-01-01',
        end_date: null,
        created_by: 'admin',
        created_date: now,
      },
      {
        id: 'cost-category-rate-load-unload-material',
        company_id: 'company-hancock',
        category_key: 'load_unload_material',
        hourly_rate: 68,
        effective_date: '2026-01-01',
        end_date: null,
        created_by: 'admin',
        created_date: now,
      },
      {
        id: 'cost-category-rate-shop-priming',
        company_id: 'company-hancock',
        category_key: 'shop_priming',
        hourly_rate: 72,
        effective_date: '2026-01-01',
        end_date: null,
        created_by: 'admin',
        created_date: now,
      },
      {
        id: 'cost-category-rate-structural-fabrication',
        company_id: 'company-hancock',
        category_key: 'structural_fabrication',
        hourly_rate: 78,
        effective_date: '2026-01-01',
        end_date: null,
        created_by: 'admin',
        created_date: now,
      },
      // LEED / Gov't Job surcharge $/hr (see LEED_RATE_CATEGORY_KEY in
      // bidWorksheetCalc.js) — seeded at the $50 it was hardcoded at before
      // it became configurable, so demo bid totals don't move.
      {
        id: 'cost-category-rate-leed-hourly-rate',
        company_id: 'company-hancock',
        category_key: 'leed_hourly_rate',
        hourly_rate: 50,
        effective_date: '2026-01-01',
        end_date: null,
        created_by: 'admin',
        created_date: now,
      },
    ],
    report_templates: [
      {
        id: 'report-template-proposal-1',
        company_id: 'company-hancock',
        document_type_key: 'proposal',
        version_string: '1.0',
        header_footer_config_json: { show_header: true, show_footer: false, footer_text: '' },
        column_visibility_flags_json: {
          show_fabrication: true,
          show_detailing: true,
          show_engineering: true,
          show_erection: true,
          show_admin_allocation: true,
          show_tax_breakdown: true,
        },
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    form_layouts: [],
    JobCostLedgerEntry: [
      {
        id: 'ledger-1',
        company_id: 'company-hancock',
        project_id: 'project-harbor',
        cost_code: 'MAT-STL',
        cost_class: 'MAT',
        amount: 268000,
        transaction_date: '2026-06-15',
        source_type: 'material',
        description: 'Structural steel material draw',
        created_date: now,
        updated_date: now
      },
      {
        id: 'ledger-2',
        company_id: 'company-hancock',
        project_id: 'project-harbor',
        cost_code: 'LAB-FAB',
        cost_class: 'LAB',
        amount: 142000,
        transaction_date: '2026-07-01',
        source_type: 'labor',
        description: 'Shop fabrication labor, June',
        created_date: now,
        updated_date: now
      },
      {
        id: 'ledger-3',
        company_id: 'company-hancock',
        project_id: 'project-harbor',
        cost_code: 'SUB-ERECT',
        cost_class: 'SUB',
        amount: 38500,
        transaction_date: '2026-07-15',
        source_type: 'vendor_bill',
        description: 'Erection subcontractor mobilization',
        created_date: now,
        updated_date: now
      }
    ],
    pieces: [
      {
        id: 'piece-1',
        project_id: 'project-harbor',
        company_id: 'company-hancock',
        piece_mark: 'PM-100',
        piece_mark_id: 'piece-1',
        material_shape: 'W12x26',
        dimensions: '32ft x 12in',
        weight: 1840,
        blueprint_file_uri: '/drawings/PM-100.pdf',
        qr_payload_string: 'QR-PM-100',
        current_station_id: 6,
        workflow_status: 'Paint_Unlocked',
        field_status: 'In_Shop',
        created_date: now,
        updated_date: now
      },
      {
        id: 'piece-2',
        project_id: 'project-harbor',
        company_id: 'company-hancock',
        piece_mark: 'PM-101',
        material_shape: 'HSS6x6x1/4',
        dimensions: '18ft x 6in',
        weight: 620,
        blueprint_file_uri: '/drawings/PM-101.pdf',
        qr_payload_string: 'QR-PM-101',
        current_station_id: 2,
        workflow_status: 'In_Fabrication',
        created_date: now,
        updated_date: now
      },
      {
        id: 'piece-3',
        project_id: 'project-harbor',
        company_id: 'company-hancock',
        piece_mark: 'PM-102',
        material_shape: 'W10x22',
        dimensions: '24ft x 10in',
        weight: 980,
        blueprint_file_uri: '/drawings/PM-102.pdf',
        qr_payload_string: 'QR-PM-102',
        current_station_id: 5,
        workflow_status: 'Inspector_Queue',
        created_date: now,
        updated_date: now
      },
      {
        id: 'piece-4',
        project_id: 'project-harbor',
        company_id: 'company-hancock',
        piece_mark: 'PM-103',
        material_shape: 'L4x4x1/2',
        dimensions: '12ft x 4in',
        weight: 310,
        blueprint_file_uri: '/drawings/PM-103.pdf',
        qr_payload_string: 'QR-PM-103',
        current_station_id: 5,
        workflow_status: 'Weld_Unlocked',
        created_date: now,
        updated_date: now
      }
    ],
    station_logs: [
      {
        id: 'station-log-1',
        piece_id: 'piece-1',
        employee_id: 'EMP-101',
        station_id: 6,
        status: 'Complete',
        start_time: '2026-07-21T08:00:00.000Z',
        end_time: '2026-07-21T09:15:00.000Z',
        elapsed_minutes: 75,
        auto_paused: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'station-log-2',
        piece_id: 'piece-4',
        employee_id: 'EMP-204',
        station_id: 5,
        status: 'In_Progress',
        start_time: yesterday,
        end_time: null,
        elapsed_minutes: 0,
        auto_paused: false,
        created_date: now,
        updated_date: now
      }
    ],
    // Append-only scan audit trail — one row per QR scan event (start/
    // complete/hold/resume), additive to station_logs rather than a
    // replacement for it. See src/lib/pieceScan.js and
    // ShopFloorCommandCenter.jsx for the scan flow that populates this.
    piece_timing_events: [],
    qa_inspections: [
      {
        id: 'qa-1',
        piece_id: 'piece-1',
        stage: '1_Layout',
        inspector_id: 'EMP-900',
        digital_stamp_credentials: 'INSP-JD-4471',
        status: 'Approved',
        notes: 'Layout verified against PDF',
        inspected_at: '2026-07-21T08:30:00.000Z',
        created_date: now,
        updated_date: now
      },
      {
        id: 'qa-2',
        piece_id: 'piece-1',
        stage: '2_Weld',
        inspector_id: 'EMP-900',
        digital_stamp_credentials: 'INSP-JD-4471',
        status: 'Approved',
        notes: 'Structural weld profile inspected and stamped',
        inspected_at: '2026-07-21T09:00:00.000Z',
        created_date: now,
        updated_date: now
      }
    ],
    loads: [
      {
        id: 'load-9-1',
        project_id: 'project-harbor',
        company_id: 'company-hancock',
        load_number_id: 'LOAD-001',
        status: 'Draft',
        total_weight_lbs: 1840,
        carrier_vendor_id: 'vendor-arrow-logistics',
        max_weight_capacity_lbs: 45000,
        is_overweight_permit_authorized: false,
        created_date: now,
        updated_date: now
      },
      // Folded forward from the now-removed legacy shipping_loads seed
      // ('load-1' — Load 1, Arrow Logistics, 46 tons, delivered 2026-07-24,
      // delivery receipt on file). No PieceMark was ever assigned to it in
      // seed data, so it has no load_items counterpart. tons_shipped -> lbs
      // (x2000); the legacy record's ship_date + attachment_path implied a
      // completed delivery, so status is Delivered here rather than Draft.
      {
        id: 'load-legacy-1',
        project_id: 'project-harbor',
        company_id: 'company-hancock',
        load_number_id: 'LOAD-LEGACY-1',
        status: 'Delivered',
        total_weight_lbs: 92000,
        carrier_vendor_id: 'vendor-arrow-logistics',
        max_weight_capacity_lbs: 45000,
        is_overweight_permit_authorized: false,
        created_date: '2026-07-24T00:00:00.000Z',
        updated_date: '2026-07-24T00:00:00.000Z'
      }
    ],
    load_items: [
      {
        id: 'load-item-1',
        load_id: 'load-9-1',
        piece_id: 'piece-1',
        sequence_number: 1,
        status: 'Staged',
        created_date: now,
        updated_date: now
      }
    ],
    shipping_manifests: [],
    candidate_profiles: [
      {
        id: 'candidate-1',
        candidate_name: 'Jordan Blake',
        email: 'jordan.blake@example.com',
        phone: '419-555-0133',
        position_applied: 'Ironworker',
        status: 'Interviewing',
        applied_date: '2026-07-10',
        hired_employee_id: '',
        notes: 'Second interview scheduled with shop manager.',
        created_date: now,
        updated_date: now
      },
      {
        id: 'candidate-2',
        candidate_name: 'Priya Shah',
        email: 'priya.shah@example.com',
        phone: '419-555-0187',
        position_applied: 'Welder',
        status: 'Interviewing',
        applied_date: '2026-07-15',
        hired_employee_id: '',
        notes: 'Strong welding certifications, first-round interview pending.',
        created_date: now,
        updated_date: now
      },
      {
        id: 'candidate-3',
        candidate_name: 'Marcus Webb',
        email: 'marcus.webb@example.com',
        phone: '419-555-0142',
        position_applied: 'Fabricator',
        status: 'Interviewing',
        applied_date: '2026-07-18',
        hired_employee_id: '',
        notes: 'Referred by Casey Nguyen.',
        created_date: now,
        updated_date: now
      }
    ],
    calendar_events: [
      {
        id: 'calendar-event-1',
        event_type: 'Interview',
        candidate_id: 'candidate-1',
        candidate_name: 'Jordan Blake',
        interviewer: 'Casey Nguyen',
        scheduled_datetime: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
        notes: 'Second-round interview — shop floor walkthrough.',
        created_date: now,
        updated_date: now
      },
      {
        id: 'calendar-event-2',
        event_type: 'Interview',
        candidate_id: 'candidate-2',
        candidate_name: 'Priya Shah',
        interviewer: 'Shop Manager',
        scheduled_datetime: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
        notes: 'First-round phone interview.',
        created_date: now,
        updated_date: now
      },
      {
        id: 'calendar-event-3',
        event_type: 'Interview',
        candidate_id: 'candidate-3',
        candidate_name: 'Marcus Webb',
        interviewer: 'HR Admin',
        scheduled_datetime: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        notes: 'On-site interview and shop tour.',
        created_date: now,
        updated_date: now
      }
    ],
    employees: [
      {
        id: 'employee-1',
        company_id: 'company-hancock',
        employee_number: '001',
        full_name: 'Casey Nguyen',
        classification: 'Welder',
        hire_date: '2024-03-10',
        is_active: true,
        pin_encrypted: encodeFormulaPin({ employee_number: '001', ssn_last4: '4471' }),
        is_timeclock_locked: false,
        has_w4_approved: true,
        i9_on_file: true,
        i9_date: '2024-03-10',
        i9_reverification_due_date: '2027-03-10',
        i9_reverification_completed_date: '',
        e_verify_status: 'verified',
        e_verify_initiated_date: '2024-03-11',
        e_verify_verified_date: '2024-03-12',
        e_verify_recheck_due_date: '2026-09-01',
        ssn_last4: '4471',
        pay_rate_cents: 2800,
        is_active_login: true,
        is_salesman: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'employee-2',
        company_id: 'company-hancock',
        employee_number: '002',
        full_name: 'Riley Foster',
        classification: 'Fabricator',
        hire_date: '2026-07-20',
        is_active: true,
        pin_encrypted: encodeFormulaPin({ employee_number: '002', ssn_last4: '8823' }),
        is_timeclock_locked: true,
        has_w4_approved: true,
        i9_on_file: false,
        i9_date: '',
        i9_reverification_due_date: '2029-07-20',
        i9_reverification_completed_date: '',
        e_verify_status: 'not_submitted',
        e_verify_initiated_date: '',
        e_verify_verified_date: '',
        e_verify_recheck_due_date: '',
        ssn_last4: '8823',
        pay_rate_cents: 2400,
        is_active_login: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'employee-steelrise-1',
        company_id: 'company-steelrise',
        employee_number: '101',
        full_name: 'Frank Morrison',
        classification: 'Ironworker',
        job_title: 'Erection Manager',
        department: 'Field Operations',
        hire_date: '2024-01-01',
        is_active: true,
        pin_encrypted: encodeFormulaPin({ employee_number: '101', ssn_last4: '1111' }),
        is_timeclock_locked: false,
        has_w4_approved: true,
        i9_on_file: true,
        i9_date: '2024-01-01',
        i9_reverification_due_date: '2027-01-01',
        i9_reverification_completed_date: '',
        e_verify_status: 'verified',
        e_verify_initiated_date: '2024-01-02',
        e_verify_verified_date: '2024-01-03',
        e_verify_recheck_due_date: '2026-09-01',
        ssn_last4: '1111',
        pay_rate_cents: 3200,
        is_active_login: true,
        phone: '412-555-1111',
        created_date: now,
        updated_date: now
      },
      {
        id: 'employee-ridgeline-1',
        company_id: 'company-ridgeline',
        employee_number: '201',
        full_name: 'Morgan Reyes',
        classification: 'Fabricator',
        job_title: 'Shop Manager',
        department: 'Shop Fabrication',
        hire_date: '2025-02-01',
        is_active: true,
        pin_encrypted: encodeFormulaPin({ employee_number: '201', ssn_last4: '2222' }),
        is_timeclock_locked: false,
        has_w4_approved: true,
        i9_on_file: true,
        i9_date: '2025-02-01',
        i9_reverification_due_date: '2028-02-01',
        i9_reverification_completed_date: '',
        e_verify_status: 'verified',
        e_verify_initiated_date: '2025-02-02',
        e_verify_verified_date: '2025-02-03',
        e_verify_recheck_due_date: '2026-09-01',
        ssn_last4: '2222',
        pay_rate_cents: 2600,
        is_active_login: true,
        phone: '330-555-2222',
        created_date: now,
        updated_date: now
      }
    ],
    employee_certifications: [
      {
        id: 'cert-1',
        employee_id: 'employee-1',
        cert_type: 'Welding_6G',
        cert_number: 'WLD-6G-0001',
        issued_date: '2024-03-15',
        expiration_date: certValidDate,
        file_uri: '/certs/casey-welding-6g.pdf',
        status: 'Valid',
        created_date: now,
        updated_date: now
      },
      {
        id: 'cert-2',
        employee_id: 'employee-1',
        cert_type: 'OSHA_10',
        cert_number: 'OSHA10-0001',
        issued_date: '2024-01-05',
        expiration_date: certExpiringSoonDate,
        file_uri: '/certs/casey-osha10.pdf',
        status: 'Expiring_Soon',
        created_date: now,
        updated_date: now
      },
      {
        id: 'cert-3',
        employee_id: 'employee-2',
        cert_type: 'Forklift',
        cert_number: 'FORK-0002',
        issued_date: '2023-06-01',
        expiration_date: certExpiredDate,
        file_uri: '/certs/riley-forklift.pdf',
        status: 'Expired',
        created_date: now,
        updated_date: now
      }
    ],
    issued_assets: [
      {
        id: 'asset-1',
        employee_id: 'employee-1',
        asset_type: 'Hard_Hat',
        asset_tag: 'HH-0104',
        issued_date: '2024-03-10',
        returned_date: '',
        condition: 'Good',
        created_date: now,
        updated_date: now
      }
    ],
    disciplinary_records: [
      {
        id: 'discipline-1',
        employee_id: 'employee-2',
        incident_date: '2026-07-22',
        category: 'Attendance',
        description: 'Late arrival, third occurrence this quarter.',
        action_taken: 'Verbal warning issued.',
        signature_hash: stubSignatureHash('EMP-002-2026-07-22'),
        recorded_by: 'EMP-900',
        created_date: now,
        updated_date: now
      }
    ],
    shop_schedules: [
      {
        id: 'schedule-1',
        project_id: 'project-harbor',
        sequence_number: 1,
        scheduled_start_date: scheduleStartThisWeek,
        scheduled_end_date: scheduleEndThisWeek,
        target_tons: 120,
        priority_weight: 5,
        created_date: now,
        updated_date: now
      },
      {
        id: 'schedule-2',
        project_id: 'project-harbor',
        sequence_number: 2,
        scheduled_start_date: scheduleStartNextMonth,
        scheduled_end_date: scheduleEndNextMonth,
        target_tons: 80,
        priority_weight: 2,
        created_date: now,
        updated_date: now
      }
    ],
    remnant_inventory: [
      {
        id: 'remnant-1',
        material_shape: 'W12x26',
        material_grade: 'A572-50',
        dimensions: '4ft-2in remainder',
        length_in: 50,
        heat_number_string: 'HT-88213',
        source_project_id: 'project-harbor',
        inventory_zone_id: '',
        status: 'available',
        created_date: now,
        updated_date: now
      }
    ],
    manager_overrides: [],
    time_off_requests: [
      {
        id: 'timeoff-1',
        employee_id: 'employee-1',
        leave_type: 'PTO',
        start_date: '2026-08-03',
        end_date: '2026-08-05',
        total_hours: 24,
        reason: 'Family trip',
        status: 'Approved',
        created_date: now,
        updated_date: now
      },
      {
        id: 'timeoff-2',
        employee_id: 'employee-2',
        leave_type: 'Sick',
        start_date: '2026-08-01',
        end_date: '2026-08-01',
        total_hours: 8,
        reason: 'Doctor appointment',
        status: 'Submitted',
        created_date: now,
        updated_date: now
      }
    ],
    // Balances/transactions are deliberately NOT hand-seeded here — they're
    // populated live by src/lib/ptoEngine.js's anniversary check (run on HR
    // page load / Employee Center login) so demo data always matches what
    // the real accrual math computes, rather than a hand-authored snapshot
    // that could silently drift from the algorithm. This also means the
    // pre-existing Approved timeoff-1 request above (which predates this
    // feature) is never retroactively decremented — the same way rolling
    // out a ledger-based balance system for real would require an explicit
    // opening-balance adjustment, not a magic backfill.
    PtoPolicy: [
      {
        id: 'pto-policy-pto',
        company_id: 'company-hancock',
        policy_name: 'Standard PTO',
        leave_type: 'PTO',
        accrual_method: 'anniversary_grant',
        annual_hours: 80,
        accrual_rate: 0,
        max_balance: 240,
        carryover_allowed: true,
        max_carryover_hours: 40,
        waiting_period_days: 90,
        tenure_tiers: [
          { years_of_service: 0, annual_hours: 80 },
          { years_of_service: 3, annual_hours: 120 },
          { years_of_service: 6, annual_hours: 160 }
        ],
        overdraft_action: 'hard_block',
        is_active: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pto-policy-sick',
        company_id: 'company-hancock',
        policy_name: 'Standard Sick',
        leave_type: 'Sick',
        accrual_method: 'anniversary_grant',
        annual_hours: 40,
        accrual_rate: 0,
        max_balance: 80,
        carryover_allowed: false,
        max_carryover_hours: 0,
        waiting_period_days: 0,
        tenure_tiers: [],
        overdraft_action: 'allow_negative',
        is_active: true,
        created_date: now,
        updated_date: now
      }
    ],
    payroll_document_mappings: [
      {
        id: 'payroll-doc-1',
        employee_id: 'employee-1',
        tax_year: 2026,
        document_type: 'PayStub',
        payout_date: '2026-07-25',
        gross_wages_cents: 224000,
        net_pay_cents: 168000,
        file_secure_uri: '/secure/paystubs/employee-1-2026-07-25.pdf',
        created_date: now,
        updated_date: now
      },
      {
        id: 'payroll-doc-2',
        employee_id: 'employee-1',
        tax_year: 2025,
        document_type: 'W2',
        payout_date: '2026-01-15',
        gross_wages_cents: 5824000,
        net_pay_cents: 4368000,
        file_secure_uri: '/secure/w2/employee-1-2025.pdf',
        created_date: now,
        updated_date: now
      }
    ],
    attendance_punches: [],
    credit_card_expenses: [
      {
        id: 'cc-expense-1',
        company_id: 'company-hancock',
        employee_id: 'employee-1',
        project_id: 'project-harbor',
        card_last4: '4821',
        merchant_name: 'Hampton Inn — Harbor City',
        expense_category: 'Lodging',
        amount_cents: 14500,
        expense_date: yesterday.slice(0, 10),
        receipt_file_uri: '/uploads/receipts/hampton-inn-1.pdf',
        per_diem_allowance_cents: 6500,
        is_out_of_town_travel: true,
        status: 'Pending',
        created_date: now,
        updated_date: now
      }
    ],
    demo_requests: [],
    employee_documents: [],
    employee_portal_sessions: [],
    purchase_orders: [
      {
        id: 'po-1001',
        po_number: 'PO-1001',
        vendor_id: 'vendor-peak-steel',
        vendor_name: 'Peak Steel',
        project_id: 'project-harbor',
        material_category: 'Structural Shapes',
        budgeted_cost: 240000,
        actual_cost: 228000,
        variance: 12000,
        quantity_ordered: 140,
        payment_terms: 'Net 30',
        status: 'Partial Receipt',
        created_date: now,
        updated_date: now
      },
      {
        id: 'po-1002',
        po_number: 'PO-1002',
        vendor_id: 'vendor-buckeye-steel',
        vendor_name: 'Buckeye Steel Distributors',
        project_id: 'project-harbor',
        material_category: 'Plate',
        budgeted_cost: 25760,
        actual_cost: 0,
        variance: 25760,
        quantity_ordered: 80,
        payment_terms: 'Net 30',
        status: 'Open',
        created_date: now,
        updated_date: now
      },
      {
        id: 'po-1003',
        po_number: 'PO-1003',
        vendor_id: 'vendor-midwest-fastener',
        vendor_name: 'Midwest Fastener Supply',
        project_id: 'project-harbor',
        material_category: 'Bolts/Fasteners',
        budgeted_cost: 2310,
        actual_cost: 1365,
        variance: 945,
        quantity_ordered: 2800,
        payment_terms: 'Net 30',
        status: 'Partial Receipt',
        created_date: now,
        updated_date: now
      },
      {
        id: 'po-1004',
        po_number: 'PO-1004',
        vendor_id: 'vendor-peak-steel',
        vendor_name: 'Peak Steel',
        project_id: 'project-harbor',
        material_category: 'Consumables',
        budgeted_cost: 4980,
        actual_cost: 4980,
        variance: 0,
        quantity_ordered: 55,
        payment_terms: 'Net 30',
        status: 'Fully Received',
        created_date: now,
        updated_date: now
      },
      {
        id: 'po-1005',
        po_number: 'PO-1005',
        vendor_id: 'vendor-buckeye-steel',
        vendor_name: 'Buckeye Steel Distributors',
        project_id: 'project-harbor',
        material_category: 'Structural Shapes',
        budgeted_cost: 46650,
        actual_cost: 0,
        variance: 46650,
        quantity_ordered: 56,
        payment_terms: 'Net 45',
        status: 'Open',
        created_date: now,
        updated_date: now
      }
    ],
    purchase_order_lines: [
      {
        id: 'pol-1001-1',
        po_id: 'po-1001',
        line_number: 1,
        description: 'W14x90 Wide Flange Columns',
        material_category: 'Structural Shapes',
        quantity_ordered: 24,
        unit_of_measure: 'pc',
        unit_cost: 2800,
        line_total: 24 * 2800,
        quantity_received: 24,
        quantity_remaining: 0,
        is_fully_received: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1001-2',
        po_id: 'po-1001',
        line_number: 2,
        description: 'W18x35 Wide Flange Beams',
        material_category: 'Structural Shapes',
        quantity_ordered: 48,
        unit_of_measure: 'pc',
        unit_cost: 890,
        line_total: 48 * 890,
        quantity_received: 24,
        quantity_remaining: 24,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1001-3',
        po_id: 'po-1001',
        line_number: 3,
        description: 'HSS 6x6x1/4 Tube Columns',
        material_category: 'Structural Shapes',
        quantity_ordered: 36,
        unit_of_measure: 'pc',
        unit_cost: 640,
        line_total: 36 * 640,
        quantity_received: 24,
        quantity_remaining: 12,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1001-4',
        po_id: 'po-1001',
        line_number: 4,
        description: 'Misc Plate and Connection Material',
        material_category: 'Misc Metals',
        quantity_ordered: 1,
        unit_of_measure: 'lot',
        unit_cost: 18000,
        line_total: 18000,
        quantity_received: 0,
        quantity_remaining: 1,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1002-1',
        po_id: 'po-1002',
        line_number: 1,
        description: '1/2" x 4\' x 20\' A36 Plate',
        material_category: 'Plate',
        quantity_ordered: 12,
        unit_of_measure: 'pc',
        unit_cost: 620,
        line_total: 12 * 620,
        quantity_received: 0,
        quantity_remaining: 12,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1002-2',
        po_id: 'po-1002',
        line_number: 2,
        description: '3/8" x 8\' x 20\' A36 Plate',
        material_category: 'Plate',
        quantity_ordered: 8,
        unit_of_measure: 'pc',
        unit_cost: 540,
        line_total: 8 * 540,
        quantity_received: 0,
        quantity_remaining: 8,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1002-3',
        po_id: 'po-1002',
        line_number: 3,
        description: 'L4x4x1/4 Angle, 20\' Stock',
        material_category: 'Structural Shapes',
        quantity_ordered: 40,
        unit_of_measure: 'pc',
        unit_cost: 145,
        line_total: 40 * 145,
        quantity_received: 0,
        quantity_remaining: 40,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1002-4',
        po_id: 'po-1002',
        line_number: 4,
        description: 'C10x20 Channel, 20\' Stock',
        material_category: 'Structural Shapes',
        quantity_ordered: 20,
        unit_of_measure: 'pc',
        unit_cost: 410,
        line_total: 20 * 410,
        quantity_received: 0,
        quantity_remaining: 20,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1003-1',
        po_id: 'po-1003',
        line_number: 1,
        description: '3/4" x 2" A325 Structural Bolt Kits (bolt/nut/washer)',
        material_category: 'Bolts/Fasteners',
        quantity_ordered: 500,
        unit_of_measure: 'ea',
        unit_cost: 2.10,
        line_total: 500 * 2.10,
        quantity_received: 500,
        quantity_remaining: 0,
        is_fully_received: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1003-2',
        po_id: 'po-1003',
        line_number: 2,
        description: '7/8" x 2-1/2" A490 Structural Bolt Kits',
        material_category: 'Bolts/Fasteners',
        quantity_ordered: 300,
        unit_of_measure: 'ea',
        unit_cost: 3.40,
        line_total: 300 * 3.40,
        quantity_received: 150,
        quantity_remaining: 150,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1003-3',
        po_id: 'po-1003',
        line_number: 3,
        description: '1/4" Flat Washers, Galvanized',
        material_category: 'Bolts/Fasteners',
        quantity_ordered: 2000,
        unit_of_measure: 'ea',
        unit_cost: 0.12,
        line_total: 2000 * 0.12,
        quantity_received: 0,
        quantity_remaining: 2000,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1004-1',
        po_id: 'po-1004',
        line_number: 1,
        description: 'E70 Welding Wire, .045" Spool',
        material_category: 'Consumables',
        quantity_ordered: 24,
        unit_of_measure: 'spool',
        unit_cost: 85,
        line_total: 24 * 85,
        quantity_received: 24,
        quantity_remaining: 0,
        is_fully_received: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1004-2',
        po_id: 'po-1004',
        line_number: 2,
        description: '7018 Stick Weld Rod, 50lb Box',
        material_category: 'Consumables',
        quantity_ordered: 10,
        unit_of_measure: 'box',
        unit_cost: 120,
        line_total: 10 * 120,
        quantity_received: 10,
        quantity_remaining: 0,
        is_fully_received: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1004-3',
        po_id: 'po-1004',
        line_number: 3,
        description: 'Zinc-Rich Primer, 5 Gal Pail',
        material_category: 'Consumables',
        quantity_ordered: 6,
        unit_of_measure: 'pail',
        unit_cost: 210,
        line_total: 6 * 210,
        quantity_received: 6,
        quantity_remaining: 0,
        is_fully_received: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1004-4',
        po_id: 'po-1004',
        line_number: 4,
        description: 'Grinding Discs, 4.5" (box of 25)',
        material_category: 'Consumables',
        quantity_ordered: 15,
        unit_of_measure: 'box',
        unit_cost: 32,
        line_total: 15 * 32,
        quantity_received: 15,
        quantity_remaining: 0,
        is_fully_received: true,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1005-1',
        po_id: 'po-1005',
        line_number: 1,
        description: 'W12x26 Wide Flange Beams',
        material_category: 'Structural Shapes',
        quantity_ordered: 30,
        unit_of_measure: 'pc',
        unit_cost: 980,
        line_total: 30 * 980,
        quantity_received: 0,
        quantity_remaining: 30,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1005-2',
        po_id: 'po-1005',
        line_number: 2,
        description: 'HSS 4x4x1/4 Tube',
        material_category: 'Structural Shapes',
        quantity_ordered: 25,
        unit_of_measure: 'pc',
        unit_cost: 310,
        line_total: 25 * 310,
        quantity_received: 0,
        quantity_remaining: 25,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      },
      {
        id: 'pol-1005-3',
        po_id: 'po-1005',
        line_number: 3,
        description: 'Misc Base Plates & Connection Material',
        material_category: 'Misc Metals',
        quantity_ordered: 1,
        unit_of_measure: 'lot',
        unit_cost: 9500,
        line_total: 9500,
        quantity_received: 0,
        quantity_remaining: 1,
        is_fully_received: false,
        created_date: now,
        updated_date: now
      }
    ],
    purchase_requisitions: [
      {
        id: 'req-1001',
        job_number: 'JOB-26-008',
        item_description: 'Field bolts and hardware',
        required_on_site_date: '2026-07-28',
        urgency: 'Critical',
        requisition_total: 7800,
        status: 'Pending Executive Approval',
        requires_signature: true,
        created_date: now,
        updated_date: now
      }
    ],
    receiving_logs: [
      {
        id: 'rcv-1001',
        po_id: 'po-1001',
        po_number: 'PO-1001',
        quantity_ordered: 140,
        quantity_received: 92,
        delivery_status: 'Partial Delivery',
        packing_list: 'Packing List A',
        material_heat_number: 'HT-4412',
        attachment_path: '/uploads/bol-001.pdf',
        created_date: now,
        updated_date: now
      }
    ],
    payable_invoices: [
      {
        id: 'inv-1001',
        po_id: 'po-1001',
        invoice_number: 'INV-2201',
        invoice_amount: 228100,
        quantity_received: 92,
        expected_cost: 228000,
        expected_quantity: 140,
        status: 'Approved for Payment',
        match_result: 'Matched within 1%',
        created_date: now,
        updated_date: now
      }
    ]
  };
};

const isLegacyPieceShape = (item) => !!item && (item.qr_code !== undefined || item.current_station_id === undefined);
const isLegacyStationLogShape = (item) => !!item && (item.station !== undefined || item.station_id === undefined);
const isLegacyQaShape = (item) => !!item && (item.inspection_stage !== undefined || item.stage === undefined);

// One-time forward migration off the legacy shipping_loads + PieceMark.
// shipping_load_id system (no schema file, superseded by loads/load_items/
// shipping_manifests) onto the maintained tables. Runs from migrateStore()
// below on every load, but is a no-op after the first successful run for a
// given store: it clears migrated.shipping_loads at the end, so the guard at
// the top (legacyLoads.length === 0) short-circuits on every call after.
// Never silently drops data:
//  - every legacy shipping_loads row always becomes a loads row (carrier
//    name -> carrier_vendor_id is a best-effort exact-name match against
//    Vendor; unmatched carriers/trailer types/attachment paths have no
//    equivalent field on loads/shipping_manifests to hold them — logged via
//    console.warn rather than fabricated into a fake manifest, since
//    shipping_manifests.driver_name is required and legacy records never
//    captured a driver).
//  - every PieceMark.shipping_load_id assignment becomes a load_items row,
//    linked via the explicit pieces.piece_mark_id FK (never an inferred
//    project_id+piece_mark string match) — a PieceMark with no bridged shop
//    pieces row yet has nothing to link, so it's reported via console.warn
//    and its shipping_load_id is left untouched (not cleared) rather than
//    deleted, so the raw assignment is still recoverable from storage.
const migrateLegacyShippingLoads = (migrated) => {
  const legacyLoads = Array.isArray(migrated.shipping_loads) ? migrated.shipping_loads : [];
  if (legacyLoads.length === 0) return;

  if (!Array.isArray(migrated.loads)) migrated.loads = [];
  if (!Array.isArray(migrated.load_items)) migrated.load_items = [];
  const vendors = Array.isArray(migrated.Vendor) ? migrated.Vendor : [];
  const pieceMarks = Array.isArray(migrated.PieceMark) ? migrated.PieceMark : [];
  const shopPieces = Array.isArray(migrated.pieces) ? migrated.pieces : [];
  const migratedMarkIds = new Set();

  legacyLoads.forEach((legacy) => {
    const matchedVendor = vendors.find((v) => toLowerCase(v.name) === toLowerCase(legacy.carrier_name));
    if (legacy.carrier_name && !matchedVendor) {
      console.warn(`[migrateLegacyShippingLoads] No Vendor named "${legacy.carrier_name}" — carrier_vendor_id left blank on the migrated load for legacy shipping_loads/${legacy.id}.`);
    }
    if (legacy.attachment_path) {
      console.warn(`[migrateLegacyShippingLoads] legacy shipping_loads/${legacy.id} had attachment_path "${legacy.attachment_path}" with no driver on file — shipping_manifests.driver_name is required, so no manifest was created. Re-attach manually via Yard Scanning if still needed.`);
    }

    const newLoad = {
      id: createId(),
      company_id: legacy.company_id || '',
      project_id: legacy.project_id || '',
      load_number_id: legacy.load_number || `LOAD-LEGACY-${legacy.id}`,
      status: legacy.ship_date ? 'Delivered' : 'Draft',
      total_weight_lbs: Math.round((Number(legacy.tons_shipped) || 0) * 2000),
      carrier_vendor_id: matchedVendor?.id || '',
      max_weight_capacity_lbs: 45000,
      is_overweight_permit_authorized: false,
      created_date: legacy.created_date || legacy.ship_date || new Date().toISOString(),
      updated_date: new Date().toISOString(),
    };
    migrated.loads.push(newLoad);

    const linkedMarks = pieceMarks.filter((pm) => pm.shipping_load_id === legacy.id);
    let nextSeq = 1;
    linkedMarks.forEach((pm) => {
      const piece = shopPieces.find((p) => p.piece_mark_id === pm.id);
      if (!piece) {
        console.warn(`[migrateLegacyShippingLoads] PieceMark ${pm.id} (${pm.piece_mark}) was assigned to legacy load ${legacy.id} but has no bridged pieces row (piece_mark_id) — left as-is, not migrated to load_items.`);
        return;
      }
      migrated.load_items.push({
        id: createId(),
        company_id: legacy.company_id || '',
        load_id: newLoad.id,
        piece_id: piece.id,
        sequence_number: nextSeq++,
        status: 'Staged',
        created_date: newLoad.created_date,
        updated_date: newLoad.updated_date,
      });
      migratedMarkIds.add(pm.id);
    });
  });

  migrated.PieceMark = pieceMarks.map((pm) => (migratedMarkIds.has(pm.id) ? { ...pm, shipping_load_id: '' } : pm));
  migrated.shipping_loads = [];
};

// rigging_inventory_ledger's serial_tag/rigging_category -> rigging_id/
// rigging_type rename+remap. Idempotent: a row already on the new shape
// (rigging_id set) is left untouched. Shackle_Hook has no clean 1:1 mapping
// (the old enum merged shackles and hooks) — defaults to 'shackle' and
// warns, since that's a lossy guess an admin may want to correct to 'hook'.
const migrateRiggingLedgerFields = (migrated) => {
  const rows = Array.isArray(migrated.rigging_inventory_ledger) ? migrated.rigging_inventory_ledger : [];
  migrated.rigging_inventory_ledger = rows.map((row) => {
    if (row.rigging_id) return row.status ? row : { ...row, status: 'in_service' };
    const newType = LEGACY_RIGGING_CATEGORY_MAP[row.rigging_category] || 'wire_rope_sling';
    if (row.rigging_category === 'Shackle_Hook') {
      console.warn(`[migrateRiggingLedgerFields] rigging_inventory_ledger/${row.id} (serial_tag "${row.serial_tag}") was category Shackle_Hook, which has no exact match in the new rigging_type enum — defaulted to 'shackle'. Correct to 'hook' in the Rigging Registry if this item is actually a hook.`);
    }
    return { ...row, rigging_id: row.serial_tag || row.id, rigging_type: newType, status: row.status || 'in_service' };
  });
};

// Backfills RiggingInspection.rigging_asset_id by matching trimmed/
// case-insensitive equipment_id against rigging_inventory_ledger.rigging_id.
// Must run AFTER migrateRiggingLedgerFields so rigging_id actually exists.
// Idempotent (skips records that already have the FK). Unmatched records
// are warned about and left exactly as-is — equipment_id preserved,
// rigging_asset_id left blank — never dropped.
const migrateRiggingInspectionAssetLinks = (migrated) => {
  const inspections = Array.isArray(migrated.RiggingInspection) ? migrated.RiggingInspection : [];
  if (inspections.length === 0) return;
  const assets = Array.isArray(migrated.rigging_inventory_ledger) ? migrated.rigging_inventory_ledger : [];

  migrated.RiggingInspection = inspections.map((inspection) => {
    if (inspection.rigging_asset_id) return inspection;
    const match = assets.find((a) => toLowerCase(a.rigging_id) === toLowerCase(inspection.equipment_id) && toLowerCase(a.rigging_id) !== '');
    if (!match) {
      console.warn(`[migrateRiggingInspectionAssetLinks] RiggingInspection/${inspection.id} has equipment_id "${inspection.equipment_id}" with no matching rigging_inventory_ledger.rigging_id — left unlinked, not dropped. Link it manually from the Rigging Registry if the asset exists under a different tag.`);
      return inspection;
    }
    return { ...inspection, rigging_asset_id: match.id };
  });
};

// employees.platform_role (single string) was replaced by platform_roles (an
// array) so one employee can hold multiple platform roles at once — see
// rbacConfig.jsx's getUserPermissions, which already unions allowed_modules/
// allowed_widgets across every role in an array. Folds any pre-existing
// single-role records forward into a one-element array rather than dropping
// them; idempotent since it only rewrites rows that still carry the legacy
// string field.
// employees.supervisor_name was always free text with no FK — added
// supervisor_id (nullable FK to employees) so Timecard supervisor-approval
// (see Timecard.status) has a real relationship to query against. Backfills
// supervisor_id only where supervisor_name is an EXACT, UNIQUE full_name
// match against another active employee — never a fuzzy/best-effort guess.
// Idempotent: only rewrites rows that still have supervisor_name set but no
// supervisor_id yet. Rows that don't resolve (no match, or the name matches
// more than one active employee) are left with supervisor_id null and
// reported via console.warn so HR can resolve them by hand on the employee
// profile's new Supervisor field (EmployeeProfileDialog.jsx) rather than the
// migration silently guessing wrong.
const migrateSupervisorIdFromName = (migrated) => {
  const rows = Array.isArray(migrated.employees) ? migrated.employees : [];
  if (rows.length === 0) return;
  const activeByName = new Map();
  const nameCounts = new Map();
  rows.forEach((row) => {
    if (!row.is_active || !row.full_name) return;
    const key = row.full_name.trim();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    activeByName.set(key, row);
  });

  migrated.employees = rows.map((row) => {
    if (!row.supervisor_name || row.supervisor_id) return row;
    const key = row.supervisor_name.trim();
    const count = nameCounts.get(key) || 0;
    if (count !== 1) {
      console.warn(`[migrateSupervisorIdFromName] employees/${row.id} (${row.full_name}) has supervisor_name "${row.supervisor_name}" which ${count === 0 ? 'matches no active employee' : 'matches more than one active employee'} — supervisor_id left blank. Set it by hand on the employee profile.`);
      return row;
    }
    const match = activeByName.get(key);
    if (match.id === row.id) return row; // never self-supervise
    return { ...row, supervisor_id: match.id };
  });
};

const migrateEmployeePlatformRoles = (migrated) => {
  const rows = Array.isArray(migrated.employees) ? migrated.employees : [];
  migrated.employees = rows.map((row) => {
    if (!('platform_role' in row)) return row;
    const { platform_role, ...rest } = row;
    const existingRoles = Array.isArray(rest.platform_roles) ? rest.platform_roles : [];
    const roles = existingRoles.length > 0 ? existingRoles : (platform_role ? [platform_role] : []);
    return { ...rest, platform_roles: roles };
  });
};

// The 2026-09-11 TENANT_SCOPED_ENTITIES audit (see the array's own comment
// above) added 63 entities plus CustomRole to real tenant scoping for the
// first time. Several of them ship hand-authored bootstrap-store seed data
// (PieceMark, Vendor, Customer, User, RFI, Document, station_logs,
// qa_inspections, and more) written before tenant scoping existed for them
// — those literal rows have no company_id at all, so the instant scoping
// turned on, applyTenantScope's filter (record.company_id === effective
// tenant) silently hid every one of them from every session, including a
// super_admin impersonating the very company (Hancock) this seed data is
// for. This is the generic fix, covering every currently- and
// future-scoped entity in one place rather than one bespoke migration per
// entity discovered missing it (CustomRole's fix, prior to this commit,
// was the first instance of exactly this pattern).
//
// There is no field on any of these legacy rows (no created_by, no linking
// entity) that identifies which tenant they actually belong to, so this
// cannot truly derive the right answer — it assigns 'company-hancock' as
// the one documented assumption, since Hancock is the only real (non-demo)
// tenant this app has shipped to so far and every other already-scoped
// seed row in this file already defaults there. A future multi-tenant
// launch with other real companies whose data predates this fix would need
// those specific rows manually reassigned — this backfill cannot tell them
// apart from Hancock's own. Idempotent: only rewrites rows still missing
// company_id, and only for entities in TENANT_SCOPED_ENTITIES (so a
// genuinely global entity intentionally left off that list, like
// login_slideshow_images, is never touched).
const backfillMissingTenantCompanyId = (migrated) => {
  TENANT_SCOPED_ENTITIES.forEach((entityName) => {
    const rows = Array.isArray(migrated[entityName]) ? migrated[entityName] : null;
    if (!rows || rows.length === 0) return;
    migrated[entityName] = rows.map((row) => (
      row.company_id ? row : { ...row, company_id: 'company-hancock' }
    ));
  });
};

// The Ohio/Hancock County tax fallback used to be hardcoded (taxRate.js);
// it's now each company's own Company.home_tax_* (Settings > Company).
// Give Hancock's already-stored record its values once, so its bids keep
// the same tax. Only while home_tax_state has never been set.
const backfillHancockHomeTax = (migrated) => {
  const rows = Array.isArray(migrated.Company) ? migrated.Company : null;
  if (!rows) return;
  migrated.Company = rows.map((c) => (c.id === 'company-hancock' && c.home_tax_state === undefined
    ? { ...c, home_tax_county: 'Hancock', home_tax_state: 'OH', home_tax_rate: 0.0675 }
    : c));
};

// Every Document.create() call site used to omit is_archived, leaving it
// undefined. Documents.jsx's main list filters strictly on
// `is_archived === false` (matchesFilters uses ===, not loose equality), so
// every document ever created was permanently invisible there even though
// the create calls all succeeded — Legal.jsx's own document list isn't
// affected since it doesn't filter this way. Idempotent: only rewrites rows
// where is_archived is still undefined.
const backfillDocumentIsArchived = (migrated) => {
  const rows = Array.isArray(migrated.Document) ? migrated.Document : null;
  if (!rows || rows.length === 0) return;
  migrated.Document = rows.map((row) => (
    row.is_archived === undefined ? { ...row, is_archived: false } : row
  ));
};

// Generic backfill for the shared StatusHistoryEntry log (src/lib/
// statusHistory.js, StatusHistoryModal) — every entity below writes its
// status changes there now instead of a bespoke per-entity history. Runs on
// every load but is idempotent per record: a record is only ever backfilled
// once, since after that its (entity_type, entity_id, field_name) already
// has a StatusHistoryEntry row and the guard below skips it on every
// subsequent call.
const STATUS_HISTORY_BACKFILL_TARGETS = [
  { entityKey: 'Bid', fieldName: 'status' },
  { entityKey: 'Project', fieldName: 'status' },
  { entityKey: 'pieces', fieldName: 'workflow_status' },
  { entityKey: 'pieces', fieldName: 'field_status' },
  { entityKey: 'DisciplinaryAction', fieldName: 'status', changedByField: 'supervisor_name' },
  { entityKey: 'loads', fieldName: 'status' },
  { entityKey: 'qa_inspections', fieldName: 'status', changedByField: 'inspector_id' },
  { entityKey: 'rigging_inventory_ledger', fieldName: 'status' },
];

const backfillStatusHistory = (migrated) => {
  if (!Array.isArray(migrated.StatusHistoryEntry)) migrated.StatusHistoryEntry = [];
  const history = migrated.StatusHistoryEntry;
  const hasEntry = (entityType, entityId, fieldName) =>
    history.some((h) => h.entity_type === entityType && h.entity_id === entityId && h.field_name === fieldName);
  const pushEntry = (entry) => {
    const changedAt = entry.changed_at || new Date().toISOString();
    history.push({
      id: createId(),
      company_id: entry.company_id || '',
      entity_type: entry.entity_type,
      entity_id: entry.entity_id,
      field_name: entry.field_name,
      from_value: entry.from_value ?? null,
      to_value: entry.to_value,
      changed_by: entry.changed_by || 'Unknown',
      changed_at: changedAt,
      note: entry.note || '',
      created_date: changedAt,
      updated_date: changedAt,
    });
  };

  // RFI predates this system and kept its own embedded status_history array
  // (RFIs.jsx) with a real reconstructed trail for seeded/demo data
  // (demoDataSeeder.js) — convert every real entry from that array instead
  // of collapsing it to one synthetic line, so that fidelity isn't lost in
  // the move to the shared system. Falls back to a single synthetic entry
  // only for a row that somehow has neither. RFI itself carries no
  // company_id (it predates tenant scoping too), so the best-effort source
  // for one is its linked Project.
  if (Array.isArray(migrated.RFI)) {
    migrated.RFI.forEach((r) => {
      if (hasEntry('RFI', r.id, 'status')) return;
      const project = (migrated.Project || []).find((p) => p.id === r.project_id);
      const companyId = project?.company_id || '';
      const sourceEntries = Array.isArray(r.status_history) && r.status_history.length > 0
        ? r.status_history
        : [{
          from: null,
          to: r.status || 'draft',
          changed_by: r.submitted_by || 'System',
          changed_at: r.updated_date || r.created_date,
          note: 'Backfilled — no history recorded before this point.',
        }];
      sourceEntries.forEach((entry) => pushEntry({
        company_id: companyId,
        entity_type: 'RFI',
        entity_id: r.id,
        field_name: 'status',
        from_value: entry.from,
        to_value: entry.to,
        changed_by: entry.changed_by,
        changed_at: entry.changed_at || r.created_date,
        note: entry.note,
      }));
    });
  }

  STATUS_HISTORY_BACKFILL_TARGETS.forEach(({ entityKey, fieldName, changedByField }) => {
    const rows = Array.isArray(migrated[entityKey]) ? migrated[entityKey] : [];
    rows.forEach((record) => {
      if (hasEntry(entityKey, record.id, fieldName)) return;
      const value = record[fieldName];
      if (value === undefined || value === null || value === '') return;
      pushEntry({
        company_id: record.company_id,
        entity_type: entityKey,
        entity_id: record.id,
        field_name: fieldName,
        from_value: null,
        to_value: value,
        changed_by: (changedByField && record[changedByField]) || 'System',
        changed_at: record.updated_date || record.created_date,
        note: 'Backfilled — no history recorded before this point.',
      });
    });
  });
};

// Backfills the piece-lifecycle events (piece_timing_events.event_type
// qr_created/received) that predate this feature, so every existing piece's
// PieceTimeline has a starting point instead of an empty history. Guarded by
// hasEvent exactly like backfillStatusHistory above — this runs on every
// persist() call, so it must be a no-op once the events already exist rather
// than re-inserting them.
//
// qr_created has no real generation timestamp anywhere in this app (pieces
// are seed-only — there is no in-app pieces.create() flow — and
// qr_payload_string is a static seeded string with no companion timestamp
// field). created_date is used as the best-effort proxy per product
// decision, not a claim that it's the true QR-generation time.
const backfillPieceLifecycleEvents = (migrated) => {
  if (!Array.isArray(migrated.piece_timing_events)) migrated.piece_timing_events = [];
  const events = migrated.piece_timing_events;
  const hasEvent = (pieceId, eventType) => events.some((e) => e.piece_id === pieceId && e.event_type === eventType);
  const pushEvent = (event) => {
    events.push({
      id: createId(),
      company_id: event.company_id || '',
      piece_id: event.piece_id,
      station_id: event.station_id ?? null,
      event_type: event.event_type,
      scanned_by: event.scanned_by || 'System',
      scanned_at: event.scanned_at,
      notes: event.notes || 'Backfilled — no history recorded before this point.',
      created_date: event.scanned_at,
      updated_date: event.scanned_at,
    });
  };

  (Array.isArray(migrated.pieces) ? migrated.pieces : []).forEach((piece) => {
    if (!hasEvent(piece.id, 'qr_created')) {
      pushEvent({
        company_id: piece.company_id,
        piece_id: piece.id,
        event_type: 'qr_created',
        scanned_at: piece.created_date || new Date().toISOString(),
      });
    }
    if (piece.field_status === 'On_Site' && !hasEvent(piece.id, 'received')) {
      pushEvent({
        company_id: piece.company_id,
        piece_id: piece.id,
        event_type: 'received',
        scanned_at: piece.updated_date || piece.created_date || new Date().toISOString(),
      });
    }
  });
};

const migrateStore = (store) => {
  const seeded = buildSeedData();
  const migrated = { ...store };

  Object.entries(seeded).forEach(([entityName, seedItems]) => {
    if (!Array.isArray(migrated[entityName])) {
      migrated[entityName] = [...seedItems];
      return;
    }

    if (entityName === 'User') {
      const mergedUsers = [...migrated[entityName]];
      seedItems.forEach((seedUser) => {
        const existing = mergedUsers.find((entry) => entry.email === seedUser.email || entry.id === seedUser.id);
        if (!existing) {
          mergedUsers.push(seedUser);
          return;
        }
        // The primary demo admin's role/tenant assignment is authoritative
        // from the seed — patch it onto an already-persisted browser session
        // too, not just brand-new installs, otherwise this fix would be
        // inert for anyone who already has local data (the exact case this
        // was reported against).
        if (existing.email === 'admin@steelos.dev') {
          existing.roles = seedUser.roles;
          existing.company_id = seedUser.company_id;
        }
      });
      migrated[entityName] = mergedUsers;
      return;
    }

    // New demo tenants (e.g. the SteelOS_ShopFab pack's Ridgeline company)
    // and their seed employees are added to buildSeedData() over time, same
    // as the demo Users above — merge any seed row whose id isn't already
    // present rather than falling into the generic "only replaces an EMPTY
    // array" branch below, which would silently never add them to anyone's
    // already-persisted local store (this app's normal steady state — see
    // the portable-persistence comment in vite.config.js). Existing rows are
    // never touched.
    if (entityName === 'Company' || entityName === 'employees') {
      const merged = [...migrated[entityName]];
      seedItems.forEach((seedItem) => {
        if (!merged.some((entry) => entry.id === seedItem.id)) {
          merged.push(seedItem);
        }
      });
      migrated[entityName] = merged;
      return;
    }

    // The pieces/station_logs/qa_inspections schemas were reshaped (new field
    // names, new enums). Reseed ONLY while a pre-reshape (legacy-shaped) row
    // is still present — this must not be unconditional, since persist() calls
    // loadStore()/migrateStore() on every single write to any entity, and an
    // unconditional reseed here would wipe real data on someone else's write.
    if (entityName === 'pieces' && migrated[entityName].some(isLegacyPieceShape)) {
      migrated[entityName] = [...seedItems];
      return;
    }
    if (entityName === 'station_logs' && migrated[entityName].some(isLegacyStationLogShape)) {
      migrated[entityName] = [...seedItems];
      return;
    }
    if (entityName === 'qa_inspections' && migrated[entityName].some(isLegacyQaShape)) {
      migrated[entityName] = [...seedItems];
      return;
    }

    if (entityName === 'Project') {
      const targetId = seedItems[0]?.id;
      const existing = migrated[entityName].find((item) => item.id === targetId);
      if (existing) {
        Object.assign(existing, { ...seedItems[0], ...existing });
      } else if (migrated[entityName].length === 0) {
        migrated[entityName] = [...seedItems];
      }
      return;
    }

    if (migrated[entityName].length === 0) {
      migrated[entityName] = [...seedItems];
    }
  });

  // `projects` (lowercase) was a duplicate, orphaned entity that diverged
  // from the canonical `Project` — retired in favor of a single source of
  // truth. Purge any copy still sitting in a browser's persisted store from
  // before the retirement so it doesn't linger as dead, unread data.
  delete migrated.projects;

  // quality_inspection_records predates the AISC Fabricator/Erector track
  // split (Quality.jsx) and has no seed data, so the seeded-entity loop above
  // never touches it. Backfill `track` on every existing row from its old
  // category text rather than orphaning pre-split records from the new
  // track-based reporting — this app's cert tracker was Fabricator-only
  // before the split, so only the field-bolting category is inferred as
  // Erector and everything else defaults to Fabricator.
  if (Array.isArray(migrated.quality_inspection_records)) {
    migrated.quality_inspection_records = migrated.quality_inspection_records.map((r) => {
      if (r.track === 'fabricator' || r.track === 'erector') return r;
      const category = String(r.category || '').toLowerCase();
      return { ...r, track: category.includes('bolt') ? 'erector' : 'fabricator' };
    });
  }

  if (!Array.isArray(migrated.change_orders)) {
    migrated.change_orders = [...seeded.change_orders];
  }

  if (!Array.isArray(migrated.shop_sequences)) {
    migrated.shop_sequences = [...seeded.shop_sequences];
  }

  migrateLegacyShippingLoads(migrated);
  migrateEmployeePlatformRoles(migrated);
  migrateSupervisorIdFromName(migrated);
  backfillMissingTenantCompanyId(migrated);
  backfillDocumentIsArchived(migrated);
  backfillHancockHomeTax(migrated);
  migrateRiggingLedgerFields(migrated);
  migrateRiggingInspectionAssetLinks(migrated);
  backfillStatusHistory(migrated);
  backfillPieceLifecycleEvents(migrated);
  purgeExpiredAuditLogs(migrated);
  reportOrphanedDocumentBlobs(migrated);

  return migrated;
};

// The database document is read/written through dbPersistence.js
// (IndexedDB, held in memory) once main.jsx has initialized it; before that,
// or where IndexedDB isn't available, the old localStorage slot is used.
const readDbRaw = () => (isDbPersistenceReady() && hasIndexedDbBackend() ? getDbString() : getStorage().getItem(STORAGE_KEY));
const writeDbRaw = (raw) => {
  if (isDbPersistenceReady() && setDbString(raw)) return;
  getStorage().setItem(STORAGE_KEY, raw);
};

const loadStore = () => {
  const raw = readDbRaw();
  if (!raw) {
    const seeded = buildSeedData();
    writeDbRaw(JSON.stringify(seeded));
    return seeded;
  }

  try {
    const parsed = JSON.parse(raw);
    const migrated = migrateStore(parsed);
    const migratedRaw = JSON.stringify(migrated);
    if (migratedRaw !== raw) writeDbRaw(migratedRaw);
    return migrated;
  } catch {
    const seeded = buildSeedData();
    writeDbRaw(JSON.stringify(seeded));
    return seeded;
  }
};

// Best-effort mirror of every save out to db.json on disk, via the dev-server
// middleware in vite.config.js (see the comment there for why this can't be
// a direct filesystem write from here — this file runs in the browser).
// Fire-and-forget and silently swallowed on failure: this only exists under
// `npm run dev`, so it must be a strict no-op everywhere else (production
// build, tests, SSR) rather than something callers have to guard against.
//
// Debounced rather than fired per-call: a burst of writes (bulk seeding, for
// example) previously queued one unsequenced POST per call, and since these
// are all in-flight concurrently against the same localhost endpoint, an
// EARLIER call's request could complete AFTER a later one's — last write
// wins on disk, so the earlier (staler, less-complete) snapshot could
// silently clobber the later one, losing data on the next reload even
// though localStorage itself (read synchronously, same-tab) was always
// correct. Collapsing a burst into a single POST of the latest snapshot,
// sent once the burst goes quiet, removes that race entirely.
let pendingSyncStore = null;
let pendingSyncTimer = null;
const SYNC_DEBOUNCE_MS = 250;

const syncStoreToFile = (store) => {
  // Dev-only: the /__db-sync endpoint is provided by the Vite dev-server
  // middleware in vite.config.js and does not exist in any production build.
  // Without this guard every write POSTs the entire store and 405s.
  if (!import.meta.env?.DEV) return;
  if (typeof fetch !== 'function') return;
  pendingSyncStore = store;
  if (pendingSyncTimer) clearTimeout(pendingSyncTimer);
  pendingSyncTimer = setTimeout(() => {
    const toSend = pendingSyncStore;
    pendingSyncTimer = null;
    pendingSyncStore = null;
    try {
      fetch('/__db-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toSend),
      }).catch(() => {});
    } catch (e) {
      // no-op
    }
  }, SYNC_DEBOUNCE_MS);
};

// Saves go to IndexedDB (dbPersistence.js — no practical size cap). Only the
// localStorage fallback (no IndexedDB) can fill up, at about 5 MB; when it
// does, say so plainly instead of a raw DOMException.
export const STORAGE_FULL_MESSAGE = 'This browser’s SteelOS storage is full, so the change was not saved.';
const isQuotaError = (e) => e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);

const saveStore = (store) => {
  try {
    writeDbRaw(JSON.stringify(store));
  } catch (e) {
    if (isQuotaError(e)) {
      const err = new Error(STORAGE_FULL_MESSAGE);
      err.code = 'STORAGE_FULL';
      throw err;
    }
    throw e;
  }
  syncStoreToFile(store);
};

const ensureCollection = (store, entityName) => {
  if (!store[entityName]) {
    store[entityName] = [];
  }
  return store[entityName];
};

const normalizeRecord = (entityName, record) => {
  const now = new Date().toISOString();
  return {
    id: record.id || createId(),
    created_date: record.created_date || now,
    updated_date: record.updated_date || now,
    ...record
  };
};

const sortRecords = (records, sortField = '-created_date') => {
  const direction = sortField.startsWith('-') ? -1 : 1;
  const field = sortField.replace(/^[+-]/, '');

  return [...records].sort((left, right) => {
    const leftValue = left[field];
    const rightValue = right[field];

    if (leftValue === rightValue) return 0;

    if (leftValue == null) return 1;
    if (rightValue == null) return -1;

    if (typeof leftValue === 'number' && typeof rightValue === 'number') {
      return (leftValue - rightValue) * direction;
    }

    return String(leftValue).localeCompare(String(rightValue)) * direction;
  });
};

const matchesFilters = (record, filters = {}) => {
  if (!filters || typeof filters !== 'object') return true;

  return Object.entries(filters).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && '$in' in expected) {
      return expected.$in.includes(record[key]);
    }

    return record[key] === expected;
  });
};

export const getLocalStore = () => {
  const store = loadStore();
  return store;
};

export const getAuthState = () => {
  const storage = getStorage();
  const raw = storage.getItem(AUTH_STORAGE_KEY);
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const setAuthState = (state) => {
  const storage = getStorage();
  if (!state) {
    storage.removeItem(AUTH_STORAGE_KEY);
    return;
  }

  storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(state));
};

// Multi-tenant firewall. HONESTY NOTE: this app has no real backend — every
// tenant's data still lives in one browser's single localStorage blob. This
// filter makes tenant isolation behave correctly for normal in-app use; it
// is NOT a real security boundary (devtools access to storage bypasses it
// entirely). Only entities in this whitelist are scoped — everything else in
// this app is unaffected.
//
// This list was regenerated from scratch (2026-09-11) after an audit found
// 63 registered entities that declare a `company_id` property in their
// schema/entities/*.jsonc file but had silently drifted out of this
// whitelist — meaning they received zero tenant filtering despite holding
// one company's data (User, Vendor, Customer, Contract, the entire payroll
// family, PieceMark, and more). `CustomRole` had no `company_id` concept at
// all and has been added as a new field (see its .jsonc) plus this entry.
// Several of these entities' hand-authored bootstrap seed data predates
// tenant scoping and has no company_id at all — see
// `backfillMissingTenantCompanyId` below, which fixes that generically for
// every entity in this list rather than one-off per entity discovered
// missing it.
//
// `scripts/check-tenant-scoping.mjs` (wired into `npm run build` as a
// prebuild step) now fails the build if any registered entity gains a
// `company_id` schema field without also being added here — so this list
// can no longer drift silently again the way it already has once.
const TENANT_SCOPED_ENTITIES = [
  'AIFinding',
  'AIReviewSkill',
  'AchIncoming',
  'AchOutgoing',
  'AdHocShipment',
  'AdjustmentLog',
  'ApiCredential',
  'ApiIntegrationLog',
  'ApiTokenVault',
  'AuditLog',
  'BankAccount',
  'BankIntegrationConfig',
  'BankTransaction',
  'Bid',
  'BidReviewReport',
  'BudgetLine',
  'CertifiedPayrollReport',
  'CertifiedPayrollSubmission',
  'CloseChecklistItem',
  'CompanyLetterhead',
  'CompanyProposalTerms',
  'Contract',
  'CostCategoryDefaultRate',
  'CostCode',
  'CrewAssignment',
  'CustomRole',
  'Customer',
  'Deduction',
  'DeliveryPricingTier',
  'DetailerImportBatch',
  'DetailerImportedPiece',
  'ProjectDrawing',
  'ProjectFolder',
  'DisciplinaryAction',
  'Document',
  'EmployeeBankAccount',
  'EmployeePayRate',
  'EmployeePtoPolicy',
  'EmployerTax',
  'EquipmentService',
  'EquipmentUsageLog',
  'FailedAccessLog',
  'HistoricalVariance',
  'IntelligenceRule',
  'InventoryItem',
  'InvoiceReceivable',
  'JobCostLedgerEntry',
  'JobLaborAllocation',
  'LegalAuditEvent',
  'LienWaiver',
  'MaterialGradeOption',
  'MaterialOptimizationRun',
  'MaterialShapeType',
  'MaterialSizeOption',
  'MaterialTakeoffLine',
  'Meeting',
  'MeetingNoteLog',
  'Memo',
  'MillTestReport',
  'MonthEndClose',
  'Notification',
  'PayPeriod',
  'Payment',
  'PayrollAdjustment',
  'PayrollGLMapping',
  'PayrollJournal',
  'PayrollLiability',
  'PayrollLine',
  'PayrollLineDeduction',
  'PayrollLineTax',
  'PayrollRegisterLine',
  'PayrollRule',
  'PayrollRun',
  'PieceMark',
  'Project',
  'ProjectBulletin',
  'ProjectCommission',
  'ProjectCommissionPayment',
  'ProjectJobCostSummary',
  'ProjectMeetingNote',
  'ProjectSequenceArea',
  'PtoBalance',
  'PtoPolicy',
  'PtoTransaction',
  'RFI',
  'RecurringCashItem',
  'ReviewChecklistItem',
  'RiggingInspection',
  'SafetyMeeting',
  'SalesCommissionConfig',
  'SalesCommissionPayout',
  'SalesmanCommissionRate',
  'ScopeReviewQuestion',
  'ServiceSchedule',
  'ShopDrawing',
  'ShopFloorZone',
  'SovLine',
  'StatusHistoryEntry',
  'StatutoryNotice',
  'StockLengthOption',
  'StockMaterialUnit',
  'Subcontract',
  'SubcontractPayApp',
  'Submittal',
  'SystemSetting',
  'TakeoffLine',
  'TaxRate',
  'TaxWithholding',
  'TimeEntry',
  'Timecard',
  'WorkSchedule',
  'WeekSchedule',
  'TagPrintJob',
  'TmLaborEstimateLineItem',
  'TmLaborRate',
  'TmMaterialLineItem',
  'TmMaterialUsage',
  'TmSubcontractorLineItem',
  'TurnoverMeetingRecord',
  'User',
  'UserSessionLog',
  'Vendor',
  'VendorBill',
  'VendorPricingLink',
  'ai_contract_reviews',
  'attendance_punches',
  'blueprint_takeoffs',
  'calendar_events',
  'candidate_documents',
  'candidate_profiles',
  'combining_runs',
  'company_templates',
  'contract_exception_lines',
  'credit_card_expenses',
  'disciplinary_records',
  'employee_certifications',
  'employee_disciplinary_files',
  'employee_documents',
  'employee_hiring_documents',
  'employee_portal_sessions',
  'employees',
  'erection_fleet_assets',
  'executive_metrics_snapshots',
  'field_hook_logs',
  'fleet_repair_logs',
  'form_layouts',
  'frontend_contract_reviews',
  'heavy_equipment_inspections',
  'inventory_transactions',
  'issued_assets',
  'load_items',
  'loads',
  'manager_overrides',
  'ncr_records',
  'payroll_document_mappings',
  'piece_production_logs',
  'piece_timing_events',
  'pieces',
  'print_label_jobs',
  'purchase_order_lines',
  'purchase_requisitions',
  'qa_inspections',
  'quality_inspection_records',
  'receiving_logs',
  'remnant_inventory',
  'report_templates',
  'rigging_inventory_ledger',
  'safety_incidents',
  'saved_kpi_dashboards',
  'shipping_manifests',
  'shop_schedules',
  'station_logs',
  'steel_catalog',
  'takeoff_tool_sets',
  'time_off_requests'
];

// A super_admin session NEVER falls back to its own User row's company_id —
// even a seeded demo account holding both 'admin' and 'super_admin' plus a
// home company_id (e.g. "Demo Admin" / company-hancock) must not resolve a
// tenant until it explicitly impersonates one. Mirrors tenantContext.js's
// getEffectiveCompanyId (duplicated rather than imported, like the rest of
// this file's tenant-scoping logic already was before this change).
const getEffectiveCompanyId = () => {
  const auth = getAuthState();
  if (!auth?.user) return null;
  if (auth.impersonating_company_id) return auth.impersonating_company_id;
  const roles = (auth.user.roles || []).map((r) => String(r).toLowerCase());
  if (roles.includes('super_admin')) return null;
  return auth.user.company_id || null;
};

// A super_admin session that is NOT currently impersonating a tenant.
const isSuperAdminSession = () => {
  const auth = getAuthState();
  if (auth?.impersonating_company_id) return false;
  const roles = (auth?.user?.roles || []).map((r) => String(r).toLowerCase());
  return roles.includes('super_admin');
};

// The only tenant-scoped entities a non-impersonating super_admin may read
// unfiltered, cross-tenant — the platform-metrics numbers on the Super Admin
// landing page (active session hours, integration error counts). Everything
// else that's individual-tenant operational/financial data (Project, Bid,
// employees, VendorBill, ...) must stay invisible until they explicitly
// impersonate a specific tenant via startImpersonation().
const PLATFORM_METRICS_ENTITIES = ['ApiIntegrationLog', 'UserSessionLog'];

// Fails OPEN (no filter) when there's no resolvable tenant for an ordinary
// session — this is a demo app where correctness/non-breakage during edge
// cases (auth still loading, seed/migration code running before any session
// exists) matters more than pretending this is a real security control. A
// non-impersonating super_admin session is the one case that fails CLOSED
// instead: it has no home tenant by design (see getEffectiveCompanyId), so
// "no resolvable tenant" there means "hasn't picked one yet," not "an
// edge case to wave through."
const applyTenantScope = (entityName, records) => {
  if (!TENANT_SCOPED_ENTITIES.includes(entityName)) return records;
  if (isSuperAdminSession()) {
    return PLATFORM_METRICS_ENTITIES.includes(entityName) ? records : [];
  }
  const companyId = getEffectiveCompanyId();
  if (!companyId) return records;
  return records.filter((item) => item.company_id === companyId);
};

// The standard material catalog (95 shapes, ~4,000 sizes, 221 grades) and
// the IRONSIGHT steel_catalog seed belong to every company, but only Hancock
// ever had them stored — so every other company's takeoffs showed no shapes
// or sizes. Copying ~1 MB per company into localStorage would run into the
// browser's ~5 MB limit, so instead each company sees the standard rows
// virtually (built from the bundled seed, its own id prefix), merged with
// what it has stored. A stored row with the same id wins; a tombstone
// ({ id, company_id, _deleted: true }) hides a standard row the company's
// admin deleted. A standard row is written for real the first time it's
// edited or deleted (materializeCatalogRow).
const CATALOG_SEED_ENTITIES = new Set(['MaterialShapeType', 'MaterialSizeOption', 'MaterialGradeOption', 'steel_catalog']);
const CATALOG_SEED_DATE = '2026-09-02T00:00:00.000Z';
const catalogSeedCache = new Map();

const catalogSeedFor = (companyId) => {
  if (!catalogSeedCache.has(companyId)) {
    const material = buildMaterialCatalogSeedData(CATALOG_SEED_DATE, companyId);
    const build = { ...material, steel_catalog: buildSteelCatalogSeedData(CATALOG_SEED_DATE, companyId) };
    const byId = {};
    Object.entries(build).forEach(([entity, rows]) => { byId[entity] = new Map(rows.map((r) => [r.id, r])); });
    catalogSeedCache.set(companyId, { rows: build, byId });
  }
  return catalogSeedCache.get(companyId);
};

// Scoped stored rows -> stored rows (minus tombstones) + standard rows the
// company doesn't have stored. Only for a resolvable tenant: a
// non-impersonating super_admin still sees nothing.
const withCatalogSeed = (entityName, scopedRows) => {
  if (!CATALOG_SEED_ENTITIES.has(entityName) || isSuperAdminSession()) return scopedRows;
  const companyId = getEffectiveCompanyId();
  if (!companyId) return scopedRows;
  const storedIds = new Set(scopedRows.map((r) => r.id));
  const seed = (catalogSeedFor(companyId).rows[entityName] || []).filter((r) => !storedIds.has(r.id));
  return [...scopedRows.filter((r) => !r._deleted), ...seed];
};

// Stored index of `id`, writing the company's standard row for it first when
// it's only virtual. -1 when it's neither.
const materializeCatalogRow = (entityName, collection, id) => {
  const index = collection.findIndex((item) => item.id === id);
  if (index >= 0 || !CATALOG_SEED_ENTITIES.has(entityName)) return index;
  const companyId = getEffectiveCompanyId();
  const seedRow = companyId && !isSuperAdminSession() ? catalogSeedFor(companyId).byId[entityName]?.get(id) : null;
  if (!seedRow) return -1;
  collection.push({ ...seedRow });
  return collection.length - 1;
};

const isCatalogSeedId = (entityName, companyId, id) => Boolean(companyId && catalogSeedFor(companyId).byId[entityName]?.has(id));

const stampTenant = (entityName, data) => {
  if (!TENANT_SCOPED_ENTITIES.includes(entityName) || data.company_id) return data;
  if (isSuperAdminSession() && !PLATFORM_METRICS_ENTITIES.includes(entityName)) {
    throw new Error('Cross-tenant write denied — impersonate a tenant before creating its data.');
  }
  const companyId = getEffectiveCompanyId();
  return companyId ? { ...data, company_id: companyId } : data;
};

const assertTenantAccess = (entityName, record) => {
  if (!TENANT_SCOPED_ENTITIES.includes(entityName)) return;
  if (isSuperAdminSession()) {
    if (PLATFORM_METRICS_ENTITIES.includes(entityName)) return;
    throw new Error('Cross-tenant access denied — impersonate a tenant before modifying its data.');
  }
  const companyId = getEffectiveCompanyId();
  if (!companyId || !record.company_id) return;
  if (record.company_id !== companyId) {
    throw new Error('Cross-tenant access denied.');
  }
};

// Hard DB-layer constraint: a station_logs write may never route a piece into
// station_id 6 (Paint) unless qa_inspections already has an Approved 2_Weld
// record for that piece. Enforced here — inside the mock DB itself — rather
// than only in the UI, so no caller (this app or a future one) can bypass it.
const enforcePaintStationLock = (entityName, data) => {
  if (entityName !== 'station_logs' || data?.station_id == null || !data?.piece_id) return;
  const store = getLocalStore();
  // The station's own rule (Admin → Shop Stations, "Piece must pass before
  // starting here") for the company that owns this piece — the defaults keep
  // the original rule: Paint needs an Approved weld inspection. An active
  // Expedite_Part manager override (Module 10b Emergency Bypass) skips it.
  const piece = (store.pieces || []).find((p) => p.id === data.piece_id);
  const companyId = piece?.company_id || data.company_id || getEffectiveCompanyId();
  const settingRow = (store.SystemSetting || []).find((r) => r.setting_group === 'production' && (!companyId || r.company_id === companyId)) || null;
  const block = inspectionGateBlock({
    stationId: data.station_id,
    pieceId: data.piece_id,
    pieceLabel: piece?.piece_mark || 'This piece',
    qaInspections: store.qa_inspections || [],
    overrides: store.manager_overrides || [],
  }, buildShopStationConfig(settingRow));
  if (block) throw new Error(`${block.title}. ${block.message}`);
};

// A week's work schedule (WeekSchedule) is HR's record of what each day was
// scheduled as: today and earlier days can't change, the change history can
// only grow, and a week with any such day can't be deleted. Enforced here,
// at the write, so no screen can get around it (workSchedules.js).
const enforceWeekScheduleLock = (entityName, before, after) => {
  if (entityName !== 'WeekSchedule') return;
  if (after === null) {
    if (before?.week_start && WEEK_DAYS.some((d) => isDayLocked(before.week_start, d.key))) {
      throw new Error('This week has already started, so its schedule is kept for the record and cannot be deleted.');
    }
    return;
  }
  const problem = weekLockViolation(before, after);
  if (problem) throw new Error(problem);
};

// Material catalog writes (MaterialShapeType / MaterialSizeOption /
// MaterialGradeOption / steel_catalog / StockLengthOption) are role-checked
// here, at the write itself, the same way the paint lock above is — so a
// hidden button is never the only guard. Adding a size and the takeoff's
// first weight save are open to estimators; everything else is admin /
// super_admin (impersonating). See materialCatalogRoles.js checkCatalogWrite.
// No signed-in user (seed/migration code) is let through, matching this
// file's fail-open convention for sessionless edge cases.
const enforceMaterialCatalogWrite = (entityName, action, before, data) => {
  const auth = getAuthState();
  if (!auth?.user) return;
  const error = checkCatalogWrite({
    entityName,
    action,
    roles: auth.user.roles || [],
    impersonating: Boolean(auth.impersonating_company_id),
    isAdminFlag: auth.user.is_admin === true,
    before,
    data,
  });
  if (error) throw new Error(error);
};

// Immutable, field-level audit trail. Every db.entities.*.create/update/
// delete/updateMany/bulkCreate call below funnels through logAuditChange(),
// which writes to the AuditLog collection directly (not via
// createEntityApi('AuditLog'), to avoid recursing back into this same code).
//
// Excluded entities: AuditLog itself (would recurse), FailedAccessLog and
// SystemAuditEvent (meta-logs, not business records), and UserSessionLog
// (its last_heartbeat_at field is rewritten every ~60s per open session —
// see src/lib/userSessionTracking.js — which would otherwise flood this
// already-tight ~5MB localStorage quota with zero audit value).
// DetailerImportedPiece: temporary review rows from a detailer file (a BOM
// can stage hundreds at once); the pieces they become are what's audited.
const AUDIT_EXCLUDED_ENTITIES = new Set(['AuditLog', 'FailedAccessLog', 'SystemAuditEvent', 'UserSessionLog', 'DetailerImportedPiece']);

// Bookkeeping fields that change on every write but never represent a
// business-data edit worth a row of its own.
const AUDIT_IGNORED_FIELDS = new Set(['id', 'created_date', 'updated_date', 'company_id']);

// Matched against a field NAME (not its value) — a matching field is never
// written to AuditLog at all, even redacted, per the standing rule that
// passwords/SSNs/other sensitive data must never end up in the audit trail.
const AUDIT_SENSITIVE_FIELD_PATTERN = /password|ssn|pin(_encrypted)?$|_pin$|secret|token|api_key|account_number|routing_number|\btax_id\b|\bein\b/i;

const stringifyAuditValue = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value);
};

const sanitizeAuditRecord = (record = {}) => {
  const clean = {};
  Object.entries(record).forEach(([key, value]) => {
    if (AUDIT_SENSITIVE_FIELD_PATTERN.test(key)) return;
    clean[key] = value;
  });
  return clean;
};

// One entry per changed field — deliberately not a single before/after blob
// (that was the old AuditLog shape's problem: two opaque JSON dumps per
// change instead of an actually queryable "what field changed" record).
const diffAuditFields = (before = {}, after = {}) => {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changes = [];
  fields.forEach((field) => {
    if (AUDIT_IGNORED_FIELDS.has(field) || AUDIT_SENSITIVE_FIELD_PATTERN.test(field)) return;
    const oldVal = before[field];
    const newVal = after[field];
    if (JSON.stringify(oldVal) === JSON.stringify(newVal)) return;
    changes.push({ field_name: field, old_value: stringifyAuditValue(oldVal), new_value: stringifyAuditValue(newVal) });
  });
  return changes;
};

const buildAuditActorFields = () => {
  const auth = getAuthState();
  const user = auth?.user;
  return {
    user_id: user?.id || null,
    user_name: user?.full_name || null,
    user_email: user?.email || null,
    company_id: auth?.impersonating_company_id || user?.company_id || null,
  };
};

const describeAuditValue = (v) => (v === null || v === undefined ? '(empty)' : v);

// Builds normalized AuditLog row objects only — does NOT touch storage.
// Callers merge these into the same store snapshot their own write is
// already persisting (see persist()'s extraAuditEntries param below), so one
// entity write costs one loadStore/saveStore round-trip, not two. (loadStore
// re-runs the full migration pipeline every call, including this file's
// purge job — doubling that per write was the earlier, wasteful version.)
//
// action: 'create' | 'update' | 'delete'.
//  - create: one row per non-empty field that was set (old_value null).
//  - update: one row per field that actually changed.
//  - delete: a single summary row (not exploded per field) holding a
//    sanitized snapshot of the whole record as old_value — deletion's
//    audit-worthy fact is "this record stopped existing", not 30 individual
//    "field cleared" rows.
const buildAuditLogEntries = (entityName, action, { before, after, recordId } = {}) => {
  if (AUDIT_EXCLUDED_ENTITIES.has(entityName)) return [];
  const actor = buildAuditActorFields();
  const entries = [];

  if (action === 'delete') {
    entries.push({
      ...actor,
      entity_type: entityName,
      entity_id: recordId,
      action,
      old_value: stringifyAuditValue(sanitizeAuditRecord(before)),
      change_summary: `Deleted ${entityName} record`,
    });
  } else {
    const changes = diffAuditFields(before || {}, after || {})
      .filter((change) => action !== 'create' || change.new_value !== null);
    changes.forEach((change) => {
      const summary = action === 'create'
        ? `${change.field_name} set to ${describeAuditValue(change.new_value)}`
        : `${change.field_name} changed from ${describeAuditValue(change.old_value)} to ${describeAuditValue(change.new_value)}`;
      entries.push({
        ...actor,
        entity_type: entityName,
        entity_id: recordId,
        action,
        field_name: change.field_name,
        old_value: change.old_value,
        new_value: change.new_value,
        change_summary: summary,
      });
    });
  }

  return entries.map((entry) => normalizeRecord('AuditLog', entry));
};

// Called on every app load (via migrateStore -> loadStore). AuditLog rows are
// otherwise immutable/never deleted through the normal entity API (see the
// 'AuditLog' guards in createEntityApi's update/delete below) — this is the
// one sanctioned hard-delete path, per the feature's 1-year retention rule.
// Writes a SystemAuditEvent noting the purge so the cleanup itself is on
// record (in its own collection, not AuditLog, so it can't purge itself).
const AUDIT_LOG_RETENTION_DAYS = 365;

const purgeExpiredAuditLogs = (migrated) => {
  if (!Array.isArray(migrated.AuditLog) || migrated.AuditLog.length === 0) return;
  const cutoff = new Date(Date.now() - AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const kept = [];
  let purgedCount = 0;
  migrated.AuditLog.forEach((row) => {
    const rowDate = row.created_date ? new Date(row.created_date) : null;
    if (rowDate && !Number.isNaN(rowDate.getTime()) && rowDate < cutoff) {
      purgedCount += 1;
    } else {
      kept.push(row);
    }
  });
  if (purgedCount === 0) return;
  migrated.AuditLog = kept;
  if (!Array.isArray(migrated.SystemAuditEvent)) migrated.SystemAuditEvent = [];
  migrated.SystemAuditEvent.push(normalizeRecord('SystemAuditEvent', {
    event_type: 'audit_log_purge',
    ran_at: new Date().toISOString(),
    cutoff_date: cutoff.toISOString(),
    records_purged: purgedCount,
  }));
};

// One-time diagnostic, added alongside the fix that moved Document/
// company_templates/CompanyProposalTerms off db.integrations.Core
// .UploadFile's ephemeral blob: URL onto real IndexedDB persistence (see
// documentBlobStore.js). Any row created BEFORE this fix shipped has no
// recoverable bytes behind it — a blob: URL is only ever valid inside the
// browser tab that created it, so the underlying file was already gone the
// moment that upload's tab closed or reloaded, whether or not this fix ever
// shipped. This can't migrate that data (there's nothing left to move); it
// only surfaces exactly which existing records are affected, once, so
// they're a visible "please re-upload" list rather than a silently broken
// link discovered one click at a time. Guarded to run only once ever (a
// SystemAuditEvent with this event_type already existing means it already
// ran) — this is a point-in-time scan of what the fix found, not an
// ongoing health check.
const ORPHANED_BLOB_SCAN_ENTITIES = ['Document', 'company_templates', 'CompanyProposalTerms'];

const reportOrphanedDocumentBlobs = (migrated) => {
  const alreadyRan = (migrated.SystemAuditEvent || []).some((e) => e.event_type === 'orphaned_document_blob_scan');
  if (alreadyRan) return;

  const details = {};
  let totalAffected = 0;
  ORPHANED_BLOB_SCAN_ENTITIES.forEach((entityName) => {
    const rows = Array.isArray(migrated[entityName]) ? migrated[entityName] : [];
    const affected = rows.filter((row) => typeof row.file_url === 'string' && row.file_url.startsWith('blob:'));
    if (affected.length > 0) {
      details[entityName] = affected.map((row) => ({ id: row.id, name: row.name || row.document_name || row.template_name || row.file_name || row.id }));
      totalAffected += affected.length;
    }
  });

  if (totalAffected > 0) {
    console.warn(
      `[reportOrphanedDocumentBlobs] Found ${totalAffected} record(s) uploaded before file persistence was fixed, ` +
      `whose file cannot be recovered (the browser tab that held it is long gone) — see SystemAuditEvent ` +
      `(event_type: 'orphaned_document_blob_scan') for the exact list. These need to be re-uploaded by hand:`,
      details
    );
  }

  if (!Array.isArray(migrated.SystemAuditEvent)) migrated.SystemAuditEvent = [];
  migrated.SystemAuditEvent.push(normalizeRecord('SystemAuditEvent', {
    event_type: 'orphaned_document_blob_scan',
    ran_at: new Date().toISOString(),
    records_affected: totalAffected,
    details,
  }));
};

const writeFailedAccessLog = (entry) => {
  const latest = loadStore();
  const collection = ensureCollection(latest, 'FailedAccessLog');
  collection.push(normalizeRecord('FailedAccessLog', entry));
  saveStore(latest);
};

// This is a browser-only SPA with no backend, so there is no server request
// to read a real client IP from — capturing one would mean calling a
// third-party "what's my IP" service on every login, which is both a privacy
// leak and outside this app's no-backend architecture. ip_address is kept in
// the schema (matching FailedAccessLog's same field) but left null here by
// design; navigator.userAgent is the one piece of device context actually
// available client-side.
const getClientDeviceContext = () => (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : null;

// Session start/end events (LOGIN/LOGOUT), written straight to the AuditLog
// collection the same way writeFailedAccessLog writes FailedAccessLog —
// bypassing createEntityApi('AuditLog') to avoid recursing back into this
// same file, and using the entity's older hand-written shape (action_type/
// entity_type/notes — see AuditLog.jsonc) rather than buildAuditLogEntries'
// field-diff shape, since a login/logout isn't a change to a business
// record's fields. entity_type is fixed to 'UserSession' (not a real queryable
// entity) so these rows group together under one Entity Type filter value on
// the Audit Trail page, distinct from every real record-change entity_type.
const writeSessionAuditLog = ({ user, action_type, login_method, logout_reason, notes }) => {
  const latest = loadStore();
  const collection = ensureCollection(latest, 'AuditLog');
  collection.push(normalizeRecord('AuditLog', {
    user_id: user?.id || null,
    user_name: user?.full_name || null,
    user_email: user?.email || null,
    company_id: user?.company_id || null,
    employee_id: user?.employee_id || null,
    action_type,
    entity_type: 'UserSession',
    entity_id: user?.id || null,
    login_method,
    logout_reason,
    ip_address: null,
    device_context: getClientDeviceContext(),
    notes,
  }));
  saveStore(latest);
};

// PieceMark: every new piece gets its serial number and QR payload here, so
// no add path (drawing drop, detailer import, Add Pieces form, …) can skip
// them — see src/lib/pieceIdentity.js. Serials are numbered per company
// from the highest already issued; a batch gets consecutive numbers.
const stampPieceIdentity = (entityName, collection, records) => {
  if (entityName !== 'PieceMark' || !records.length) return records;
  const latest = loadStore();
  const companies = latest.Company || [];
  const projects = latest.Project || [];
  const nextByCompany = new Map();
  return records.map((rec) => {
    const companyId = rec.company_id || null;
    if (!nextByCompany.has(companyId)) nextByCompany.set(companyId, maxPieceSerialSeq([...collection, ...(latest.PieceMark || [])], companyId) + 1);
    const company = companies.find((c) => c.id === companyId);
    const project = projects.find((p) => p.id === rec.project_id);
    const { record, usedSerial } = assignPieceIdentity(rec, {
      nextSeq: nextByCompany.get(companyId),
      companyCode: company?.company_code || company?.name,
      projectLabel: project?.project_number || rec.project_id,
    });
    if (usedSerial) nextByCompany.set(companyId, nextByCompany.get(companyId) + 1);
    return record;
  });
};

export const createEntityApi = (entityName) => {
  const store = getLocalStore();
  const collection = ensureCollection(store, entityName);

  // Each entity API holds its own snapshot of the whole store from load time.
  // Re-read the current on-disk store and overlay only this entity's live
  // collection before saving, so a save here can't clobber other entities'
  // collections back to their stale load-time state. extraAuditEntries (if
  // any) are appended to AuditLog in the same store snapshot/save, so a
  // write's audit trail doesn't cost a second loadStore/saveStore round-trip.
  const persist = (extraAuditEntries) => {
    const latest = loadStore();
    latest[entityName] = collection;
    if (extraAuditEntries && extraAuditEntries.length) {
      const auditCollection = ensureCollection(latest, 'AuditLog');
      extraAuditEntries.forEach((entry) => auditCollection.push(entry));
      latest.AuditLog = auditCollection;
    }
    saveStore(latest);
  };

  // AuditLog rows are write-once: no caller may edit or hard-delete an
  // existing row through the normal entity API. The single sanctioned
  // mutation is a soft-delete via update(id, { is_deleted, delete_reason }).
  // (The 1-year retention purge bypasses this guard entirely — it mutates
  // the store's AuditLog array directly during migrateStore, not through
  // this API — see purgeExpiredAuditLogs.)
  const assertAuditLogMutationAllowed = (data) => {
    // inventory_transactions is an append-only stock ledger — a mistake is
    // undone by writing an opposite row (src/lib/inventoryLedger.js), never
    // by editing or deleting the original.
    if (entityName === 'inventory_transactions') throw new Error('inventory_transactions rows are append-only — reverse a transaction instead of editing it.');
    if (entityName !== 'AuditLog') return;
    const allowedKeys = new Set(['is_deleted', 'delete_reason']);
    if (Object.keys(data).some((key) => !allowedKeys.has(key))) {
      throw new Error('AuditLog records are immutable — only a soft-delete via update(id, { is_deleted: true, delete_reason }) is permitted.');
    }
  };

  return {
    async list(sortField = '-created_date', limit = 100) {
      const items = sortRecords(withCatalogSeed(entityName, applyTenantScope(entityName, collection)), sortField);
      return items.slice(0, limit);
    },

    async get(id) {
      const scoped = withCatalogSeed(entityName, applyTenantScope(entityName, collection));
      return scoped.find((item) => item.id === id) || null;
    },

    async filter(filters = {}, sortField = '-created_date', limit = 100) {
      const scoped = withCatalogSeed(entityName, applyTenantScope(entityName, collection));
      const items = sortRecords(
        scoped.filter((item) => matchesFilters(item, filters)),
        sortField
      );
      return items.slice(0, limit);
    },

    // skipAudit is for one-shot demo/seed inserts only (see
    // demoDataSeeder.js) — synthetic seed data has no audit value, and
    // logging it anyway just bloats AuditLog on every fresh seed. It leaves
    // normalizeRecord/stampTenant (id generation, tenant scoping) untouched;
    // only the buildAuditLogEntries call is skipped. No real write path
    // passes this — every caller elsewhere in the app omits it, so real user
    // actions are audited exactly as before.
    async create(data = {}, { skipAudit = false } = {}) {
      enforcePaintStationLock(entityName, data);
      enforceMaterialCatalogWrite(entityName, 'create', null, data);
      const [stamped] = stampPieceIdentity(entityName, collection, [stampTenant(entityName, data)]);
      const record = normalizeRecord(entityName, stamped);
      collection.push(record);
      try {
        persist(skipAudit ? [] : buildAuditLogEntries(entityName, 'create', { after: record, recordId: record.id }));
      } catch (e) {
        // Not saved (e.g. storage full) — don't leave a phantom record in
        // memory that the next successful save would quietly write out.
        const at = collection.lastIndexOf(record);
        if (at >= 0) collection.splice(at, 1);
        throw e;
      }
      return record;
    },

    async update(id, data = {}) {
      const index = materializeCatalogRow(entityName, collection, id);
      if (index < 0) {
        throw new Error(`${entityName} not found`);
      }

      assertTenantAccess(entityName, collection[index]);
      assertAuditLogMutationAllowed(data);
      enforcePaintStationLock(entityName, { ...collection[index], ...data });
      enforceWeekScheduleLock(entityName, collection[index], { ...collection[index], ...data });
      enforceMaterialCatalogWrite(entityName, 'update', collection[index], data);
      const before = collection[index];
      const updated = normalizeRecord(entityName, { ...before, ...data, id, updated_date: new Date().toISOString() });
      collection[index] = updated;
      try {
        persist(buildAuditLogEntries(entityName, 'update', { before, after: updated, recordId: id }));
      } catch (e) {
        collection[index] = before;
        throw e;
      }
      return updated;
    },

    async delete(id) {
      const index = materializeCatalogRow(entityName, collection, id);
      if (index < 0) {
        throw new Error(`${entityName} not found`);
      }

      if (entityName === 'inventory_transactions') {
        throw new Error('inventory_transactions rows cannot be deleted — reverse the transaction instead.');
      }
      if (entityName === 'AuditLog') {
        throw new Error('AuditLog records cannot be hard-deleted. Use update(id, { is_deleted: true, delete_reason }) instead.');
      }
      assertTenantAccess(entityName, collection[index]);
      enforceMaterialCatalogWrite(entityName, 'delete', collection[index], {});
      enforceWeekScheduleLock(entityName, collection[index], null);
      const before = collection[index];
      // A standard catalog row would come straight back from the seed, so
      // deleting one leaves a tombstone that hides it for this company.
      if (CATALOG_SEED_ENTITIES.has(entityName) && isCatalogSeedId(entityName, before.company_id, id)) {
        collection[index] = { id, company_id: before.company_id, _deleted: true, updated_date: new Date().toISOString() };
      } else {
        collection.splice(index, 1);
      }
      try {
        persist(buildAuditLogEntries(entityName, 'delete', { before, recordId: id }));
      } catch (e) {
        if (collection[index]?.id === id) collection[index] = before;
        else collection.splice(index, 0, before);
        throw e;
      }
      return true;
    },

    // Deletes every record (in this tenant) matching filters in ONE save —
    // re-staging a 600+ assembly BOM shouldn't rewrite the database 600
    // times. Only for plain (non-catalog, non-ledger) entities; audited like
    // delete(). Returns how many were removed.
    async deleteMany(filters = {}) {
      if (CATALOG_SEED_ENTITIES.has(entityName) || ['inventory_transactions', 'AuditLog', 'WeekSchedule'].includes(entityName)) {
        throw new Error(`deleteMany is not available for ${entityName}`);
      }
      const doomed = applyTenantScope(entityName, collection).filter((item) => !item._deleted && matchesFilters(item, filters));
      if (!doomed.length) return 0;
      const ids = new Set(doomed.map((d) => d.id));
      const snapshot = collection.slice();
      for (let i = collection.length - 1; i >= 0; i -= 1) if (ids.has(collection[i].id)) collection.splice(i, 1);
      try {
        persist(doomed.flatMap((before) => buildAuditLogEntries(entityName, 'delete', { before, recordId: before.id })));
      } catch (e) {
        collection.splice(0, collection.length, ...snapshot);
        throw e;
      }
      return doomed.length;
    },

    async updateMany(filters = {}, update = {}) {
      assertAuditLogMutationAllowed(update);
      // Standard catalog rows that match are written for real first so the
      // update lands on them.
      if (CATALOG_SEED_ENTITIES.has(entityName)) {
        withCatalogSeed(entityName, applyTenantScope(entityName, collection))
          .filter((item) => matchesFilters(item, filters))
          .forEach((item) => materializeCatalogRow(entityName, collection, item.id));
      }
      const scoped = applyTenantScope(entityName, collection).filter((item) => !item._deleted);
      scoped.filter((item) => matchesFilters(item, filters)).forEach((item) => enforceMaterialCatalogWrite(entityName, 'update', item, update));
      scoped.filter((item) => matchesFilters(item, filters)).forEach((item) => enforceWeekScheduleLock(entityName, item, { ...item, ...update }));
      let changed = 0;
      const auditEntries = [];
      scoped.forEach((item) => {
        if (!matchesFilters(item, filters)) {
          return;
        }

        const before = { ...item };
        Object.assign(item, update, { updated_date: new Date().toISOString() });
        changed += 1;
        auditEntries.push(...buildAuditLogEntries(entityName, 'update', { before, after: item, recordId: item.id }));
      });
      if (changed > 0) {
        persist(auditEntries);
      }
      return changed;
    },

    // skipAudit — see create() above; same one-shot-seed-only contract.
    // auditSummary — for big imports (a detailer BOM can create 2,000+
    // pieces): ONE audit entry per created record ("Created … — <summary>")
    // instead of one per field, which would add ~20 entries per piece.
    async bulkCreate(items = [], { skipAudit = false, auditSummary = '' } = {}) {
      const auditEntries = [];
      items.forEach((item) => enforceMaterialCatalogWrite(entityName, 'create', null, item));
      const stampedItems = stampPieceIdentity(entityName, collection, items.map((item) => stampTenant(entityName, item)));
      const actor = auditSummary && !skipAudit && !AUDIT_EXCLUDED_ENTITIES.has(entityName) ? buildAuditActorFields() : null;
      const created = stampedItems.map((item) => {
        const record = normalizeRecord(entityName, item);
        collection.push(record);
        if (actor) {
          const label = record.piece_mark || record.name || record.id;
          auditEntries.push(normalizeRecord('AuditLog', { ...actor, entity_type: entityName, entity_id: record.id, action: 'create', change_summary: `Created ${entityName} ${label} — ${auditSummary}` }));
        } else if (!skipAudit) {
          auditEntries.push(...buildAuditLogEntries(entityName, 'create', { after: record, recordId: record.id }));
        }
        return record;
      });
      try {
        persist(auditEntries);
      } catch (e) {
        const drop = new Set(created);
        for (let i = collection.length - 1; i >= 0; i -= 1) if (drop.has(collection[i])) collection.splice(i, 1);
        throw e;
      }
      return created;
    },

    // Several different updates in ONE save: [{ id, data }]. Same checks
    // and per-field audit as update(); unknown ids are skipped.
    async bulkUpdate(changes = []) {
      const auditEntries = [];
      const undo = [];
      const results = [];
      const now = new Date().toISOString();
      changes.forEach(({ id, data = {} }) => {
        const index = materializeCatalogRow(entityName, collection, id);
        if (index < 0) return;
        assertTenantAccess(entityName, collection[index]);
        assertAuditLogMutationAllowed(data);
        enforceMaterialCatalogWrite(entityName, 'update', collection[index], data);
        enforceWeekScheduleLock(entityName, collection[index], { ...collection[index], ...data });
        const before = collection[index];
        const updated = normalizeRecord(entityName, { ...before, ...data, id, updated_date: now });
        collection[index] = updated;
        undo.push([index, before]);
        auditEntries.push(...buildAuditLogEntries(entityName, 'update', { before, after: updated, recordId: id }));
        results.push(updated);
      });
      if (!results.length) return results;
      try {
        persist(auditEntries);
      } catch (e) {
        undo.forEach(([index, before]) => { collection[index] = before; });
        throw e;
      }
      return results;
    }
  };
};

export const createAuthApi = () => {
  const store = getLocalStore();
  const users = ensureCollection(store, 'User');
  const employees = ensureCollection(store, 'employees');
  const companies = ensureCollection(store, 'Company');

  const persist = () => {
    const latest = loadStore();
    latest.User = users;
    saveStore(latest);
  };

  const getAuthenticatedUser = () => {
    const authState = getAuthState();
    if (!authState?.user) {
      throw Object.assign(new Error('Not authenticated'), { status: 401 });
    }
    return authState.user;
  };

  return {
    async loginViaEmailPassword(email, password) {
      const normalizedEmail = toLowerCase(email);
      const user = users.find((entry) => toLowerCase(entry.email) === normalizedEmail && entry.password === password);
      if (!user) {
        const attemptedUser = users.find((entry) => toLowerCase(entry.email) === normalizedEmail);
        writeFailedAccessLog({ attempted_identifier: email, reason: 'invalid_credentials', context: 'email_password_login', company_id: attemptedUser?.company_id || null, user_id: attemptedUser?.id || null });
        throw new Error('Invalid email or password');
      }
      if (user.is_active === false) {
        writeFailedAccessLog({ attempted_identifier: email, reason: 'account_deactivated', context: 'email_password_login', company_id: user.company_id || null, user_id: user.id });
        throw new Error('This account has been deactivated. Please contact your administrator.');
      }
      // Office/portal accounts can optionally be linked to an employees row
      // (System Access Portal / Users.jsx's "Link to Employee" picker) — a
      // person who is BOTH a portal user and a timeclock employee loses
      // portal access the same instant they're terminated. Read live rather
      // than the `employees` closure captured at db construction time, since
      // that copy never sees writes made through db.entities.employees.
      if (user.employee_id) {
        const liveEmployees = ensureCollection(getLocalStore(), 'employees');
        const linkedEmployee = liveEmployees.find((e) => e.id === user.employee_id);
        if (!isEmployeeActive(linkedEmployee)) {
          writeFailedAccessLog({ attempted_identifier: email, reason: 'account_deactivated', context: 'email_password_login', company_id: user.company_id || null, user_id: user.id });
          throw new Error(DEACTIVATION_MESSAGE);
        }
      }

      const token = `local-${user.id}`;
      setAuthState({ user: { ...user, password: undefined }, token });
      writeSessionAuditLog({ user, action_type: 'LOGIN', login_method: 'web', notes: `Web portal login (email/password) for ${user.email}.` });
      return { user: { ...user, password: undefined }, token };
    },

    // Shop/Field Labor login — completely uncoupled from the email/password
    // path above. Employees aren't User accounts in this app, so a
    // successful Employee Number + PIN match (the same check
    // EmployeeCenter.jsx's kiosk login already does) synthesizes a session
    // the same way loginViaEmailPassword does, just sourced from an
    // `employees` row instead of a `User` row. is_kiosk_pin_session marks
    // this as a shared-terminal identity — NavBar.jsx/EmployeeCenter.jsx key
    // off that flag (not employee_id alone) to decide kiosk-only UI, since
    // employee_id can now also appear on a real portal session (see
    // loginViaEmailPassword above) that must NOT be treated as a shared kiosk.
    async loginViaEmployeePin(companyCode, employeeNumber, pin) {
      const normalizedCode = toLowerCase(companyCode);
      const company = companies.find((c) => toLowerCase(c.company_code) === normalizedCode);
      if (!company) {
        throw new Error('Company code not found');
      }
      // Fresh read, not the `employees` closure — see the comment above.
      const liveEmployees = ensureCollection(getLocalStore(), 'employees');
      const employee = liveEmployees.find((e) => e.company_id === company.id && e.employee_number === String(employeeNumber).trim());
      if (!employee || !verifyPin(pin, employee.pin_encrypted)) {
        writeFailedAccessLog({ attempted_identifier: `${companyCode}/${employeeNumber}`, reason: 'invalid_credentials', context: 'employee_pin_login', company_id: company.id, user_id: employee?.id || null });
        throw new Error('Invalid employee number or PIN');
      }
      if (employee.is_active_login === false) {
        writeFailedAccessLog({ attempted_identifier: `${companyCode}/${employeeNumber}`, reason: 'account_suspended', context: 'employee_pin_login', company_id: company.id, user_id: employee.id });
        throw new Error('Account suspended. Please contact system administration.');
      }
      if (!isEmployeeActive(employee)) {
        writeFailedAccessLog({ attempted_identifier: `${companyCode}/${employeeNumber}`, reason: 'account_deactivated', context: 'employee_pin_login', company_id: company.id, user_id: employee.id });
        throw new Error(DEACTIVATION_MESSAGE);
      }

      const syntheticUser = {
        id: `employee-session-${employee.id}`,
        email: '',
        full_name: employee.full_name,
        roles: ['user'],
        company_id: company.id,
        employee_id: employee.id,
        is_active: true,
        is_kiosk_pin_session: true,
      };
      const token = `local-employee-${employee.id}`;
      setAuthState({ user: syntheticUser, token });
      writeSessionAuditLog({ user: syntheticUser, action_type: 'LOGIN', login_method: 'kiosk', notes: `Kiosk PIN login for ${employee.full_name} (#${employee.employee_number}).` });
      return { user: syntheticUser, token };
    },

    async register(payload = {}) {
      const normalizedEmail = toLowerCase(payload.email);
      const existing = users.find((entry) => toLowerCase(entry.email) === normalizedEmail);
      if (existing) {
        throw new Error('An account with this email already exists');
      }

      const userRecord = normalizeRecord('User', {
        id: createId(),
        email: payload.email,
        password: payload.password,
        roles: Array.isArray(payload.roles) && payload.roles.length > 0 ? payload.roles : [payload.role || 'user'],
        full_name: payload.full_name || payload.email,
        is_active: true
      });

      users.push(userRecord);
      persist();

      const token = `local-${userRecord.id}`;
      setAuthState({ user: { ...userRecord, password: undefined }, token });
      return { user: { ...userRecord, password: undefined }, token };
    },

    async verifyOtp(payload = {}) {
      const user = users.find((entry) => toLowerCase(entry.email) === toLowerCase(payload.email));
      if (!user) {
        throw new Error('Unable to verify account');
      }

      const token = `local-${user.id}`;
      setAuthState({ user: { ...user, password: undefined }, token });
      return { access_token: token, user: { ...user, password: undefined } };
    },

    async resendOtp(email) {
      return { email };
    },

    async resetPasswordRequest(email) {
      return { email };
    },

    async resetPassword(payload = {}) {
      const user = users.find((entry) => toLowerCase(entry.email) === toLowerCase(payload.email));
      if (!user) {
        throw new Error('Unable to reset password');
      }

      user.password = payload.newPassword;
      user.updated_date = new Date().toISOString();
      persist();
      return true;
    },

    async loginWithProvider(provider, redirectTo = '/') {
      const user = users[0];
      const token = `local-${user.id}`;
      setAuthState({ user: { ...user, password: undefined }, token });
      if (typeof window !== 'undefined') {
        window.location.assign(redirectTo);
      }
      return { user: { ...user, password: undefined }, token };
    },

    async me() {
      const user = getAuthenticatedUser();
      // Re-validated on every call (not just at login) so a session already
      // sitting on a page — a kiosk tablet mid-shift, or an office tab left
      // open — is caught the moment the app next checks auth, without
      // waiting for that browser to log out and back in. Read live rather
      // than the `employees` closure captured at db construction time; see
      // loginViaEmailPassword's comment for why that copy is unusable here.
      if (user.employee_id) {
        const liveEmployees = ensureCollection(getLocalStore(), 'employees');
        const liveEmployee = liveEmployees.find((e) => e.id === user.employee_id);
        if (!isEmployeeActive(liveEmployee)) {
          writeSessionAuditLog({ user, action_type: 'LOGOUT', logout_reason: 'forced_deactivation', notes: `Session force-ended for ${user.full_name || user.email} — linked employee deactivated mid-session (caught on re-validation, e.g. the 60s heartbeat).` });
          setAuthState(null);
          getStorage().setItem(DEACTIVATION_MESSAGE_KEY, DEACTIVATION_MESSAGE);
          throw Object.assign(new Error(DEACTIVATION_MESSAGE), { status: 401, reason: 'employee_deactivated' });
        }
      }
      return user;
    },

    logout(redirectTo = '/') {
      const user = getAuthState()?.user;
      if (user) {
        writeSessionAuditLog({ user, action_type: 'LOGOUT', logout_reason: 'explicit', notes: `Explicit sign-out for ${user.full_name || user.email}.` });
      }
      setAuthState(null);
      if (typeof window !== 'undefined' && redirectTo) {
        window.location.assign(redirectTo);
      }
    },

    redirectToLogin(redirectTo = '/') {
      if (typeof window === 'undefined') {
        return;
      }

      const currentPath = window.location.pathname;
      const authRoutes = ['/login', '/forgot-password', '/reset-password'];

      if (authRoutes.includes(currentPath)) {
        return;
      }

      const target = redirectTo && redirectTo.startsWith('/') ? redirectTo : '/';
      window.location.assign(`/login?redirect=${encodeURIComponent(target)}`);
    },

    setToken(token) {
      const authState = getAuthState();
      if (!authState) {
        return;
      }
      setAuthState({ ...authState, token });
    },

    async getToken() {
      return getAuthState()?.token || null;
    }
  };
};

export const createUsersApi = () => {
  const store = getLocalStore();
  const users = ensureCollection(store, 'User');

  const persist = () => {
    const latest = loadStore();
    latest.User = users;
    saveStore(latest);
  };

  return {
    async inviteUser(email, roles) {
      const existing = users.find((entry) => toLowerCase(entry.email) === toLowerCase(email));
      if (existing) {
        return existing;
      }

      const created = normalizeRecord('User', {
        id: createId(),
        email,
        roles: Array.isArray(roles) && roles.length > 0 ? roles : ['user'],
        password: 'changeme123',
        full_name: email,
        is_active: true
      });
      users.push(created);
      persist();
      return created;
    }
  };
};

export const createIntegrationsApi = () => ({
  Core: {
    // Shared upload mock used by every AI-extraction and document-attach
    // flow in the app (16+ call sites — grep `Core.UploadFile`). The
    // returned `file_url` is a durable `steelos-upload:<id>` reference
    // backed by IndexedDB (see uploadedFileStore.js), NOT a directly
    // usable URL — passing it straight to <img src>, <a href>, or
    // window.open() will not work. Code that needs to actually display or
    // download the file must resolve it first via
    // `resolveUploadedFileUrl` (uploadedFileStore.js). Storing this
    // reference on an entity and reading it back later (including after a
    // reload) is safe; treating it as a live URL synchronously is not.
    async UploadFile({ file }) {
      if (typeof window === 'undefined' || !file) {
        return { file_url: '/placeholder-file', name: file?.name || 'uploaded-file' };
      }
      const id = createUploadedFileId();
      await saveUploadedFile(id, file);
      return { file_url: makeUploadedFileRef(id), name: file.name };
    },
    async InvokeLLM(payload) {
      const proxyUrl = import.meta.env?.VITE_AI_PROXY_URL;
      if (proxyUrl) {
        try {
          const res = await fetch(`${proxyUrl}/invoke`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (!res.ok) throw new Error(`Proxy returned ${res.status}`);
          const data = await res.json();
          return { content: data.content ?? data.text ?? '', summary: data.summary ?? '' };
        } catch (err) {
          console.warn('[InvokeLLM] Proxy call failed, falling back to mock:', err.message);
        }
      }
      // Fallback — mock echo, same as before. Active when VITE_AI_PROXY_URL
      // is not set (local dev, flash drive demo, no backend yet).
      return {
        content: typeof payload?.prompt === 'string' ? payload.prompt : 'Local analysis complete.',
        summary: 'Local placeholder analysis completed.'
      };
    }
  }
});
