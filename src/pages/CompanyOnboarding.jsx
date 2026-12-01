import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpCircle, ExternalLink, FileDown, Loader2, PackageCheck, Printer, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { db } from '@/api/apiClient';
import { isSuperAdmin, startImpersonation } from '@/lib/tenantContext';
import { PACK_LABELS } from '@/lib/modulePacks';
import {
  ONBOARDING_SECTIONS, OWNER_LABELS, KIND_LABELS, STATUS_OPTIONS,
  itemState, onboardingProgress, withItemUpdate, itemInPlan, addedByUpgrade,
} from '@/lib/onboardingChecklist';
import PageHeader from '@/components/ui/PageHeader';
import { generateOnboardingChecklistPdf } from '@/lib/onboardingChecklistPdf';
import { loadStockSetup } from '@/lib/stockSetup';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';

const OWNER_TONE = {
  steelos: 'bg-primary/10 text-primary',
  steelos_admin: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  admin: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  admin_assist: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  either: 'bg-muted text-muted-foreground',
};
const STATUS_TONE = {
  todo: '',
  in_progress: 'border-amber-500/50 text-amber-700 dark:text-amber-300',
  done: 'border-green-500/50 text-green-700 dark:text-green-300',
  na: 'text-muted-foreground',
};
const OWNER_FILTERS = [
  { value: 'all', label: 'All items' },
  { value: 'steelos', label: 'SteelOS team', match: ['steelos', 'steelos_admin', 'either'] },
  { value: 'admin', label: 'Company admin', match: ['admin', 'admin_assist', 'steelos_admin', 'either'] },
  { value: 'open', label: 'Not done yet' },
  { value: 'code', label: 'Needs code work' },
  { value: 'upgrade', label: 'Added with upgrade' },
];

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString() : '');

