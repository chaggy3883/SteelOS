import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { db } from '@/api/apiClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import PageHeader from '@/components/ui/PageHeader';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { getCertStatus } from '@/lib/certAlerts';
import { sortPiecesByPriority, hasActiveOverride, getVoidedShopPieceIds } from '@/lib/shopOpsMetrics';
import { stationName, getActiveStations, inspectionGateBlock, requiredCertFor, certLabel } from '@/lib/shopStations';
import { pieceLocation, formatDuration } from '@/lib/pieceLocation';
import { useShopStationConfig } from '@/lib/shopStationsStore';
import { resolvePieceRoute, routeSourceLabel, completedStationIdsFor, skippedStepWarnings, ON_HOLD_BADGE_TEXT, isOnHoldPieceMark, holdWarningText } from '@/lib/shopRoutes';
import { RouteProgressStrip, StationHistoryDialog } from '@/components/shop-floor/RouteProgress';
import { useStartWarningsPrompt } from '@/components/shop-floor/StartWarningsDialog';
import { matchPieceByScan } from '@/lib/pieceScan';
import { isKitPayload } from '@/lib/qrSerialization';
import { findKitByScan, markKitsKitted } from '@/lib/kitting';
import CameraQrScanner, { useIsTouchPrimaryDevice } from '@/components/shared/CameraQrScanner';
import { LABEL_STOCK_SIZES, buildZplPayload } from '@/lib/zplLabels';
import PrintableLabelSheet from '@/components/barcode-printing/PrintableLabelSheet';
import { logStatusChange } from '@/lib/statusHistory';
import { workflowStatusLabel } from '@/lib/pieceWorkflowStatus';
import PieceTimeline from '@/components/shared/PieceTimeline';
import GalvanizePrompt from '@/components/shop-floor/GalvanizePrompt';
import { getEffectiveCompany, isSuperAdmin, isImpersonating } from '@/lib/tenantContext';
import { hasModule } from '@/lib/moduleEntitlement';
import ModuleLocked from '@/components/shared/ModuleLocked';
import { getCncFileUrl } from '@/lib/cncFileStore';
import { downloadFile } from '@/lib/downloadFile';
import StockMaterialUnitDetailModal from '@/components/shared/StockMaterialUnitDetailModal';
import { buildDrawingIndex, getPieceDrawingStatus, pieceNeedsDrawingWarning, normalizeDrawingNumber, DRAWING_BADGE_CLASSES } from '@/lib/drawingReleaseStatus';
import { syncShopPieces } from '@/lib/shopPieceSync';
import ShopPieceBlueprint from '@/components/shop/ShopPieceBlueprint';
import AssemblyPartsTable from '@/components/projects/AssemblyPartsTable';
import InspectionQueuePanel, { STAGE_LABEL } from '@/components/shop-floor/InspectionQueuePanel';
import { laborMinutes, workerDayTieOut } from '@/lib/laborAllocation';
import { shiftEndAt } from '@/lib/workSchedules';
import { loadScheduleContext } from '@/lib/workScheduleActions';
import { closeStationLogs } from '@/lib/shopLaborClose';
import { notifyUsersByRole } from '@/lib/notifyRoles';
import {
  QrCode, ScanLine, ClipboardCheck, HardHat, PlayCircle, PauseCircle,
  CheckCircle2, Lock, X, Stamp, AlertTriangle, Ban, Printer, Camera,
  Layers, Cpu, Bell, Repeat, FileText, Hourglass,
} from 'lucide-react';

// Who can approve/reject from the Inspection Queue panel (signed-in roles).
// Scan-to-approve one piece in the QA gateway is unchanged.
const INSPECTOR_ROLES = ['inspector', 'quality_manager', 'admin', 'super_admin'];
// Who is told when a worker calls the inspector.
const INSPECTOR_NOTIFY_ROLES = ['inspector', 'quality_manager'];

// Station names come from the company's configured list (Admin > Shop
// Stations & Routes; src/lib/shopStations.js) — the same six stations this
// file used to hard-code are the fallback, so nothing changes for a company
// that never configures them. Station ids 5 (QA-gated Fab) and 6 (Paint) and
// the cert-gated ids below keep their meaning.

// Module 10 safety gate: a station can require the worker to hold an active
// (non-expired) certification — set per station in Admin → Shop Stations
// ("Worker certification required"; Shot Blaster OSHA 10 and Iron Worker
// Rigging unless the company changed them). See requiredCertFor.

// Resolves the tablet's typed Employee ID (free text, not a real login) to a
// real employees record — the same lookup assertStationCertClearance already
// does for cert gating, extracted so pieces.current_worker_id can store a
// genuine FK instead of the raw typed string. Returns null (not the typed
// string) when no HR record matches, since current_worker_id is a real FK.
const findEmployeeByNumber = async (employeeNumber) => {
  if (!employeeNumber) return null;
  const matches = await db.entities.employees.filter({ employee_number: String(employeeNumber).trim() });
  return matches[0] || null;
};

const assertStationCertClearance = async (employeeNumber, stationId) => {
  const requiredCert = requiredCertFor(stationId);
  if (!requiredCert) return { ok: true };
  const employee = await findEmployeeByNumber(employeeNumber);
  if (!employee) return { ok: true }; // no HR record on file for this ID — nothing to block against
  const certs = await db.entities.employee_certifications.filter({ employee_id: employee.id, cert_type: requiredCert });
  const hasValidCert = certs.some((c) => getCertStatus(c.expiration_date) !== 'Expired');
  if (!hasValidCert) {
    return { ok: false, message: `${employee.full_name} needs a valid ${certLabel(requiredCert)} certification for ${stationName(stationId)}.` };
  }
  return { ok: true };
};

// No real backend/cron exists in this app — the "shift-end fail-safe" runs as
// a client-side check on page load instead of a true midnight cron job. Each
// timer stops at the end of that worker's scheduled shift (Admin → Work
// Schedules), else the company default schedule's end, else 5 PM.

const isPastShiftEnd = (log) => {
  if (log.status !== 'In_Progress') return false;
  return new Date(log.start_time).toDateString() !== new Date().toDateString();
};

// Stage 8: resolves which physical stock bar (StockMaterialUnit) a PieceMark
// was cut from, if a Material Optimization run has been committed for it.
// pieces_assigned only exists within a project's own runs — scoping the
// MaterialOptimizationRun.filter by project_id keeps this from scanning
// every run in the company. See MaterialOptimizationRun.pieces_assigned for
// the "queryable both directions" link this walks.
const findStockUnitIdForPieceMark = async (projectId, pieceMarkId) => {
  if (!projectId || !pieceMarkId) return null;
  const runs = await db.entities.MaterialOptimizationRun.filter({ project_id: projectId }, '-created_date', 200).catch(() => []);
  for (const run of runs) {
    const entry = (run.pieces_assigned || []).find((e) => e.piece_id === pieceMarkId && e.stock_material_unit_id);
    if (entry) return entry.stock_material_unit_id;
  }
  return null;
};

