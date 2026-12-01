import React, { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { db } from '@/api/apiClient';
import { ArrowLeft, Upload, Calculator, Link2, FileText, Brain, RefreshCw, TrendingDown, AlertTriangle, Award, BarChart3, Download, ScanSearch, Crosshair, FolderOpen, FileCheck2, Loader2, HardHat, Send, ShieldAlert, Layers, FileSpreadsheet } from 'lucide-react';
import { openLocalServerPath } from '@/lib/localServerPath';
import { generateBidProposalPdf } from '@/lib/bidProposalPdf';
import { generateBidInternalBreakdownPdf } from '@/lib/bidInternalBreakdownPdf';
import { generateBidInternalBreakdownXlsx } from '@/lib/bidInternalBreakdownXlsx';
import InternalBreakdownExportDialog from '@/components/estimating/InternalBreakdownExportDialog';
import { openDocumentViewer } from '@/lib/openDocumentViewer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import DocumentsPanel from '@/components/documents/DocumentsPanel';
import AIContractReviewPanel from '@/components/estimating/AIContractReviewPanel';
import DNBReasonModal from '@/components/estimating/DNBReasonModal';
import TakeoffEngine from '@/components/estimating/TakeoffEngine';
import VendorPricing from '@/components/estimating/VendorPricing';
import { useToast } from '@/components/ui/use-toast';
import { Switch } from '@/components/ui/switch';
import FullTakeoff from '@/components/estimating/FullTakeoff';
import TmEstimateWorksheet from '@/components/estimating/TmEstimateWorksheet';
import BidAreaManager from '@/components/estimating/BidAreaManager';
import { computeEffectiveTaxRate, buildTaxRateInput, TAX_RATE_PATTERN, formatTaxRatePercent, sanitizeTaxRateInput, homeTaxFor, homeTaxLabel } from '@/lib/taxRate';
import { runBidReviewSkill } from '@/lib/aiReviewSkills';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { getBidHoldDays } from '@/lib/bidPricingHold';
import BidPricingHoldBadge from '@/components/estimating/BidPricingHoldBadge';
import BidPricingHoldModal from '@/components/estimating/BidPricingHoldModal';
import StatusHistoryModal from '@/components/shared/StatusHistoryModal';
import { logStatusChange } from '@/lib/statusHistory';
import { useAuth } from '@/lib/AuthContext';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { roundTons } from '@/lib/formatTons';

const LOSS_REASONS = [
  { value: 'price', label: 'Price — Too High' },
  { value: 'competitor', label: 'Competitor Selected' },
  { value: 'schedule', label: 'Schedule — Too Long' },
  { value: 'capacity', label: 'Capacity — No Shop Availability' },
  { value: 'scope_clarity', label: 'Scope Clarity' },
  { value: 'relationship', label: 'Relationship / Preference' },
  { value: 'other', label: 'Other' },
];

export default function BidDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const { user } = useAuth();
  const [bid, setBid] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bidHoldDays, setBidHoldDays] = useState(() => getBidHoldDays(null));
  const [showPricingHold, setShowPricingHold] = useState(false);
  const [showStatusHistory, setShowStatusHistory] = useState(false);
  const [exportingProposal, setExportingProposal] = useState(false);
  const [exportingBreakdown, setExportingBreakdown] = useState(false);
  const [exportingBreakdownExcel, setExportingBreakdownExcel] = useState(false);
  const [showBreakdownConfirm, setShowBreakdownConfirm] = useState(false);
  const [breakdownExportFormat, setBreakdownExportFormat] = useState('pdf');
  // location.state carries the tab hint for an in-app navigate(); a bid
  // opened via window.open() (see Estimating.jsx's openBid) is a fresh
  // browsing context with no router state, so it passes the same hint as a
  // ?tab= query param instead — check that as the fallback.
  const [activeTab, setActiveTab] = useState(location.state?.tab || searchParams.get('tab') || 'documents');
  const [showLossForm, setShowLossForm] = useState(false);
  const [showDnbModal, setShowDnbModal] = useState(false);
  const [lossForm, setLossForm] = useState({ reason: '', notes: '', competitor: '' });
  const [savingLoss, setSavingLoss] = useState(false);
  const [baseInfo, setBaseInfo] = useState({ street: '', city: '', state: '', zip: '', tax_enabled: false, tax_rate: 0, joist_deck_tax_rate: null, tax_exempt_reason: '', local_server_path: '', is_prevailing_wage: false, wage_determination_number: '', prevailing_wage_jurisdiction: '' });
  const [effectiveTaxInfo, setEffectiveTaxInfo] = useState({ rate: 0, source: 'manual_entry', effective_date: null, tax_zone_id: null });
  const [taxRateText, setTaxRateText] = useState('');
  const [joistDeckTaxRateText, setJoistDeckTaxRateText] = useState('');
  // This company's home-county sales tax (Settings > Company), if set.
  const [homeTax, setHomeTax] = useState(null);
  const [savingBaseInfo, setSavingBaseInfo] = useState(false);
  const [baseInfoDirty, setBaseInfoDirty] = useState(false);
  const [savingEstimate, setSavingEstimate] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [savingEstimator, setSavingEstimator] = useState(false);
  const [savingSalesman, setSavingSalesman] = useState(false);
  const [certUploading, setCertUploading] = useState(false);
  const certFileInputRef = useRef(null);
  const takeoffRef = useRef(null);
  const materialRef = useRef(null);
  const scopeRef = useRef(null);
  const bidLoadedRef = useRef(false);

  useDocumentTitle(bid ? `SteelOS — Bid: ${bid.job_name || bid.bid_number}` : 'SteelOS — Bid');

  useEffect(() => { loadBid(); }, [id]);
  useEffect(() => { loadEmployees(); }, []);
  useEffect(() => { getEffectiveCompany().then(c => { setBidHoldDays(getBidHoldDays(c)); setHomeTax(homeTaxFor(c)); }).catch(() => {}); }, []);
  // Joist & Deck shows the company's home-county rate until someone types one
  // (and Save stores that rate) — see joistDeckDisplayText.
  const [joistDeckTouched, setJoistDeckTouched] = useState(false);
  const joistDeckDisplayText = joistDeckTouched || joistDeckTaxRateText || baseInfo.joist_deck_tax_rate != null || !homeTax
    ? joistDeckTaxRateText
    : formatTaxRatePercent(homeTax.rate);

  useEffect(() => {
    if (bid) {
      setBaseInfo({
        street: bid.street || '',
        city: bid.city || bid.job_city || '',
        state: bid.state || bid.job_state || '',
        zip: bid.zip || '',
        tax_enabled: bid.tax_enabled ?? false,
        tax_rate: bid.tax_rate ?? 0,
        joist_deck_tax_rate: bid.joist_deck_tax_rate ?? null,
        tax_exempt_reason: bid.tax_exempt_reason || '',
        local_server_path: bid.local_server_path || '',
        is_prevailing_wage: bid.is_prevailing_wage || false,
        wage_determination_number: bid.wage_determination_number || '',
        prevailing_wage_jurisdiction: bid.prevailing_wage_jurisdiction || '',
      });
      setTaxRateText(formatTaxRatePercent(bid.tax_rate));
      setJoistDeckTaxRateText(bid.joist_deck_tax_rate == null ? '' : formatTaxRatePercent(bid.joist_deck_tax_rate));
      setJoistDeckTouched(false);
      setBaseInfoDirty(false);
    }
  }, [bid]);

  // Live preview of what Save would compute — jurisdiction table first, Ohio
  // hardcoded fallback second, manual entry last — recomputed as the address
  // or tax settings are edited. This does NOT touch bid.tax_rate; only
  // handleBaseInfoSave's explicit Save actually writes/snapshots it.
  useEffect(() => {
    let cancelled = false;
    computeEffectiveTaxRate(buildTaxRateInput({ ...baseInfo, tax_exempt: !baseInfo.tax_enabled })).then((info) => { if (!cancelled) setEffectiveTaxInfo(info); });
    return () => { cancelled = true; };
  }, [baseInfo.zip, baseInfo.street, baseInfo.state, baseInfo.tax_enabled, baseInfo.tax_rate]);

  const updateBaseInfo = (field, value) => {
    setBaseInfo((prev) => ({ ...prev, [field]: value }));
    setBaseInfoDirty(true);
  };

  const exportProposalPdf = async () => {
    setExportingProposal(true);
    try {
      await generateBidProposalPdf(bid);
    } catch (e) {
      toast({ title: 'Unable to generate proposal PDF', description: e?.message || 'Please retry.', variant: 'destructive' });
    } finally {
      setExportingProposal(false);
    }
  };

  const confirmInternalBreakdownExport = async () => {
    setShowBreakdownConfirm(false);
    if (breakdownExportFormat === 'excel') {
      setExportingBreakdownExcel(true);
      try {
        await generateBidInternalBreakdownXlsx(bid);
      } catch (e) {
        toast({ title: 'Unable to generate internal breakdown Excel', description: e?.message || 'Please retry.', variant: 'destructive' });
      } finally {
        setExportingBreakdownExcel(false);
      }
      return;
    }
    setExportingBreakdown(true);
    try {
      await generateBidInternalBreakdownPdf(bid);
    } catch (e) {
      toast({ title: 'Unable to generate internal breakdown PDF', description: e?.message || 'Please retry.', variant: 'destructive' });
    } finally {
      setExportingBreakdown(false);
    }
  };

  const handleTaxRateTextChange = (e) => {
    const sanitized = sanitizeTaxRateInput(e.target.value);
    setTaxRateText(sanitized);
    if (TAX_RATE_PATTERN.test(sanitized)) {
      updateBaseInfo('tax_rate', parseFloat(sanitized) / 100);
    }
  };

  const handleTaxRateTextBlur = () => {
    if (!TAX_RATE_PATTERN.test(taxRateText)) {
      setTaxRateText(formatTaxRatePercent(baseInfo.tax_rate));
    }
  };

  const handleJoistDeckTaxRateTextChange = (e) => {
    const sanitized = sanitizeTaxRateInput(e.target.value);
    setJoistDeckTouched(true);
    setJoistDeckTaxRateText(sanitized);
    if (TAX_RATE_PATTERN.test(sanitized)) {
      updateBaseInfo('joist_deck_tax_rate', parseFloat(sanitized) / 100);
    }
  };

  const handleJoistDeckTaxRateTextBlur = () => {
    if (!TAX_RATE_PATTERN.test(joistDeckTaxRateText)) {
      setJoistDeckTaxRateText(formatTaxRatePercent(baseInfo.joist_deck_tax_rate));
      // Nothing typed yet: go back to showing the home-county default.
      if (baseInfo.joist_deck_tax_rate == null) setJoistDeckTouched(false);
    }
  };

  // Only the first load shows the page placeholder. A reload after a save
  // refreshes `bid` in place — swapping the whole page for the placeholder
  // unmounted every tab and threw away whatever wasn't saved yet.
  const loadBid = async () => {
    setLoading((was) => was || !bidLoadedRef.current);
    try {
      const data = await db.entities.Bid.get(id);
      setBid(data);
      bidLoadedRef.current = true;
    } catch (e) {} finally { setLoading(false); }
  };

  const loadEmployees = async () => {
    try {
      const data = await db.entities.employees.list('full_name', 500);
      setEmployees(data);
    } catch (e) {}
  };

  const handleEstimatorChange = async (value) => {
    setSavingEstimator(true);
    try {
      await db.entities.Bid.update(id, { estimator_id: value || null });
      loadBid();
    } catch (e) {
      toast({ title: 'Failed to update estimator', variant: 'destructive' });
    } finally {
      setSavingEstimator(false);
    }
  };

  const handleSalesmanChange = async (value) => {
    setSavingSalesman(true);
    try {
      await db.entities.Bid.update(id, { salesman_id: value || null });
      loadBid();
    } catch (e) {
      toast({ title: 'Failed to update salesman', variant: 'destructive' });
    } finally {
      setSavingSalesman(false);
    }
  };

  const handlePricingTypeChange = async (value) => {
    try {
      await db.entities.Bid.update(id, { pricing_type: value });
      if (activeTab === 'takeoff' || activeTab === 'fulltakeoff' || activeTab === 'vendor' || activeTab === 'tm') {
        setActiveTab(value === 'time_and_material' ? 'tm' : 'takeoff');
      }
      loadBid();
    } catch (e) {
      toast({ title: 'Failed to update pricing type', variant: 'destructive' });
    }
  };

  const getNextProjectNumber = async () => {
    const prefix = `P${String(new Date().getFullYear() % 100).padStart(2, '0')}`;
    const existingProjects = await db.entities.Project.list('-created_date', 500);
    const pattern = new RegExp(`^${prefix}-(\\d{3})$`);
    const maxSeq = existingProjects.reduce((max, p) => {
      const match = pattern.exec(p.project_number || '');
      return match ? Math.max(max, parseInt(match[1], 10)) : max;
    }, 0);
    return `${prefix}-${String(maxSeq + 1).padStart(3, '0')}`;
  };

  const createProjectFromWonBid = async (wonBid) => {
    const project_number = await getNextProjectNumber();
    // The estimate's files are NOT copied onto the project — one copy only;
    // the project's Estimate tab opens this bid (and its files) instead.
    const [takeoffLines, bidAreas, materialTakeoffLines] = await Promise.all([
      db.entities.TakeoffLine.filter({ bid_id: wonBid.id }, '-created_date', 200),
      db.entities.ProjectSequenceArea.filter({ bid_id: wonBid.id }, 'production_priority', 200),
      db.entities.MaterialTakeoffLine.filter({ bid_id: wonBid.id }, '-created_date', 200),
    ]);

    const project = await db.entities.Project.create({
      project_number,
      name: wonBid.job_name,
      customer_id: wonBid.customer_id,
      customer_name: wonBid.customer_name,
      project_type: 'commercial',
      pricing_type: wonBid.pricing_type || 'fixed_price',
      tm_markup_percentage: wonBid.tm_markup_percentage ?? undefined,
      is_prevailing_wage: wonBid.is_prevailing_wage || false,
      wage_determination_number: wonBid.wage_determination_number || '',
      prevailing_wage_jurisdiction: wonBid.prevailing_wage_jurisdiction || '',
      status: 'awarded',
      contract_value: wonBid.bid_quoted_price || wonBid.bid_total_cost || null,
      // Mirrors contract_value at creation (no change orders exist yet) —
      // original_contract is what change order approval later adds on top
      // of (see syncProjectChangeOrderMetrics in changeOrderMetrics.js).
      original_contract: wonBid.bid_quoted_price || wonBid.bid_total_cost || 0,
      change_orders_to_date: 0,
      estimated_tons: wonBid.estimated_tons ? roundTons(wonBid.estimated_tons) : null,
      address: wonBid.street,
      city: wonBid.city || wonBid.job_city,
      state: wonBid.state || wonBid.job_state,
      bid_date: wonBid.bid_due_date || null,
      estimator_id: wonBid.estimator_id,
      salesman_id: wonBid.salesman_id,
      notes: `Auto-created from won bid ${wonBid.bid_number}.`,
      is_archived: false,
      is_pinned: false,
    });

    await Promise.all([
      ...takeoffLines.map(({ id: _id, created_date: _cd, updated_date: _ud, ...line }) =>
        db.entities.TakeoffLine.create({ ...line, bid_id: wonBid.id, project_id: project.id })),
      // Material Takeoff (FullTakeoff.jsx) lines carry forward the same
      // copy-not-move way TakeoffLine does above — sequence_area_id is kept
      // as-is, since the ProjectSequenceArea it points to is carried forward
      // in place (same id) by the loop below, not recreated.
      ...materialTakeoffLines.map(({ id: _id, created_date: _cd, updated_date: _ud, ...line }) =>
        db.entities.MaterialTakeoffLine.create({ ...line, bid_id: wonBid.id, project_id: project.id })),
    ]);

    // Carry each bid-stage Area forward onto the new project (same record,
    // same id — matches the pricing_type/is_prevailing_wage carryover
    // above) and auto-generate its linked SOV line, reusing the existing
    // SovLine entity so Accounting's SOV system stays the single source.
    // A bid with no Areas (the common case) creates zero SOV lines here —
    // SOV stays fully manual for it, exactly as before this feature.
    await Promise.all(bidAreas.map((area) => Promise.all([
      db.entities.ProjectSequenceArea.update(area.id, { project_id: project.id }),
      db.entities.SovLine.create({
        project_id: project.id,
        area_id: area.id,
        item_description: area.name,
        original_scheduled_value: (project.contract_value || 0) * ((Number(area.contract_value_pct) || 0) / 100),
      }),
    ])));

    await db.entities.Bid.update(wonBid.id, { won_project_id: project.id, project_id: project.id });

    return project;
  };

  const updateBidStatus = async (status) => {
    try {
      const fromStatus = bid?.status;
      const updated = await db.entities.Bid.update(id, { status });
      await logStatusChange({
        entityType: 'Bid',
        entityId: id,
        fieldName: 'status',
        fromValue: fromStatus,
        toValue: status,
        changedBy: user?.full_name || user?.email || 'Unknown',
      });
      if (status === 'lost') {
        setShowLossForm(true);
      } else if (status === 'won') {
        if (!updated?.won_project_id && !bid?.won_project_id) {
          try {
            const project = await createProjectFromWonBid({ ...bid, ...updated, id });
            toast({ title: 'Bid marked as won', description: `Project ${project.project_number} created.` });
          } catch (projectError) {
            toast({ title: 'Bid marked as won', description: 'Project auto-creation failed — create it manually.', variant: 'destructive' });
          }
        } else {
          toast({ title: 'Bid marked as won' });
        }
      } else {
        toast({ title: `Bid marked as ${status}` });
      }
      loadBid();
    } catch (e) { toast({ title: 'Update failed', variant: 'destructive' }); }
  };

  // Starts the 21-day follow-up countdown (see bidPricingHold.js) from today
  // rather than from bid creation or bid_due_date — re-clickable so
  // re-submitting a revised bid resets the clock. Deliberately does not
  // change bid.status itself; Won/Lost/Did Not Bid remain the only status
  // transitions.
  const handleMarkBidSubmitted = async () => {
    try {
      await db.entities.Bid.update(id, { bid_submitted_date: new Date().toISOString().slice(0, 10) });
      toast({ title: 'Bid marked as submitted', description: '21-day follow-up window starts today.' });
      loadBid();
    } catch (e) { toast({ title: 'Update failed', variant: 'destructive' }); }
  };

  const submitLossReason = async () => {
    if (!lossForm.reason) { toast({ title: 'Select a loss reason', variant: 'destructive' }); return; }
    setSavingLoss(true);
    try {
      await db.entities.Bid.update(id, {
        loss_reason: lossForm.reason,
        loss_reason_notes: lossForm.notes,
        competitor_name: lossForm.competitor,
        status: 'lost',
      });
      toast({ title: 'Loss reason logged' });
      setShowLossForm(false);
      loadBid();
    } catch (e) { toast({ title: 'Failed', variant: 'destructive' }); } finally { setSavingLoss(false); }
  };

  // Returns true when saved. { quiet } skips the success toast (Save
  // Estimate shows one summary instead).
  const handleBaseInfoSave = async ({ quiet = false } = {}) => {
    setSavingBaseInfo(true);
    try {
      const computedTaxInfo = await computeEffectiveTaxRate(buildTaxRateInput({
        zip: baseInfo.zip,
        street: baseInfo.street,
        state: baseInfo.state,
        tax_enabled: baseInfo.tax_enabled,
        tax_rate: baseInfo.tax_rate || bid?.tax_rate,
        tax_exempt: !baseInfo.tax_enabled,
      }));
      await db.entities.Bid.update(id, {
        street: baseInfo.street,
        city: baseInfo.city,
        state: baseInfo.state,
        zip: baseInfo.zip,
        tax_enabled: baseInfo.tax_enabled,
        tax_rate: computedTaxInfo.rate,
        tax_rate_source: computedTaxInfo.source,
        tax_rate_effective_date: computedTaxInfo.effective_date,
        tax_zone_id: computedTaxInfo.tax_zone_id,
        tax_exempt: !baseInfo.tax_enabled,
        tax_exempt_reason: baseInfo.tax_exempt_reason,
        joist_deck_tax_rate: baseInfo.joist_deck_tax_rate == null ? (homeTax ? homeTax.rate : null) : Number(baseInfo.joist_deck_tax_rate),
        job_city: baseInfo.city,
        job_state: baseInfo.state,
        local_server_path: baseInfo.local_server_path,
        is_prevailing_wage: baseInfo.is_prevailing_wage,
        wage_determination_number: baseInfo.wage_determination_number,
        prevailing_wage_jurisdiction: baseInfo.prevailing_wage_jurisdiction,
      });
      if (!quiet) toast({ title: 'Bid information saved' });
      setBaseInfoDirty(false);
      await loadBid();
      return true;
    } catch (e) {
      toast({ title: 'Unable to save bid information', description: e?.message || 'Please retry.', variant: 'destructive' });
      return false;
    } finally {
      setSavingBaseInfo(false);
    }
  };

  const handleCertFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf') {
      toast({ title: 'Please select a PDF file', variant: 'destructive' });
      return;
    }
    setCertUploading(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await db.entities.Bid.update(id, { tax_exempt_certificate_uri: base64 });
      toast({ title: 'Tax exemption certificate uploaded' });
      loadBid();
    } catch (e) {
      toast({ title: 'Upload failed', description: e?.message || 'Please retry.', variant: 'destructive' });
    } finally {
      setCertUploading(false);
    }
  };

  const isEstimateDirty = () => baseInfoDirty || !!takeoffRef.current?.isDirty?.() || !!materialRef.current?.isDirty?.() || !!scopeRef.current?.isDirty?.();

  // Saves every part of the estimate, whichever tab is open — the worksheet,
  // Full Takeoff and Scope Text stay mounted (forceMount below) so their
  // unsaved edits are still there to save. Order: Scope Text, then the Full
  // Takeoff (it pushes tons / man-hours / paint area onto the bid), then the
  // worksheet (its total uses those), then Base Info. One toast at the end
  // says what saved and what didn't.
  const handleSaveEstimate = async () => {
    const parts = [
      ['Scope Text', scopeRef.current],
      ['Full Takeoff', materialRef.current],
      ['Bid Worksheet', takeoffRef.current],
    ];
    setSavingEstimate(true);
    const failed = [];
    try {
      for (const [label, part] of parts) {
        if (!part?.save) continue;
        const ok = await part.save({ quiet: true });
        if (ok === false) failed.push(label);
      }
      if (!(await handleBaseInfoSave({ quiet: true }))) failed.push('Base Information');
      if (failed.length) {
        toast({ title: 'Some of the estimate did not save', description: `Not saved: ${failed.join(', ')}. Everything else was saved.`, variant: 'destructive' });
      } else {
        toast({ title: 'Estimate saved', description: 'Base Information, Scope Text, Full Takeoff and Bid Worksheet were all saved.' });
      }
      return failed.length === 0;
    } finally {
      setSavingEstimate(false);
    }
  };

  const handleBackClick = () => {
    if (isEstimateDirty()) {
      const shouldSave = window.confirm('You have unsaved changes. Do you want to save before closing?');
      if (shouldSave) {
        handleSaveEstimate().then(() => navigate('/estimating'));
      }
      return;
    }
    navigate('/estimating');
  };

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (isEstimateDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [baseInfoDirty]);

  // Native browser back/forward arrows fire popstate after the URL has already
  // changed — unlike beforeunload, this can't preventDefault the navigation. Best
  // effort: if dirty, prompt; on cancel, navigate forward again to undo the back-nav.
  useEffect(() => {
    const handlePopState = () => {
      if (isEstimateDirty()) {
        const shouldSave = window.confirm('You have unsaved changes. Do you want to save before closing?');
        if (shouldSave) {
          handleSaveEstimate();
        } else {
          navigate(1);
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [baseInfoDirty]);

  if (loading) return <div className="p-6"><div className="h-96 bg-muted rounded-xl animate-pulse" /></div>;
  if (!bid) return <div className="p-6 text-center text-muted-foreground">Bid not found.</div>;

  // Base Information's tax fields (baseInfo, above) are the single source of
  // truth for tax config, but they only land on `bid` itself once Base Info
  // is saved (handleBaseInfoSave). The BID Worksheet tab needs its sales tax
  // math to react to the top "Tax Enabled" toggle immediately — the same way
  // its own on-page toggles already do — not only after a full Base Info
  // save + reload round trip. Overlaying the live, in-progress baseInfo
  // values onto the bid object passed to TakeoffEngine gives it that same
  // instant recalculation path.
  const liveTaxBid = {
    ...bid,
    street: baseInfo.street,
    city: baseInfo.city,
    state: baseInfo.state,
    zip: baseInfo.zip,
    tax_enabled: baseInfo.tax_enabled,
    tax_exempt: !baseInfo.tax_enabled,
    tax_exempt_reason: baseInfo.tax_exempt_reason,
    tax_rate: baseInfo.tax_rate,
    joist_deck_tax_rate: baseInfo.joist_deck_tax_rate,
  };

  return (
    <>
    <div className="p-6 pb-24 animate-fade-in">
      <Button variant="ghost" size="sm" onClick={handleBackClick} className="mb-4">
        <ArrowLeft className="w-4 h-4 mr-1" />Back to Estimating
      </Button>

      <PageHeader
        title={bid.job_name}
        subtitle={`${bid.bid_number} · ${bid.customer_name} · ${bid.general_contractor_name || 'GC TBD'}`}
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setShowStatusHistory(true)}>
              <StatusBadge status={bid.status} />
            </button>
            <BidPricingHoldBadge bid={bid} holdDays={bidHoldDays} onClick={() => setShowPricingHold(true)} />
            <Button size="sm" variant="outline" onClick={() => navigate(`/estimating/blueprint-takeoff/${bid.id}`)}>
              <Crosshair className="w-3.5 h-3.5 mr-1" />Open IRONSIGHT
            </Button>
            <Button size="sm" onClick={handleSaveEstimate} disabled={savingEstimate} className="steel-gradient text-white border-0">
              {savingEstimate ? 'Saving…' : 'Save Estimate'}
            </Button>
            <Button size="sm" variant="outline" onClick={exportProposalPdf} disabled={exportingProposal}>
              <Download className="w-3.5 h-3.5 mr-1" />{exportingProposal ? 'Generating…' : 'Export Proposal PDF'}
            </Button>
            <Button size="sm" variant="outline" className="text-red-600 border-red-500/30 hover:bg-red-500/10" onClick={() => { setBreakdownExportFormat('pdf'); setShowBreakdownConfirm(true); }} disabled={exportingBreakdown}>
              <ShieldAlert className="w-3.5 h-3.5 mr-1" />{exportingBreakdown ? 'Generating…' : 'Full Breakdown (Internal)'}
            </Button>
            <Button size="sm" variant="outline" className="text-red-600 border-red-500/30 hover:bg-red-500/10" onClick={() => { setBreakdownExportFormat('excel'); setShowBreakdownConfirm(true); }} disabled={exportingBreakdownExcel}>
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />{exportingBreakdownExcel ? 'Generating…' : 'Full Breakdown Excel (Internal)'}
            </Button>
            {bid.status !== 'won' && bid.status !== 'lost' && bid.status !== 'cancelled' && bid.status !== 'Did_Not_Bid' && (
              <>
                <Button size="sm" variant="outline" className="text-blue-600 border-blue-500/30 hover:bg-blue-500/10" onClick={handleMarkBidSubmitted}>
                  <Send className="w-3.5 h-3.5 mr-1" />{bid.bid_submitted_date ? 'Re-Mark Bid Submitted' : 'Bid Submitted'}
                </Button>
                <Button size="sm" variant="outline" className="text-green-600 border-green-500/30 hover:bg-green-500/10" onClick={() => updateBidStatus('won')}>
                  <Award className="w-3.5 h-3.5 mr-1" />Mark Won
                </Button>
                <Button size="sm" variant="outline" className="text-red-600 border-red-500/30 hover:bg-red-500/10" onClick={() => updateBidStatus('lost')}>
                  <TrendingDown className="w-3.5 h-3.5 mr-1" />Mark Lost
                </Button>
                <Button size="sm" variant="outline" className="text-orange-600 border-orange-500/30 hover:bg-orange-500/10" onClick={() => setShowDnbModal(true)}>
                  <AlertTriangle className="w-3.5 h-3.5 mr-1" />Did Not Bid
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Bid Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-7 gap-4 mb-6">
        <div className="steel-card p-3">
          <p className="text-xs text-muted-foreground">Estimator</p>
          <select
            value={bid.estimator_id || ''}
            onChange={(e) => handleEstimatorChange(e.target.value)}
            disabled={savingEstimator}
            className="mt-0.5 w-full rounded-md border border-input bg-input/40 px-1.5 py-0.5 text-sm font-bold disabled:opacity-50"
          >
            <option value="">Unassigned</option>
            {employees.map(e => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </select>
        </div>
        <div className="steel-card p-3">
          <p className="text-xs text-muted-foreground">Salesman</p>
          <select
            value={bid.salesman_id || ''}
            onChange={(e) => handleSalesmanChange(e.target.value)}
            disabled={savingSalesman}
            className="mt-0.5 w-full rounded-md border border-input bg-input/40 px-1.5 py-0.5 text-sm font-bold disabled:opacity-50"
          >
            <option value="">Unassigned</option>
            {employees.filter(e => e.is_salesman).map(e => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </select>
        </div>
        {[
          { label: 'Bid Total', value: bid.bid_total_cost ? `$${bid.bid_total_cost.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—' },
          { label: 'Est. Tons', value: bid.estimated_tons?.toLocaleString() || '—' },
          { label: 'Est. Man-Hrs', value: bid.estimated_man_hours?.toLocaleString() || '—' },
          { label: 'Tax Rate', value: !baseInfo.tax_enabled ? 'Exempt' : `${(effectiveTaxInfo.rate * 100).toFixed(2)}%` },
          { label: 'Due Date', value: bid.bid_due_date || '—' },
        ].map(({ label, value }) => (
          <div key={label} className="steel-card p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-lg font-bold mt-0.5">{value}</p>
          </div>
        ))}
      </div>

      <div className="steel-card p-5 mb-6">
        <div>
          <h3 className="font-semibold">Base Information</h3>
          <p className="text-sm text-muted-foreground">Project address and tax configuration</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div className="md:col-span-2 flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Pricing Type</p>
              <p className="text-xs text-muted-foreground">
                {bid.status === 'won'
                  ? 'Locked after the bid is won — the project has already been created with this pricing model.'
                  : 'Time & Material shows shop labor rates, materials, and subcontractor estimate tabs instead of the fixed-price takeoff tabs.'}
              </p>
            </div>
            <select
              value={bid.pricing_type || 'fixed_price'}
              onChange={(e) => handlePricingTypeChange(e.target.value)}
              disabled={bid.status === 'won'}
              className="rounded-md border border-input bg-input/40 px-2 py-1.5 text-sm font-medium disabled:opacity-50"
            >
              <option value="fixed_price">Fixed Price</option>
              <option value="time_and_material">Time &amp; Material</option>
            </select>
          </div>
          <div className="md:col-span-2 flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Prevailing Wage Project</p>
              <p className="text-xs text-muted-foreground">Requires certified payroll (WH-347) from erection subcontractors — carried onto the project when this bid is won</p>
            </div>
            <Switch checked={baseInfo.is_prevailing_wage} onCheckedChange={(checked) => updateBaseInfo('is_prevailing_wage', checked)} />
          </div>
          {baseInfo.is_prevailing_wage && (
            <>
              <div>
                <Label>Wage Determination Number</Label>
                <Input value={baseInfo.wage_determination_number} onChange={(e) => updateBaseInfo('wage_determination_number', e.target.value)} className="mt-1" placeholder="e.g. OH-2024-001" />
              </div>
              <div>
                <Label>Jurisdiction</Label>
                <Input value={baseInfo.prevailing_wage_jurisdiction} onChange={(e) => updateBaseInfo('prevailing_wage_jurisdiction', e.target.value)} className="mt-1" placeholder="e.g. Ohio" />
              </div>
            </>
          )}
          <div>
            <Label>Street</Label>
            <Input value={baseInfo.street} onChange={(e) => updateBaseInfo('street', e.target.value)} className="mt-1" placeholder="123 Main St" />
          </div>
          <div>
            <Label>City</Label>
            <Input value={baseInfo.city} onChange={(e) => updateBaseInfo('city', e.target.value)} className="mt-1" placeholder="Findlay" />
          </div>
          <div>
            <Label>State</Label>
            <Input value={baseInfo.state} onChange={(e) => updateBaseInfo('state', e.target.value)} className="mt-1" placeholder="OH" />
          </div>
          <div>
            <Label>ZIP</Label>
            <Input value={baseInfo.zip} onChange={(e) => updateBaseInfo('zip', e.target.value)} className="mt-1" placeholder="45840" />
            {baseInfo.tax_enabled && (
              <p className="text-xs text-muted-foreground mt-1">
                Effective tax rate for this address: {(effectiveTaxInfo.rate * 100).toFixed(2)}%
                {' '}({effectiveTaxInfo.source === 'jurisdiction_table' ? 'jurisdiction table match'
                  : effectiveTaxInfo.source === 'home_county_fallback' || effectiveTaxInfo.source === 'ohio_hardcoded_fallback' ? `${homeTaxLabel(homeTax)} fallback`
                  : 'manually entered'})
              </p>
            )}
          </div>
          <div className="md:col-span-2 flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Tax Enabled</p>
              <p className="text-xs text-muted-foreground">Enable dynamic tax logic for this bid</p>
            </div>
            <Switch checked={baseInfo.tax_enabled} onCheckedChange={(checked) => updateBaseInfo('tax_enabled', checked)} />
          </div>
          {!baseInfo.tax_enabled && (
            <div className="md:col-span-2">
              <Label>Tax Exempt Reason</Label>
              <Input value={baseInfo.tax_exempt_reason} onChange={(e) => updateBaseInfo('tax_exempt_reason', e.target.value)} className="mt-1" placeholder='e.g. "Government project" or "Resale certificate #1234"' />
            </div>
          )}
          {baseInfo.tax_enabled && (
            <div className="md:col-span-2">
              <Label>Tax Rate (%)</Label>
              <div className="relative mt-1">
                <Input type="text" inputMode="decimal" pattern="^\d{1,2}\.\d{2}$" value={taxRateText} onChange={handleTaxRateTextChange} onBlur={handleTaxRateTextBlur} placeholder="6.75" className="pr-7" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
              </div>
              {homeTax && (
                <p className="text-xs text-muted-foreground mt-1">{homeTax.state} jobs default to {(homeTax.rate * 100).toFixed(2)}%{homeTax.county ? ` (${homeTax.county} County)` : ''} when tax is enabled and the ZIP has no tax zone yet.</p>
              )}
            </div>
          )}
          {!baseInfo.tax_enabled && (
            <div className="md:col-span-2">
              <Label>Tax Exemption Certificate</Label>
              {bid.tax_exempt_certificate_uri ? (
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-green-500/10 text-green-600 border border-green-500/20">
                    <FileCheck2 className="w-3.5 h-3.5" />Certificate on file
                  </span>
                  <Button size="sm" variant="outline" onClick={() => openDocumentViewer(bid.tax_exempt_certificate_uri, 'Tax Exemption Certificate.pdf')}>View</Button>
                  <Button size="sm" variant="outline" onClick={() => certFileInputRef.current?.click()} disabled={certUploading}>
                    {certUploading ? 'Uploading…' : 'Replace'}
                  </Button>
                </div>
              ) : (
                <div
                  onClick={() => !certUploading && certFileInputRef.current?.click()}
                  className="mt-1 rounded-lg border-2 border-dashed border-border p-4 flex flex-col items-center justify-center gap-1 text-center cursor-pointer hover:bg-muted/30 transition-colors"
                >
                  {certUploading ? (
                    <Loader2 className="w-5 h-5 text-primary animate-spin" />
                  ) : (
                    <>
                      <Upload className="w-5 h-5 text-muted-foreground" />
                      <p className="text-xs text-muted-foreground">Click to upload the tax exemption certificate (PDF)</p>
                    </>
                  )}
                </div>
              )}
              <input ref={certFileInputRef} type="file" accept="application/pdf" className="hidden" onChange={handleCertFileSelected} />
            </div>
          )}
          {baseInfo.tax_enabled && (
            <div className="md:col-span-2">
              <Label>Joist and Deck Tax Rate (%)</Label>
              <div className="relative mt-1">
                <Input type="text" inputMode="decimal" pattern="^\d{1,2}\.\d{2}$" value={joistDeckDisplayText} onChange={handleJoistDeckTaxRateTextChange} onBlur={handleJoistDeckTaxRateTextBlur} placeholder="6.75" className="pr-7" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">Independent tax rate applied only to Joist &amp; Deck line items, routed by physical job site location. Enter as a percentage (e.g. 7.75 for 7.75%).</p>
            </div>
          )}
          <div className="md:col-span-2">
            <Label>Local Server Network Path</Label>
            <div className="flex items-center gap-2 mt-1">
              <Input
                value={baseInfo.local_server_path}
                onChange={(e) => updateBaseInfo('local_server_path', e.target.value)}
                placeholder="//Server/Estimating/Job123"
                className="flex-1"
              />
              <Button type="button" variant="outline" onClick={() => openLocalServerPath(baseInfo.local_server_path)} disabled={!baseInfo.local_server_path}>
                <FolderOpen className="w-4 h-4 mr-1.5" />OPEN LOCAL SERVER DIRECTORY
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-1">Best-effort local-network launch — most browsers sandbox file:// links, so this may not open Explorer on every machine.</p>
          </div>
        </div>
      </div>

      {/* Loss Reason Form */}
      {showLossForm && (
        <div className="steel-card p-5 mb-6 border-red-500/20">
          <h3 className="font-semibold mb-3 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-500" />Log Loss Reason (Required)</h3>
          <div className="space-y-3">
            <div>
              <Label>Loss Reason <span className="text-red-500">*</span></Label>
              <Select value={lossForm.reason} onValueChange={v => setLossForm(f => ({ ...f, reason: v }))}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select a reason" /></SelectTrigger>
                <SelectContent>
                  {LOSS_REASONS.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Competitor Name (if known)</Label>
              <Input value={lossForm.competitor} onChange={e => setLossForm(f => ({ ...f, competitor: e.target.value }))} className="mt-1" placeholder="e.g. Competitor Steel Co." />
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea value={lossForm.notes} onChange={e => setLossForm(f => ({ ...f, notes: e.target.value }))} className="mt-1" rows={2} placeholder="Additional context on why this bid was lost…" />
            </div>
            <Button onClick={submitLossReason} disabled={savingLoss} className="bg-red-600 hover:bg-red-700 text-white border-0">
              {savingLoss ? 'Saving…' : 'Submit Loss Reason'}
            </Button>
          </div>
        </div>
      )}

      <DNBReasonModal
        open={showDnbModal}
        onOpenChange={setShowDnbModal}
        bidId={id}
        bidLabel={bid.job_name}
        fromStatus={bid.status}
        onSaved={() => loadBid()}
      />

      <StatusHistoryModal
        open={showStatusHistory}
        onOpenChange={setShowStatusHistory}
        entityType="Bid"
        entityId={id}
        fieldName="status"
        title={`Bid Status — ${bid.bid_number}`}
      />

      <BidPricingHoldModal
        bid={bid}
        holdDays={bidHoldDays}
        open={showPricingHold}
        onOpenChange={setShowPricingHold}
      />

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-6">
          <TabsTrigger value="documents"><Upload className="w-4 h-4 mr-1.5" />Documents</TabsTrigger>
          <TabsTrigger value="areas"><Layers className="w-4 h-4 mr-1.5" />Areas</TabsTrigger>
          {bid.pricing_type === 'time_and_material' ? (
            <TabsTrigger value="tm"><HardHat className="w-4 h-4 mr-1.5" />T&M Estimate</TabsTrigger>
          ) : (
            <>
              <TabsTrigger value="takeoff"><Calculator className="w-4 h-4 mr-1.5" />BID Worksheet</TabsTrigger>
              <TabsTrigger value="fulltakeoff"><BarChart3 className="w-4 h-4 mr-1.5" />Full Takeoff</TabsTrigger>
              <TabsTrigger value="vendor"><Link2 className="w-4 h-4 mr-1.5" />Vendor Pricing</TabsTrigger>
            </>
          )}
          <TabsTrigger value="inclusions"><FileText className="w-4 h-4 mr-1.5" />Scope Text</TabsTrigger>
          <TabsTrigger value="ai"><Brain className="w-4 h-4 mr-1.5" />AI Review</TabsTrigger>
          <TabsTrigger value="contract-review"><ScanSearch className="w-4 h-4 mr-1.5" />AI Contract Review</TabsTrigger>
        </TabsList>

        <TabsContent value="documents">
          <DocumentsPanel bidId={bid.id} />
        </TabsContent>

        <TabsContent value="areas">
          <BidAreaManager bid={bid} onSaved={() => loadBid()} />
        </TabsContent>

        {bid.pricing_type === 'time_and_material' ? (
          <TabsContent value="tm">
            <TmEstimateWorksheet bid={bid} onSaved={() => loadBid()} />
          </TabsContent>
        ) : (
          <>
            {/* forceMount: these stay mounted (just hidden) on other tabs, so
                an edit isn't lost by switching tabs and Save Estimate can
                always save them. */}
            <TabsContent value="takeoff" forceMount className="data-[state=inactive]:hidden">
              <TakeoffEngine ref={takeoffRef} bid={liveTaxBid} onSaved={() => loadBid()} onOpenFullTakeoff={() => setActiveTab('fulltakeoff')} />
            </TabsContent>

            <TabsContent value="fulltakeoff" forceMount className="data-[state=inactive]:hidden">
              <FullTakeoff ref={materialRef} bid={bid} onSaved={() => loadBid()} />
            </TabsContent>

            <TabsContent value="vendor">
              <VendorPricing bidId={bid.id} />
            </TabsContent>
          </>
        )}

        <TabsContent value="inclusions" forceMount className="data-[state=inactive]:hidden">
          <ScopeText ref={scopeRef} bid={bid} onSaved={() => loadBid()} />
        </TabsContent>

        <TabsContent value="ai">
          <AIReviewPanel bid={bid} />
        </TabsContent>

        <TabsContent value="contract-review">
          <AIContractReviewPanel bid={bid} />
        </TabsContent>
      </Tabs>

      <div className="fixed bottom-0 left-0 lg:left-[var(--shell-content-left,0px)] right-0 z-40 border-t border-border bg-card/95 backdrop-blur px-6 py-3 flex justify-end">
        <Button onClick={handleSaveEstimate} disabled={savingEstimate} className="steel-gradient text-white border-0 min-w-40">
          {savingEstimate ? 'Saving…' : 'Save Estimate'}
        </Button>
      </div>
    </div>

    <InternalBreakdownExportDialog
      open={showBreakdownConfirm}
      onOpenChange={setShowBreakdownConfirm}
      onConfirm={confirmInternalBreakdownExport}
    />
    </>
  );
}

// Inclusions / Exclusions are also editable on the Bid Worksheet; each
// screen only writes them when they were changed there (dirty), and picks
// up the other screen's saved text whenever it has no unsaved edit of its own.
const ScopeText = forwardRef(function ScopeText({ bid, onSaved }, ref) {
  const { toast } = useToast();
  const [inclusions, setInclusions] = useState(bid.inclusions || '');
  const [exclusions, setExclusions] = useState(bid.exclusions || '');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (dirty) return;
    setInclusions(bid.inclusions || '');
    setExclusions(bid.exclusions || '');
  }, [bid.id, bid.inclusions, bid.exclusions]);

  // Returns true when saved (or nothing to save); { quiet } skips the toast.
  const handleSave = async ({ quiet = false } = {}) => {
    if (!dirty && quiet) return true;
    setSaving(true);
    try {
      await db.entities.Bid.update(bid.id, { inclusions, exclusions });
      setDirty(false);
      if (!quiet) toast({ title: 'Scope text saved!' });
      onSaved();
      return true;
    } catch (e) {
      toast({ title: 'Scope text did not save', description: e?.message, variant: 'destructive' });
      return false;
    } finally { setSaving(false); }
  };

  useImperativeHandle(ref, () => ({ save: handleSave, isDirty: () => dirty }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="steel-card p-5">
          <Label className="font-semibold">Inclusions</Label>
          <Textarea value={inclusions} onChange={e => { setInclusions(e.target.value); setDirty(true); }} className="mt-2 min-h-[200px]" placeholder="List items included in this bid scope…" />
        </div>
        <div className="steel-card p-5">
          <Label className="font-semibold">Exclusions</Label>
          <Textarea value={exclusions} onChange={e => { setExclusions(e.target.value); setDirty(true); }} className="mt-2 min-h-[200px]" placeholder="List items excluded from this bid scope…" />
        </div>
      </div>
      <div className="flex justify-end">
        <Button onClick={() => handleSave()} disabled={saving} className="steel-gradient text-white border-0">Save Scope Text</Button>
      </div>
    </div>
  );
});

function AIReviewPanel({ bid }) {
  const { toast } = useToast();
  const [skills, setSkills] = useState([]);
  const [selectedSkillId, setSelectedSkillId] = useState('');
  const [files, setFiles] = useState([]);
  const [reports, setReports] = useState([]);
  const [running, setRunning] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => { loadData(); }, [bid.id]);

  const loadData = async () => {
    try {
      const [skillList, reportList] = await Promise.all([
        db.entities.AIReviewSkill.filter({ is_active: true }, '-created_date', 50),
        db.entities.BidReviewReport.filter({ bid_id: bid.id }, '-created_date', 50),
      ]);
      setSkills(skillList);
      setReports(reportList);
      if (!selectedSkillId && skillList.length > 0) setSelectedSkillId(skillList[0].id);
    } catch (e) {}
  };

  const handleRunReview = async () => {
    const skill = skills.find(s => s.id === selectedSkillId);
    if (!skill) { toast({ title: 'Select a skill first', variant: 'destructive' }); return; }
    setRunning(true);
    try {
      await runBidReviewSkill(bid, skill, files);
      toast({ title: 'Review complete', description: skill.name });
      setFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
      loadData();
    } catch (e) {
      toast({ title: 'Review failed', variant: 'destructive' });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="steel-card p-5">
        <h3 className="font-semibold mb-1 flex items-center gap-2"><Brain className="w-4 h-4 text-primary" />Run an AI Review Skill</h3>
        <p className="text-xs text-muted-foreground mb-3">No real Claude call is wired up in this environment — this runs the same local placeholder analysis used elsewhere in the app, but persists a real report tied to this bid.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Skill</Label>
            <Select value={selectedSkillId} onValueChange={setSelectedSkillId}>
              <SelectTrigger className="mt-1"><SelectValue placeholder="Select a skill" /></SelectTrigger>
              <SelectContent>
                {skills.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {skills.find(s => s.id === selectedSkillId)?.description && (
              <p className="text-xs text-muted-foreground mt-1">{skills.find(s => s.id === selectedSkillId)?.description}</p>
            )}
          </div>
          <div>
            <Label className="text-xs">Attachments (PDF/Specs, optional)</Label>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="mt-1 block w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground file:text-xs"
            />
            {files.length > 0 && <p className="text-xs text-muted-foreground mt-1">{files.length} file(s) selected</p>}
          </div>
        </div>
        <div className="flex justify-end mt-3">
          <Button onClick={handleRunReview} disabled={running || !selectedSkillId} className="steel-gradient text-white border-0">
            {running ? <><RefreshCw className="w-4 h-4 mr-2 animate-spin" />Running…</> : <><Brain className="w-4 h-4 mr-2" />Run Review</>}
          </Button>
        </div>
      </div>

      <div className="steel-card overflow-hidden">
        <div className="p-4 border-b border-border">
          <h3 className="font-semibold">Review Reports for this Bid</h3>
        </div>
        {reports.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No AI review reports yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {reports.map(r => (
              <div key={r.id} className="p-4">
                <div className="flex items-center justify-between mb-1">
                  <p className="font-medium text-sm">{r.skill_name}</p>
                  <StatusBadge status={r.status} />
                </div>
                {r.summary && <p className="text-xs text-muted-foreground mb-1">{r.summary}</p>}
                {r.report_content && <p className="text-xs whitespace-pre-wrap">{r.report_content}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}