// Super Admin → a tenant's onboarding checklist. Each row is one
// company-specific thing to load (src/lib/onboardingChecklist.js); progress
// lives on Company.onboarding.
export default function CompanyOnboarding() {
  const { companyId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [me, setMe] = useState(null);
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [notesDraft, setNotesDraft] = useState({});
  const [loadingStock, setLoadingStock] = useState(false);
  useDocumentTitle(`SteelOS — Onboarding${company ? ` — ${company.name}` : ''}`);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user = await db.auth.me();
        if (cancelled) return;
        setMe(user);
        if (isSuperAdmin(user)) {
          const rows = await db.entities.Company.list('-created_date', 500);
          if (!cancelled) setCompany(rows.find((c) => c.id === companyId) || null);
        }
      } catch {
        // falls through to the not-found / clearance view
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [companyId]);

  const progress = useMemo(() => onboardingProgress(company), [company]);

  const saveItem = async (key, patch) => {
    if (!company) return;
    const onboarding = withItemUpdate(company, key, patch, me?.full_name || me?.email);
    const before = company;
    setCompany({ ...company, onboarding });
    try {
      const updated = await db.entities.Company.update(company.id, { onboarding });
      setCompany(updated);
    } catch (e) {
      setCompany(before);
      toast({ title: 'Could not save', description: e.message, variant: 'destructive' });
    }
  };

  // Copies in the SteelOS stock rows the company is missing (stockSetup.js),
  // then marks the checklist item done.
  const runStockSetup = async () => {
    if (!company) return;
    setLoadingStock(true);
    try {
      const added = await loadStockSetup(company.id);
      const rows = await db.entities.Company.list('-created_date', 500);
      const fresh = rows.find((c) => c.id === company.id) || company;
      const onboarding = withItemUpdate(fresh, 'stock_setup', { status: 'done' }, me?.full_name || me?.email);
      setCompany(await db.entities.Company.update(company.id, { onboarding }));
      toast({
        title: 'Stock setup loaded',
        description: added.serviceSchedules ? `${added.serviceSchedules} stock service schedules added.` : 'Everything stock was already there.',
      });
    } catch (e) {
      toast({ title: 'Could not load the stock setup', description: e.message, variant: 'destructive' });
    } finally {
      setLoadingStock(false);
    }
  };

  const openScreen = (path) => {
    if (path === 'super-admin') { navigate('/super-admin/dashboard'); return; }
    // Opens in a new tab so the checklist stays put. The session (and its
    // impersonation) is shared across tabs, so the new tab loads fresh inside
    // the company being set up; this page keeps working, since it reads and
    // writes the Company record, which isn't tenant-scoped.
    startImpersonation(company.id);
    const tab = window.open(path, '_blank');
    if (tab) tab.opener = null;
    else toast({ title: 'Allow pop-ups to open screens in a new tab', description: 'Your browser blocked the new tab.', variant: 'destructive' });
  };

  if (loading) return <div className="p-6"><div className="h-96 bg-muted rounded-xl animate-pulse" /></div>;

  if (!me || !isSuperAdmin(me)) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-3">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <h2 className="text-lg font-semibold">SteelOS team only</h2>
        <p className="text-sm text-muted-foreground">The onboarding checklist is for the super_admin platform role.</p>
      </div>
    );
  }

  if (!company) {
    return (
      <div className="p-6 space-y-3">
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => navigate('/super-admin/dashboard')}><ArrowLeft className="w-4 h-4" />Super Admin</Button>
        <p className="text-sm text-muted-foreground">That company wasn't found.</p>
      </div>
    );
  }

  const ownerFilter = OWNER_FILTERS.find((f) => f.value === filter);
  // Only items in the company's plan (module pack) show at all; the filter
  // narrows those.
  const visible = (item) => {
    if (!itemInPlan(company, item)) return false;
    if (filter === 'all') return true;
    if (filter === 'upgrade') return !!addedByUpgrade(company, item.key);
    if (filter === 'open') return !['done', 'na'].includes(itemState(company, item.key).status);
    if (filter === 'code') return !!item.codeWork;
    return ownerFilter.match.includes(item.owner);
  };

  return (
    <div className="p-6 w-full max-w-6xl mx-auto space-y-4" data-onboarding-page>
      <div className="print:hidden">
        <Button variant="ghost" size="sm" className="gap-1.5 -ml-2" onClick={() => navigate('/super-admin/dashboard')}><ArrowLeft className="w-4 h-4" />Super Admin</Button>
      </div>
      <PageHeader
        title={`Onboarding — ${company.name}`}
        subtitle="Everything company-specific to load for a new customer, who owns it, and where it's done. Also the training guide for SteelOS staff."
      />

      <div className="steel-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium" data-onboarding-progress>{progress.done} of {progress.total} done ({progress.pct}%)</p>
            <p className="text-xs text-muted-foreground">
              {company.onboarding?.started_at ? `Started ${fmtDate(company.onboarding.started_at)}` : 'Not started yet'}
              {' • "Not needed" items are left out of the count'}
            </p>
            <p className="text-xs text-muted-foreground" data-onboarding-plan>
              Plan: <span className="font-medium text-foreground">{PACK_LABELS[company.subscription_plan] || 'All modules (legacy plan)'}</span>
              {' — only items in this plan are listed.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              aria-label="Show"
            >
              {OWNER_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => window.print()}><Printer className="w-4 h-4" />Print</Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                try {
                  generateOnboardingChecklistPdf({ company, visible, filterLabel: filter === 'all' ? '' : ownerFilter?.label });
                } catch (e) {
                  toast({ title: 'Could not make the PDF', description: e.message, variant: 'destructive' });
                }
              }}
            >
              <FileDown className="w-4 h-4" />Export PDF
            </Button>
          </div>
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          <div className="h-full bg-green-500 transition-all" style={{ width: `${progress.pct}%` }} />
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {Object.entries(OWNER_LABELS).map(([k, label]) => (
            <span key={k} className={`px-2 py-0.5 rounded-full ${OWNER_TONE[k]}`}>{label}</span>
          ))}
        </div>
      </div>

      {(() => {
        const pending = Object.keys(company.onboarding?.added_by_upgrade || {})
          .filter((k) => itemInPlan(company, k) && addedByUpgrade(company, k));
        if (!pending.length) return null;
        const latest = pending.map((k) => company.onboarding.added_by_upgrade[k]).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
        return (
          <div className="steel-card p-3 flex flex-wrap items-center justify-between gap-2 border-sky-500/40 bg-sky-500/10 print:hidden" data-onboarding-upgrade>
            <p className="text-sm flex items-center gap-2">
              <ArrowUpCircle className="w-4 h-4 text-sky-600 dark:text-sky-300" />
              Upgraded to {PACK_LABELS[latest.plan] || latest.plan || 'a bigger plan'} on {fmtDate(latest.at)} — {pending.length} added item{pending.length === 1 ? '' : 's'} still to do.
            </p>
            <Button size="sm" variant="outline" onClick={() => setFilter('upgrade')}>Show them</Button>
          </div>
        );
      })()}

      {ONBOARDING_SECTIONS.map((section) => {
        const items = section.items.filter(visible);
        if (items.length === 0) return null;
        const inPlan = section.items.filter((i) => itemInPlan(company, i));
        const sectionDone = inPlan.filter((i) => itemState(company, i.key).status === 'done').length;
        return (
          <div key={section.key} className="steel-card overflow-hidden break-inside-avoid" data-onboarding-section={section.key}>
            <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
              <h3 className="font-semibold">{section.title}</h3>
              <span className="text-xs text-muted-foreground">{sectionDone}/{inPlan.length} done</span>
            </div>
            <div className="divide-y divide-border">
              {items.map((item) => {
                const st = itemState(company, item.key);
                const draft = notesDraft[item.key];
                return (
                  <div key={item.key} className="p-4 grid gap-3 md:grid-cols-[1fr_220px] print:grid-cols-[1fr_160px] print:py-2 break-inside-avoid" data-onboarding-item={item.key}>
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-medium ${st.status === 'na' ? 'line-through text-muted-foreground' : ''}`}>{item.label}</span>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full ${OWNER_TONE[item.owner]}`}>{OWNER_LABELS[item.owner]}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full border border-border text-muted-foreground">{KIND_LABELS[item.kind]}</span>
                        {addedByUpgrade(company, item.key) && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 font-medium" data-upgrade-badge>Added with upgrade</span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">{item.how}</p>
                      {item.provides && (
                        <p className="text-xs"><span className="text-muted-foreground">Get from the customer:</span> {item.provides}</p>
                      )}
                      {item.codeWork && (
                        <p className="text-xs flex items-start gap-1.5 text-amber-700 dark:text-amber-300">
                          <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span>Needs code work first: {item.codeWork}</span>
                        </p>
                      )}
                      <Textarea
                        value={draft ?? st.notes ?? ''}
                        onChange={(e) => setNotesDraft((d) => ({ ...d, [item.key]: e.target.value }))}
                        onBlur={() => {
                          if (draft === undefined) return;
                          if (draft !== (st.notes || '')) saveItem(item.key, { notes: draft });
                          setNotesDraft((d) => { const n = { ...d }; delete n[item.key]; return n; });
                        }}
                        placeholder="Notes"
                        rows={1}
                        className="min-h-[36px] text-sm print:hidden"
                      />
                      {st.notes && <p className="hidden print:block text-xs"><span className="font-medium">Notes:</span> {st.notes}</p>}
                    </div>
                    <div className="space-y-2">
                      <select
                        value={st.status}
                        onChange={(e) => saveItem(item.key, { status: e.target.value })}
                        className={`w-full h-9 rounded-md border border-input bg-background px-2 text-sm font-medium print:hidden ${STATUS_TONE[st.status] || ''}`}
                        aria-label={`Status of ${item.label}`}
                      >
                        {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      <p className="hidden print:flex items-center gap-1.5 text-sm font-semibold">
                        <span className="inline-flex items-center justify-center w-4 h-4 border border-current rounded-sm text-[11px] leading-none">{st.status === 'done' ? '✓' : st.status === 'na' ? '–' : ''}</span>
                        {STATUS_OPTIONS.find((o) => o.value === st.status)?.label || 'Not started'}
                      </p>
                      {st.status === 'done' && st.done_at && (
                        <p className="text-xs text-muted-foreground">Done {fmtDate(st.done_at)}{st.done_by ? ` by ${st.done_by}` : ''}</p>
                      )}
                      {st.status !== 'done' && st.updated_at && (
                        <p className="text-xs text-muted-foreground">Updated {fmtDate(st.updated_at)}{st.updated_by ? ` by ${st.updated_by}` : ''}</p>
                      )}
                      {item.action === 'stock_setup' && (
                        <>
                          <Button variant="outline" size="sm" className="w-full gap-1.5 print:hidden" disabled={loadingStock} onClick={runStockSetup} data-load-stock>
                            {loadingStock ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageCheck className="w-3.5 h-3.5" />}Load stock setup
                          </Button>
                          {company.stock_setup_loaded_at && <p className="text-xs text-muted-foreground">Loaded {fmtDate(company.stock_setup_loaded_at)}</p>}
                        </>
                      )}
                      {item.path && (
                        <Button variant="outline" size="sm" className="w-full gap-1.5 print:hidden" onClick={() => openScreen(item.path)}>
                          <ExternalLink className="w-3.5 h-3.5" />{item.path === 'super-admin' ? 'Super Admin dashboard' : 'Open in their instance'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