export default function ShopFabrication() {
  useDocumentTitle('SteelOS — Shop Fabrication');
  const { toast } = useToast();
  const [pieces, setPieces] = useState([]);
  const [stationLogs, setStationLogs] = useState([]);
  const [qaInspections, setQaInspections] = useState([]);
  const [selectedPieceId, setSelectedPieceId] = useState(null);
  const [employeeId, setEmployeeId] = useState('EMP-101');
  // The station this tablet / worker is signed in at. Scanning a piece here
  // moves it to this station and starts work — that is how pieces travel
  // through the shop (there is no "Advance to" button). Remembered per
  // device; blank = work the piece wherever it currently is.
  const TABLET_STATION_KEY = 'steelos_shop_tablet_station';
  const [tabletStationId, setTabletStationId] = useState(() => {
    try { return Number(window.localStorage.getItem(TABLET_STATION_KEY)) || null; } catch { return null; }
  });
  const chooseTabletStation = (id) => {
    const n = Number(id) || null;
    setTabletStationId(n);
    try { if (n) window.localStorage.setItem(TABLET_STATION_KEY, String(n)); else window.localStorage.removeItem(TABLET_STATION_KEY); } catch { /* storage unavailable */ }
  };
  const [loading, setLoading] = useState(true);
  const [scanValue, setScanValue] = useState('');
  // The piece whose drawing is open (null = none). Opening or closing a
  // drawing is display only — it never starts, pauses or finishes a timer.
  const [drawingPieceId, setDrawingPieceId] = useState(null);
  // Continuous scan: scan piece after piece; each one is added to the list
  // (and its time started) without opening anything or asking about the
  // pieces already open. The camera stays open between scans.
  const [continuousScan, setContinuousScan] = useState(false);
  const scanInputRef = useRef(null);
  const lastCameraScanRef = useRef({ value: '', at: 0 });
  const [projects, setProjects] = useState([]);
  const [tieOutData, setTieOutData] = useState(null); // { punches, employees }
  const [stampCredentials, setStampCredentials] = useState('');
  const [qaNotes, setQaNotes] = useState('');
  const [schedules, setSchedules] = useState([]);
  const [overrides, setOverrides] = useState([]);
  const [printSheet, setPrintSheet] = useState(null);
  const [moduleAllowed, setModuleAllowed] = useState(false);
  const [checkingModuleAccess, setCheckingModuleAccess] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [selectedPieceMark, setSelectedPieceMark] = useState(null);
  const [stockUnitId, setStockUnitId] = useState(null);
  const [viewingStockUnitId, setViewingStockUnitId] = useState(null);
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => (searchParams.get('tab') === 'inspection' ? 'inspection' : 'logs'));
  const [logsAutoPausedOnly, setLogsAutoPausedOnly] = useState(false);
  // Second scan of an In_Fabrication piece with an active timer no longer
  // auto-completes — it offers a real Finish/Pause choice. { piece, log }.
  const [pendingSecondScan, setPendingSecondScan] = useState(null);
  const touchPrimary = useIsTouchPrimaryDevice();

  // ---- Drawing release gate (badge + confirm only; see src/lib/drawingReleaseStatus.js) ----
  // Read-only: loads ShopDrawings + PieceMarks once so each shop-floor piece
  // can show "Drawing not released" / "Old revision — current is X". Never
  // blocks work — startWork paths just ask for confirmation first.
  const [drawingGate, setDrawingGate] = useState({ index: null, byId: new Map(), byMark: new Map() });
  useEffect(() => {
    Promise.all([db.entities.ShopDrawing.list('-created_date', 2000), db.entities.PieceMark.list('-created_date', 5000)])
      .then(([drawings, marks]) => setDrawingGate({
        index: buildDrawingIndex(drawings || []),
        byId: new Map((marks || []).map((pm) => [pm.id, pm])),
        byMark: new Map((marks || []).map((pm) => [`${pm.project_id}|${normalizeDrawingNumber(pm.piece_mark)}`, pm])),
      }))
      .catch(() => {});
  }, []);
  const drawingStatusFor = (piece) => {
    if (!piece || !drawingGate.index) return null;
    const pieceMark = (selectedPieceMark && piece.id === selectedPieceId ? selectedPieceMark : null)
      || drawingGate.byId.get(piece.piece_mark_id)
      || drawingGate.byMark.get(`${piece.project_id}|${normalizeDrawingNumber(piece.piece_mark)}`);
    return pieceMark ? getPieceDrawingStatus(pieceMark, drawingGate.index) : null;
  };
  // Folded into the single "before you start" prompt (startWarningsFor
  // below) together with the detailer hold + skipped-route-step checks.
  const drawingWarningFor = (piece) => {
    const status = drawingStatusFor(piece);
    return pieceNeedsDrawingWarning(status) ? `${status.label}\n${status.detail}.` : '';
  };
  const renderDrawingGateBadge = (piece) => {
    const status = drawingStatusFor(piece);
    if (!pieceNeedsDrawingWarning(status)) return null;
    return <span title={status.detail} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${DRAWING_BADGE_CLASSES[status.state]}`}>{status.label}</span>;
  };
  // ---- end drawing release gate ----

  // ---- Routes, detailer hold/void, combined start prompt ----
  // Office-side PieceMark for a shop piece: the freshly loaded record for the
  // selected piece, else the PieceMark map the drawing gate already loads
  // (piece_mark_id first, project-scoped piece_mark fallback).
  const stationConfig = useShopStationConfig();
  const [askToStart, startWarningsDialog] = useStartWarningsPrompt();
  const [historyPiece, setHistoryPiece] = useState(null);
  const [completedLogs, setCompletedLogs] = useState([]);
  useEffect(() => {
    db.entities.station_logs.filter({ status: 'Complete' }, '-created_date', 2000).then(setCompletedLogs).catch(() => {});
  }, []);
  const pieceMarkFor = (piece) => {
    if (!piece) return null;
    return (selectedPieceMark && piece.id === selectedPieceId ? selectedPieceMark : null)
      || drawingGate.byId.get(piece.piece_mark_id)
      || drawingGate.byMark.get(`${piece.project_id}|${normalizeDrawingNumber(piece.piece_mark)}`)
      || null;
  };
  const routeFor = (piece) => resolvePieceRoute(pieceMarkFor(piece), stationConfig);
  const completedIdsFor = (piece) => completedStationIdsFor(piece.id, [...completedLogs, ...stationLogs]);
  const voidedPieceIds = useMemo(() => getVoidedShopPieceIds(pieces, Array.from(drawingGate.byId.values())), [pieces, drawingGate]);

  // Every warning for starting `piece` at `stationId`, as plain lines.
  // Route completions are re-read from station_logs for this one piece so
  // the check never misses older history outside the page's loaded window.
  const startWarningsFor = async (piece, stationId) => {
    const pieceMark = pieceMarkFor(piece);
    const warnings = [drawingWarningFor(piece), holdWarningText(pieceMark)];
    const route = resolvePieceRoute(pieceMark, stationConfig);
    if (route) {
      const logs = await db.entities.station_logs.filter({ piece_id: piece.id }, '-created_date', 1000).catch(() => stationLogs);
      warnings.push(...skippedStepWarnings(route, stationId, completedStationIdsFor(piece.id, logs), stationConfig));
    }
    return warnings.filter(Boolean);
  };
  const confirmStart = async (piece, stationId) => askToStart({
    title: `Before you start ${piece.piece_mark} at ${stationName(stationId)}`,
    warnings: await startWarningsFor(piece, stationId),
  });
  const renderHoldBadge = (piece) => {
    const pieceMark = pieceMarkFor(piece);
    if (!isOnHoldPieceMark(pieceMark)) return null;
    return <span title={pieceMark.removal_reason || ''} className="rounded-full px-2 py-0.5 text-[10px] font-semibold bg-orange-500/15 text-orange-700 border border-orange-500/30">{ON_HOLD_BADGE_TEXT}</span>;
  };
  const renderRouteProgress = (piece, compact) => {
    const route = routeFor(piece);
    return (
      <RouteProgressStrip
        route={route}
        routeSource={routeSourceLabel(pieceMarkFor(piece), route)}
        currentStationId={piece.current_station_id}
        completedIds={completedIdsFor(piece)}
        config={stationConfig}
        compact={compact}
        onOpenHistory={() => setHistoryPiece(piece)}
      />
    );
  };
  // ---- end routes / hold / combined prompt ----

  useEffect(() => { loadData(); }, []);
  useEffect(() => {
    db.auth.me().then((me) => setCurrentUser(me || null)).catch(() => setCurrentUser(null));
    getEffectiveCompany()
      .then((company) => setModuleAllowed(hasModule(company, '/shop-fabrication')))
      .catch(() => setModuleAllowed(false))
      .finally(() => setCheckingModuleAccess(false));
  }, []);

  const openPrintSheet = (piece) => {
    setPrintSheet({
      size: LABEL_STOCK_SIZES.Piece_Mark,
      title: piece.piece_mark,
      subtitle: piece.material_shape,
      qrPayload: piece.qr_payload_string,
      targetRecordId: piece.id,
    });
  };

  const handleTagPrinted = async () => {
    if (!printSheet?.targetRecordId) return;
    await db.entities.print_label_jobs.create({
      label_type: 'Piece_Mark',
      target_record_id: printSheet.targetRecordId,
      zpl_payload_string: buildZplPayload({ labelType: 'Piece_Mark', title: printSheet.title, subtitle: printSheet.subtitle, qrPayload: printSheet.qrPayload }),
      status: 'Printed',
      created_at: new Date().toISOString(),
    });
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [pieceData, logsData, qaData, scheduleData, overrideData] = await Promise.all([
        syncShopPieces().then(() => db.entities.pieces.list('-created_date', 5000)),
        db.entities.station_logs.list('-created_date', 20000),
        db.entities.qa_inspections.list('-created_date', 100),
        db.entities.shop_schedules.list('-created_date', 200),
        db.entities.manager_overrides.list('-created_date', 200),
      ]);
      db.entities.Project.list('name', 5000).then(setProjects).catch(() => {});
      setSchedules(scheduleData);
      setOverrides(overrideData);

      // Every open log left from an earlier day — all of each worker's open
      // pieces, not just one — stops at that day's shift end, each charged
      // its share of the worker's time (closeStationLogs).
      const failSafeLogs = logsData.filter(isPastShiftEnd);
      let finalLogs = logsData;
      if (failSafeLogs.length > 0) {
        const [workers, workSchedules] = await Promise.all([
          db.entities.employees.list('-created_date', 5000).catch(() => []),
          loadScheduleContext(),
        ]);
        // The tablet's typed ID is the employee number (sometimes "EMP-n").
        const byNumber = new Map();
        workers.forEach((e) => {
          const n = String(e.employee_number || '').trim();
          if (n) { byNumber.set(n, e); byNumber.set(`EMP-${n}`, e); }
        });
        const endTimes = new Map(failSafeLogs.map((log) => {
          const worker = byNumber.get(String(log.employee_id || '').trim()) || null;
          return [log.id, shiftEndAt({ employee: worker, ...workSchedules }, log.start_time).toISOString()];
        }));
        const fixed = await closeStationLogs(failSafeLogs, { status: 'Paused', endTimes, autoPaused: true, elapsedFloor: 0, knownLogs: logsData });
        const fixedIds = new Set(fixed.map((f) => f.id));
        finalLogs = logsData.map((log) => (fixedIds.has(log.id) ? fixed.find((f) => f.id === log.id) : log));
        toast({ title: 'Shift-end fail-safe applied', description: `${fixed.length} log(s) left running past shift end were auto-paused.` });
      }

      setPieces(pieceData);
      setStationLogs(finalLogs);
      setQaInspections(qaData);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const selectedPiece = useMemo(() => pieces.find((p) => p.id === selectedPieceId) || null, [pieces, selectedPieceId]);
  const drawingPiece = useMemo(() => pieces.find((p) => p.id === drawingPieceId) || null, [pieces, drawingPieceId]);
  const pieceLogs = useMemo(() => stationLogs.filter((entry) => entry.piece_id === selectedPieceId), [stationLogs, selectedPieceId]);
  const employeeKey = String(employeeId || '').trim();
  // The selected piece's open log — this worker's own first (several workers
  // can have the same piece open), else anyone's.
  const activeLog = useMemo(() => pieceLogs.find((entry) => entry.status === 'In_Progress' && String(entry.employee_id || '').trim() === employeeKey)
    || pieceLogs.find((entry) => entry.status === 'In_Progress'), [pieceLogs, employeeKey]);
  // ---- The worker's open-pieces list ----
  // Built from this worker's open station_logs (the source of truth — a
  // tablet refresh rebuilds it exactly), one row per piece. Pieces stopped by
  // the shift-end fail-safe come back as Paused rows to resume.
  const openRows = useMemo(() => {
    const byPiece = new Map();
    stationLogs
      .filter((l) => l.status === 'In_Progress' && String(l.employee_id || '').trim() === employeeKey)
      .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
      .forEach((log) => { if (!byPiece.has(log.piece_id)) byPiece.set(log.piece_id, log); });
    const rows = [...byPiece.values()].map((log) => ({ log, piece: pieces.find((p) => p.id === log.piece_id), paused: false })).filter((r) => r.piece);
    const openPieceIds = new Set(stationLogs.filter((l) => l.status === 'In_Progress').map((l) => l.piece_id));
    const latestByPiece = new Map();
    stationLogs.forEach((l) => { const prev = latestByPiece.get(l.piece_id); if (!prev || new Date(l.start_time) > new Date(prev.start_time)) latestByPiece.set(l.piece_id, l); });
    stationLogs
      .filter((l) => l.status === 'Paused' && l.auto_paused && String(l.employee_id || '').trim() === employeeKey && !openPieceIds.has(l.piece_id) && latestByPiece.get(l.piece_id)?.id === l.id)
      .forEach((log) => {
        const piece = pieces.find((p) => p.id === log.piece_id);
        if (piece && !['Paint_Unlocked', 'Received', 'Paused'].includes(piece.workflow_status)) rows.push({ log, piece, paused: true });
      });
    return rows;
  }, [stationLogs, pieces, employeeKey]);
  const autoPausedLogs = useMemo(() => pieceLogs.filter((entry) => entry.status === 'Paused' && entry.auto_paused), [pieceLogs]);
  const isFrozen = selectedPiece?.workflow_status === 'Inspector_Queue';
  // Received pieces are done with active floor work — confirmed complete and
  // staged for a QR tag by office/receiving staff (PieceReceivingQueue.jsx) —
  // so Start Work/Advance shouldn't reopen them. Kept separate from isFrozen
  // (which also drives the QA inspection gateway panel below; a Received
  // piece is not queued for inspection).
  const isReceived = selectedPiece?.workflow_status === 'Received';
  // Paused pieces have no active worker/log by definition — must be resumed
  // (Start Work) before they can advance stations or re-enter the QA gateway.
  const isPaused = selectedPiece?.workflow_status === 'Paused';
  // Voided pieces (removed from the detailer file) drop out of every queue.
  const livePieces = useMemo(() => (voidedPieceIds.size ? pieces.filter((p) => !voidedPieceIds.has(p.id)) : pieces), [pieces, voidedPieceIds]);
  const pausedPieces = useMemo(() => livePieces.filter((p) => p.workflow_status === 'Paused'), [livePieces]);
  // Labor minutes banked on a piece (allocated share, else raw elapsed).
  const pieceElapsedMinutes = (pieceId) => Math.round(stationLogs
    .filter((entry) => entry.piece_id === pieceId)
    .reduce((sum, entry) => sum + laborMinutes(entry), 0));
  // Module 10b real-time priority sync: Expedite_Part overrides always sort
  // first, then each piece's project priority_weight from the Scheduler
  // Matrix — a single shared function (shopOpsMetrics.js) keeps this in sync
  // with the Scheduler Matrix UI rather than reimplementing the sort here.
  const sortedPieces = useMemo(() => sortPiecesByPriority(livePieces, schedules, overrides), [livePieces, schedules, overrides]);
  const pieceMarkDetailRows = useMemo(() => {
    if (!selectedPieceMark) return [];
    return [
      ['Material Profile', selectedPieceMark.material_profile],
      ['Material Grade', selectedPieceMark.material_grade],
      ['Heat Number', selectedPieceMark.heat_number],
    ].filter(([, v]) => v);
  }, [selectedPieceMark]);

  // Stage 8: bridge the shop-floor `pieces` record over to its office-side
  // PieceMark (piece_mark_id first, falling back to a project_id+piece_mark
  // match — same fallback PieceDetailModal.jsx uses) so the Active Piece
  // panel can additionally show material profile/grade, heat number, and the
  // stock unit/CNC file it's linked to. Additive only — none of the existing
  // scan/station/QA logic above reads selectedPieceMark.
  useEffect(() => {
    if (!selectedPiece) { setSelectedPieceMark(null); setStockUnitId(null); return; }
    let cancelled = false;
    (async () => {
      let pieceMarkRecord = selectedPiece.piece_mark_id
        ? await db.entities.PieceMark.get(selectedPiece.piece_mark_id).catch(() => null)
        : null;
      if (!pieceMarkRecord && selectedPiece.project_id && selectedPiece.piece_mark) {
        const matches = await db.entities.PieceMark.filter({ project_id: selectedPiece.project_id, piece_mark: selectedPiece.piece_mark }, '-created_date', 1).catch(() => []);
        pieceMarkRecord = matches[0] || null;
      }
      if (cancelled) return;
      setSelectedPieceMark(pieceMarkRecord);
      const unitId = pieceMarkRecord ? await findStockUnitIdForPieceMark(pieceMarkRecord.project_id, pieceMarkRecord.id) : null;
      if (!cancelled) setStockUnitId(unitId);
    })();
    return () => { cancelled = true; };
  }, [selectedPiece?.id, selectedPiece?.piece_mark_id, selectedPiece?.project_id, selectedPiece?.piece_mark]);

  const handleOpenCncFile = async () => {
    if (!selectedPieceMark?.cnc_file_url) return;
    try {
      const url = await getCncFileUrl(selectedPieceMark.id);
      if (!url) {
        toast({ title: 'CNC file not found in local storage', variant: 'destructive' });
        return;
      }
      downloadFile(url, selectedPieceMark.cnc_file_url);
    } catch (e) {
      toast({ title: 'Unable to open CNC file', variant: 'destructive' });
    }
  };

  // Which QA stage is next for a piece: 1_Layout until it's Approved, then 2_Weld.
  const pendingStage = (piece) => {
    const layoutApproved = qaInspections.some((q) => q.piece_id === piece.id && q.stage === '1_Layout' && q.status === 'Approved');
    return layoutApproved ? '2_Weld' : '1_Layout';
  };

  // The station's "must pass before starting here" rule (Admin → Shop
  // Stations). Shows why and returns true when the piece is blocked.
  const blockedAtStation = async (piece, stationId) => {
    const qa = await db.entities.qa_inspections.filter({ piece_id: piece.id }, '-created_date', 200).catch(() => qaInspections);
    const block = inspectionGateBlock({ stationId, pieceId: piece.id, pieceLabel: piece.piece_mark, qaInspections: qa, overrides });
    if (block) toast({ title: block.title, description: block.message, variant: 'destructive' });
    return !!block;
  };

  const startWork = async (pieceOverride, options = {}) => {
    const target = pieceOverride || selectedPiece;
    if (!target || target.workflow_status === 'Inspector_Queue' || target.workflow_status === 'Received') return { ok: false };
    if (await blockedAtStation(target, target.current_station_id)) return { ok: false };
    const expedited = hasActiveOverride(overrides, target.id, 'Expedite_Part');
    if (!expedited) {
      const clearance = await assertStationCertClearance(employeeId, target.current_station_id);
      if (!clearance.ok) {
        toast({ title: 'Certification block', description: clearance.message, variant: 'destructive' });
        return { ok: false, message: clearance.message };
      }
    }
    const resumingFromPause = target.workflow_status === 'Paused';
    const nowIso = new Date().toISOString();
    let log;
    try {
      log = await db.entities.station_logs.create({
        piece_id: target.id,
        employee_id: employeeId,
        station_id: target.current_station_id,
        status: 'In_Progress',
        start_time: nowIso,
        elapsed_minutes: 0,
        auto_paused: false,
      });
    } catch (e) {
      // Any rule the database enforces — say why instead of failing silently.
      toast({ title: `${target.piece_mark} can't start at ${stationName(target.current_station_id)}`, description: e?.message || 'The scan was stopped.', variant: 'destructive' });
      return { ok: false, message: e?.message };
    }
    setStationLogs((prev) => [log, ...prev]);

    // Any authorized worker can pick up a Paused piece — current_worker_id
    // always reflects who has the open station_logs session right now, and
    // a Paused piece re-enters In_Fabrication without touching the elapsed
    // time already banked on its prior (now-closed) station_logs rows.
    const worker = await findEmployeeByNumber(employeeId);
    const pieceUpdates = { current_worker_id: worker?.id || null };
    if (resumingFromPause) pieceUpdates.workflow_status = 'In_Fabrication';
    const updatedPiece = await db.entities.pieces.update(target.id, pieceUpdates);
    setPieces((prev) => prev.map((p) => (p.id === updatedPiece.id ? updatedPiece : p)));

    if (resumingFromPause) {
      await logStatusChange({
        entityType: 'pieces',
        entityId: target.id,
        fieldName: 'workflow_status',
        fromValue: 'Paused',
        toValue: 'In_Fabrication',
        changedBy: employeeId,
      });
    }
    await db.entities.piece_timing_events.create({
      company_id: target.company_id,
      piece_id: target.id,
      station_id: target.current_station_id,
      event_type: resumingFromPause ? 'work_resumed' : 'start_work',
      scanned_by: employeeId,
      scanned_at: nowIso,
    });
    if (!options.silent) toast({ title: resumingFromPause ? 'Work resumed' : 'Work started' });
    return { ok: true, log };
  };

  // Stops one open log (the row's Complete / Pause, or the selected piece's
  // buttons). Only that log closes — the worker's other open pieces keep
  // running. The log is charged its share of the worker's time
  // (allocated_minutes via closeStationLogs); elapsed_minutes stays the raw
  // wall-clock length.
  const finishWork = async (nextStatus, logOverride, options = {}) => {
    const log = logOverride || activeLog;
    if (!log) return null;
    const target = pieces.find((p) => p.id === log.piece_id) || selectedPiece;
    const [updated] = await closeStationLogs([log], { status: nextStatus, knownLogs: stationLogs });
    setStationLogs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    const endTime = updated.end_time;
    const elapsed_minutes = updated.elapsed_minutes;

    // Someone else may still have this piece open (two people on one piece)
    // — then the piece itself stays theirs: no whole-piece pause, and
    // current_worker_id keeps pointing at whoever is still on it.
    const othersOpen = stationLogs.filter((l) => l.piece_id === log.piece_id && l.status === 'In_Progress' && l.id !== log.id);

    // A genuine (whole-piece) pause only applies to the In_Fabrication scan
    // flow this feature targets — Weld_Unlocked/Paint_Unlocked pieces keep
    // the pre-existing per-log-only pause (no workflow_status change), since
    // resuming always lands back on In_Fabrication and those two statuses
    // represent QA progress that a pause must never roll back.
    const isGenuinePause = nextStatus === 'Paused' && target?.workflow_status === 'In_Fabrication' && othersOpen.length === 0;
    if (target) {
      const pieceUpdates = {};
      if (othersOpen.length === 0) pieceUpdates.current_worker_id = null;
      if (isGenuinePause) pieceUpdates.workflow_status = 'Paused';
      if (Object.keys(pieceUpdates).length) {
        const updatedPiece = await db.entities.pieces.update(target.id, pieceUpdates);
        setPieces((prev) => prev.map((p) => (p.id === updatedPiece.id ? updatedPiece : p)));
      }
      if (isGenuinePause) {
        await logStatusChange({
          entityType: 'pieces',
          entityId: target.id,
          fieldName: 'workflow_status',
          fromValue: 'In_Fabrication',
          toValue: 'Paused',
          changedBy: employeeId,
        });
        await db.entities.piece_timing_events.create({
          company_id: target.company_id,
          piece_id: target.id,
          station_id: target.current_station_id,
          event_type: 'work_paused',
          scanned_by: employeeId,
          scanned_at: endTime,
          elapsed_minutes,
        });
      }
    }
    if (!options.silent) {
      toast({
        title: isGenuinePause ? `${target?.piece_mark || 'Piece'} paused` : nextStatus === 'Paused' ? 'Timer paused' : `${target?.piece_mark || 'Work'} completed`,
        description: isGenuinePause ? 'Available for anyone to resume — prior time preserved.' : undefined,
      });
    }
    return updated;
  };

  // The QA call a row offers (the station 5 conditions): Layout while it's
  // In_Fabrication there, Weld once Layout is approved. null = no call.
  const callableStage = (piece) => {
    if (!piece || Number(piece.current_station_id) !== 5) return null;
    if (piece.workflow_status === 'In_Fabrication') return '1_Layout';
    if (piece.workflow_status === 'Weld_Unlocked') return '2_Weld';
    return null;
  };

  // One notification per inspector (notifyUsersByRole fills user_id per
  // recipient); a "call all" sends one notice listing every piece.
  const notifyInspectors = (calledPieces) => {
    if (!calledPieces.length) return;
    const lines = calledPieces.map((p) => `${p.piece_mark} — ${STAGE_LABEL[p.inspection_stage] || p.inspection_stage} at ${stationName(p.current_station_id)}`);
    notifyUsersByRole(INSPECTOR_NOTIFY_ROLES, {
      title: calledPieces.length === 1 ? `Inspection called: ${lines[0]}` : `${calledPieces.length} pieces called for inspection`,
      message: `${calledPieces.length === 1 ? '' : `${lines.join('; ')}. `}Called by ${employeeId}.`,
      type: 'info',
      link: '/shop-fabrication?tab=inspection',
      entityType: 'pieces',
      entityId: calledPieces.length === 1 ? calledPieces[0].id : undefined,
    }).catch((e) => console.error('Inspector notification failed', e));
  };

  // Calls the inspector for a piece. The stage asked for is stored on the
  // piece (inspection_stage) right now — the inspector's approve/reject uses
  // it, it's never worked out later. The piece's open log stays open: while
  // it waits it is PARKED (no labor time; see laborAllocation.js) and the
  // worker's other pieces share the time.
  const requestInspection = async (pieceOverride, options = {}) => {
    const target = pieceOverride || selectedPiece;
    if (!target || target.workflow_status === 'Inspector_Queue') return null;
    const stage = options.stage || callableStage(target) || (target.workflow_status === 'Weld_Unlocked' ? '2_Weld' : '1_Layout');
    const nowIso = new Date().toISOString();
    const fromStatus = target.workflow_status;
    const updated = await db.entities.pieces.update(target.id, { workflow_status: 'Inspector_Queue', inspection_stage: stage, inspection_requested_at: nowIso });
    setPieces((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    await logStatusChange({
      entityType: 'pieces',
      entityId: target.id,
      fieldName: 'workflow_status',
      fromValue: fromStatus,
      toValue: 'Inspector_Queue',
      changedBy: employeeId,
      note: `${STAGE_LABEL[stage]} inspection requested`,
    });
    await db.entities.piece_timing_events.create({
      company_id: target.company_id,
      piece_id: target.id,
      station_id: target.current_station_id,
      event_type: 'ready_for_inspection',
      scanned_by: employeeId,
      scanned_at: nowIso,
      notes: `${STAGE_LABEL[stage]} inspection requested`,
    });
    if (!options.skipNotify) notifyInspectors([updated]);
    if (!options.silent) toast({ title: `Inspector called — ${STAGE_LABEL[stage]}`, description: `${target.piece_mark} is waiting for the inspector. Its time is parked until then.` });
    return updated;
  };

  const callInspectorForAllReady = async () => {
    const ready = openRows.filter((r) => !r.paused && callableStage(r.piece));
    if (!ready.length) return;
    const called = [];
    for (const r of ready) {
      const updated = await requestInspection(r.piece, { silent: true, skipNotify: true });
      if (updated) called.push(updated);
    }
    notifyInspectors(called);
    toast({ title: `Inspector called for ${called.length} piece${called.length === 1 ? '' : 's'}`, description: called.map((p) => `${p.piece_mark} (${STAGE_LABEL[p.inspection_stage]})`).join(', ') });
  };

  const openDrawing = (piece) => {
    if (!piece) return;
    setSelectedPieceId(piece.id);
    setDrawingPieceId(piece.id);
  };

  const handleScan = async (valueOverride) => {
    const value = String(valueOverride ?? scanValue).trim();
    if (!value) return;
    if (continuousScan) setScanValue('');
    const refocus = () => { if (continuousScan) setTimeout(() => scanInputRef.current?.focus(), 0); };

    // A Kit List tag's QR (KIT-…) marks that assembly's kit pulled — ready
    // for fabrication — instead of opening a piece.
    if (isKitPayload(value)) {
      const result = await findKitByScan(value).catch(() => null);
      if (!result?.kit) {
        toast({ title: 'Kit not found', description: 'That kit list tag does not match any assembly. Reprint it from Project → Pieces.', variant: 'destructive' });
      } else if (result.alreadyKitted) {
        const p = result.kit.first;
        toast({ title: `Kit ${result.kit.mark} is already kitted`, description: p.kitted_at ? `Pulled ${new Date(p.kitted_at).toLocaleString()}${p.kitted_by ? ` by ${p.kitted_by}` : ''}.` : undefined });
      } else {
        const worker = employeeKey ? await findEmployeeByNumber(employeeKey).catch(() => null) : null;
        const by = worker?.full_name || employeeKey || '';
        await markKitsKitted([result.kit], { by });
        toast({ title: `Kit ${result.kit.mark} kitted`, description: `${result.kit.copies} assembl${result.kit.copies === 1 ? 'y' : 'ies'} ready for fabrication${by ? ` — pulled by ${by}` : ''}.` });
      }
      refocus();
      return;
    }

    const { piece: found, ambiguous } = matchPieceByScan(pieces, value);
    if (ambiguous) {
      toast({ title: 'Multiple pieces match that piece mark', description: 'This piece mark exists on more than one project — scan the QR code instead of typing the piece mark.', variant: 'destructive' });
      refocus();
      return;
    }
    if (!found) {
      toast({ title: 'Piece not found', variant: 'destructive' });
      refocus();
      return;
    }
    if (voidedPieceIds.has(found.id)) {
      toast({ title: `${found.piece_mark} was voided`, description: 'It was removed from the detailer file and voided. Do not work it — check with the office.', variant: 'destructive' });
      refocus();
      return;
    }

    // Waiting for QA: select it (the inspector's scan-to-approve gateway).
    if (found.workflow_status === 'Inspector_Queue') {
      setSelectedPieceId(found.id);
      toast({ title: `${found.piece_mark} is waiting for inspection`, description: `${STAGE_LABEL[found.inspection_stage] || 'QA'} at ${stationName(found.current_station_id)} — it can't be worked until QA signs it off.` });
      refocus();
      return;
    }

    // Already in this worker's list: nothing about it (or any other open
    // piece) changes. Outside continuous scan, offer that row's actions.
    const mineOpen = stationLogs.find((entry) => entry.piece_id === found.id && entry.status === 'In_Progress' && String(entry.employee_id || '').trim() === employeeKey);
    if (mineOpen) {
      setSelectedPieceId(found.id);
      if (continuousScan) {
        toast({ title: `${found.piece_mark} is already in your list` });
        refocus();
        return;
      }
      setPendingSecondScan({ piece: found, log: mineOpen });
      return;
    }

    // New for this worker — add it to the list and start its time. Pieces
    // already open stay open and keep running.
    const wasPaused = found.workflow_status === 'Paused';
    const targetStationId = tabletStationId || Number(found.current_station_id);
    const moving = targetStationId !== Number(found.current_station_id);
    const warnings = await startWarningsFor(found, targetStationId);
    // A station rule the piece doesn't meet stops the scan here, with the
    // reason, before anything moves (Admin → Shop Stations).
    if (await blockedAtStation(found, targetStationId)) { refocus(); return; }
    const othersOnIt = [...new Set(stationLogs.filter((l) => l.piece_id === found.id && l.status === 'In_Progress').map((l) => l.employee_id).filter(Boolean))];
    if (othersOnIt.length) warnings.push(`${found.piece_mark} is also open for ${othersOnIt.join(', ')}.`);
    if (!(await askToStart({ title: `Before you start ${found.piece_mark} at ${stationName(targetStationId)}`, warnings }))) { refocus(); return; } // one confirm, never a block
    let working = found;
    if (moving) {
      const expedited = hasActiveOverride(overrides, found.id, 'Expedite_Part');
      if (!expedited) {
        const clearance = await assertStationCertClearance(employeeId, targetStationId);
        if (!clearance.ok) {
          toast({ title: 'Certification block', description: clearance.message, variant: 'destructive' });
          refocus();
          return;
        }
      }
      const fromStationId = found.current_station_id;
      working = await db.entities.pieces.update(found.id, { current_station_id: targetStationId });
      setPieces((prev) => prev.map((p) => (p.id === working.id ? working : p)));
      await db.entities.piece_timing_events.create({
        company_id: found.company_id,
        piece_id: found.id,
        station_id: targetStationId,
        event_type: 'arrived',
        scanned_by: employeeId,
        scanned_at: new Date().toISOString(),
        notes: `Moved from ${stationName(fromStationId)} to ${stationName(targetStationId)} by scan`,
      }).catch(() => {});
    }
    const result = await startWork(working, { silent: true });
    if (!result.ok) { refocus(); return; }
    if (!continuousScan) setSelectedPieceId(found.id);
    toast({
      title: wasPaused ? `Resumed ${found.piece_mark}` : `Added ${found.piece_mark} to your list`,
      description: wasPaused ? `Picked up by ${employeeId}. Prior time preserved.` : 'Its time is running. Tap its row to open the drawing.',
    });
    refocus();
  };

  // Rescan of a piece already in the worker's list (outside continuous scan):
  // the same choices its row offers. Only that piece is affected.
  const resolvePendingSecondScan = async (choice) => {
    if (!pendingSecondScan) return;
    const { piece, log } = pendingSecondScan;
    setPendingSecondScan(null);
    if (choice === 'drawing') { openDrawing(piece); return; }
    if (choice === 'call') { await requestInspection(piece); return; }
    if (choice === 'pause') { await finishWork('Paused', log); return; }
    await finishWork('Complete', log);
  };

  const handleCameraScan = (decodedText) => {
    if (continuousScan) {
      // Camera stays open; the same tag seen again within a few seconds is
      // the same scan, not a rescan.
      const last = lastCameraScanRef.current;
      if (last.value === decodedText && Date.now() - last.at < 4000) return;
      lastCameraScanRef.current = { value: decodedText, at: Date.now() };
      handleScan(decodedText);
      return;
    }
    setShowCameraScanner(false);
    setScanValue(decodedText);
    handleScan(decodedText);
  };

  // Recovery path for the shift-end fail-safe (auto_paused logs) — distinct
  // from the genuine workflow_status='Paused' pause/resume above; this never
  // touched workflow_status and still doesn't.
  const resumeWork = async (pausedLog) => {
    const target = (pausedLog && pieces.find((p) => p.id === pausedLog.piece_id)) || selectedPiece;
    if (!target) return;
    const resumeStation = pausedLog?.station_id ?? target.current_station_id;
    let log;
    try {
      log = await db.entities.station_logs.create({
        piece_id: target.id,
        employee_id: employeeId,
        station_id: resumeStation,
        status: 'In_Progress',
        start_time: new Date().toISOString(),
        elapsed_minutes: 0,
        auto_paused: false,
      });
    } catch (e) {
      toast({ title: `${target.piece_mark} can't resume at ${stationName(resumeStation)}`, description: e?.message || 'Stopped.', variant: 'destructive' });
      return;
    }
    setStationLogs((prev) => [log, ...prev]);
    const worker = await findEmployeeByNumber(employeeId);
    const updatedPiece = await db.entities.pieces.update(target.id, { current_worker_id: worker?.id || null });
    setPieces((prev) => prev.map((p) => (p.id === updatedPiece.id ? updatedPiece : p)));
    toast({ title: `Resumed ${target.piece_mark}`, description: 'A fresh ledger block was started.' });
  };

  // Records one inspection on one piece, at the stage the worker called for
  // (pieces.inspection_stage; pieces queued before that field existed fall
  // back to the old qa_inspections lookup). Used by the scan gateway and by
  // the Inspection Queue (single and batch) — every piece gets its own
  // qa_inspections row, status history and timeline event.
  //   Layout approved → Weld_Unlocked; its log keeps running (rejoins the split).
  //   Rejected        → back to where it was (In_Fabrication / Weld_Unlocked); rejoins.
  //   Weld approved   → Paint_Unlocked; every open log on the piece closes
  //                     Complete right now and current_worker_id clears.
  const applyInspection = async (piece, status, { stamp, notes = '', batchId, at } = {}) => {
    const stage = piece.inspection_stage || pendingStage(piece);
    const nowIso = at || new Date().toISOString();
    const waitMinutes = piece.inspection_requested_at
      ? Math.max(0, Math.round((new Date(nowIso).getTime() - new Date(piece.inspection_requested_at).getTime()) / 600) / 100)
      : undefined;
    const created = await db.entities.qa_inspections.create({
      piece_id: piece.id,
      stage,
      inspector_id: employeeId,
      digital_stamp_credentials: stamp,
      status,
      notes,
      inspected_at: nowIso,
      ...(waitMinutes != null ? { wait_minutes: waitMinutes } : {}),
      ...(batchId ? { batch_id: batchId } : {}),
    });
    setQaInspections((prev) => [created, ...prev]);
    await logStatusChange({
      entityType: 'qa_inspections',
      entityId: created.id,
      fieldName: 'status',
      fromValue: null,
      toValue: status,
      changedBy: employeeId,
      note: notes,
    });
    // Before any log closes, so the wait (parked time) ends exactly here.
    await db.entities.piece_timing_events.create({
      company_id: piece.company_id,
      piece_id: piece.id,
      station_id: piece.current_station_id,
      event_type: status === 'Approved' ? 'inspection_pass' : 'inspection_fail',
      scanned_by: employeeId,
      scanned_at: nowIso,
      notes: [`${STAGE_LABEL[stage] || stage} ${status}`, notes].filter(Boolean).join(' — '),
    });

    let nextWorkflowStatus;
    if (stage === '1_Layout') {
      nextWorkflowStatus = status === 'Approved' ? 'Weld_Unlocked' : 'In_Fabrication';
    } else {
      nextWorkflowStatus = status === 'Approved' ? 'Paint_Unlocked' : 'Weld_Unlocked';
    }
    const pieceUpdates = { workflow_status: nextWorkflowStatus, inspection_stage: null, inspection_requested_at: null };
    if (stage === '2_Weld' && status === 'Approved') {
      // Final approval: time stops on this piece for everyone who had it open.
      const fresh = await db.entities.station_logs.filter({ piece_id: piece.id, status: 'In_Progress' }, '-created_date', 100).catch(() => []);
      const open = fresh.length ? fresh : stationLogs.filter((l) => l.piece_id === piece.id && l.status === 'In_Progress');
      if (open.length) {
        const closed = await closeStationLogs(open, { status: 'Complete', endIso: nowIso, knownLogs: stationLogs });
        const byId = new Map(closed.map((c) => [c.id, c]));
        setStationLogs((prev) => prev.map((l) => byId.get(l.id) || l));
      }
      pieceUpdates.current_worker_id = null;
    }
    const fromWorkflowStatus = piece.workflow_status;
    const updatedPiece = await db.entities.pieces.update(piece.id, pieceUpdates);
    setPieces((prev) => prev.map((p) => (p.id === updatedPiece.id ? updatedPiece : p)));
    await logStatusChange({
      entityType: 'pieces',
      entityId: piece.id,
      fieldName: 'workflow_status',
      fromValue: fromWorkflowStatus,
      toValue: nextWorkflowStatus,
      changedBy: employeeId,
      note: `${stage.replace('_', ' ')} ${status}${batchId ? ' (batch)' : ''}`,
    });
    return { stage, piece: updatedPiece };
  };

  // Scan gateway: one piece at a time, as before.
  const submitInspection = async (status) => {
    if (!selectedPiece) return;
    if (!stampCredentials.trim()) {
      toast({ title: 'Digital stamp required', variant: 'destructive' });
      return;
    }
    const { stage } = await applyInspection(selectedPiece, status, { stamp: stampCredentials.trim(), notes: qaNotes });
    setStampCredentials('');
    setQaNotes('');
    toast({ title: `${stage.replace('_', ' ')} ${status}` });
  };

  // ---- Inspection Queue (batch) ----
  const userRoles = useMemo(() => [...(currentUser?.roles || []), currentUser?.role].filter(Boolean).map((r) => String(r).toLowerCase()), [currentUser]);
  const canInspect = userRoles.some((r) => INSPECTOR_ROLES.includes(r));
  const queuePieces = useMemo(() => livePieces.filter((p) => p.workflow_status === 'Inspector_Queue'), [livePieces]);
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const queueWorkerById = useMemo(() => {
    const map = new Map();
    queuePieces.forEach((p) => {
      const logs = stationLogs.filter((l) => l.piece_id === p.id);
      const open = [...new Set(logs.filter((l) => l.status === 'In_Progress').map((l) => l.employee_id).filter(Boolean))];
      const latest = [...logs].sort((a, b) => new Date(b.start_time) - new Date(a.start_time))[0];
      map.set(p.id, open.length ? open.join(', ') : latest?.employee_id || '');
    });
    return map;
  }, [queuePieces, stationLogs]);
  const queueWorkerFor = (p) => queueWorkerById.get(p.id) || '';
  const queueStageFor = (p) => p.inspection_stage || pendingStage(p);

  const approveFromQueue = async (list, { stamp, notes }) => {
    if (!canInspect) { toast({ title: 'Only an inspector can approve', variant: 'destructive' }); return; }
    if (!stamp) { toast({ title: 'Digital stamp required', variant: 'destructive' }); return; }
    const batchId = list.length > 1 ? `batch-${Date.now().toString(36)}` : undefined;
    const at = new Date().toISOString(); // one moment for the whole batch
    let weld = 0; let paint = 0; let skipped = 0;
    for (const listed of list) {
      // Re-read: someone else may have just inspected it.
      const current = await db.entities.pieces.get(listed.id).catch(() => null);
      if (!current || current.workflow_status !== 'Inspector_Queue') { skipped += 1; continue; }
      const { stage } = await applyInspection(current, 'Approved', { stamp, notes, batchId, at });
      if (stage === '2_Weld') paint += 1; else weld += 1;
    }
    toast({
      title: `Approved ${weld + paint} piece${weld + paint === 1 ? '' : 's'}`,
      description: [weld && `${weld} layout → weld unlocked`, paint && `${paint} weld → ready for paint, time stopped`, skipped && `${skipped} skipped (already inspected)`].filter(Boolean).join(' • '),
    });
  };

  const rejectFromQueue = async (piece, { stamp, notes }) => {
    if (!canInspect) { toast({ title: 'Only an inspector can reject', variant: 'destructive' }); return; }
    if (!stamp || !notes) { toast({ title: 'Stamp and notes are required to reject', variant: 'destructive' }); return; }
    const current = await db.entities.pieces.get(piece.id).catch(() => null);
    if (!current || current.workflow_status !== 'Inspector_Queue') { toast({ title: `${piece.piece_mark} was already inspected` }); return; }
    const { stage } = await applyInspection(current, 'Failed', { stamp, notes });
    toast({ title: `${piece.piece_mark} rejected — ${STAGE_LABEL[stage]}`, description: 'Back to the worker; its time runs again.' });
  };

  // ---- Labor tie-out (report only) ----
  useEffect(() => {
    if (activeTab !== 'tieout' || tieOutData) return;
    Promise.all([
      db.entities.attendance_punches.list('-punch_time', 20000).catch(() => []),
      db.entities.employees.list('-created_date', 5000).catch(() => []),
    ]).then(([punches, employees]) => setTieOutData({ punches, employees }));
  }, [activeTab, tieOutData]);
  const tieOutRows = useMemo(() => {
    if (!tieOutData) return [];
    // The tablet's typed ID → the HR record attendance is punched against.
    const byNumber = new Map();
    tieOutData.employees.forEach((e) => {
      const n = String(e.employee_number || '').trim();
      if (n) { byNumber.set(n, e); byNumber.set(`EMP-${n}`, e); }
    });
    const nameFor = new Map(tieOutData.employees.map((e) => [e.id, e.full_name]));
    return workerDayTieOut({
      stationLogs: [...completedLogs, ...stationLogs].filter((l, i, all) => all.findIndex((x) => x.id === l.id) === i),
      punches: tieOutData.punches,
      employeeKeyFor: (log) => byNumber.get(String(log.employee_id || '').trim())?.id || log.employee_id,
    }).map((r) => ({ ...r, name: nameFor.get(r.employeeKey) || '' }));
  }, [tieOutData, stationLogs, completedLogs]);
  const flaggedTieOut = tieOutRows.filter((r) => r.flagged);

  const isPlatformOperatorView = isSuperAdmin(currentUser) && !isImpersonating();
  const showModule = moduleAllowed || isPlatformOperatorView;

  if (loading || checkingModuleAccess) return <div className="p-6"><div className="h-96 bg-muted rounded-xl animate-pulse" /></div>;

  // Route guard — a direct URL to /shop-fabrication can't bypass the nav's
  // module-pack filtering. Shop-floor station scanning is Fabricator +
  // Enterprise Connect only (see modulePacks.js); an Erector-pack company
  // has no shop stations to work, so none of this applies to them.
  if (!showModule) {
    return <ModuleLocked modulePath="/shop-fabrication" title="Shop & Fabrication Not Included" />;
  }

  return (
    <div className="p-4 md:p-6 space-y-4 animate-fade-in">
      <PageHeader title="Shop & Fabrication" subtitle="Tablet-friendly station scanning, time tracking, and two-stage QA locks" />

      {autoPausedLogs.length > 0 && (
        <div className="steel-card p-3 border-yellow-500/30 bg-yellow-500/5 flex items-center justify-between flex-wrap gap-2">
          <button
            type="button"
            onClick={() => { setActiveTab('logs'); setLogsAutoPausedOnly(true); }}
            className="flex items-center gap-2 text-sm text-left hover:underline underline-offset-2"
            title="View these auto-paused work log entries"
          >
            <AlertTriangle className="w-4 h-4 text-yellow-600" />
            <span>{autoPausedLogs.length} punch{autoPausedLogs.length > 1 ? 'es' : ''} auto-paused at shift end for this piece.</span>
          </button>
          <Button size="sm" variant="outline" className="gap-2" onClick={() => resumeWork(autoPausedLogs[0])}>
            <PlayCircle className="w-4 h-4" />Resume Work
          </Button>
        </div>
      )}

      {pausedPieces.length > 0 && (
        <div className="steel-card p-3 border-blue-500/30 bg-blue-500/5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-blue-700">
            <PauseCircle className="w-4 h-4" />
            {pausedPieces.length} piece{pausedPieces.length > 1 ? 's' : ''} paused — available for anyone to scan and resume
          </div>
          <div className="flex flex-wrap gap-2">
            {pausedPieces.map((piece) => (
              <button
                key={piece.id}
                type="button"
                onClick={() => setSelectedPieceId(piece.id)}
                className="rounded-full border border-blue-500/30 bg-background px-3 py-1 text-xs hover:bg-blue-500/10 transition-colors"
                title={`${pieceElapsedMinutes(piece.id)} min already logged`}
              >
                {piece.piece_mark} • {stationName(piece.current_station_id)} • {pieceElapsedMinutes(piece.id)}m logged
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="steel-card p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <QrCode className="w-5 h-5 text-primary" />
            <span className="text-sm font-medium">QR / Piece Scan</span>
            <label className="ml-auto flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">This tablet's station</span>
              <select
                aria-label="This tablet's station"
                value={tabletStationId || ''}
                onChange={(e) => chooseTabletStation(e.target.value)}
                className={`h-9 rounded-md border px-2 text-sm bg-background ${tabletStationId ? 'border-primary font-medium' : 'border-amber-500'}`}
              >
                <option value="">Not set — work pieces where they are</option>
                {getActiveStations(stationConfig).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm w-fit cursor-pointer -mt-1">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={continuousScan} onChange={(e) => { setContinuousScan(e.target.checked); if (e.target.checked) setTimeout(() => scanInputRef.current?.focus(), 0); }} aria-label="Continuous scan" />
            <Repeat className="w-4 h-4 text-muted-foreground" />
            <span>Continuous scan</span>
            <span className="text-xs text-muted-foreground">— scan pieces back to back; each is added to your list and its time starts</span>
          </label>
          {tabletStationId && (
            <p className="text-xs text-muted-foreground -mt-2">
              Signed in at <span className="font-medium text-foreground">{stationName(tabletStationId)}</span> — scanning a piece moves it here and starts its time.
            </p>
          )}
          <div className={`flex flex-col gap-2 md:flex-row ${touchPrimary ? 'md:flex-col' : ''}`}>
            {touchPrimary && (
              <Button size="lg" className="gap-2 steel-gradient text-white border-0" onClick={() => setShowCameraScanner(true)}>
                <Camera className="w-5 h-5" />Scan with Camera
              </Button>
            )}
            <div className="flex flex-col gap-2 md:flex-row flex-1">
              <Input ref={scanInputRef} value={scanValue} onChange={(e) => setScanValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleScan()} placeholder={continuousScan ? 'Continuous scan — scan the next piece' : 'Scan QR payload or enter piece mark'} aria-label="Scan piece" />
              <Button onClick={() => handleScan()} className="steel-gradient text-white border-0">Scan</Button>
              {!touchPrimary && (
                <Button variant="outline" className="gap-2" onClick={() => setShowCameraScanner(true)}>
                  <Camera className="w-4 h-4" />Scan with Camera
                </Button>
              )}
            </div>
          </div>

          {/* The worker's open pieces — one row per piece from their open
              station_logs. Tap a row for its drawing; the buttons on the
              right act on that piece only. */}
          <div className="rounded-xl border border-border" data-open-pieces>
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border">
              <span className="text-sm font-medium">My open pieces</span>
              <span className="text-xs text-muted-foreground">{employeeKey || 'No employee ID'} • {openRows.filter((r) => !r.paused).length} open</span>
              {openRows.some((r) => !r.paused && callableStage(r.piece)) && (
                <Button size="sm" variant="outline" className="ml-auto gap-1.5" onClick={callInspectorForAllReady}>
                  <Bell className="w-4 h-4" />Call Inspector for all ready
                </Button>
              )}
            </div>
            {openRows.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted-foreground">Nothing open. Scan a piece to add it here — you can have several going at once.</p>
            ) : (
              <div className="divide-y divide-border">
                {openRows.map(({ log, piece, paused }) => {
                  const waiting = piece.workflow_status === 'Inspector_Queue';
                  const stage = callableStage(piece);
                  const status = paused ? 'Paused' : waiting ? 'Waiting for inspector' : 'Running';
                  const tone = paused ? 'bg-blue-500/10 text-blue-700' : waiting ? 'bg-amber-500/10 text-amber-700' : 'bg-green-500/10 text-green-700';
                  return (
                    <div key={log.id} data-open-piece={piece.piece_mark} className={`flex flex-wrap items-center gap-2 px-3 py-2 ${piece.id === selectedPieceId ? 'bg-primary/5' : ''}`}>
                      <button type="button" className="flex-1 min-w-[10rem] text-left flex items-center gap-2" onClick={() => openDrawing(piece)} title="Open drawing">
                        <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                        <span>
                          <span className="font-semibold">{piece.piece_mark}</span>
                          <span className="block text-xs text-muted-foreground">
                            {stationName(piece.current_station_id)} • {paused ? `stopped ${formatDuration(log.end_time)}` : `since ${new Date(log.start_time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
                            {waiting && piece.inspection_stage ? ` • ${STAGE_LABEL[piece.inspection_stage]} inspection` : ''}
                          </span>
                        </span>
                      </button>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium flex items-center gap-1 ${tone}`}>
                        {waiting ? <Hourglass className="w-3 h-3" /> : paused ? <PauseCircle className="w-3 h-3" /> : <PlayCircle className="w-3 h-3" />}{status}
                      </span>
                      <div className="flex gap-1.5 justify-end">
                        {paused ? (
                          <Button size="sm" variant="outline" className="gap-1" onClick={() => resumeWork(log)}><PlayCircle className="w-4 h-4" />Resume</Button>
                        ) : waiting ? null : stage ? (
                          <>
                            <Button size="sm" className="gap-1 bg-amber-600 hover:bg-amber-700 text-white border-0" onClick={() => requestInspection(piece, { stage })}>
                              <ClipboardCheck className="w-4 h-4" />Call Inspector - {STAGE_LABEL[stage]}
                            </Button>
                            <Button size="sm" variant="outline" title="Pause this piece" aria-label={`Pause ${piece.piece_mark}`} onClick={() => finishWork('Paused', log)}><PauseCircle className="w-4 h-4" /></Button>
                          </>
                        ) : (
                          <>
                            <Button size="sm" variant="outline" className="gap-1" onClick={() => finishWork('Paused', log)}><PauseCircle className="w-4 h-4" />Pause</Button>
                            <Button size="sm" variant="outline" className="gap-1 text-green-700 border-green-500/30" onClick={() => finishWork('Complete', log)}><CheckCircle2 className="w-4 h-4" />Complete</Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {selectedPiece ? (
            <div className="rounded-xl border border-border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Selected Piece</p>
                  <p className="text-lg font-semibold">{selectedPiece.piece_mark}</p>
                </div>
                <div className="flex items-center gap-2">
                  {renderDrawingGateBadge(selectedPiece)}
                  {renderHoldBadge(selectedPiece)}
                  {isFrozen && <span className="flex items-center gap-1 rounded-full bg-red-500/10 px-3 py-1 text-xs font-medium text-red-600"><Lock className="w-3 h-3" />Frozen</span>}
                  {isReceived && <span className="flex items-center gap-1 rounded-full bg-green-500/10 px-3 py-1 text-xs font-medium text-green-700"><Lock className="w-3 h-3" />Received — Awaiting Tag</span>}
                  {isPaused && <span className="flex items-center gap-1 rounded-full bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-700"><PauseCircle className="w-3 h-3" />Paused — Anyone Can Resume</span>}
                  <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">{stationName(selectedPiece.current_station_id)}</span>
                </div>
              </div>
              <div className="grid gap-2 text-sm md:grid-cols-2">
                <div><span className="text-muted-foreground">Material Shape</span><p className="font-medium">{selectedPiece.material_shape}</p></div>
                <div><span className="text-muted-foreground">Dimensions</span><p className="font-medium">{selectedPiece.dimensions}</p></div>
                <div><span className="text-muted-foreground">Weight</span><p className="font-medium">{selectedPiece.weight} lb</p></div>
                <div><span className="text-muted-foreground">Workflow Status</span><p className="font-medium">{workflowStatusLabel(selectedPiece.workflow_status)}</p></div>
                {isPaused && <div><span className="text-muted-foreground">Time Logged So Far</span><p className="font-medium">{pieceElapsedMinutes(selectedPiece.id)} min</p></div>}
              </div>
              {pieceMarkDetailRows.length > 0 && (
                <div className="grid gap-2 text-sm md:grid-cols-2 border-t border-border pt-3">
                  {pieceMarkDetailRows.map(([label, value]) => (
                    <div key={label}><span className="text-muted-foreground">{label}</span><p className="font-medium">{value}</p></div>
                  ))}
                </div>
              )}
              {/* Detailer assembly: what this piece is made of (parts, sizes,
                  grades, weights) — AssemblyPartsTable.jsx. */}
              {selectedPieceMark && (selectedPieceMark.main_member || selectedPieceMark.parts?.length > 0) && (
                <div className="border-t border-border pt-3"><AssemblyPartsTable piece={selectedPieceMark} compact /></div>
              )}
              {(stockUnitId || selectedPieceMark?.cnc_file_url) && (
                <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                  {stockUnitId && (
                    <Button variant="outline" className="gap-2" onClick={() => setViewingStockUnitId(stockUnitId)}>
                      <Layers className="w-4 h-4" />Cut From Stock Unit
                    </Button>
                  )}
                  {selectedPieceMark?.cnc_file_url && (
                    <Button variant="outline" className="gap-2" onClick={handleOpenCncFile}>
                      <Cpu className="w-4 h-4" />Open CNC File
                    </Button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="gap-2" onClick={() => openDrawing(selectedPiece)}><ScanLine className="w-4 h-4" />View Blueprint</Button>
                <Button variant="outline" className="gap-2" disabled={isFrozen || isReceived || !!activeLog} onClick={async () => { if (await confirmStart(selectedPiece, selectedPiece.current_station_id)) startWork(); }}><PlayCircle className="w-4 h-4" />Start Work</Button>
                <Button variant="outline" className="gap-2" disabled={!activeLog} onClick={() => finishWork('Complete')}><CheckCircle2 className="w-4 h-4" />Complete</Button>
                <Button variant="outline" className="gap-2" disabled={!activeLog} onClick={() => finishWork('Paused')}><PauseCircle className="w-4 h-4" />Pause / End Shift</Button>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                {/* No "Advance to …" here on purpose: a piece moves to the next
                    station when a worker signed in there scans it (see "This
                    tablet's station" and handleScan). Until then it sits here
                    as done — no timer starts on its own. */}
                {!activeLog && pieceLocation(selectedPiece, stationLogs).state === 'done' && (
                  <span className="text-xs text-muted-foreground self-center">Done here — the next station scans it to pick it up.</span>
                )}
                {selectedPiece.current_station_id === 5 && selectedPiece.workflow_status === 'In_Fabrication' && (
                  <Button variant="outline" className="gap-2" onClick={() => requestInspection(selectedPiece, { stage: '1_Layout' })}><ClipboardCheck className="w-4 h-4" />Call Inspector - Layout</Button>
                )}
                {selectedPiece.current_station_id === 5 && selectedPiece.workflow_status === 'Weld_Unlocked' && (
                  <Button variant="outline" className="gap-2" onClick={() => requestInspection(selectedPiece, { stage: '2_Weld' })}><ClipboardCheck className="w-4 h-4" />Call Inspector - Weld</Button>
                )}
                {selectedPiece.workflow_status === 'Paint_Unlocked' && selectedPiece.current_station_id !== 6 && (
                  <span className="text-xs text-green-700 self-center">Weld QA passed — ready for {stationName(6)} (scan it there).</span>
                )}
                {selectedPiece.workflow_status === 'Rejected' && (
                  <span className="flex items-center gap-1 text-xs text-red-600"><Ban className="w-3.5 h-3.5" />{workflowStatusLabel('Rejected')}</span>
                )}
              </div>
              {/* Paint: galvanized pieces get their kettle tag (Galvanized QR Label) here. */}
              {(Number(selectedPiece.current_station_id) === 6 || Number(tabletStationId) === 6) && (
                <GalvanizePrompt shopPiece={selectedPiece} project={projects.find((p) => p.id === selectedPiece.project_id) || null} />
              )}
              <div className="border-t border-border pt-3">{renderRouteProgress(selectedPiece, false)}</div>
              <PieceTimeline pieceId={selectedPiece.id} className="border-t border-border pt-3" />
            </div>
          ) : null}
        </div>

        <div className="steel-card p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <HardHat className="w-5 h-5 text-primary" />
            <span className="text-sm font-medium">Two-Stage QA Inspection Gateway</span>
          </div>
          {selectedPiece && isFrozen ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{selectedPiece.piece_mark}</span> is queued for <span className="font-medium text-foreground">{STAGE_LABEL[selectedPiece.inspection_stage || pendingStage(selectedPiece)]}</span> inspection.
              </p>
              <div>
                <Label className="text-xs">Digital Stamp Credentials</Label>
                <div className="relative mt-1">
                  <Stamp className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input value={stampCredentials} onChange={(e) => setStampCredentials(e.target.value)} className="pl-9" placeholder="INSP-JD-4471" />
                </div>
              </div>
              <div>
                <Label className="text-xs">Notes</Label>
                <Textarea value={qaNotes} onChange={(e) => setQaNotes(e.target.value)} rows={2} placeholder="Inspection notes…" />
              </div>
              <div className="flex gap-2">
                <Button className="flex-1 gap-2 bg-green-600 hover:bg-green-700 text-white border-0" onClick={() => submitInspection('Approved')}><CheckCircle2 className="w-4 h-4" />Approve</Button>
                <Button variant="outline" className="flex-1 gap-2 text-red-600 border-red-500/30 hover:bg-red-500/10" onClick={() => submitInspection('Failed')}><Ban className="w-4 h-4" />Fail</Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Select a piece queued for inspection to review it here. The worker's "Call Inspector" button sends it here; the Inspection Queue tab below lists every piece waiting.</p>
          )}
          <div className="pt-2 border-t border-border">
            <Label>Employee ID</Label>
            <Input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="mt-1" />
            <p className="text-xs text-muted-foreground mt-1">Used as both the fabricator/employee ID and the inspector ID when acting on this tablet.</p>
          </div>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-3">
          <TabsTrigger value="logs">Work Logs</TabsTrigger>
          <TabsTrigger value="inspection">Inspection Queue{queuePieces.length ? ` (${queuePieces.length})` : ''}</TabsTrigger>
          <TabsTrigger value="qa">QA History</TabsTrigger>
          <TabsTrigger value="pieces">Pieces</TabsTrigger>
          <TabsTrigger value="tieout">Labor Tie-out{flaggedTieOut.length ? ` (${flaggedTieOut.length})` : ''}</TabsTrigger>
        </TabsList>
        <TabsContent value="logs" className="space-y-3">
          {logsAutoPausedOnly && (
            <div className="flex items-center justify-between rounded-lg border border-yellow-500/30 bg-yellow-500/5 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 text-yellow-700"><AlertTriangle className="w-3.5 h-3.5" />Showing only shift-end auto-paused entries</span>
              <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setLogsAutoPausedOnly(false)}>Clear filter</Button>
            </div>
          )}
          {(logsAutoPausedOnly ? pieceLogs.filter((entry) => entry.auto_paused) : pieceLogs).length === 0 ? (
            <p className="text-sm text-muted-foreground p-4">{logsAutoPausedOnly ? 'No auto-paused entries for this piece.' : 'No work logs for this piece yet.'}</p>
          ) : (logsAutoPausedOnly ? pieceLogs.filter((entry) => entry.auto_paused) : pieceLogs).map((entry) => (
            <div key={entry.id} className={`steel-card p-3 text-sm ${entry.auto_paused ? 'border-yellow-500/40 bg-yellow-500/5' : ''}`}>
              <div className="flex items-center justify-between">
                <span className="font-medium">{stationName(entry.station_id)}</span>
                <span className="text-muted-foreground">{entry.status}{entry.auto_paused ? ' (shift-end fail-safe)' : ''}</span>
              </div>
              <p className="mt-1 text-muted-foreground">Employee {entry.employee_id} • {Math.round(laborMinutes(entry))} min{entry.allocated_minutes != null && Math.round(laborMinutes(entry)) !== (entry.elapsed_minutes || 0) ? ` labor (${entry.elapsed_minutes || 0} min on the clock)` : ''}</p>
            </div>
          ))}
        </TabsContent>
        <TabsContent value="inspection">
          <InspectionQueuePanel
            pieces={queuePieces}
            workerFor={queueWorkerFor}
            projectsById={projectsById}
            stageFor={queueStageFor}
            canInspect={canInspect}
            onApprove={approveFromQueue}
            onReject={rejectFromQueue}
            onSelect={(p) => setSelectedPieceId(p.id)}
          />
        </TabsContent>
        <TabsContent value="tieout" className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Report only — per worker per day, the labor minutes on their station logs (each piece's share of their time) against their attendance punches. A flagged row means more labor was logged than they were clocked in for.
          </p>
          {!tieOutData ? (
            <p className="text-sm text-muted-foreground p-4">Loading…</p>
          ) : tieOutRows.length === 0 ? (
            <p className="text-sm text-muted-foreground p-4">No closed station logs to tie out yet.</p>
          ) : (
            <div className="rounded-lg border border-border divide-y divide-border text-sm" data-tieout>
              <div className="grid grid-cols-[1fr_6rem_6rem_6rem_6rem] gap-2 px-3 py-2 text-xs text-muted-foreground">
                <span>Worker</span><span>Day</span><span className="text-right">Labor</span><span className="text-right">Attendance</span><span className="text-right">Over</span>
              </div>
              {tieOutRows.slice(0, 200).map((r) => (
                <div key={`${r.employeeKey}|${r.day}`} className={`grid grid-cols-[1fr_6rem_6rem_6rem_6rem] gap-2 px-3 py-2 ${r.flagged ? 'bg-red-500/5' : ''}`}>
                  <span className="truncate">{r.name ? `${r.name} (${r.employeeId})` : r.employeeId}{r.flagged && <AlertTriangle className="inline w-3.5 h-3.5 ml-1.5 text-red-600" />}</span>
                  <span className="tabular-nums">{r.day}</span>
                  <span className="text-right tabular-nums">{(r.laborMinutes / 60).toFixed(2)} h</span>
                  <span className="text-right tabular-nums">{r.attendanceMinutes == null ? 'no punches' : `${(r.attendanceMinutes / 60).toFixed(2)} h`}</span>
                  <span className={`text-right tabular-nums ${r.flagged ? 'text-red-600 font-medium' : 'text-muted-foreground'}`}>{r.flagged ? `${(r.overMinutes / 60).toFixed(2)} h` : '—'}</span>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
        <TabsContent value="qa" className="space-y-3">
          {qaInspections.length === 0 ? (
            <p className="text-sm text-muted-foreground p-4">No QA inspections logged yet.</p>
          ) : qaInspections.map((inspection) => (
            <div key={inspection.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex items-center justify-between">
                <p className="font-medium">{inspection.stage.replace('_', ' ')} • {inspection.status}{inspection.wait_minutes != null ? ` • waited ${Math.round(inspection.wait_minutes)} min` : ''}{inspection.batch_id ? ' • batch' : ''}</p>
                <span className="text-xs text-muted-foreground font-mono">{inspection.digital_stamp_credentials}</span>
              </div>
              <p className="text-muted-foreground">{inspection.notes}</p>
            </div>
          ))}
        </TabsContent>
        <TabsContent value="pieces" className="space-y-3">
          {sortedPieces.map((piece) => (
            <div key={piece.id} className={`steel-card p-3 text-sm flex items-center justify-between w-full text-left transition-colors ${piece.id === selectedPieceId ? 'ring-1 ring-primary' : ''}`}>
              <div>
                <p className="font-medium flex items-center gap-1.5">
                  {piece.piece_mark}
                  {hasActiveOverride(overrides, piece.id, 'Expedite_Part') && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-500/10 text-yellow-700 font-semibold">EXPEDITED</span>
                  )}
                  {renderDrawingGateBadge(piece)}
                  {renderHoldBadge(piece)}
                </p>
                {(() => {
                  // Where it is now — the last station it was scanned at —
                  // and what's happening there (pieceLocation.js).
                  const loc = pieceLocation(piece, stationLogs);
                  const tone = { working: 'text-green-700', paused: 'text-blue-700', done: 'text-primary', inspection: 'text-amber-700', rejected: 'text-red-600' }[loc.state] || 'text-muted-foreground';
                  return (
                    <p className={`font-medium ${tone}`}>
                      {loc.label}
                      {loc.state === 'paused' ? ` • ${pieceElapsedMinutes(piece.id)}m logged` : ''}
                      <span className="text-muted-foreground font-normal"> • {formatDuration(loc.since)}</span>
                    </p>
                  );
                })()}
                <p className="text-muted-foreground text-xs">{[piece.material_shape, piece.dimensions].filter(Boolean).join(' • ')}</p>
                <div className="mt-1">{renderRouteProgress(piece, true)}</div>
              </div>
              <div className="flex items-center gap-2">
                <p className="text-muted-foreground font-mono text-xs text-right">{piece.serial_number || piece.qr_payload_string}</p>
                <button
                  type="button"
                  title="Print Tracking Tag"
                  onClick={(e) => { e.stopPropagation(); openPrintSheet(piece); }}
                  className="p-1.5 rounded-md hover:bg-muted flex-shrink-0"
                >
                  <Printer className="w-4 h-4 text-muted-foreground" />
                </button>
              </div>
            </div>
          ))}
        </TabsContent>
      </Tabs>

      {drawingPiece && (
        <div className="fixed inset-0 z-[100] bg-background flex flex-col" data-drawing-overlay>
          <div className="flex items-center justify-between p-4 border-b border-border flex-shrink-0">
            <div>
              <h3 className="font-semibold">{drawingPiece.piece_mark} — Drawing</h3>
              <p className="text-xs text-muted-foreground">{[pieceMarkFor(drawingPiece)?.serial_number, pieceMarkFor(drawingPiece)?.drawing_number].filter(Boolean).join(' • ') || 'Drawing attached to this piece'} • closing this doesn't touch the timer</p>
            </div>
            {/* Display only: closing never finishes, pauses or changes a timer. */}
            <Button size="lg" onClick={() => setDrawingPieceId(null)} className="bg-red-600 hover:bg-red-700 text-white border-0 font-bold shadow-lg">
              <X className="w-5 h-5 mr-2" />Close Drawing
            </Button>
          </div>
          <div className="flex-1 min-h-0 bg-muted/30">
            {/* The PDF dropped on the piece in Project → Pieces; it reopens at
                the zoom/pan it was left at (ShopPieceBlueprint). */}
            <ShopPieceBlueprint key={drawingPiece.id} pieceMark={pieceMarkFor(drawingPiece)} fallbackUri={drawingPiece.blueprint_file_uri} />
          </div>
        </div>
      )}

      <PrintableLabelSheet
        open={!!printSheet}
        onClose={() => setPrintSheet(null)}
        onPrinted={handleTagPrinted}
        size={printSheet?.size || LABEL_STOCK_SIZES.Piece_Mark}
        title={printSheet?.title}
        subtitle={printSheet?.subtitle}
        qrPayload={printSheet?.qrPayload}
      />

      {showCameraScanner && (
        <CameraQrScanner onScan={handleCameraScan} onCancel={() => setShowCameraScanner(false)} />
      )}

      <Dialog open={!!pendingSecondScan} onOpenChange={(open) => !open && setPendingSecondScan(null)}>
        <DialogContent>
          {pendingSecondScan && (() => {
            const { piece } = pendingSecondScan;
            const stage = callableStage(piece);
            return (
              <>
                <DialogHeader><DialogTitle>{piece.piece_mark} is already in your list</DialogTitle></DialogHeader>
                <p className="text-sm text-muted-foreground">
                  Nothing else changes — your other open pieces keep running. Pick what to do with this one, or just close this.
                </p>
                <DialogFooter className="flex-col sm:flex-row gap-2">
                  <Button variant="outline" className="gap-2 flex-1" onClick={() => resolvePendingSecondScan('drawing')}><FileText className="w-4 h-4" />Drawing</Button>
                  {stage ? (
                    <Button className="gap-2 flex-1 bg-amber-600 hover:bg-amber-700 text-white border-0" onClick={() => resolvePendingSecondScan('call')}>
                      <ClipboardCheck className="w-4 h-4" />Call Inspector - {STAGE_LABEL[stage]}
                    </Button>
                  ) : (
                    <Button className="gap-2 flex-1 bg-green-600 hover:bg-green-700 text-white border-0" onClick={() => resolvePendingSecondScan('finish')}>
                      <CheckCircle2 className="w-4 h-4" />Complete
                    </Button>
                  )}
                  <Button variant="outline" className="gap-2 flex-1 text-blue-700 border-blue-500/30 hover:bg-blue-500/10" onClick={() => resolvePendingSecondScan('pause')}>
                    <PauseCircle className="w-4 h-4" />Pause
                  </Button>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {startWarningsDialog}
      <StationHistoryDialog piece={historyPiece} route={historyPiece ? routeFor(historyPiece) : null} config={stationConfig} onClose={() => setHistoryPiece(null)} />

      <StockMaterialUnitDetailModal
        open={!!viewingStockUnitId}
        onOpenChange={(o) => !o && setViewingStockUnitId(null)}
        unitId={viewingStockUnitId}
      />
    </div>
  );
}
