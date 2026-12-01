// SteelOS stock setup: the standard forms and data every company gets as-is
// ("stock"), which the company can change afterwards.
//
// Most stock items need nothing copied — they're built into the app and
// used by any company that hasn't changed them:
//   stock forms & reports (turnover/scope review, statements, accounting,
//   internal breakdown, certified payroll, form & report settings), the
//   material catalog, shop stations & routes (the six standard stations),
//   project folders (BASE_PROJECT_FOLDERS), the Project Handoff checklist
//   (DEFAULT_CHECKLIST), the BID Worksheet categories and default markups,
//   and the system roles.
// The rest are stored rows, copied into the company here:
//   equipment service schedules (SERVICE_SCHEDULE_SEEDS).
// Safe to run more than once: only adds what the company doesn't have.
import { db } from '@/api/apiClient';
import { SERVICE_SCHEDULE_SEEDS } from '@/lib/serviceScheduleSeedData';
import { getImpersonatingCompanyId, startImpersonation, stopImpersonation } from '@/lib/tenantContext';

// Run `fn` with the session pointed at `companyId` (a super admin can only
// read and write a company's data while inside it), then put it back.
async function insideCompany(companyId, fn) {
  const previous = getImpersonatingCompanyId();
  if (previous !== companyId) startImpersonation(companyId);
  try {
    return await fn();
  } finally {
    if (previous !== companyId) {
      if (previous) startImpersonation(previous);
      else stopImpersonation();
    }
  }
}

// Loads the stock rows into one company. Returns { serviceSchedules } = how
// many were added.
export async function loadStockSetup(companyId) {
  if (!companyId) throw new Error('No company to load the stock setup into.');
  const added = await insideCompany(companyId, async () => {
    const existing = await db.entities.ServiceSchedule.list('-created_date', 1000);
    const have = new Set(existing.map((s) => `${s.equipment_type}|${s.service_level}`));
    const missing = SERVICE_SCHEDULE_SEEDS.filter((s) => !have.has(`${s.equipment_type}|${s.service_level}`));
    if (missing.length) {
      await db.entities.ServiceSchedule.bulkCreate(
        missing.map((s) => ({ ...s, company_id: companyId, is_active: true })),
        { auditSummary: 'SteelOS stock service schedules' },
      );
    }
    return { serviceSchedules: missing.length };
  });
  await db.entities.Company.update(companyId, { stock_setup_loaded_at: new Date().toISOString() });
  return added;
}
