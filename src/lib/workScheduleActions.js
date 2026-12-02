import { db } from '@/api/apiClient';
import { activeSchedule, buildWeek, findWeek, weekStartKey, dayKey } from '@/lib/workSchedules';

// Loads what the schedule checks need: the company's schedules and its week
// schedules. { schedules, weeks }
export async function loadScheduleContext() {
  const [schedules, weeks] = await Promise.all([
    db.entities.WorkSchedule.list('name', 500).catch(() => []),
    db.entities.WeekSchedule.list('-week_start', 2000).catch(() => []),
  ]);
  return { schedules, weeks };
}

// The WeekSchedule for the week holding `date`, made from the active
// schedule when there isn't one yet. Past weeks are never made after the
// fact (null) — they fall back to the active schedule when judged. Returns
// { week, weeks } with `weeks` including any new one.
export async function ensureWeek(date, ctx) {
  const { schedules, weeks } = ctx || await loadScheduleContext();
  const existing = findWeek(weeks, date);
  if (existing) return { week: existing, weeks };
  const key = weekStartKey(date);
  if (key < weekStartKey(new Date())) return { week: null, weeks };
  // Someone else may have just made it.
  const fresh = await db.entities.WeekSchedule.filter({ week_start: key }, 'created_date', 5).catch(() => []);
  if (fresh.length) return { week: fresh[0], weeks: [...weeks, fresh[0]] };
  const plan = activeSchedule(schedules);
  if (!plan) return { week: null, weeks };
  const week = await db.entities.WeekSchedule.create(buildWeek(plan, key));
  return { week, weeks: [...weeks, week] };
}

// Makes this week's schedule if it's missing, then returns the context.
// For screens that judge today (the kiosk) and the schedules page.
export async function loadScheduleContextWithThisWeek() {
  const ctx = await loadScheduleContext();
  try {
    const { weeks } = await ensureWeek(new Date(), ctx);
    return { ...ctx, weeks };
  } catch {
    return ctx;
  }
}

export const todayKey = () => dayKey(new Date());
