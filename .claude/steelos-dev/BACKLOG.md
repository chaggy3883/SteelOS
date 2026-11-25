# SteelOS Backlog

Snapshot as of Sep 2 2026. This file is meant to be kept current —
update it the same way you'd tell Claude "add to the list": move items
between sections as they're started/finished, and add new ones under the
right heading. Ask which section if it's ambiguous.

## Also Closed (2026-11-25) — Multi-piece shop workflow, inspector batch approval, no double-counted time
- Shop Fabrication: "My open pieces" list built from the worker's open station_logs (survives refresh); scanning
  adds a row and starts its time, never closes/pauses/switches the others; Continuous scan mode (camera stays
  open). Row tap = drawing (display only; zoom/pan remembered per drawing). Station 5 rows: Call Inspector -
  Layout / - Weld (+ pause); other stations: Pause / Complete; Inspector_Queue rows: "Waiting for inspector".
  "Call Inspector for all ready". pieces.inspection_stage + inspection_requested_at set at request time;
  inspectors notified via notifyUsersByRole. Shift-end fail-safe closes all of a worker's open logs.
- Time: station_logs.allocated_minutes (src/lib/laborAllocation.js, closeStationLogs in shopLaborClose.js):
  1/k split across a worker's open, non-parked pieces; Inspector_Queue = parked (no labor). elapsed_minutes stays
  raw. Weld approval closes every open log on the piece. Consumers read laborMinutes() (allocated else elapsed):
  shopOpsMetrics dwell variance + scorecards, kpiMetrics avg/utilization, Command Center, RouteProgress,
  ShopOperations, PieceTimeline. Labor Tie-out tab flags worker-days where labor > attendance punches.
  `node scripts/verify-labor-allocation.mjs` checks the A–E scenarios.
- Inspection Queue tab: per-row Approve/Reject (reject needs notes), checkboxes, Approve Selected / Approve All
  (scoped to the worker/project filter, confirm lists marks), stamp typed once; each piece its own qa record
  (wait_minutes, batch_id), history and timeline event at its own stage. Roles: inspector, quality_manager,
  admin, super_admin.
- Built-in "inspector" role now includes /shop-fabrication (rbacConfig.jsx) so inspectors reach the queue.
  Open: no seeded inspector user, so notifications have no demo recipients.

## Also Closed (2026-11-11) — Project Files: standard job folders + add folders
- Project "Documents" tab → "Files", a dropdown of the project's folders (+ All files, Add folder…). 18 standard
  job folders (BASE_PROJECT_FOLDERS in src/lib/projectFolders.js — Billings … Submittals, the user's H: drive
  set) are made for every project the first time it opens (ensureBaseFolders, missing ones only); anyone can add
  folders anywhere (ProjectFolder entity, parent_id), rename/delete added empty ones; standard ones are locked.
- ProjectFilesPanel: folder tree + contents; drop/browse ANY file type; photos get thumbnails; open (viewer via
  durable doc:<id> link), download, rename, move to another folder, remove (archive). Same name+size in a folder
  is skipped; same name, new size = v2. Stored once (documentBlobStore only — no second Core.UploadFile copy).
- Estimate tab on the project opens the won bid (its files = the "E24-236" estimate folder). Won bids no longer
  copy their Documents onto the new project (one copy); older copies (project_id + bid_id) are hidden in Files.
- Global search: "Project Files" (each file → its project/folder, highlighted) and "Project Folders".
- Not done: no "smart folders" tying RFI/Submittal/PO folders to those modules' records (user chose plain
  folders, one copy); old DocumentsPanel features on the project (linked-record categories) dropped from the
  project page (still on bids); importing an existing H: job folder not built.

## Also Closed (2026-11-09) — Every page of a document; IRONSIGHT lengths, library, save/reopen
- Document viewer showed only page 1 (BlueprintCanvas without IRONSIGHT's page controls). New PagedPdfViewer
  (page bar, PageUp/PageDown/Home/End, type a page, zoom/fit, stacked pages) in DocumentViewer and the shop
  drawing viewer; Print prints the whole PDF; pictures/text open in the viewer, Word/Excel/DWG offer Download.
  Document lists (estimate DocumentsPanel, FileExplorer) open PDFs, pictures and text in the viewer.
- IRONSIGHT takeoff grid: length typed ft-in-fraction (20'-6 1/2", 20-6 1/2, 246.5", 20.5) via
  LengthFtInInput / ironsightCatalogRow.parseLengthFeet; Material/Size/Grade pickers on the whole master catalog
  (95 shapes, all sizes) with the Full Takeoff weight math (plate = lb per ft of a strip width_in wide; bolts
  etc. weight_basis 'each'); −/+ qty; "Add Material Line" (top + bottom) adds a W row like Full Takeoff and saves
  at once. Measurement popup lists every master-catalog shape + size (FB, PL, WT, MC …) and weighs them.
  Count inches / measure feet accept decimals; Estimate & tonnage "Typical length" is ft-in.
- Save / reopen: Save button + "Saved 4:42 PM" in the title bar (also Ctrl+S, saves tool chest); every save
  stamps last_opened_at; start screen = "Recent takeoffs — last 10 worked on" + search + Show all;
  ?takeoff=<id> opens one, ?project=<id> pre-links a new one; Project → Takeoffs tab (project's own + its
  won bid's takeoffs, Open / New takeoff for this project). Fixed: persist() sent the route's bid id, wiping a
  reopened session's link on its first save. steel_catalog no longer capped at 1,000 in IRONSIGHT.
- Not done: sheet_count stays 1 for multi-page sets (pre-existing); the drawing PDF is still per-browser.

## Also Closed (2026-11-06) — Drawings before or after pieces, from any upload spot
- One path for every drawing upload (Detailer Imports, Pieces, Parts & Hardware): src/lib/drawingIntake.js +
  drawingMatch.js. Names matched loosely (case, "Rev 1"/"_R1"/"REV.A", job-number prefixes, "(1)", hyphen
  prefixes), also by KSS drawing # and by part mark (p185 → stored once per project, shown on every assembly using
  it), several marks per sheet ("2B9 & 2B10"). No match → HELD on the project (ProjectDrawing register,
  status 'waiting') with its area/sequence; attached automatically on detailer commit / Pieces submit / opening
  the Pieces tab. Pieces tab "Drawings waiting for a piece" panel: assign mark(s), new piece, keep as project
  document, delete. Detailer Imports files drawings at upload (drawings-only batches work; "Match drawings" for
  older batches; per-file status). Revisions: newer becomes current, old kept "replaced"; late older revision
  never replaces; exact re-upload skipped; pieces already in the shop called out. Pieces tab: unmatched default
  = wait (detailer job) or new piece (drawings-only job). Commit adopts a drawing-made "2B9" as 2B9-1 (keeps
  serial/QR/shop row; drawings merged). Remove-a-drawing button. Tested in the app with the Muskingum KSS (5
  scenarios). Also: ProjectDetail loaded only 500 pieces (now all); check-tenant-scoping had matched nothing
  since lazyEntity (fixed + fails if it ever sees zero).
- Not done: a combined multi-sheet PDF isn't split per piece (held → keep as project document); Production.jsx
  still loads 1,000 pieces; all drawings are still per-browser storage (server move later).

## Also Closed (2026-11-06) — Detailer assembly BOM import (PDF + KSS); database moved to IndexedDB
- Storage: the whole DB moved from the 5 MB localStorage slot to IndexedDB (src/api/dbPersistence.js — in-memory copy,
  background saves, one-time migration of the old localStorage DB, BroadcastChannel so other tabs reload). main.jsx
  awaits it before render; apiClient builds entity APIs lazily (first use) so nothing reads the DB before it's loaded.
  Dev db.json mirror unchanged. Still per-browser — the server move replaces this layer. Save failures alert once.
- Import: Tekla "ASSEMBLY LIST WITH PARTS (BOM)" PDF (text read with pdf.js, pdfTextLines.js) or .txt →
  src/lib/assemblyBom.js: one staged row per assembly (mark, copies, type, main member, finish code(s) incl.
  "SC1E BC1E"/"GALV.", detailer unit weight) with its parts (qty per assembly = report total ÷ copies). Checked on
  Muskingum 25-101: 677 assemblies / 2,150 pieces / 371,251 lb = the report's own total line. Part weights calculated
  (AISC shapes, plate/bent plate t×w×L); unrecognized sizes (shear studs) flagged.
- KSS lines group into the same assemblies (grades per part). A BOM + KSS for the same job merge at commit: BOM
  weights/type win, KSS fills grades, finish, drawing #, rev (expandAssemblyRows).
- Commit: one PieceMark per copy — 2B2 ×3 → 2B2-1/-2/-3 — each with its own serial + QR, assembly_mark,
  copy_number/count, main_member, parts, finish, detailer_batch_id; saved in batches of 500 with one audit line per
  piece (bulkCreate auditSummary); staged rows updated in one save (new bulkUpdate / deleteMany). Shop-floor rows via
  syncShopPieces. Revision + removal detection work on the expanded copies. DetailerImportedPiece no longer audited.
- Drawings: an assembly's copies share one drawing set (documentsKeyForPiece); "2B9.pdf" dropped on Pieces →
  "Add to 2B9 (all 3 copies)". Parts table (AssemblyPartsTable) on the piece dialog and the Shop Fabrication tablet.
- Real Tekla KSS tested (Muskingum KSS_list.kss, 2026-11-06): Type + Size columns joined (W + 24X68), lengths are mm
  (→ ft-in), part qty is the job total (÷ copies), "*" / H / S lines skipped, bolts (HS/MB, no part mark) and studs
  kept as hardware with Field/Shop. Against the BOM PDF: same 677 marks, copies, types, finishes, part lists and
  per-assembly qtys; 6 main members differ in length by 1/8–5/16"; KSS-only calculated total 374,747 lb (+0.9% vs
  the detailer's 371,251 — no hole/cope deductions). Merge adds KSS bolts to the BOM's parts (416 pieces).
- Not done: finish codes are text only; Detailer Imports review grid still shows one row per assembly (copies at
  commit); "S,1,1" KSS lines (after some HSS column mains) skipped — meaning unknown; KSS-through-the-app not
  browser-tested (parser + merge tested in Node against the real files).

## Also Closed (2026-11-05) — Project pieces reach the shop floor; global search covers the company by role
- Root cause: nothing created a shop-floor `pieces` row for a real PieceMark (only the demo seeder), so Shop
  Fabrication / Shop Management / Production / Shipping never saw pieces added to a project.
  src/lib/shopPieceSync.js syncShopPieces(): every Piece_Mark-type PieceMark gets its `pieces` row (piece_mark_id
  link, same QR payload + serial, shape/length/weight); idempotent; existing unlinked rows with the same mark are
  linked; a QR already exported for labels (qr_sequence_number) is never replaced. Runs after Submit / Add Pieces /
  serial assignment / detailer commit and on load of ShopFabrication, ShopOperations, ShopFloorCommandCenter,
  Production, Shipping, FieldOperations, ProjectDetail (limits raised to 5000). Deleting an office piece removes its
  shop row only if the shop never worked it (removeShopPiecesFor). pieces.serial_number added; a typed serial scans.
- Global search rewritten (src/lib/globalSearchSources.js + GlobalSearchPalette): projects, estimates/bids, pieces
  (mark, serial, QR, assembly, drawing #), purchase orders, customers, vendors, employees (masked per HR access),
  candidates, RFIs, submittals, change orders, shipping loads, documents. A type is searched only when the role can
  open its page (getUserPermissions allowed_modules + company module pack — same as the sidebar). Loads everything
  on open and filters every record (old version only looked at the newest 50 of each); multi-word match; arrow keys
  + Enter. Every result deep-links to the record: new ?piece= on ProjectDetail (opens the piece dialog) and ?load= on
  Shipping; existing ?open= / ?customer= / ?vendor= / ?employee= / ?candidate= / ?doc= links.
- Behavior change: shop_manager no longer searches employees (can't open HR). Salesman now has /projects and /crm
  (rbacConfig BUILTIN_ROLES): the Projects list shows only projects they sold (salesman_id = their employee_id), and
  search keeps projects / pieces / RFIs / change orders to their own projects; CRM customers and vendors are shared.
  Not yet: a salesman opening another salesman's project by direct URL isn't blocked on ProjectDetail.

## Also Closed (2026-11-04) — Pieces: drop → select all → Submit; delete pieces; drawings that wouldn't open
- PieceMarkPdfIntake: every dropped PDF goes into an "Uploaded drawings" list (ticked, mark from file name, editable,
  per-row or bulk area, "New piece" / "Add to <mark>"); one Submit does them all in order, failures stay listed with
  the reason. Same file dropped twice is listed once. Replaces the per-file Create/Attach clicks and the silent
  auto-attach of matching names.
- Delete: trash per piece row + "Delete (N)" for ticked pieces (confirm; louder warning if a piece is past not_started);
  also deletes its stored drawings and CNC file. ProjectDetail onPieceDeleted.
- Drawings that "showed loaded but wouldn't open": the viewer tab got a blob: URL the drawings dialog revoked on close.
  Now openDocumentViewer gets piece-doc:<pieceId>/<docId> and DocumentViewer reads the blob from IndexedDB itself
  (pieceMarkDocumentStore pieceDocumentRef / getPieceDocumentBlob).
- Storage full: localData saveStore throws "This browser's SteelOS storage is full…" (STORAGE_FULL) instead of a raw
  DOMException; create/update/delete/bulkCreate roll back the in-memory change when the save fails.
  pieceMarkDocumentStore saves reject on abort (quota) instead of hanging. createPieceFromFile removes the new piece if
  its drawing can't be stored.
- Open: the deployed (Vercel) app keeps everything in browser storage (~5 MB for data; drawings in IndexedDB) — a real
  backend/file storage is still the fix for many large drawing sets. Other openDocumentViewer callers
  (DocumentsPanel, ShopDrawingsSection, Legal, …) still pass blob: URLs with the same revoke-on-close risk.

## Also Closed (2026-11-04) — Piece QR sticker labels, configurable per company; tons to 2 decimals
- Project → Pieces: checkbox per piece + per-phase select-all, "Print labels (N)" → PieceLabelPrintDialog (PDF preview,
  Print, Download). src/lib/pieceLabelPdf.js: one label per page at the company's stock size, laid out like the shop's
  sticker template (QR + serial on the left; project name & JOB#, part #, sequence/area beside it; shape, size, weight
  along the bottom); text auto-shrinks to fit; QR compressed (~3 KB/label) and checked to decode at 203 dpi on 4x2 and
  2.25x1.25.
- Admin → Piece Labels (PieceLabelSettingsPanel, full admin): size presets 4x2/4x3/4x6/3x2/2.25x1.25 or custom 1–8 in,
  which fields print, capitals. Company.piece_label_settings; normalizePieceLabelSettings defaults to 4x2, all fields.
- Serial # shows next to the QR icon in the Pieces table; older pieces without a serial now get one automatically when
  the project opens (button kept as a retry).
- Project estimated tons: 2 decimals everywhere (src/lib/formatTons.js — ProjectDetail, Projects, job cost PDF; rounded
  when a won bid / new project writes it).
- Not done: direct ZPL/raw printing to a Zebra (prints through the OS print dialog); label print history.

## Also Closed (2026-11-04) — Pieces get a serial number + QR code automatically
- src/lib/pieceIdentity.js + localData.js stampPieceIdentity: every PieceMark create/bulkCreate (drawing drop, detailer
  import, Add Pieces form, demo seed, anything later) gets serial_number (company code's first 3 letters + 6-digit
  company-wide running number, e.g. HAN-000042; serial_seq holds the number) and a qr_payload_string if it has none.
  The Add Pieces form previously created pieces with no QR at all.
- Project → Pieces tab: Serial # column + QR button (PieceQrCode, same encoder as printed labels) in the drawing table;
  Serial # in the Phasing and Parts & Hardware tables; serial + QR in both piece detail dialogs.
- "Assign serial numbers (N)" on the Pieces tab for pieces added before this (oldest first, after the company's
  highest serial; also fills a missing QR).
- pieceScan.matchPieceByScan accepts a typed serial number.
- Checked in the browser: manual add → HAN-000001 + QR; two dropped drawings → HAN-000002/3; old PM-100 → HAN-000004.
- Not done: serial on printed labels (labelPdf / QrExportQueue still print the QR payload + piece mark).

## Also Closed (2026-11-04) — Freight Mileage Calculator fills the Jobsite Freight rate
- TakeoffEngine.jsx: the matched DeliveryPricingTier's $/trip goes straight into Jobsite Freight (Material Delivery)
  Rate/Load (MILES badge on the line); the estimator only enters the number of loads. Re-fills when the distance/tier
  changes (address edit).
- TakeoffLine.rate_source ('mileage' | 'manual', jobsite_freight only): a typed rate is 'manual' and kept; the
  calculator then says so with a "Use mileage rate" button. Older lines without it follow the mileage only when their
  rate is 0, the company $/load, or a tier rate (freightFollowsMileage) — a custom rate on an old bid is not replaced.
- Checked in the browser: Findlay → Lima 36.6 mi → 25–50 mi tier $1,200; 3 loads = $3,600 ($4,680 at 30%); typed
  $1,500 stuck; Use mileage rate restored; saved with rate_source 'mileage'.

## Also Closed (2026-11-04) — IRONSIGHT: big drawing sets (140 MB+) stuck spinning
- Drop box no longer waits on Core.UploadFile: createTakeoffRecord stored a second full copy of the PDF that nothing read
  back (reopen uses pdfBlobStore savePdf). The workspace now opens at once from the dropped File.
- pdfBlobStore.savePdf / uploadedFileStore.saveUploadedFile: transaction.onabort rejects (out-of-space aborts never fired
  onerror, so the save never settled). Failed background save → toast + "Drawing not saved" in the status bar instead of
  "Storing drawing…" forever.
- BlueprintCanvas: "Opening drawing… N% of X MB" (pdf.js onProgress), then "Drawing page N…"; onFirstPaint prop; snap
  line-work read waits until the page is painted (it's a second full parse of the sheet).
- Thumbnails wait for first paint (BlueprintTakeoff thumbsReady) and render one at a time per document (LeftSidebar
  enqueueThumb, cancelled on unmount) — before, 4+ thumbnails + snap queued ahead of page 1 on pdf.js's one worker.
- Checked with a generated 135 MB / 40-page / 110k-lines-per-sheet set: workspace <3 s, page 1 ~12 s, thumbs after.
- Still open: very dense sheets draw slower than Revu (pdf.js is single-threaded per file); no pre-rendered page cache.

## Also Closed (2026-11-03) — Build Area % of total project, automatic
- src/lib/areaBreakdown.js: each Area's share of the project by tons (its tons ÷ total takeoff tons), hours alongside,
  Unassigned bucket; one-decimal %s rounded by largest remainder so they always total 100.0.
- Full Takeoff: "Build Area breakdown — % of total project" table (lines, tons, % of project, shop hours, % of hours,
  all drill-down; click an Area to filter) + "X t · Y% of project" on each Area group header; warns on unassigned tons.
- Saving the takeoff sets each following Area's ProjectSequenceArea.contract_value_pct to its share of the tons that
  are in Areas (so Areas sum to 100 and the SOV on win follows the takeoff). New pct_source: 'takeoff' | 'manual';
  typing a % on the Areas tab sets 'manual', "Use takeoff %" switches back. Old Areas with a % already typed count as
  manual (not overwritten); 0% ones follow the takeoff. Areas tab shows tons + % of project per Area.
- Checked: Node (15.75/29 t = 54.3%, totals 100.0); browser (2.6 / 1.75 / 0.26 t -> 56.4 / 38.0 / 5.6%; saved Areas
  59.8 / 40.2% "auto").

## Also Closed (2026-11-03) — Bid save fixes: bottom Save Estimate, save everything, address/zip, primer 2 decimals
- Bottom "Save Estimate" did nothing: the toast viewport (fixed, bottom-right, even when empty) sat over it and took
  the click. ToastProvider/Viewport are pointer-events-none now (each toast stays pointer-events-auto) — fixes any
  control in that corner app-wide. This is also why the street/zip "wouldn't save".
- Save Estimate saves everything whichever tab is open: Worksheet, Full Takeoff and Scope Text are forceMount (hidden,
  not unmounted) so tab-switching keeps unsaved edits; order Scope Text -> Full Takeoff (only if edited) -> Worksheet ->
  Base Info; one summary toast names anything that didn't save. loadBid no longer swaps the page for the skeleton after
  the first load (that unmounted every tab). Inclusions/Exclusions (on both Worksheet and Scope Text) are only written
  by the screen they were edited on.
- Primer (Paint) painted sq ft kept to 2 decimals (Full Takeoff total, auto-fill, pulls, typed box).
- Browser: changed street, worksheet quote $5,000, primer 1234.5678 -> 1,234.57, scope text, then Documents tab +
  bottom Save Estimate -> all stored; total $5,544.55; address survives reload.

## Also Closed (2026-11-03) — Worksheet company rates fill the boxes, clear galvanizing unit, admin-only paint price
- Company rates (Bid Worksheet Default Rates) now go straight into any line's empty rate box on load, saved lines too
  (buildWorksheetLineMap); a rate already on a line is never replaced. The "Company $X" hint and "Reset to company
  rate" link are gone — the estimator changes a rate by typing in the box.
- Primer (Paint) Price/Gallon added to the admin rates (RATE_DEFAULT_CATEGORY_KEYS); on the worksheet it's read-only
  for everyone but admin/super_admin (ADMIN_ONLY_RATE_KEYS). The rates page is view-only for estimators (edit buttons
  and save are admin/super_admin only).
- Galvanizing: "Unit" segmented switch with a check on the active unit; the quantity and rate labels read Tons /
  Rate/Ton or Lbs / Rate/Lb next to the boxes.
- Checked: 100 hr x company $78 = $7,800 with an empty box; estimator's $700 freight kept; paint 1,500 sq ft / 300
  = 5 gal x $42.50 = $212.50; browser as estimator (no hint text, $78 filled, paint read-only, admin page no edit).

## Also Closed (2026-11-03) — Catalog for every company, Bid Worksheet line changes
- "Shapes and sizes gone": the standard catalog was only ever stored for Hancock, so every other company's takeoffs
  were empty. localData.js now serves the standard rows to every company virtually (withCatalogSeed, company-prefixed
  ids, Hancock ids unchanged) merged with what the company stored; a standard row is written for real on its first
  edit/delete (materializeCatalogRow) and a delete leaves a tombstone. No ~1 MB copy per company in localStorage.
  Checked as SteelRise admin: 95 / 3,986 / 21; edit + delete stored 2 rows (~2.7 KB); Hancock untouched.
- Bolts / Fasteners: qty x price each (was a quote); Anchor Bolts too; both "Pull from takeoff" by source and size
  (Full Takeoff each rows + pushed IRONSIGHT Bolt Counts; bolts BO HS TC MB NU WA BW LB SCR EXB, anchors AB EA HA).
  Old quotes load as 1 x $X with a "was a quote" note (TakeoffLine.legacy_quote_amount).
- Quote only: Outsourced Fabrication, Steel Rolling, Grating, Outsourced Paint/Shot Blasting, Misc. Material, Outsourced
  Misc. Material & Erection, Subcontractor Other, Allowance(s), Company Contingency (was HSS Contingency; key kept),
  Additional Cost: Insurance. Saved qty x rate lines carry into the quote on load — totals unchanged.
- Galvanizing tons/lbs switch (total fixed). Processing Steel and Primer (Paint) "Pull from takeoff"; Shop Priming hours =
  painted sq ft / admin rate (default 250 sq ft/hr). Company rate + "Reset to company rate" on rate lines; Jobsite
  Freight gets an admin $/load. Bolt size duplicate check reads ft-in as inches.
- Full Takeoff length "20'-6" (no inch mark) now reads 246" (was 240").
- Verified: build + lint; breakdown parity 0 missing; worksheet checks ALL PASS (old-format 18-line bid $71,794.31 before
  and after); browser: worksheet layout, galvanizing 12.5 t x $350 <-> 25,000 lb x $0.175 = $4,375.
- Open: IRONSIGHT bolt counts appear only after Push to Estimate; bolt weights; admin rates page still open to estimators.

## Also Closed (2026-11-02) — Add sizes from takeoffs, saved weights, admin-only catalog editing
- "+ Add size" in Full Takeoff (size picker; "Add '…'" when a search finds nothing), IRONSIGHT measurement panel,
  Count setup and Takeoff grid (AddCatalogSizeDialog): optional lb/ft | lb/sq ft | lb/ea, live preview + weight
  source, any-spelling duplicate check, parse warning. Creates MaterialSizeOption and/or steel_catalog (is_custom);
  standard AISC sizes land in both. created_by / created_from stamped.
- Saved weights: MaterialSizeOption weight_per_ft / _sq_ft / _each + weight_source / _set_by / _set_date;
  steel_catalog.weight_per_ft for the 5-class sizes. Order: saved -> steel_catalog -> AISC -> computed -> estimator.
  A typed weight on a "Weight needed" row is saved once and every takeoff uses it; otherwise it stays a row override.
- Material Catalog page is admin/super_admin only (super_admin read-only until impersonating); estimators add from
  takeoffs only. Tabs: shape types, all sizes (search/filters, inline edit, delete blocked when used -> deactivate),
  IRONSIGHT steel catalog (dims, lb/ft, stock lengths). Role check enforced in localData.js on every catalog write.
- Verified: build + lint clean; Node traces (saved beats AISC; first typed weight saved, next row "Saved weight",
  race row keeps its override; W12x26 typed not saved; L3 1/2 vs L3-1/2 duplicate; role matrix). Browser (db.json
  backed up/restored): estimator added W 12 x 27.5 from Full Takeoff (saved, selected); estimator blocked from the
  admin page; super_admin read-only until impersonating Hancock, then edited that size to 28 lb/ft (stored, "admin").
- Locked weights (2026-11-03, per the user): a size that has a weight from anywhere (saved, steel_catalog, AISC,
  computed) can't be overridden on a takeoff line, in IRONSIGHT's Markups List or its Takeoff grid. The weight box
  only shows / is editable while the size has no weight, and that first entry is saved to the size. Only an admin
  changes a stored weight (Material Catalog), and an admin weight beats AISC and computed (FB 1/2 x 6: computed
  10.208 -> admin 11 lb/ft; PL 1/2 admin 20.5 lb/sq ft; W12x26 admin 26.5 beats AISC 26). Old rows/sessions that
  carried an override on such a size now use the stored weight (the line says so). Duplicate sizes can't be re-added.
- Open: Tool Chest preset size is free text; SteelCatalogEditor (workbook) not gated; steel_catalog delete has no
  usage guard; first-save-wins is per browser tab; the All sizes tab renders all ~4,000 rows at once.

## Also Closed (2026-10-30) — Catalog material entry, Combine for ordering (Mult/Nest), Full Breakdown parity (our own code)
- Full Takeoff manual entry: searchable Material/Size/Grade from the master catalog (95 codes, ~3,986 sizes, 221 grades),
  family default grades + free entry. Linear = ft-in length x qty; plate types = thickness x W x L x qty; hardware = qty.
  Weight: steel_catalog -> AISC estimator -> computed (490/501/169 lb/cu ft) -> "Weight needed" + typed value.
  Weight lb, tons, Plate area sq in, Surface sq in per line and in totals, all drill-down. Old 5-class rows unchanged.
- Combine for ordering (Full Takeoff + IRONSIGHT Markups List): Mult (FFD, kerf/squaring/clamp, usable-drop threshold,
  best or forced stock length) and Nest (plateNester.js shelf FFD, rotation, edge trim, best or forced sheet). Order
  lines, cut lists, nest diagrams, % drop, ordered/used/scrap tons, cost; splice flags; saved runs (combining_runs),
  used-for-pricing, compare two; order list PDF/Excel. Takeoff rows never changed by a run.
- Full Breakdown PDF/Excel carry every Bid Worksheet item in worksheet order (bidInternalBreakdownData.js; worksheet
  math shared via bidWorksheetCalc.js). Export now follows the live worksheet (total, tax, bond, newest row per category).
- Verified: lib checks all pass (W12x26 10 @ 18'-6" = 4,810 lb / 2.405 t; PL1/2 24x36 x4 = 3,456 sq in / 490.0 lb;
  Mult 4 bars 8.125% drop; Nest 1 sheet 77.5%; old W10X33 row 0.66 t); breakdown parity 0 missing; build + lint clean.
  Browser (db.json backed up/restored): picked W / 12 x 26 / A992, 18'-6" x 10 -> 4,810 lb, 2.405 t; Combine -> 5 x 40'
  bars, 7.50% drop, 2.600 t ordered, cut list + diagram, Save run; breakdown PDF (4 pages) and Excel generate.
  Not checked: plate/each lines in the UI, IRONSIGHT's Combine button, run compare, order list files by eye.

- AISC accuracy (2026-11-02): src/data/aiscShapes.data.js generated from the AISC Shapes Database v16.0 (1,660 single
  shapes: W, S, M, HP, C, MC, L, WT, MT, ST, HSS, Pipe; lb/ft + perimeter PB, or pi x OD / rounded HSS / ST formula),
  read through src/lib/aiscShapes.js. Weight order is now steel_catalog -> AISC -> computed -> old estimator.
  estimateWeightPerFt and steelShapeMath read AISC first too, so IRONSIGHT and old HSS/angle rows use true weights.
  Checks: W12x26 perimeter 49.4 in (was 72); HSS6x6x3/8 27.48 lb/ft (was 30.6); L4x4x1/2 12.8; Pipe4STD 10.8.

- Mixed stock lengths + 1% grace (2026-11-02): Mult now plans each group with src/lib/mixedStockPlanner.js — every
  bar can be a different offered length; best plan = least ordered length (lowest % drop), then fewest bars, then
  fewest distinct lengths. Strategies: pattern greedy (bounded knapsack on a 1/16" grid, weights rounded up), FFD/BFD,
  every bar re-sized to the shortest length that holds it, weak-bar re-plan. Grace (default 1%, setting grace_pct):
  each bar keeps max(clamp, grace % of the bar) uncut, so a 40' bar holds at most 39'-7 1/4" of pieces + kerf.
  Order line reads "2 × W12X26 A992 @ 40'-0" + 1 × @ 30'-0""; comparison table shows the mix and each single length;
  "Force" a length still works. Checks: 3x25' + 2x14' -> 2x40' + 1x30' = 6.36% (best single 14.17%); 60 random jobs:
  mix beat best single 54, tied 6, never worse, no bar over 99%, slowest 0.5 s. Not clicked through in the browser.

## Queued — follow-ups from catalog entry / combining
- Weights for bolts/nuts/washers/anchors, grating, deck, expanded metal; pipe over 12"; rebar exact table.
- Register MillPricing for combining cost; load a run into a multi-line requisition/PO (none exists yet).
- Nest IRONSIGHT area markups (needs rectangle dims); pass live tax edits to the breakdown export.

## Also Closed (2026-10-29) — App-wide UI modernization: left sidebar shell, design tokens, restyled shared components
- Inventory first: .claude/steelos-dev/NAV_INVENTORY.md (51 NavBar items, 11 groups, routes, gating rules).
- AppLayout: compact TopBar + collapsible left sidebar (AppSidebar.jsx) built from one navConfig.js; NavBar.jsx and
  the dead Sidebar.jsx removed. Same groups/items/routes/gating (isModuleAllowed, ['*'] while impersonating,
  hasModule, super_admin-only link, kiosk hides Inventory + Quality & Safety). Approved changes: same-tab links;
  Submittals, Intelligence Signals, Material Optimization and 10 Admin Setup pages added to the nav.
- Active item = longest matching path (navMatching.js; ?tab= links match only their tab). Collapsed state remembered;
  collapsed rail has tooltips + group flyouts; below lg it's a drawer. Fake "AI Active" badge removed.
- Tokens in index.css/tailwind.config.js (surfaces, states, type, radius 6px, shadows, focus, motion, sidebar/header
  sizes, z-index scale). 17 shadcn ui components restyled with no API changes; menus portaled + collision-aware.
- Light page pass: Users create dialog (light-mode contrast bug), BidDetail save bar offset, Production bar, auth spinners.
- Verified: build + lint clean; nav-check script 64 items vs 84 routes, 51/51 inventory rows, resolver 34/34.
  Browser click-through (db.json backed up and restored): direct URL highlighting, ?tab=crm, select dropdown,
  collapse persistence, light/dark, mobile drawer open/navigate/close, IRONSIGHT workspace covers the shell,
  sidebars for admin, estimator, hr_admin, kiosk PIN, super_admin (alone, impersonating, Exit). Estimator is
  blocked from /admin/cost-codes. Not checked: print, SubscriptionGate on a Past_Due tenant, every page visually.
- modulePacks.js: /submittals added to every pack (next to /rfis), /material-optimization to shop packs (next to
  /detailer-imports), /admin/pto-policies to back-office packs (with payroll) — they were hidden for every pack.

## Queued — follow-ups from the UI modernization
- Inverse-contrast menus (white popovers in dark mode) from the earlier hardening commit clash with the new look.
- docs/entity-inventory.md still references NavBar.jsx. Customer Portal Setup and Portal Access Links share a URL.
- Visual pass of every page in both themes; print check; Past_Due SubscriptionGate check.

## Also Closed (2026-10-28) — IRONSIGHT Revu-style workspace (our own code)
- Full-window workspace: title bar (bid/project → drawing → Rev N), File/Edit/View/Document/Batch/Tools/Window
  menus wired to real actions with shortcuts, main + markup/measure toolbars, properties strip, left bar
  (thumbnails w/ scale badge, PDF bookmarks, PDF layers, text search), right bar (Properties, Tool Chest,
  Measurements, Find symbols), resizable bottom panel (Markups List w/ custom columns, Estimate & tonnage,
  Takeoff grid, Confirmed), status bar (pages, zoom presets, scale at cursor, ft-in coords, Snap/Grid/Ortho,
  Single/Continuous). Layout + prefs per user in localStorage; last page/zoom per session.
- Canvas: wheel/Ctrl+wheel zoom at cursor 5%–6400%, middle-drag/Space/Pan tool, select box + move, handles,
  double-click edit, context menus, view rotation, continuous previews. Select-mode left-drag now box-selects.
- Typing on the drawing + general markups (blueprint_takeoffs.drawing_markups — never takeoff rows): pen,
  highlight, line, arrow, polyline, polygon, rect, ellipse, cloud, text box, typewriter, callout, note, IRONSIGHT
  stamps; in-place editing; PDF export (editable annotations or flattened). Undo/redo, cut/copy/paste, lock, z-order.
- Calibrate like Revu: 2 clicks (snap, Shift = straight) → dialog (ft-in-fraction or metric; this page / all /
  1-3,5 / viewport); Scale dialog (presets + custom ratio); uncalibrated page prompts instead of failing.
- Fixed: other pages' takeoff markers were drawn on every page.
- Hand-traces: wheel zoom keeps PDF (400,300) under the cursor; 216pt = 24'-0" → 9 pts/ft, 72pt → 8'-0" at 100%
  and 250%; a text box made at 200% lands at the same PDF coords at 100%.
- Disabled as "Not available": OCR, forms, signatures, 3D, batch merge/replace/flatten/sign, tiled windows.
- npm run build + lint clean. NOT yet clicked through in the browser.

## Queued — follow-ups from the Revu-style workspace
- Browser click-through of the whole workspace (mouse, menus, shortcuts, calibration dialog, text editing, export).
- Continuous view: draw markups on neighbouring pages and allow tools there.
- Print with takeoff markers; rotate pages in the exported PDF (pdf-lib).
- Undo for typed edits in Properties / grids; arrow-key nudge for selected markups.
- Remove the empty text box left behind when the page changes mid-edit; retire MeasureToolButtons.jsx.
- Move more of BlueprintTakeoff.jsx (~3,900 lines) into ironsight-workspace components.

## Also Closed (2026-10-28) — IRONSIGHT closer to Revu: per-page scale, new measure tools, tool sets, custom columns, legends, PDF export, revision compare, visual search, carry-forward
- Excluded by request: live multi-user sessions, OCR, forms, digital signatures, batch tools, 3D/IFC.
- Measuring core: per-page scale + rectangular viewports with their own scale (page_scales); presets (arch, eng,
  1:N) on PDF points, two-click calibrate, Check Scale with % off and one-click fix. Measuring blocked on
  uncalibrated pages; old sessions fall back to px_per_ft unchanged.
- New tools: Polylength, Perimeter, Area with cutouts, Volume, Wall Area, Angle, Radius/Diameter; slope (pitch or
  degrees) on length/area. Snap to PDF line work (end/mid/on line, Alt to bypass). Counts: marker size + numbering.
- Markups List / Push to Estimate are kind-aware (measure_quantity/measure_unit on MaterialTakeoffLine); Volume and
  Angle never weighed. Totals now multiply by quantity; area groups no longer auto-fill lbs/ft as lbs/sf.
- Libs (pure, Node self-checks): takeoffFormula (no eval), takeoffColumns, takeoffToolSets (Structural Steel
  starter, JSON import/export), takeoffLegend, takeoffMarkupPdfExport (pdf-lib; flatten or editable annotations),
  pdfRevisionOverlay, symbolTemplateMatch (worker), takeoffRowHelpers, takeoffCarryForward. New entity
  takeoff_tool_sets (tenant-scoped). Added pdf-lib@^1.17.1.
- Company tool sets in the Tool Chest (frozen copy on the session: tool_set_snapshot); all 11 tool types allowed in
  presets; library writes blocked for a non-impersonating super_admin.
- Markup columns table (company + job columns, editable cells in row.column_values, formula drill-down, totals, CSV).
- Per-page legend (draggable); Export marked-up PDF (flatten/editable, page list, legend, change clouds).
- Revision compare (red/blue/gray overlay, change list, 2-point line-up, clouds saved to revision_compare);
  "Load new revision…" + "Bring markups forward" (append-only, "Check — area changed" flags).
- Find symbols (non-AI template match): box a symbol, review/threshold/accept into a count.
- Hand-traces: 72pt at 1/8"=1'-0" = 8'-0"; 20'x30' minus 5'x4' cutout = 580 sf; 10' at 6:12 = 11.18';
  [Weight]*1.05/2000 on 20' W18X35 = 0.3675 tn; +10,+5 pt line-up moves a carried row +10,+5.
- npm run build + lint clean. NOT yet clicked through in the browser.

## Queued — follow-ups from IRONSIGHT Revu batch
- Browser click-through of every new IRONSIGHT feature.
- Local-AI "Find Similar" capture methods on BlueprintCanvas (getFullPageDataUrl/getCropDataUrl) are stubs returning null.
- Ortho (shift-straighten) and intersection snap; recompute saved rows when a scale changes.
- Carry-forward page remapping when sheets are renumbered; keep search matches if Count setup is cancelled.
- Move revision-overlay math into a worker; undo for "replace Tool Chest with tool set".

## Also Closed (2026-10-27) — PowerFab gap batch 1: takeoff hours, removed pieces, stock ledger + put-away, drawing release gate, configurable stations

Gaps found by a screen-by-screen comparison of Tekla PowerFab's EST/PRJ/PDC/INV/IMP
modules against SteelOS (functional comparison only — no PowerFab code, layouts or
label text carried over). Built in plain shop language with guided steps.

- **Estimating — takeoff hours feed the price** (`TakeoffEngine.jsx`, `FullTakeoff.jsx`,
  `BidDetail.jsx`): the Structural Fabrication worksheet line now auto-fills from
  `Bid.estimated_man_hours` (rounded to 0.1) using the same `is_auto_filled`/`is_overridden`
  pattern as primer/galv; badges "From takeoff: X hrs" / "Overridden — takeoff says X hrs"
  with a one-click reset; hours drill down to Full Takeoff, whose lines now show their own
  hours math. Rate/coverage edits no longer count as an override (all categories); blank
  saved fab rows on older bids now auto-fill. Hand-trace: 3 lines → 19.2 hrs × $78 =
  $1,497.60, $1,647.36 at 10% markup.
- **Detailer Import — removed pieces flagged on re-import** (new `detailerImportRemovals.js`,
  `detailerImportCommit.js`, `RevisionCompareModal.jsx`, `BatchReviewModal.jsx`): marks in the
  job but missing from the new file (scoped to same detailer + same sequence/area coverage;
  >50% missing = treated as a partial file, all default Keep) get Keep / Put on hold / Void;
  anything past not-started defaults to Keep with an "Already being fabricated" flag; void is
  never a default. New `PieceMark.removal_status` (+ reason/who/when/batch) — `status` and
  shop progress untouched. Voided pieces excluded from Shipping, Material Optimization,
  Customer Hub % complete, Use Remnant, CNC auto-match and all shop pages/metrics.
- **Inventory — append-only stock ledger + receiving puts material away** (new
  `inventory_transactions` entity, tenant-scoped, update/delete blocked in `localData.js`;
  `src/lib/inventoryLedger.js` is the only stock write path): item detail gains Change stock
  (guided actions with before/after preview; adjust/count/scrap need a reason) and History
  (clickable rows, Undo writes an opposite row). `ReceivingKiosk.jsx` adds a "Put it away"
  step (where it went → matched or new item → save) that books only this delivery's qty,
  carries the heat number, and is skippable with a required reason
  (`receiving_logs.put_away_status`). Hand-trace: 10 → receive 5 of 8 into Bay 2 = 15 →
  −2 = 13 → undo = 15.
- **Project Management — shop drawing revisions + approval + release gate** (new
  `ShopDrawingsSection.jsx`, `drawingReleaseStatus.js`; `shopDrawingBlobStore.js` archives old
  rev PDFs): `ShopDrawing.revisions[]`, plain-language approval steps, numbered releases
  (R-001…); a new rev pulls the drawing back from the shop. Release keeps `PieceMark.revision`
  in sync (blank → released rev; old-rev pieces only when ticked). Shop Fabrication/Production
  show "Drawing not released" / "Old revision — current is X" with a confirm, not a block.
- **Production — configurable stations + per-piece routes** (new `shopStations.js`,
  `shopRoutes.js`, `shopStationsStore.js`, `ShopStationsPanel.jsx` Admin tab,
  `StartWarningsDialog.jsx`, `RouteProgress.jsx`): stations/routes/default-route-per-item-type
  live on `SystemSetting('production')`; unconfigured companies get the same six stations
  with the same ids, so existing logs/metrics are unchanged. `PieceMark.route_id` override.
  Skipped-step warning (warn only) on scan/Start/Advance; drawing, hold and skipped-step
  warnings combined into one "Before you start" prompt.
- `npm run build && npm run lint` clean after the full batch. Pure helpers hand-traced in
  node, then **verified live in the browser (approved for this task)** against a backed-up
  `db.json` (restored afterward): takeoff 13.5 t → 15.5 hrs → $1,209 line, override/reset and
  drill-down; stock count 10 → −2 → undo; receive 25 of L4x4 → put-away R3/B2 with heat, plus
  two skip-to-job lines; drawing upload → sent → approved → R-001 release (piece rev set to A) →
  rev B pulls it back; re-import flags A2 "Already being fabricated", Hold writes reason with
  status untouched; Plasma saved as station 7, Beam route saved, and scanning held A2 at Fab
  shows ONE prompt with old-rev + on-hold + skipped-step warnings; Cancel starts nothing. One
  cosmetic fix from the run: status dialog title read "Mark undefined drawings" while closing.
  Testing note: super_admin must impersonate a tenant before tenant writes (pre-existing).

## Queued — follow-ups from PowerFab gap batch 1

- `hoursPerTon` values in `src/data/steelShapeSelector.js` (0.7–1.15) look far too low for
  real shop hours (typically ~8–20/ton) — bids will price fab labor low until corrected.
- Paint/galv worksheet lines still skip blank saved rows (fab now handles this).
- Stored bid total only updates when the worksheet is re-saved.
- Undoing an inventory `receive` doesn't reopen its receiving log; `StockMaterialUnit`
  receiving isn't linked to put-away; a failed receive write after creating a new item can
  leave a zero-qty item.
- Voided/on-hold not yet surfaced in `ProjectDetail.jsx` parts list (should badge, not hide),
  `widgetContent.jsx`, `Reports.jsx`, `salesDashboardData.js`.
- Next PowerFab gaps (see gap analysis): operation-based labor hours, assemblies, bulk line
  edit; revision tolerances + XLSX/mapping profiles + NC1 cross-check; issue-to-job, per-job
  reservations, cycle counts, heat/cert packets; drawing transmittals, CO line items; work
  packages with release/hold, cut lists at the saw, assembly kitting.

## Also Closed (2026-10-09) — IRONSIGHT entered from a Bid: drop-and-go, visibly tied to the bid

- **Bid context banner** (`BlueprintTakeoff.jsx`'s sessions/landing screen) —
  when reached with a `bidId` (via a bid's "Open IRONSIGHT" button), the dark
  IRONSIGHT banner's subtitle now reads "Takeoff for Bid {bid_number}:
  {job_name}" (joining only whichever of the two fields the bid actually has,
  so a bid missing `job_name` in thin demo data doesn't print a bare trailing
  colon) instead of the generic "Structural Steel Takeoff Platform". The
  Resume list is also scoped to `bidSessions` (a `useMemo` filtering
  `sessions` by `bid_id === bidId`) instead of the whole company's sessions,
  heading relabeled "This Bid's Takeoff Sessions".
- **Drop-first panel, no name required up front** — when `bidId` is present,
  "Start a new takeoff" renders a large dropzone with no name field and no
  link dropdown (both are implied/unnecessary — linking is automatic, and the
  standalone-only `!bidId` branch keeps the original name-required +
  link-dropdown + single-file behavior completely unchanged). New
  `stripPdfExtension` defaults each created session's `takeoff_name` from its
  own filename (minus `.pdf`); **"editable later"** is a new inline-rename
  control on the workspace header's title (click to edit, Enter/blur commits
  via `db.entities.blueprint_takeoffs.update(... { takeoff_name })`) — this
  didn't exist in any form before this pass, standalone sessions can use it
  too.
- **Multiple files in one drop** — new `handleBidFilesDrop` (bid-context only)
  accepts a `FileList`/array, creates one `blueprint_takeoffs` session per
  file sequentially (`createTakeoffRecord`, factored out of the old single-file
  `handleNewTakeoffFile` so both flows share it), opens the first straight
  into the workspace (`enterNewSessionWorkspace`, also factored out) and
  persists the rest's PDFs to IndexedDB quietly in the background
  (`persistTakeoffPdfQuietly` — no "storing…" UI for a session that isn't
  open) — they simply appear in the Resume list next time it's seen.
  **Real bug caught and fixed during this work**: `handleBidBrowseSelect`
  originally did `const files = e.target.files; e.target.value = '';` —
  `e.target.files` is a live `FileList` tied to the input's current value,
  so clearing the value immediately after capturing the reference (instead
  of snapshotting into a real array first, as `handleNewBrowseSelect`
  already safely does by extracting `files[0]` immediately) silently emptied
  it out from under the later `Array.from(fileList)` call — confirmed via a
  live Playwright repro (file input count correct, zero console errors, but
  the dropzone just sat idle with no session ever created) before tracing to
  the actual line. Fixed by snapshotting `Array.from(e.target.files || [])`
  before clearing `e.target.value`.
- **Areas** — new `sequence_area_id` field on `blueprint_takeoffs`
  (`schema/entities/blueprint_takeoffs.jsonc`), nullable FK to
  `ProjectSequenceArea`. New `bidAreas` state loads the bid's own Areas
  (`ProjectSequenceArea.filter({ bid_id: bidId })`, same query
  `FullTakeoff.jsx` already uses) — the optional "Which area is this set
  for?" selector in the drop-first panel only renders when `bidAreas.length >
  0` (skipped silently otherwise, per spec), defaulting to Unassigned.
  Selecting one applies to every file in that drop batch (`pendingDropAreaId`
  state, not reset between drops — picking a different area before the next
  drop is how the trace's "second PDF with an area selected" scenario works).
  Resumed/opened sessions restore `sessionAreaId` from the record
  (`openSession`/`enterNewSessionWorkspace`), shown as a small "Area: {name}"
  badge in the workspace header. Threaded through to the estimate:
  `MarkupsList.jsx` gained a `sequenceAreaId` prop, written as
  `sequence_area_id` on every pushed `MaterialTakeoffLine` (both the bolt and
  the beam/length/area/count payload branches in `buildPayload`) — the field
  itself (`MaterialTakeoffLine.sequence_area_id`) already existed from the
  earlier Area work, this pass is what actually populates it from an
  IRONSIGHT push.
- **Auto-open changed to "only when exactly one"** — the existing
  2026-09-15 "Open IRONSIGHT" auto-resume effect used to open ANY single
  matching session unconditionally (effectively already "exactly one" by
  accident, since `.find()` returns the first match regardless of how many
  exist); now explicit: `sessions.filter(s => s.bid_id === bidId)`, auto-opens
  only when `.length === 1`, otherwise falls through to the (now bid-scoped)
  sessions list + drop-first panel.
  **Real pre-existing race condition found and fixed during live
  verification, not introduced by this pass**: `AppLayout.jsx` resolves
  `user` via its own separate `db.auth.me()` call, so `BlueprintTakeoff`'s
  very first render(s) always see `user` as `null` before that resolves.
  `loadSessions()` still fired on that premature pass with
  `company_id: undefined`, finishing with an empty list — and since the old
  auto-open effect's `autoOpenAttemptedRef` guard only checked
  `sessionsLoading`/`bidId`, that empty premature pass permanently consumed
  the ref's one allowed attempt, so the auto-open NEVER fired once the real,
  correctly-scoped session list arrived a moment later. This was silent
  (no console error — just no auto-open, falling through to the sessions
  list every time) and had gone undetected since 2026-09-15. Live Playwright
  testing (approved for this task) first caught it as a confusing
  reload-shows-the-dim-sessions-screen result; isolating it down to the exact
  component tree and timing (not guessed) led to the real cause. Fixed with
  new `sessionsLoadedForCompanyRef`, set in `loadSessions`'s `finally` block
  to whichever `company_id` that specific completed fetch actually queried —
  the auto-open effect now also requires
  `sessionsLoadedForCompanyRef.current === user?.company_id` before treating
  the session count as settled, so a premature pass (ref value `undefined`,
  not yet matching the real company_id once it arrives) can never
  permanently block the real one. Verified live: single-session bid now
  reliably auto-opens straight to the workspace on a fresh reload;
  multi-session bid reliably shows the list; standalone (no bidId) flow
  confirmed unchanged (name required, link dropdown present, validation
  error on empty name, single-file upload) as its own explicit regression
  check.
- **Push-to-estimate confirmed, not changed** — `MarkupsList`'s `bidId` prop
  was already wired from `sessionBidId` (set from `created.bid_id`/
  `takeoff.bid_id`), and `buildPayload` already writes `bid_id: effectiveBidId`
  on every pushed line; this pass only added the `sequence_area_id` field
  alongside it (see Areas above) — the push-lands-on-this-bid path itself
  needed no change.
- **Verified live in Chromium (Playwright, approved for this task)**: a
  single dev-server instance (three stray leftover instances from earlier
  in this session were found fighting over the same `db.json` file via
  separate Windows PIDs — killed via `Stop-Process`, since Bash's own `kill`
  inside this MSYS shell doesn't reach real Windows process IDs started via
  `npm run dev &`). Full trace: banner shows "Takeoff for Bid BID-1001" on a
  bid with no `job_name` seeded (graceful, no bare colon); drop one PDF with
  no area selected — canvas renders real content, session shows "Linked to:
  Bid"; back to sessions, select "North Wing" (created live via
  `BidAreaManager`'s own "Add Area" UI, not seeded), drop a second PDF —
  workspace shows "Area: North Wing"; back to sessions, drop three PDFs at
  once — exactly 5 sessions total found afterward (2 prior + 3 new), all
  named `test-drawing` (stripped from the shared test file's name), first one
  auto-opened. Separately: a bid with exactly one session auto-opens to the
  workspace on a fresh reload (canvas visible, "Back to sessions" present);
  a bid with several sessions shows the list instead; standalone (no bidId)
  regression confirmed unchanged. `npm run build && npm run lint` clean
  (4113 modules, 0 lint errors) after every substantive change, not just at
  the end.

## Also Closed (2026-10-09) — IRONSIGHT: PDF preview broken, Back to Sessions blank screen, no error boundary anywhere

- **Root cause 1 (confirmed, fixed)**: `BlueprintTakeoff.jsx`'s `handleNewTakeoffFile`
  set `activePdfUrl` straight from `UploadFile`'s `file_url` — since the storage-root
  fix (2026-09-11), that's an opaque `steelos-upload:<id>` reference, not a fetchable
  URL, so `pdfjsLib.getDocument({ url: ... })` in `BlueprintCanvas.jsx` failed every
  time with "Could not load this PDF for preview." Fixed by displaying
  `URL.createObjectURL(file)` (the in-memory File just uploaded) instead — the real
  `file_url` is still written to the `blueprint_takeoffs` record and the background
  `savePdf` call is untouched. `setActivePdfUrl` already revokes the previous object
  URL on every session switch/unmount, so this doesn't leak.

- **Re-audited all `db.integrations.Core.UploadFile` callers** (19 call sites across
  16 files, not just BlueprintTakeoff.jsx) via two parallel subagents, each tracing
  every call site's downstream use of `file_url` by hand. Result: every other caller
  was already correct — each persists the real `File` via its own entity's durable
  IndexedDB blob store (`saveDocumentFile`/`saveMtrDocument`/etc., the pattern
  `documentBlobStore.js` established 2026-09-11) immediately after upload, and reads
  it back via `resolveDocumentUrl`/`resolveUploadedFileUrl` — BlueprintTakeoff.jsx's
  direct, non-Document-entity consumption was the one real gap. Also confirmed the
  Document eye/view icon path (`DocumentsPanel.jsx`, `FileExplorer.jsx`, `Legal.jsx`'s
  `openStoredDocument`) already does this correctly — not the same bug.

- **Root cause 2 (found live, not guessed — confirmed by reproducing in Chromium via
  Playwright, explicitly approved for this task)**: "Back to Sessions" after a
  successful PDF load threw `TypeError: doc?.destroy is not a function` from
  `BlueprintCanvas.jsx`'s PDF-loading effect cleanup, uncaught, blanking the whole
  app. Real cause: in the installed `pdfjs-dist` 6.2.108, `PDFDocumentProxy` (the
  resolved value of `loadingTask.promise`) has no `.destroy()` method at all — that
  convenience delegation existed in older pdf.js versions but was removed; only
  `PDFDocumentLoadingTask.destroy()` (the object `pdfjsLib.getDocument(params)`
  itself returns) exists in this version. Fixed by keeping a `loadingTask` ref and
  calling `loadingTask.destroy()` in both the cancelled-during-fetch branch and the
  effect's unmount cleanup, instead of `doc.destroy()`.

- **Added a top-level React error boundary** (`src/components/ErrorBoundary.jsx`,
  none existed anywhere in the app before this) — one wrapping the whole routed app
  (`App.jsx`, around `AuthProvider`/`Router`) as a last-resort catch-all, and a second
  scoped around just the IRONSIGHT workspace (`BlueprintTakeoff.jsx`'s
  `mode === 'workspace'` block) so a future IRONSIGHT render crash recovers back to
  that page's own session list (a new `handleWorkspaceErrorReset`, same end state as
  `handleBackToSessions` but skips the confirm-discard prompt since in-memory state
  may itself be what's broken) instead of taking down the whole app shell. Each
  boundary shows the error message, logs the full stack to console, and offers
  Reload (and, for the inner one, Back to sessions). The app-root boundary is what
  actually caught Root Cause 2 live during Playwright verification before the fix,
  confirming it works as designed.

- **Verified live in Chromium (Playwright, approved for this task only — not a
  standing practice; see `feedback_browser_automation_on_request_only` memory)**:
  cached Chromium binary + a scratchpad-local `playwright-core` install, a
  generated 4-page test PDF, logged in as a real tenant user
  (`estimator@hancocksteel.com` — `admin@steelos.dev` turned out to be a
  super-admin account that fails tenant-scoped writes without impersonation, an
  unrelated pre-existing quirk, not fixed here). Confirmed end-to-end with
  screenshots, zero console errors throughout: drop a multi-page PDF → canvas
  renders immediately (real content, not just "no error") → Back to sessions →
  sessions list shows (no blank screen) → Resume → canvas re-renders → Back to
  sessions again (second round trip, clean) → repeated the same flow entering
  through a bid-linked session (`/estimating/blueprint-takeoff/:bidId`, shows
  "Linked to: Bid") and a standalone session. `npm run build && npm run lint`
  clean (4113 modules, 0 lint errors).

## Also Closed (2026-10-09) — Drop Pieces rename, inline location, Use-this-Drop assignment

- **UI-only rename, "Leftover" -> "Drop"/"Drop Pieces"** across
  `LeftoverInventoryPanel.jsx`, `AddLeftoverDialog.jsx`,
  `RemnantInventoryDetailModal.jsx`, `Inventory.jsx`'s tab label, and one
  stray reference in `LabelPrintingPanel.jsx` ("Reprint from Leftover
  Material Inventory"). Grepped the whole `src/` tree for "leftover"
  case-insensitive to confirm every user-visible string was caught —
  remaining hits are component/file names (`LeftoverInventoryPanel.jsx`,
  `AddLeftoverDialog.jsx`) and code comments, deliberately left alone per the
  request's own "UI text only: do not rename the remnant_inventory entity or
  any field" scope. The QR payload's fallback project-label prefix
  (`AddLeftoverDialog.jsx`, used when no source project is picked) changed
  `'LEFTOVER'` -> `'DROP'` too, since that string is embedded in the printed
  label's actual QR text, not just a UI label.

- **Inline location on the list row** (`LeftoverInventoryPanel.jsx`) — new
  `rack`/`bin` fields on `remnant_inventory`
  (`schema/entities/remnant_inventory.jsonc`), same free-text convention as
  `InventoryItem.warehouse_rack`/`warehouse_bin` (that entity already has
  this pattern; `remnant_inventory` didn't). Row shows the resolved zone name
  plus rack/bin when any location is set, or an amber "No location" badge
  when none is. Editable in both `AddLeftoverDialog.jsx` (create) and
  `RemnantInventoryDetailModal.jsx` (edit, while still editable at all — see
  below).

- **"Use this Drop" action** (`RemnantInventoryDetailModal.jsx`, new
  `UseRemnantDialog.jsx`) — previously a drop could only ever be consumed
  automatically via a Detailer Import whole-piece match; there was no manual
  path. Two mutually exclusive modes, shown only when
  `status === 'available' && !is_assigned`:
  (a) **Assign to a Project** — project picker (required) plus an optional
  piece-mark picker scoped to that project (`PieceMark.filter({project_id})`)
  and an optional note. Sets `is_assigned: true`, `assigned_project_id`,
  `assigned_piece_mark_id` (blank if none picked), `status: 'consumed'`,
  `consumed_date`, `used_reason: 'project_assignment'`. The existing
  `qr_payload_string` is never touched — same physical label, different
  owning record, matching the posture `detailerImportCommit.js`'s automatic
  whole-piece-match transfer already uses.
  (b) **Other** — a required free-text note (rejected empty, inline error,
  no write attempted), sets `status: 'consumed'`, `used_reason: 'other'`,
  `used_note`. `is_assigned` deliberately stays `false` here — nothing was
  actually assigned to a project.
  New fields on `remnant_inventory` (`schema/entities/remnant_inventory.jsonc`):
  `used_reason` (enum `project_assignment`/`other`), `used_note`, `used_by`
  (the acting user's display name, captured at save time). No new AuditLog
  code — confirmed (same precedent as the 2026-10-09 Supervisor Approval and
  2026-09-24 HR Admin passes above) that every plain
  `db.entities.remnant_inventory.update()` call already writes an automatic
  field-level AuditLog row per changed field, with actor (`user_id`/
  `user_name`/`user_email`) attached, satisfying "every use writes an
  AuditLog entry with actor, item, reason" with no parallel logging.
  `RemnantInventoryDetailModal.jsx`'s `canEdit` was tightened to also exclude
  `status === 'consumed'` (previously only excluded `is_assigned`/`removed`)
  — an Other-used drop (is_assigned stays false) would otherwise have stayed
  editable after being marked used, which contradicts "a used drop becomes a
  read-only history record."

- **Invariant fix: status/is_assigned drift** (confirmed real, per the
  request's own note that earlier work found the two flags can disagree) —
  `findMatchingRemnants` (`src/lib/materialOptimizer.js`), the function
  `MaterialOptimizationGroupPanel.jsx` calls directly for cut-plan remnant
  matching, previously filtered on `status === 'available'` alone with no
  `is_assigned` check at all (unlike `findWholePieceRemnantMatches` a few
  lines below it in the same file, which already checked `!r.is_assigned`).
  Added `&& !r.is_assigned` directly in `findMatchingRemnants` — a single
  fix that covers both of its call sites (itself, and transitively
  `findWholePieceRemnantMatches`, where it's now a harmless redundant check).
  Also hardened the two DB-level queries that fetch remnants before any
  client-side filtering even runs — `detailerImportCommit.js`'s
  `findInventoryMatches` and `MaterialOptimizationGroupPanel.jsx`'s
  `loadData` — from `.filter({ status: 'available' })` to
  `.filter({ status: 'available', is_assigned: false })`, so a drift in
  either direction is caught at the query itself, not just downstream.

- **Hand-traced** (no browser-automation tool in this project — per standing
  feedback, code trace + build/lint first): (1) added a drop with a zone +
  rack/bin, confirmed the list row resolves and shows the zone name plus
  "rack / bin" sub-line immediately on create (no reload needed —
  `handleCreated` prepends to local state). (2) Used it via "Assign to a
  Project" with no piece mark picked — confirmed the record lands
  `is_assigned: true, status: 'consumed'`, and that both
  `findInventoryMatches`'s DB-level filter (`is_assigned: false` now fails)
  and `findMatchingRemnants`'s client-side filter (`!r.is_assigned` now
  fails, `status==='available'` also now fails) independently exclude it —
  either check alone would have caught it, confirming the fix isn't relying
  on a single flag. (3) Added a second drop, opened "Use this Drop" -> Other
  with the note left blank -> confirmed `handleConfirm` returns early with
  the inline error and never calls `onConfirm` (no write attempted); typed a
  note and confirmed it saves with `used_reason: 'other'`, `is_assigned`
  unchanged (`false`), `status: 'consumed'` — confirmed this one is also
  excluded from both match paths the same way, and that
  `RemnantInventoryDetailModal`'s `canEdit`/`canUse` both evaluate `false`
  for it afterward (read-only, "Use this Drop" button gone) so it can't be
  used a second time. `npm run build && npm run lint` clean (4112 modules,
  0 lint errors/warnings beyond the pre-existing chunk-size notice). No
  Playwright run (per standing feedback — code trace + build/lint first,
  browser verification only on request).

## Also Closed (2026-10-09) — Supervisor approval stage for timecards

- **New Timecard stage between employee submission and payroll's approve**:
  `unsubmitted -> submitted -> supervisor_approved -> approved` (was
  `unsubmitted -> submitted -> approved`, with payroll able to approve any
  submitted timecard directly — confirmed via ground-truth read of
  `TimecardsPanel.jsx`/`Timecard.jsonc` before starting, per the request's own
  "CONFIRMED CURRENT STATE"). `employees.supervisor_name` was free text with
  no FK; added `supervisor_id` (nullable FK to `employees`,
  `schema/entities/employees.jsonc`) alongside it — `supervisor_name` is
  untouched. New `migrateSupervisorIdFromName` (`src/api/localData.js`,
  registered in the standard migration pipeline) backfills `supervisor_id`
  only where `supervisor_name` is an EXACT, UNIQUE match against an active
  employee's `full_name`; anything that doesn't resolve (no match, or more
  than one active employee shares that name) is left blank and reported via
  `console.warn` rather than guessed — confirmed demo seed data has zero
  employees with `supervisor_name` populated today, so this backfill is a
  no-op until real data (or the new Supervisor field below) sets some.
  New `Timecard` fields (`schema/entities/Timecard.jsonc`):
  `supervisor_approved_by`, `supervisor_approved_at`,
  `supervisor_returned_reason` (required reason on a supervisor Return),
  `payroll_override_reason` (required reason on a payroll override-approve).
  No new AuditLog code was needed for the "every approve/return is audited"
  requirement — confirmed `logAuditChange()` already writes an automatic
  field-level AuditLog row on every `db.entities.*.update()` call including
  `Timecard` and `employees`, so every status/field change this feature makes
  is already captured with no parallel logging.

- **Supervisor review screen**: new "Approve Hours" tab in
  `EmployeeCenter.jsx` (`tab:/employee-center:supervisor` added to
  `permissionCatalog.js` for consistency with its other tabs), visible only
  to an employee who is `supervisor_id` on at least one other active
  employee — relationship-gated, not role-gated, since supervisors span
  arbitrary roles (shop_manager, project_manager, or no special role at all).
  Queried strictly as `employees.filter({ supervisor_id: employee.id,
  is_active: true })` so a supervisor only ever sees their own direct
  reports, never the whole company. Per timecard: hours are clickable
  through to a "View Entries" dialog listing the underlying `TimeEntry` rows
  for that pay period (standing rule 1), an Approve button
  (`supervisor_approved`), and a Return button with a required reason
  (inline textarea, same pattern as the existing HR Approval Queue in this
  same file) that resets the timecard to `unsubmitted` and notifies the
  employee via a real `Notification` row — resolved from `User.employee_id`
  (added `'Timecard'` to `Notification.entity_type`'s enum) — gracefully
  skipped if the employee has no linked portal `User` row to notify.

- **HR employee detail/edit + Add Employee wizard**: new Supervisor picker
  (FK dropdown, excludes self and inactive employees) alongside the existing
  free-text Supervisor Name — `EmployeeProfileDialog.jsx`'s new
  `SupervisorField` (mirrors the existing `CompanyEmailField` edit pattern,
  HR-gated via `hasFullEmployeeAccess`) and `AddEmployeeWizard.jsx`'s Job Info
  step (new `existingEmployees` prop, loaded by `NewEmployee.jsx` and threaded
  into `provisionEmployee` in `employeesApi.js`).

- **Payroll enforcement** (`TimecardsPanel.jsx`): the Approve button only
  renders for a `supervisor_approved` timecard, or a `submitted` one whose
  employee has no `supervisor_id` (flagged inline with an amber "No
  supervisor assigned" badge next to the employee's name) — skipping the
  stage entirely for those, exactly as specified. A `submitted` timecard
  whose employee DOES have a supervisor instead shows "Override Approve",
  opening a reason-required dialog that writes `payroll_override_reason`
  (captured in the automatic audit trail, no separate log needed). The
  Generate/Refresh action is now also blocked once `supervisor_approved` (was
  only blocked at `approved`), so a regenerate can't silently change hours
  out from under a pending or already-approved supervisor sign-off.
  `PayrollRunPanel.jsx` needed NO changes — confirmed it already only ever
  pulls `Timecard.filter({ status: 'approved' })`, which remains the one
  terminal state regardless of which path (normal, no-supervisor skip, or
  override) reached it.

- **Time entry edit + reset-on-edit safety net** (`TimeEntryPanel.jsx`):
  this panel had NO edit capability at all before this pass (create-only,
  confirmed by reading the file) — added an Edit action per row (disabled
  inside an already-locked `PayrollRun` period, same gate the create path
  already used). Saving an edit now also calls new
  `resetTimecardIfApproved(employeeId, workDate)`, checked against both the
  entry's original work_date and its new one (covers an edit that moves the
  entry across a pay-period boundary): if the matching `Timecard` is
  `supervisor_approved` or `approved`, it's reset to `submitted` and every
  approval field (`supervisor_approved_by/at`, `approved_by/at`,
  `payroll_override_reason`) is cleared — "approved hours can never silently
  change" holds for both the supervisor and payroll approval stages. Standing
  period-lock (an actually-locked `PayrollRun`) remains the stronger,
  unaffected gate underneath this — editing a truly locked period's entries
  is still blocked outright, same as before; `AdjustmentLog` (the
  post-lock-adjustment mechanism) was not touched and is not bypassed by any
  of this, since it only ever applies after a run is locked, a separate stage
  from everything built here.

- **Hand-traced** (no browser-automation tool in this project — per standing
  feedback, code trace + build/lint first): (1) employee-with-supervisor path
  — submit -> supervisor's Approve Hours queue shows it (period selector
  defaults to the newest period, but every period is selectable) -> Approve
  sets `supervisor_approved` -> `TimecardsPanel` now shows only a plain
  Approve button (Refresh disabled) -> payroll Approve sets `approved` ->
  `PayrollRunPanel`'s existing `status: 'approved'` filter picks it up.
  (2) Return path — supervisor Return with a required reason sets
  `unsubmitted` + `supervisor_returned_reason` + notifies the employee's
  linked `User` (if any); traced that `resetTimecardIfApproved` correctly
  no-ops here since the timecard is already back to `unsubmitted`, not
  `supervisor_approved`/`approved` — the employee's entries get corrected via
  `TimeEntryPanel`'s Edit, then payroll Refreshes + Submits again, re-entering
  the same supervisor-approval cycle. (3) No-`supervisor_id` employee —
  `TimecardsPanel` shows the amber flag and a direct Approve button on a
  `submitted` timecard, confirmed it sets `approved` straight from
  `submitted` with no `supervisor_approved` step ever set. (4) Post-approval
  edit — edited a `TimeEntry` whose `Timecard` was `supervisor_approved`,
  confirmed `resetTimecardIfApproved` fires and flips it back to `submitted`
  with every approval field cleared, and that this is captured by the
  existing automatic field-level AuditLog with no extra logging code.
  `npm run build && npm run lint` clean (4059 modules, 0 lint errors). No
  Playwright run (per standing feedback — code trace + build/lint first,
  browser verification only on request).

## Also Closed (2026-09-24) — HR Admin role scope fix, garnishment/401(k) add capability, scoped HR audit log

- **HR Admin's `allowed_modules`/`allowed_widgets` corrected** (`rbacConfig.jsx`)
  — was `['/', '/employee-center', '/quality/kpi-builder', '/users', '/accounting',
  '/admin', '/admin/salesman-rates', '/human-resources', '/payroll/setup',
  '/payroll/garnishments', '/payroll/401k-contributions', '/portal/login']`
  with a single widget (`interviews_calendar`). Ground-truthed against the
  actual codebase rather than an abstract role model before changing anything:
  `/accounting` confirmed dead weight — `Accounting.jsx`'s own `TAB_ROLES`
  comment already states hr_admin/payroll_admin see zero usable tabs there
  (every tab requires an accounting-function role); removed, a bug fix not a
  regression. `/quality/kpi-builder` confirmed to have nothing HR-specific —
  its `AREAS` (`kpiMetrics.js`) are safety/quality/production/equipment/
  shipping only, and `employee_certifications` (training certs) is already
  surfaced directly on `/human-resources`'s own Safety Radar tab, independent
  of the Quality & Safety module; removed. `/admin` was **kept**, deliberately
  deviating from the literal target list — investigation of `Admin.jsx` found
  its own per-tab `roles` allowlist already scopes hr_admin to exactly 5
  legitimate tools there (Roles & Permissions, Company Settings — "hr_admin
  needs this alongside full admin — it's also where the default new-hire
  equipment kit policy lives" — PTO Policies, Salesman Commission Rates, T&M
  Labor Rates), each with its own pre-existing justifying comment; none of
  those 5 are reachable by any other route, so dropping `/admin` would have
  silently broken all of them. New `/admin/pto-policies` added as an explicit
  direct shortcut on top (new NavBar.jsx Payroll-group entry — PTO Policies
  was already reachable via the Admin Panel tile, this just adds a one-click
  path). `allowed_widgets` expanded to 3: `interviews_calendar` plus two new
  widgets (`pto_requests_widget`, `employee_headcount_widget` —
  `WIDGET_LIBRARY`/`widgetContent.jsx`), since the `hr` widget category had
  only ever had the one entry.

- **Garnishment add/edit capability** (`GarnishmentsReport.jsx`, previously
  100% read-only) — new "Add Garnishment" action and a "Garnishment Orders on
  File" section (separate from the existing withholding-history table, which
  reads `PayrollLineDeduction` post-payroll-run rows, not the `Deduction`
  config that drives them) writing to the existing `Deduction` entity:
  `deduction_type: 'garnishment'`, subtype (child support / wage garnishment /
  tax levy / other), amount-or-percent, priority order, effective/end dates,
  plus 3 new `Deduction` fields for the court-order info a garnishment
  actually needs (`schema/entities/Deduction.jsonc`): `case_number`,
  `issuing_authority`, `order_date`. Same fields also added to the generic
  `DeductionsPanel.jsx` (`/payroll/setup`) so a garnishment entered from
  either entry point captures the same data, not two divergent shapes for one
  entity. Access matches the page's existing gate (admin/super_admin/
  payroll_admin/hr_admin).

- **401(k) enrollment/contribution add-edit capability**
  (`Retirement401kReport.jsx`, same gap, same fix) — new "Enroll Employee" /
  "Update Contribution" action and an "Active Enrollments" section, writing to
  `Deduction` with `deduction_type: 'benefits'`, `deduction_subtype: '401k'`,
  contribution amount-or-percent, effective date. Same access gate as the
  page.

- **Sensitive-field audit exclusion verified, not changed** — confirmed
  `localData.js`'s `AUDIT_SENSITIVE_FIELD_PATTERN` (password/ssn/pin/secret/
  token/api_key/account_number/routing_number/tax_id/ein) does not match any
  of the new `Deduction` fields or garnishment/401(k) dollar amounts, so
  add/edit of a garnishment or 401(k) enrollment IS captured in the normal
  audit trail — case numbers and contribution amounts are compliance data HR
  needs to track who-changed-what on, not banking/SSN secrets. No schema or
  logic change needed; this was already correct.

- **Scoped HR audit visibility** — new read-only "Audit Log" tab on
  `/human-resources` (`HumanResources.jsx`, gated by the same `isFullAccess`
  as Emergency Contacts/Employee Files: hr_admin/payroll_admin/admin/
  super_admin), not a filtered mode of the existing company-wide
  `/audit-trail` page. Decision, documented in-file: `AuditTrail.jsx` is
  admin/super_admin-only by design and its breakdown cards (Most Changed
  Records, Top Changers, Deletions) compute over every `entity_type` with no
  scoping option — reusing that page would mean either loosening its role
  gate (increases blast radius to the full company financial/job-cost audit
  trail) or forking scope-aware variants of those cards (real risk of
  leaking non-HR data through an overlooked one). A dedicated tab reuses the
  exact same `AuditLog` rows (same `logAuditChange()` write path, no parallel
  logging), filtered client-side to a new `HR_AUDIT_ENTITY_TYPES` allow-list
  (`employees`, `Deduction`, `PtoBalance`, `PtoPolicy`, `EmployeePtoPolicy`,
  `PtoTransaction`, `time_off_requests`, `DisciplinaryAction`,
  `candidate_profiles`, `candidate_documents`, `employee_hiring_documents`,
  `employee_certifications`, `StatusHistoryEntry`, `EmployeePayRate`) —
  deliberately excludes `PayrollRun`/`PayrollLine` (payroll-processing/GL-
  adjacent, payroll_admin/controller territory) to keep this strictly
  "employee-record changes," not "who ran payroll." Read-only: no soft-delete
  action, unlike the admin-only page. New `tab:/human-resources:auditlog`
  catalog entry added to `permissionCatalog.js` for consistency with every
  other HR tab.

- **Hand-traced** (no browser-automation tool in this project — per standing
  feedback, code trace + build/lint first): HR Admin's corrected
  `allowed_modules` walked through `Sidebar.jsx`/`NavBar.jsx`'s
  `isModuleAllowed()` exact-path filtering — Accounting and KPI Builder no
  longer match any entry, Human Resources/Payroll Setup/Garnishments/401(k)/
  the new PTO Policies shortcut all do. Traced `Admin.jsx`'s `hasTabAccess()`
  for an hr_admin session: `visibleTabs` = `['roles', 'branding']`,
  `visibleNavLinks` = `['pto-policies', 'salesman-rates', 'tm-labor-rates']`
  (each tab/link's `roles` array contains `'hr_admin'`) — confirms `/admin`
  really does resolve to exactly the 5 pre-scoped tools, not a blanket grant.
  Traced `handleSaveGarnishment`: a new garnishment with
  `amount_or_percent: 150`, `is_percent: false`, `deduction_type:
  'garnishment'` creates one `Deduction` row; `GarnishmentsReport.jsx`'s
  `loadData` re-filters `Deduction.list()` by `deduction_type === 'garnishment'`
  into `garnishmentDeductions`, which the new "Garnishment Orders on File"
  table renders immediately — confirmed the row appears without needing a
  payroll run (it's the config, not the withholding history, which still
  correctly stays empty until a run processes it). Traced `HR_AUDIT_ENTITY_TYPES`
  against `AuditTrail.jsx`'s admin-only gate (`isAdminUser`) — an hr_admin
  session fails that check and gets "Admin Access Required" on `/audit-trail`
  directly, while `/human-resources`'s own Audit Log tab loads
  successfully and only ever renders rows whose `entity_type` is in the HR
  allow-list, confirmed by reading `loadAuditLog`'s filter against the same
  `AuditLog.list()` call `AuditTrail.jsx` itself uses (no parallel log).
  `npm run build && npm run lint` clean (4059 modules, 0 lint errors). No
  Playwright run (per standing feedback — code trace + build/lint first,
  browser verification only on request).

## Also Closed (2026-09-17) — Login/logout AuditLog coverage

- **Confirmed gap closed: no audit logging existed anywhere for normal
  login/logout events.** Before this pass, the only related AuditLog usage
  was `terminalSession.js`'s kiosk-terminal lockout row (`action_type:
  'OTHER'`) — a device brute-force gate, not a session-start/end record.
  Failed login attempts themselves were already fully covered, just not in
  AuditLog: `loginViaEmailPassword`/`loginViaEmployeePin`
  (`src/api/localData.js`) already wrote every failed web-portal AND kiosk-PIN
  attempt to `FailedAccessLog`.
  New `writeSessionAuditLog` (`src/api/localData.js`, right after the
  existing `writeFailedAccessLog`) writes AuditLog rows directly (same
  bypass-`createEntityApi` pattern as `writeFailedAccessLog`, avoiding
  recursion), using the entity's older hand-written shape (`action_type`/
  `entity_type`/`notes`) since a login/logout isn't a field-level change to a
  business record — `entity_type` is fixed to `'UserSession'` (not a real
  queryable entity) so every session-event row groups under one Entity Type
  filter value on `/audit-trail`, distinct from real record-change rows.
  Wired into all 4 real session-boundary points: `loginViaEmailPassword`
  (`action_type: 'LOGIN'`, `login_method: 'web'`), `loginViaEmployeePin`
  (`login_method: 'kiosk'`), `auth.logout()` (`action_type: 'LOGOUT'`,
  `logout_reason: 'explicit'` — this is the one hook point for every
  logout call site: TopBar's Sign Out, EmployeeCenter's Exit Terminal, and
  AuthContext's `logout()`, so nothing had to be duplicated per-caller), and
  `auth.me()`'s existing forced-deactivation branch (`logout_reason:
  'forced_deactivation'`) — confirmed this app has no idle/inactivity
  timeout at all; the only non-explicit session-ending path that exists is
  `me()`'s per-call re-validation (the 60s `AppLayout.jsx` heartbeat) catching
  a linked employee terminated/deactivated mid-session, so that's what
  "session-timeout" maps to here, not a fabricated idle timer.
  New AuditLog fields (`schema/entities/AuditLog.jsonc`): `employee_id`,
  `login_method` (`web`/`kiosk`), `logout_reason` (`explicit`/
  `forced_deactivation`), `device_context` (`navigator.userAgent`).
  `ip_address` (already in the schema) is deliberately left null — this is a
  browser-only SPA with no backend request to read a real client IP from,
  and calling a third-party IP-lookup service on every login would be a
  privacy leak for a login event, not a legitimate use of the one already-
  approved external call in this app's architecture.
  **Deliberate architecture call, not a literal follow of the ask**: failed
  login attempts are NOT duplicated into AuditLog. `FailedAccessLog.jsonc`
  already states the separation is "by design" (failed attempts are access
  attempts, not record changes) — writing them a second time into AuditLog
  would contradict that standing design and double the storage for the same
  fact. Instead, `src/pages/AuditTrail.jsx` now also loads
  `FailedAccessLog.list()` and merges it into the same in-memory table
  (`mapFailedAccessLogToRow` — synthetic `action_type: 'LOGIN_FAILED'`,
  `entity_type: 'UserSession'`, `user_name` falls back to
  `attempted_identifier` since a failed/unresolved attempt often has no real
  user_id to look a name up against), so an admin gets one unified "who
  logged in, out, or failed to, and when" view without a second write path.
  Action filter dropdown gained Login/Logout/Login Failed (checked against
  `action_type` instead of `action` for these three); badge colors are
  distinct (blue/slate/amber) from create/update/delete's
  green/primary/red; the "Most Changed Records" and "Top Changers This
  Month" breakdown cards now exclude `entity_type: 'UserSession'` rows so
  login/logout volume can't skew record-change analytics (a user who just
  logs in often would otherwise look like a top record-changer). Detail
  dialog shows `login_method`/`logout_reason`/`device_context`/failure
  reason when present, and hides the soft-delete action for merged
  FailedAccessLog rows (a different entity — no soft-delete concept there,
  explained inline instead of silently no-op-ing).
  **Retention**: no code change needed — `purgeExpiredAuditLogs` already
  purges the whole `AuditLog` collection by `created_date` regardless of
  `action_type`, so LOGIN/LOGOUT rows age out at the same 1-year mark as
  every other row automatically.
  **Sensitive-field exclusion**: `writeSessionAuditLog` never reads or
  writes password/PIN/SSN fields — it only pulls `id`/`full_name`/`email`/
  `company_id`/`employee_id` off the already-authenticated user object, the
  same fields `buildAuditActorFields` already treats as safe elsewhere in
  this file.
  `npm run build && npm run lint` clean. No Playwright run (per standing
  feedback — code trace + build/lint first, browser verification only on
  request).

## Also Closed (2026-09-16) — Meeting Mode: Project / Bid Notes format

- **New "Project / Bid Notes" Meeting Mode format**, alongside (not replacing)
  the existing sections-based format — confirmed via ground-truth code read
  before starting that this codebase has no fixed Shop-Meeting/Turnover-
  Meeting/Project-&-Estimating-Review type enum (`Meeting.jsonc` says so
  explicitly: "No fixed meeting-type enum"); those names are informal
  descriptions of section combinations, and Turnover Meeting is a wholly
  separate feature on `ProjectDetail.jsx`'s Handoff tab, unrelated to
  `Meeting`/`MeetingNoteLog`. This pass adds a real second top-level shape
  to `Meeting` itself: new `format` field (`'sections'` default | `
  'project_notes'`, `schema/entities/Meeting.jsonc`) since the requested
  workflow (pick one Project/Bid, free-text notes, save, immediately pick
  the next one, repeat) has no section/data-display body at all — it doesn't
  fit as a new `SECTION_DEFINITIONS` entry.
  New `src/lib/meetingModeFormats.js` (`MEETING_FORMATS`, mirrors
  `meetingModeSections.js`'s single-source-of-truth pattern) — read by
  `AddMeetingModal.jsx` (new Meeting Type picker, sections checklist hidden
  entirely when Project/Bid Notes is chosen since there's nothing to select)
  and by `MeetingModeSettingsPanel.jsx` (informational card only — no toggle,
  since there's no per-company configuration this format actually needs).
  New `src/components/meeting-mode/ProjectBidNotesSession.jsx`, rendered by
  `MeetingModeSession.jsx` in place of the sections sidebar/body/notes-panel
  layout whenever `meeting.format === 'project_notes'`: a Project/Bid search
  picker (queries `getLiveProjects()` plus `Bid`s in `draft`/`in_progress`/
  `submitted` status only — a won bid becomes a Project and should be
  selected as one instead) beside a single notes panel, reusing the parent's
  existing unsaved-changes guard (Exit/tab-close/back-button) via the same
  `isDirty()`/`save()` imperative-handle contract `MeetingSectionNotesPanel.jsx`
  already exposes, plus its own local `UnsavedChangesModal` instance for the
  "switch project/bid while dirty" case the parent's page-level guard doesn't
  cover.
  **Persistence reuses `MeetingNoteLog` exactly as instructed — no parallel
  logging mechanism** — extended with new optional `project_id`/`bid_id`
  fields (`schema/entities/MeetingNoteLog.jsonc`); `section` is fixed to the
  literal `'project_notes'` for these rows. The pre-populate lookup queries by
  `project_id` (or `bid_id`) alone, not `meeting_id`, so a project/bid's notes
  carry forward into every future Project/Bid Notes meeting that selects it
  again, regardless of which `Meeting` instance saved them last — same
  append-only "most recent row is what's shown" discipline as the sections
  format, generalized to a different key. History icon reuses
  `MeetingNoteHistoryModal.jsx` unchanged, now scoped to a project/bid's full
  cross-meeting history rather than one meeting+section.
  **No pricing by construction**: the picker only ever fetches
  `Project.name`/`project_number` and `Bid.job_name`/`customer_name` — no
  `bid_quoted_price` or any cost field ever enters this component's state,
  same discipline `ProjectStatusSection.jsx` already uses for its own
  no-pricing guarantee.
  `npm run build && npm run lint` clean. No Playwright run (per standing
  feedback — code trace + build/lint first, browser verification only on
  request).

## Also Closed (2026-09-15) — Front-End Review: page-number tracking, PDF/Excel export, scrollbar reachability

- **Three fixes to Front-End Spec Review (`src/pages/FrontEndReview.jsx`)** —
  confirmed the feature has NO real LLM call at all despite its "AI Core
  Parsing" framing (`src/lib/aiIntelligenceEngine.js`'s `simulateAiReview` is
  a deterministic keyword/regex text analyzer, per that file's own STUB
  DISCLOSURE comment) — page-number tracking is therefore a text-offset
  computation, not a prompt/schema change.
  (1) **Page numbers**: `extractTextFromPdf` (`src/lib/pdfTextExtractor.js`)
  used to join every page's text into one flat string and discard the page
  boundaries; it now returns `{ text, pageOffsets }` (each page's starting
  character offset within `text`) plus a new `pageNumberForOffset(pageOffsets,
  index)` helper. Threaded through `simulateAiReview` →
  `seedChecklistLines`/`buildChecklistLineSeed` and the 3 hardcoded seeders
  (NDT/liquidated-damages/mill-source) — every seeded finding's regex `.index`
  now resolves to a real 1-based page number, stored as a new
  `page_number` field on `contract_exception_lines`
  (`schema/entities/contract_exception_lines.jsonc`) and shown as a new
  editable "Page #" column, distinct from the pre-existing
  `location_page_reference` (confirmed that field is actually just a text
  snippet despite its name — left it in place unchanged, alongside the new
  real page number, rather than repurposing it). A `.txt` upload has no page
  structure to track — `pageOffsets` is `null` for that path and every
  finding's `page_number` comes back `null` too, same as "not found."
  (2) **PDF + Excel export** — new `src/lib/frontEndReviewPdf.js` (stacked
  per-finding cards, same `jsPDF` + `ensureRoom` pagination +
  `drawLetterheadIfActive` pattern as `aiFinancialFlagsPdf.js`; registered a
  new `front_end_review` key in `letterheadDocumentTypes.js` per that file's
  own maintenance note) and `src/lib/frontEndReviewXlsx.js` (`aoa_to_sheet` +
  `downloadWorkbook`, same as `aiFinancialFlagsXlsx.js` — but unlike that
  file's deliberately-narrow structured table, this includes every column
  the on-screen matrix shows, since the Exception Matrix spreadsheet IS the
  working deliverable estimators hand off, not a narrative summary). Buttons
  added next to the existing Save button, same
  `Download`/`FileSpreadsheet` icon + busy-state/try-catch/toast pattern used
  elsewhere.
  (3) **Scrollbar reachability** — the Exception Matrix table used to sit in
  an unbounded `overflow-x-auto` div, so its horizontal scrollbar drifted
  further down the page with every row added. No sticky/dual-scrollbar
  pattern existed anywhere in the app to copy (confirmed via a `scrollLeft`
  search — zero hits); adapted the one related precedent that does exist
  (`CashManagementPanel.jsx`'s bounded `max-h-64 overflow-y-auto` +
  `sticky top-0` table) to a bounded `max-h-[65vh] overflow-auto` (both
  axes) — the horizontal scrollbar now renders at a fixed distance below the
  card header regardless of row count, with the column header pinned via
  `sticky top-0` while scrolling rows inside the box.
  `npm run build && npm run lint` clean.

## Also Closed (2026-09-15) — "Open IRONSIGHT" button on Bid Worksheet, auto-linked + auto-resumed

- **Direct "Open IRONSIGHT" action on `BidDetail.jsx`, first among the bid's
  action buttons.** The route/linking plumbing already existed (a
  "Blueprint Takeoff" button navigated to
  `/estimating/blueprint-takeoff/:bidId`, and `BlueprintTakeoff.jsx` already
  force-links a brand-new session to that bid on create when reached this
  way) — this pass renamed it "Open IRONSIGHT" (`Crosshair` icon, matching
  `NavBar.jsx`'s own IRONSIGHT icon), moved it to be the first `<Button>` in
  the header action row (before "Save Estimate" — the two status
  badges/toggles stay leftmost), and closed the one real gap: arriving with
  an existing session already linked to this bid used to still land on the
  IRONSIGHT "Resume a takeoff" picker, requiring the estimator to find and
  click their own bid's session in a company-wide list. New effect in
  `BlueprintTakeoff.jsx` (guarded by a ref so it only ever attempts once per
  page load, never fighting a deliberate "Back to Sessions" click
  afterward) auto-calls the existing `openSession()` on that bid's own
  session — found via the already-loaded, already-sorted (most-recently-
  opened first) `sessions` list — the instant one exists, so the button
  drops the estimator straight into a session already scoped to this bid
  either way (existing session: auto-resumed; no session yet: lands on the
  upload panel, which was already pre-linking on create). `npm run build &&
  npm run lint` clean.

## Also Closed (2026-09-15) — IRONSIGHT Count tool: fraction precision, Plate dims, push-to-estimate field loss, weight calc

- **Five related fixes to the Count/Bolt Count engine, all traced by hand
  against a concrete W12x26 example before/after.**
  (1) **1/16" fraction precision**: `CountSetupModal.jsx`'s Length field was
  whole-number feet/inches only. New shared `src/lib/fractionInches.js`
  (`FRACTION_OPTIONS`, `feetInchesFractionToDecimal`,
  `decimalFeetToFeetInchesFraction`, `formatFeetInchesFraction`) extracted
  from `BlueprintTakeoff.jsx`'s pre-existing Set Scale calibration pattern —
  that screen now imports from the shared lib instead of defining its own
  copy — and reused verbatim in `CountSetupModal.jsx`'s new `DimensionFields`
  sub-component (feet Input + inches Input + fraction Select), applied to
  both Length and the new Width field.
  (2) **Plate Length + Width**: Plate's material requirement depends on all
  three dimensions, not thickness (the existing Size dropdown) alone. Added
  a Width field (same 1/16" `DimensionFields`), shown only when the selected
  shape's `shape_code` is `PL`/`PLGA` — new `width_ft` on the saved row
  (`schema/entities/blueprint_takeoffs.jsonc`).
  (3) **Push-to-estimate field loss (confirmed bug)** — root cause was in
  `MarkupsList.jsx`'s `buildPayload`/`buildGroups`
  (`handleSaveCountSession` itself was already correct), not one bug but
  three: `length_ft` was hardcoded to `0` for every Count group regardless
  of the real length captured in Count Setup; `grade` was never read at all
  (and Count Setup never captured a grade for beam counts to begin with —
  only bolt counts had a Grade field); and `shape_class` was written
  directly from the master catalog's free-text description (e.g.
  "Wideflange Beams") instead of `MaterialTakeoffLine`'s real 5-value enum
  (`W-Beam`/`HSS Tube`/`C-Channel`/`L-Angle`/`PL-Plate`) — an invalid enum
  value that would have made the Bid Worksheet's Shape/Size Selects and its
  own independent weight estimator silently blank/zero after push. Fixed by
  capturing `shape_code` (the catalog's short code) on every Count/Bolt
  Count row alongside the existing `shape_type` description, adding a Grade
  field to Count Setup for beam counts too (not just bolts), and a new
  shared `src/lib/countShapeProfile.js` (`shapeCodeToShapeClass`,
  `buildCompactShapeProfile`) that bridges `shape_code` to the real enum and
  builds a compact AISC-style profile string (e.g. "W12X26") from the
  master catalog's spaced size format ("12 x 26") — used for both the
  pushed `shape_class`/`material_size` and IRONSIGHT's own weight lookup
  (see below), not two divergent implementations.
  `MarkupsList.jsx`'s count-group `length_ft` now comes from the "Typical
  length" setting, whose default is fixed to seed from the group's real
  captured length instead of `0` (still editable/overridable, unchanged
  UI).
  (4) **Takeoff grid Length column truncation**: same `min-w`-instead-of-
  fixed-`w` fix already applied to the Bid Worksheet's cell sizing earlier
  this session, applied to the grid's read-only Length column/cell
  (`BlueprintTakeoff.jsx`), which also now renders the real fraction
  (`formatFeetInchesFraction`) instead of rounding to the nearest whole
  inch.
  (5) **No weight calculation for counted items (confirmed gap)** — Count
  rows always hardcoded `unit_weight_lbs_per_ft: 0`. Fixed by computing it
  at save time (`handleSaveCountSession`) via the exact same
  weight-resolution Detailer Import already uses
  (`detailerImportWeight.js`'s `resolveWeightPerFt`, now exporting its
  `SHAPE_CODE_TO_CATALOG_CLASS` map so it's one shared table, not a second
  copy) — catalog match first (`steel_catalog`), geometric estimate
  fallback (`estimateWeightPerFt`) otherwise, fed the compact profile string
  from `countShapeProfile.js`. The existing takeoff-grid weight/tonnage
  math (`unit_weight_lbs_per_ft × length_ft × quantity`) already displayed
  this once populated — no second total-weight calculation added.
  `MarkupsList.jsx`'s own weight-settings panel now also prefers this
  already-resolved row weight over its separate (and format-mismatched)
  `SHAPE_CATALOG` guess.
  Verified by full hand-trace (no browser-automation tool in this project —
  per standing feedback, code trace + build/lint first): a W12x26 beam count
  at 20'-6 3/16" (→ 20.515625 ft) marked 5 times resolves
  `unit_weight_lbs_per_ft` to 26 (AISC self-encoded W-beam weight, matched
  both via `estimateWeightPerFt`'s regex and, if seeded, `steel_catalog`),
  giving a grid Total Wt of ≈2,667 lb; pushed to the Bid Worksheet, the
  `MaterialTakeoffLine` lands with `shape_class: 'W-Beam'` (valid enum,
  bridged from `shape_code: 'W'`), `material_size: 'W12X26'`,
  `length_ft: 20.515625`, `quantity: 5`, `weight_per_ft: 26` — shape, size,
  and length all confirmed arriving correctly (previously `length_ft` would
  have landed as `0` and `shape_class` as the invalid string "Wideflange
  Beams"). `npm run build && npm run lint` clean.

## Also Closed (2026-09-15) — Excel export for tabular report PDFs

- **Excel (.xlsx) export added alongside "Export PDF" across 25 report
  files** (24 named tabular-data reports plus `monthEndClosePdf`, a
  judgment-call inclusion — the close checklist is tabular enough to be
  worth tracking completion across cycles in a spreadsheet). Every new
  `<name>Xlsx.js` reuses the exact `detailerImportBatchReviewXlsx.js`
  pattern (array-of-arrays → `XLSX.utils.aoa_to_sheet` → `book_new` →
  `book_append_sheet` → `XLSX.write(..., {type:'array', bookType:'xlsx'})`),
  downloaded via the shared `downloadWorkbook` helper
  (`bidRecapXlsxExport.js`). No letterhead image (SheetJS community build
  can't embed images) — company name/address/phone written as plain text
  header rows instead, matching the existing precedent. Money/numeric
  columns are written as real JS numbers, not the PDF's formatted
  `$1,234.56` strings, so the export is actually usable in Excel (sum/sort).
  Every Excel function takes the identical parameter object as its PDF
  sibling and is called with the same already-fetched data the PDF button
  uses — no requerying, so the two exports can never disagree.
  `aiFinancialFlagsPdf`'s Excel version deliberately excludes the narrative
  fields the PDF renders as cards (`ai_explanation`, `quoted_text`,
  `recommendation`, `review_notes`) and exports only a lightweight
  structured table (finding ID, project, severity/`risk_level`,
  `created_date`, `status`) — narrative text doesn't belong in a
  spreadsheet cell.
  New lib files (`src/lib/`): `aiFinancialFlagsXlsx`, `arBillingXlsx`,
  `bidInternalBreakdownXlsx`, `budgetXlsx`, `cashForecastXlsx`,
  `cashReconciliationXlsx`, `customerStatementXlsx`,
  `estimatingActiveBidsXlsx`, `estimatingBidHistoryXlsx`,
  `estimatingDidNotBidXlsx`, `estimatingShopHoursVarianceXlsx`,
  `execArApAgingXlsx`, `execBidWinLossXlsx`, `execCashPositionXlsx`,
  `execQuarterlyTaxExposureXlsx`, `incomingAchXlsx`, `jobCostDetailXlsx`
  (covers both `generateProjectJobCostPdf` and
  `generateCompanyWideJobCostPdf`), `jobCostingSummaryXlsx`,
  `materialOptimizationReportXlsx`, `monthEndCloseXlsx`,
  `qualityKpiReportXlsx`, `requisitionXlsxExport` (mirrors
  `requisitionPdfExport.js`'s `exportXToPdf` naming, not `generateXXlsx`;
  wired into all 3 of its callers — `BlueprintTakeoff.jsx`,
  `MarkupsList.jsx`, `FullTakeoff.jsx`), `unappliedCashXlsx`,
  `vendorBillsXlsx`, `wipOverUnderBillingXlsx`, `wipRadarXlsx`,
  `wipReportXlsx`. UI buttons added next to each existing "Export PDF"
  button (`FileSpreadsheet` icon from lucide-react, same busy-state/
  try-catch/toast pattern as the adjacent PDF handler) across
  `Accounting.jsx`, `ExecutiveAnalytics.jsx`, `Estimating.jsx`,
  `EstimatingAnalytics.jsx`, `BidDetail.jsx`, `QualityKpiBuilder.jsx`,
  `BlueprintTakeoff.jsx`, `MarkupsList.jsx`, `FullTakeoff.jsx`, and 6
  standalone accounting panels (`BudgetPanel`, `UnappliedCashPanel`,
  `IncomingAchPanel`, `CashManagementPanel`, `CashForecastPanel`,
  `MonthEndClosePanel`).
  **Deliberately excluded** (per explicit scope): document/legal/
  signature-bearing PDFs (`bolPdf`, `bidProposalPdf`,
  `submittalTransmittalPdf`, `scopeReviewPdf`, `delayNoticePdf`,
  `candidateApplicationPdf`, `proposalTermsPdfMerge`,
  `certifiedPayrollReportPdf`, `turnoverReviewPdf`) and 4 ambiguous
  flat-KPI executive cards (`execEstimatingPerformancePdf`,
  `execHeadcountPdf`, `execShopProductionPdf`,
  `execSalesPipelineCommissionPdf`) — confirmed none of these gained an
  Xlsx sibling or button.
  Built via 5 parallel subagents, each owning a disjoint set of
  page/component files to avoid concurrent-edit conflicts (one hit the
  session's rate limit right after finishing its wiring, before its own
  build/lint self-check — verified directly afterward instead).
  Verified by full hand-trace + spot-reading 6 of the new lib files across
  Accounting, Estimating, Executive Analytics, and Quality (data shape
  matches each PDF sibling's fields, numeric cells are real numbers, AI
  Financial Flags export correctly drops narrative columns) — no
  Playwright/browser-automation tool in this project (see
  `browser-testing` skill; per standing feedback, code trace + build/lint
  first, browser verification only on request). `npm run build && npm run
  lint` clean across the full repo (4052 modules, 0 lint errors).

## Also Closed (2026-09-15) — Documents rebuild, Smart File Dump removed

- **Unified Documents system on both Project and Bid pages, drag-drop +
  confirmed manual type selection, much larger category list, filter/search,
  link-don't-duplicate for categories with a real dedicated system.**
  `Document.document_type` grew from 24 to 40 values
  (`schema/entities/Document.jsonc`) — added `accounting`, `legal_general`,
  `close_out`, `contract_review_aisc`, `drawing_joist_deck`, `leed`,
  `notice_of_commencement`, `notice_of_furnishing`, `photo`,
  `request_for_change`, `safety`, `schedule`, `vendor_pricing`,
  `front_end_review`, `previous_recap_proposal`, `bulletin`; every value in
  the requested 29-category cross-reference list maps to one (several
  many-to-one, e.g. "Plans & Specifications"/"Specs" both → `specification`).
  Deliberately no document_type value exists for Change Orders, Purchase
  Orders, or Certified Payroll — those three have no manual-upload path at
  all, by design, so a disconnected duplicate record can never be created for
  them. `required` relaxed from `[project_id, name, document_type]` to
  `[name, document_type]` since a bid-stage Document has `bid_id` instead
  (schema files are documentation only, not runtime-enforced, so this is a
  doc-accuracy fix).
  New `src/lib/documentCategories.js` — single source of truth
  (`DOCUMENT_TYPE_OPTIONS`, all 40 human-labeled) fixing two pre-existing enum
  drift bugs found while exploring (`Documents.jsx`'s stale 10-value list,
  `Intelligence.jsx`'s stale 8-value list — both now import the shared list),
  plus `LINKED_DOCUMENT_CATEGORIES` (7 entries: Change Orders, RFI, Purchase
  Orders, Certified Payroll, Schedule, Safety, Contract Review Records AISC)
  each mapping to the real owning entity/query/detail-link. New
  `src/components/documents/DocumentsPanel.jsx`: drag-drop (the established
  window-level preventDefault backstop from `PieceMarkPdfIntake.jsx`, applied
  from the start rather than re-discovering the browser's native file-open
  fallback bug) opens a confirm-type modal per dropped file — Add stays
  disabled until every file has an explicit, manually-picked type (never
  auto-detected) — plus a document_type filter and name/description search.
  Selecting one of the 7 linked categories queries that system's real records
  instead of a disconnected upload bucket (only when that category is
  active, not merged into the default view) — Change Orders/RFI already had
  a `?open=<id>` deep-link convention (`ChangeOrders.jsx`, `RFIs.jsx`), added
  the same to `ProcurementModule.jsx` (wired to existing `setDetailPoId`/
  `setDetailOpen`), `CertifiedPayroll.jsx` (existing `selectedSubmission`),
  and `SafetyMeetingLog.jsx` (existing `setViewingMeeting`); Contract Review
  AISC switches to `ProjectDetail.jsx`'s own Handoff tab in-page (no route —
  `TurnoverReviewPanel` lives there); Schedule links to `/shop-fabrication`
  at the page level only since no per-record detail view exists anywhere for
  `shop_schedules` today (a real, stated limitation, not fabricated).
  Mounted on `ProjectDetail.jsx`'s Documents tab (`projectId`, replacing
  `FileExplorer.jsx` there only — `FileExplorer.jsx`/`PathBreadcrumb.jsx`
  stay in place for `CustomerHub.jsx`'s customer-portal view, untouched) and
  on `BidDetail.jsx`'s first tab (`bidId`, renamed `'files'` → `'documents'`
  including the `activeTab` default fallback — confirmed no deep link
  anywhere targeted `tab=files`).
  **Smart File Dump eliminated**: deleted `SmartFileDump.jsx` entirely —
  both its Document-creation side and its independent AI-parse-to-
  cost-breakdown/TakeoffLine-bulk-create flow, per explicit instruction; not
  preserved elsewhere. Removed its `BidDetail.jsx` import/mount; updated the
  3 comment-only mentions elsewhere (`MtrReader.jsx`, `Accounting.jsx`,
  `Purchasing.jsx`) plus `downloadFile.js`'s caller-list comment and
  `docs/entity-inventory.md`'s call-site lists to stop pointing at a deleted
  file; repointed the two `steelos-context`/`steelos-architecture` skill docs'
  "AI extraction reference implementation" citation to `Intelligence.jsx`
  (still alive, same UploadFile→InvokeLLM→human-review shape) so a future
  session isn't guided toward a file that no longer exists.
  **Bid → Project carryover**: verified, not changed — `createProjectFromWonBid`
  (`BidDetail.jsx`) already copies every Document with the bid's `bid_id`
  onto the new project (re-created with both `project_id` and `bid_id` set),
  predating this task; traced by hand that file resolution still works after
  the copy despite the new copy getting a fresh `id` — `documentBlobStore`'s
  IndexedDB entry stays keyed by the *original* Document's id, but
  `resolveDocumentUrl` falls back to `uploadedFileStore` via the `file_url`
  string (which carries UploadFile's own generated id, independent of the
  Document record's id), so the copy still resolves correctly. Not changed:
  the pre-existing copy-not-move tradeoff (original bid-stage rows stay
  visible if the bid page is revisited post-win) — same accepted tradeoff
  already in place for `TakeoffLine` copying, not new here.
  `npm run build && npm run lint` clean. No Playwright run (per standing
  feedback — code trace + build/lint first, browser verification only on
  request).

## Also Closed (2026-09-15) — Build Areas (Bid → SOV → Project)

- **Build Areas as a first-class concept spanning Bid → SOV → Project** —
  extended the existing `ProjectSequenceArea` entity (piece-assignment/Shop-
  Drawing-grouping, added weeks earlier — not created this pass) rather than
  building a second parallel system. Added `bid_id` (nullable FK, set during
  estimating before a bid is won), `contract_value_pct` (estimator-entered %
  of total contract value), and `production_priority` (explicit, freely
  reorderable shop sequence — deliberately a new field, not a reuse of the
  existing `sort_order`, since `sort_order` already drives an unrelated
  display order in `ProjectManagement.jsx`'s Shop Drawing grouping).
  New **Areas** tab on `BidDetail.jsx` (`BidAreaManager.jsx`): estimator
  creates/names Areas, sets `contract_value_pct` against a running-total
  banner (green at 100%, amber/red flag otherwise — non-blocking), and
  reorders `production_priority` via adjacent-swap Up/Down buttons (same
  pattern as `MaterialShapeTypeDetailModal.jsx`'s `sort_order` swap).
  `createProjectFromWonBid` (`BidDetail.jsx`) now carries each Area forward
  onto the won project **in place** (same record/id, `project_id` set —
  matching the existing `pricing_type`/`is_prevailing_wage` carryover
  convention) and auto-generates one linked `SovLine` per Area
  (`area_id` × `contract_value_pct` × `project.contract_value`), reusing the
  existing SOV entity/Accounting system rather than a parallel one. A bid
  with zero Areas (every pre-existing bid) creates zero SOV lines
  automatically — SOV stays fully manual for it, exactly as before.
  Accounting's SOV table (`Accounting.jsx`) now shows a traceback line
  ("↳ Area: Monumental Stairs (25%)") under any SOV line with an `area_id`.
  **Role-gated visibility**: new `src/lib/areaVisibility.js`
  (`canSeeAreaPricing`, self-validated against `BUILTIN_ROLES`, mirrors
  `financeAccess.js`'s pattern) — `contract_value_pct` and any $ figure
  derived from it is conditionally rendered (not CSS-hidden) for
  admin/super_admin/estimator/project_manager/controller/finance_department
  only. `ProjectDetail.jsx`'s Pieces-tab Sequence/Area Assignment section
  (the shop-facing production view) now loads/sorts Areas by
  `production_priority` instead of `sort_order`, shows each Area's ordinal
  position (`#1`, `#2`...) to everyone, and shows the `%` badge only when
  `canSeeAreaPricing` passes. Audited every other place Areas render —
  `ProjectManagement.jsx`'s Lifecycle Sequence/Area section (Shop Drawing
  grouping) and `Production.jsx` show no Area $ figures today, so neither
  needed a gate. **Note on this session's BACKLOG.md**: the "Queued" section
  below previously said Project phasing was "NOT yet actually built" — that
  was stale; ground-truth verification (git history + live code read) before
  starting this pass confirmed `ProjectSequenceArea`, the Phasing/Sequence-
  Area piece-assignment UI, the `pricing_type`/`is_prevailing_wage`
  carryover, the consolidated `Project.contract_value`, and the SOV system
  all already existed (landed 2026-08-05 through 2026-09-12) — corrected
  below.
  Verified by full hand-trace (no browser-automation tool in this project):
  traced 3-Area reorder (Up-arrow swaps landing Monumental Stairs/A1/A2 in
  the requested 1/2/3 order), traced `createProjectFromWonBid` against a
  concrete $100,000 contract value (25%/40%/35% → $25,000/$40,000/$35,000,
  summing exactly to contract value since the Areas summed to 100%), traced
  `canSeeAreaPricing(['shop_manager'])` → `false` (badge renders `null`) vs.
  `project_manager`/`estimator`/etc. → `true`, and confirmed carried-forward
  Areas keep their original `id` so any future piece-to-area assignment
  resolves against the same records (no PieceMark rows exist pre-win, so
  there was nothing to reconcile). `npm run build && npm run lint` clean.

## Also Closed (2026-09-15) — Inventory QR lifecycle

- **Full inventory QR lifecycle: unassigned → searchable → transferred on
  consumption, never regenerated.** Extended `remnant_inventory` (not a new
  entity — it already modeled shape/grade/length/source-project leftover
  tracking for Stage 10 cut-plan matching) with `qr_payload_string`,
  `is_assigned` (default false), `assigned_project_id`,
  `assigned_piece_mark_id`, `notes`. New **Leftover Material** tab on
  `Inventory.jsx` (`LeftoverInventoryPanel.jsx`): "Add Leftover to
  Inventory" (`AddLeftoverDialog.jsx`) captures shape/grade/length-or-
  dimensions/heat/source project/condition-notes, generates a real QR via
  `generatePiecePayload()` while the leftover is still unassigned, and opens
  the print sheet immediately (reuses `PrintableLabelSheet`/`buildZplPayload`/
  `print_label_jobs`, the same pipeline `LabelPrintingPanel.jsx` uses,
  scoped here to `remnant_inventory` records under the `Material_Stock`
  label type that already existed but had nothing wired to trigger it).
  Existing `InventoryItem` list rows on `Inventory.jsx` gained click-to-detail
  (`InventoryItemDetailModal.jsx`) — location/quantity/notes edit, "move" =
  changing warehouse zone/rack/bin — closing the standing-rule-1 gap noted
  in this feature's own prompt (no select/edit path existed at all before).
  **QR transfer on consumption**: `materialOptimizer.js` gained
  `findWholePieceRemnantMatches` — reuses `findMatchingRemnants` (the #9D
  shape+grade search already driving cut-plan remnant matching) plus a
  length window (remnant ≥ needed length, ≤ needed + 3", since steel can't
  be stretched and a bigger excess belongs in the cut-plan system instead)
  and a `qr_payload_string`-present guard (a remnant with no QR, e.g. logged
  through the older "Log Remnant" action, is cut-plan stock only, never a
  whole-piece candidate). `detailerImportCommit.js` gained
  `findInventoryMatches` (greedy, one remnant never offered to two rows in
  the same batch) and `commitBatch` now checks it for every BRAND-NEW piece
  before calling `generatePiecePayload` — an accepted match transfers the
  remnant's existing `qr_payload_string` onto the new `PieceMark` instead of
  minting a new one, flips the remnant to `is_assigned: true` / `status:
  'consumed'` (dropping it out of the older cut-plan search too) with
  `assigned_project_id`/`assigned_piece_mark_id` for traceability, and
  propagates the remnant's heat number the same way a cut-plan-consumed
  remnant already does (`propagateHeatNumberToPieces`). New
  `InventoryMatchModal.jsx` mirrors `RevisionCompareModal.jsx`'s per-row
  explicit-accept pattern (Stage 11) and sits in the same commit pipeline
  in `BatchReviewModal.jsx`, right after revisions are resolved — but unlike
  a revision, declining every match never blocks the commit; an unmatched or
  declined piece just gets a normal freshly generated QR exactly as before.
  Fixed a sequencing bug caught during this pass: `RevisionCompareModal` now
  explicitly closes (`setPendingRevisions(null)`) the instant its own
  revisions are resolved, before the inventory-match check runs — it
  previously stayed mounted/open underneath `InventoryMatchModal` whenever
  both modals had something to show in the same commit.
  **Verified by full hand-trace** (no browser-automation tool in this
  project — see `browser-testing` skill; per standing feedback, code trace +
  build/lint first, browser verification only on request): traced
  add-leftover → QR generation → print-sheet-opens-immediately; traced
  Detailer Import commit for a second project with a compatible-length same-
  shape/grade piece → `findInventoryMatches` correctly surfaces the
  candidate → accepted → `commitBatch`'s new-piece branch takes the
  `matchedRemnant.qr_payload_string` branch (never calls
  `generatePiecePayload` for that row) → remnant flips to
  assigned/consumed; traced the no-match path (empty `matches` array) to
  confirm it falls straight through to `runCommit` with an empty Map,
  producing the exact same `generatePiecePayload(...)` call as before this
  feature existed. `npm run build && npm run lint` clean.

## Also Closed (2026-09-15)

- **Distinct company/work email field on employees** — new `company_email`
  (`schema/entities/employees.jsonc`), separate from `personal_email` which
  stays emergency-contact-only. `bidProposalPdf.js`'s `estimatorEmail` now
  reads `estimator?.company_email` instead of `personal_email`;
  `bidProposalPdfLayout.js`'s `drawSincerelyBlock` already omitted any blank
  line gracefully (no code change needed there — confirmed by reading it,
  not assumed). Required and prompted in the HR "Add Employee" wizard
  (`AddEmployeeWizard.jsx`, same step-1 validation pattern as `full_name`)
  and persisted via `provisionEmployee` (`employeesApi.js`). Existing
  employees (all of them, pre-dating this field) get a visible, amber-
  flagged empty `company_email` field with inline edit-and-save directly on
  the HR profile (`EmployeeProfileDialog.jsx`'s new `CompanyEmailField`,
  gated by the same `hasFullEmployeeAccess` edit permission as the other
  profile panels) — not fabricated, left blank until HR fills it in.
  `npm run build && npm run lint` clean.

## Also Closed (2026-09-12)

- **Bid Worksheet default rate demo data + mileage calculator debounce fix**
  — two unrelated fixes. (1) The 5 `CostCategoryDefaultRate` categories
  (Field Rigging, Erection Labor Hours, Load/Unload Material, Shop Priming,
  Structural Fabrication) closed 2026-09-08 below were deliberately left
  unseeded, matching the `TmLaborRate` precedent — but that meant every new
  Bid Worksheet line for these categories pre-filled at $0.00 in the demo
  environment with nothing configured to demonstrate the auto-populate
  feature actually working. Seeded reasonable Hancock demo rates in
  `buildSeedData()` (`src/api/localData.js`): field_rigging $92/hr,
  erection_labor_hours $85/hr, load_unload_material $68/hr, shop_priming
  $72/hr, structural_fabrication $78/hr — real companies still edit these
  at `/admin/bid-worksheet-rates`, unaffected. Confirmed the admin page is
  already correctly reachable (`Admin.jsx` NAV_LINKS `roles: ['estimator']`
  combines with `isAdmin` in `hasTabAccess`, same pattern as Material
  Catalog) — not a hunting problem, no change needed there.
  (2) Mileage calculator (`mileageService.js`'s Nominatim geocode + OSRM
  route, called from `TakeoffEngine.jsx`) traced by hand end-to-end with
  the real Hancock company address (813 E Bigelow Avenue, Findlay, OH
  45840) against a real complete job address — both geocoded correctly and
  OSRM returned the correct real-world driving distance (~44.3 mi to
  downtown Toledo), so the calculation/geocoding logic itself was not the
  bug. Root cause traced to `BidDetail.jsx`'s `liveTaxBid` (built
  intentionally so tax calc reacts instantly to Base Information address
  edits) also feeding `TakeoffEngine`'s mileage `useEffect` with a new
  address on every keystroke, since Base Information is rendered above the
  tabs and stays mounted alongside the BID Worksheet tab — firing a live
  Nominatim geocode + OSRM call per keystroke, well past Nominatim's public
  ~1 req/sec limit, so the address the user actually finished typing would
  often surface a rate-limit/geocode error from the pile-up of stale
  in-flight lookups for partial addresses typed a moment earlier. Fixed by
  debouncing the calculation 800ms after the address stops changing;
  `mileageService.js` itself was not touched since it traced as correct.
  Verified `npm run build && npm run lint` clean after both fixes.

## Also Closed (2026-09-08)

- **Company-configurable default hourly rates for 5 Bid Worksheet
  categories** (Field Rigging, Erection Labor Hours, Load/Unload Material,
  Shop Priming, Structural Fabrication) — new `CostCategoryDefaultRate`
  entity, effective-dated history same convention as `TmLaborRate` (not
  reused directly — `TmLaborRate` is keyed by free-text position/trade and
  feeds T&M actual-labor-cost matching against `employees.job_title`;
  conflating the two would have pulled worksheet category rates into that
  unrelated matching logic). Admin page `CostCategoryRatesAdmin.jsx` at
  `/admin/bid-worksheet-rates` (admin/super_admin/estimator, mirrors
  `materialCatalogAccess.js`'s role-gating convention via the new
  `bidWorksheetRateAccess.js`) — fixed list of the 5 categories (no
  add/remove, unlike `TmLaborRatesAdmin.jsx`'s open-ended positions), rate +
  effective date + history per category. `TakeoffEngine.jsx`'s `loadLines`
  now pre-fills a brand-new line's `unit_cost` from the current admin-set
  rate for these 5 categories (`RATE_DEFAULT_CATEGORY_KEYS`, resolved via
  the new `src/lib/bidWorksheetRateEngine.js`) instead of 0 — same
  never-created-yet-only semantics as the existing `default_markup_pct`
  pre-fill: a saved line's value is never overwritten by a later default
  change, and it stays fully editable per-line. No demo seed data added,
  matching the `TmLaborRate` precedent.

## Also Closed (2026-09-02)

- **Master material catalog (shape types + sizes/grades), admin-extensible**
  — imported a cleaned real-world catalog (`src/data/materialCatalogSeed.json`:
  95 shape types, 3,986 sizes, 221 grades) into 3 new entities:
  `MaterialShapeType` (shape_code/description/category/is_active),
  `MaterialSizeOption` and `MaterialGradeOption` (both FK'd to
  `shape_type_id`, resolved from the seed file's shared shape_code at seed
  time — not stored redundantly). Seeded once via `buildSeedData()`
  (`src/api/localData.js`'s `buildMaterialCatalogSeedData`), same
  fills-only-if-empty contract as every other seeded entity, so it
  backfills automatically into any existing browser store that predates
  this change. New admin page `/admin/material-catalog`
  (`MaterialCatalogAdmin.jsx`): list/filter-by-category/search/toggle-active/
  add shape type; every shape type row is clickable (standing rule) into
  `MaterialShapeTypeDetailModal.jsx`, which manages that shape's sizes and
  grades (add/toggle-active/delete/reorder via adjacent sort_order swap)
  plus a "Bulk Add Sizes" paste-or-upload panel for shapes with 300+ sizes
  (HSS has 367, MB 332, W 317) — dedupes against what's already there.
  Access: `admin`/`super_admin`/`estimator` (`materialCatalogAccess.js`) —
  there's no distinct `estimating_admin` BUILTIN_ROLE, so `estimator` was
  admitted as the closest existing role, matching how PTO/salesman-rate
  admin pages admit `hr_admin`/`payroll_admin` alongside full admin.
  **Wired the original ask**: `FullTakeoff.jsx`'s Material Grade field is
  now a dropdown sourced live from `MaterialGradeOption`, bridged from
  `MaterialTakeoffLine`'s own 5-value `shape_class` enum
  (W-Beam/HSS Tube/C-Channel/L-Angle/PL-Plate) to the catalog's matching
  `W`/`HSS`/`C`/`L`/`PL` shape_codes — chosen because those 5 catalog
  entries' descriptions match the enum 1:1, not an arbitrary mapping. Kept
  the existing "Other" free-text escape hatch; a shape with zero grades
  configured falls back to a plain free-text input with a note instead of
  showing an empty dropdown. Verified live in a real (Playwright-driven,
  since this project has no browser-automation tool installed — see
  `browser-testing` skill) Chromium session logged in as
  `estimator@steelos.dev`: 95 shape types listed, category filter (22 for
  Bolts/Fasteners), shape detail modal, bulk-add (317→319 sizes on W), and
  the Grade dropdown on a real bid's Full Takeoff tab correctly showing
  A992/A572-50/A588/A992-GR50/Other for a W-Beam row — screenshotted at
  1024/1440/1920px with no truncation. Note: testing as `admin@steelos.dev`
  specifically shows an empty catalog list, because that seeded account
  also holds `super_admin` and a non-impersonating super_admin session
  reads every tenant-scoped entity as empty by design (see
  `applyTenantScope` in `localData.js`) — not a bug in this feature, just
  use a non-super-admin account (or impersonate a tenant) to see real data.
  **Not built this pass (reported only, per the request)**: whether
  `steel_catalog` (IRONSIGHT's AISC weight-per-foot reference, keyed to
  MaterialTakeoffLine's 5-value shape_class enum) and/or `StockLengthOption`
  (material optimizer's purchasable lengths, FK'd to a `steel_catalog` row)
  should eventually be superseded by or linked to this new master catalog.
  They currently serve different, narrower purposes — `steel_catalog` also
  carries engineering data this catalog doesn't (dimension1/dimension2,
  wall_thickness_in, weight_per_ft) needed for tonnage/weight math, and
  `StockLengthOption` is about purchasable bar/plate lengths, not
  shape/size/grade taxonomy — so a straight merge would lose fields real
  workflows depend on. The cleanest eventual path is probably linking
  rather than replacing: give `steel_catalog` an optional
  `material_shape_type_id`/`material_size_option_id` FK pair so its 5
  broad classes point at this catalog's `W`/`HSS`/`C`/`L`/`PL` entries
  (mirroring the bridge map added to `FullTakeoff.jsx`), while
  `steel_catalog` keeps owning the weight/dimension data this catalog was
  never designed to hold.

## Also Closed (2026-08-26)

- **Real AR/AP payment layer** — closes the gap where "payment" was only a
  single status-flag flip (`InvoiceReceivable.payment_status`, and
  `VendorBill.status` had no paid state at all). New `Payment` entity
  (`schema/entities/Payment.jsonc`, `src/lib/paymentEngine.js`): supports
  partial payments, `is_write_off`/`is_unapplied`/`is_retainage_release`
  flags, direction (`receivable`/`payable`), `related_entity_type`
  (`InvoiceReceivable`/`VendorBill`/`SubcontractPayApp`). Transition rule:
  existing single-flip records (already-Released invoices, already-marked
  pay apps) have no fabricated `Payment` history behind them — only payments
  recorded going forward flow through this entity; `payment_status`/`status`
  remain the lifecycle fields, "fully paid" is now derived from summed
  applied `Payment` rows. `VendorBill.status` gained `Paid` (previously
  stopped at `Pending_Match`/`Approved`/`Flagged_Review` despite
  `ReceivingKiosk.jsx` telling users AP would process payment — nothing ever
  did). Both `VendorBillDetailModal.jsx` and `InvoiceReceivableDetailModal.jsx`
  gained a "Record Payment" action (period-lock gated, same override-reason
  pattern as the prior Accounting Controls fix) with a Payment History table;
  a bill/invoice shows "Partially Paid: $X of $Y" in its list row once any
  payment applies without covering it in full. The existing manual
  payment_status dropdown flip in `Accounting.jsx`'s `saveInvoiceNow` is
  UNCHANGED (still works exactly as before for a single-action full payment)
  — the new Record Payment path is additive, and both share the same
  wasReleased/isNowReleased commission-trigger guard via the new
  `recordInvoiceReceivablePayment` (src/lib/paymentEngine.js), so commission
  still fires exactly once at the real moment of full payment no matter
  which path completed the invoice.
  Computed (never stored) **Customer Balances** and **Vendor Balances** tabs
  (`src/lib/balancesReport.js`) and **AR Aging**/**AP Aging** tabs
  (`src/lib/agingReport.js`, standard Current/1-30/31-60/61-90/90+ buckets) —
  every row/cell drills down to the underlying invoices/bills via the new
  `BalanceDrilldownModal.jsx`. The month-end checklist's long-dead "Review AR
  aging" item now links straight to the AR Aging tab
  (`MonthEndClosePanel.jsx` → `/accounting?tab=araging`).
  **Retainage release**: AR side adds a "Release Retainage" action on a
  `complete`-status project (sums `retainage_held` across its Released
  billings into one new `InvoiceReceivable`, `billing_type:
  'retainage_release'` — a real invoice with its own Payment tracking, not a
  status flip); AP side adds "Release Retainage" on a `SubcontractPayApp`
  once its `Subcontract.status` is `complete` (one `Payment`,
  `is_retainage_release: true`, covering every `retention_held` dollar
  across that subcontract's pay apps) — both period-lock gated.
  **Credit/debit memos**: single `Memo` entity (`type:
  'customer_credit'|'vendor_debit'`) rather than two parallel entities —
  "Issue Credit Memo"/"Issue Debit Memo" actions reduce the effective
  balance everywhere (aging, balances, statements, the release/commission
  threshold) without touching the original invoice/bill's own numbers.
  **Write-offs**: "Write Off" on an InvoiceReceivable requires
  Admin/Controller/Super Admin + a mandatory reason (reuses
  `hasFinanceOverrideAccess`) — modeled as a `Payment` with `is_write_off`
  (zeroes the balance everywhere) but excluded from the cash total that
  drives Released/commission, so a write-off can never look like a real
  payment or fire commission.
  **Customer statements**: "Generate Statement" on the Customer Balances tab
  produces a PDF (`src/lib/customerStatementPdf.js`, same manual-jsPDF +
  Blob-download pattern as `certifiedPayrollReportPdf.js`) listing open
  invoices, applied payments (write-offs labeled distinctly), credit memos,
  and total balance due.
  **Unapplied cash**: an overpayment recorded through either detail modal is
  tracked via `Payment.is_unapplied`/`unapplied_amount`; the new "Unapplied
  Cash" tab under Bank & Cash (`UnappliedCashPanel.jsx`) lists them with an
  "Apply to Invoice/Bill" action (`applyUnappliedCash`). `IncomingAchPanel.jsx`'s
  existing "Assign to Invoice" flow previously only wrote a
  `matched_to_entity` string and never actually reduced the invoice's
  balance — it now routes through `recordInvoiceReceivablePayment` too, so
  an ACH deposit assigned to an invoice can complete it (Released +
  commission) exactly like a manually-recorded payment.
  Verified stage-by-stage (Payment entity → VendorBill gap → InvoiceReceivable
  payment recording → balances → aging → retainage → memos → write-offs →
  statements → unapplied cash) with `npm run build`/`npm run lint` passing
  clean after every stage, plus the release/commission math traced by hand
  (partial payment stays Approved with correct remaining balance; second
  payment completing it flips to Released and fires commission exactly
  once; a hand-computed 56-days-past-due invoice lands in the AR Aging
  31-60 bucket as expected). NOT done in this pass, flagged as follow-ups:
  a full multi-invoice memo-application UI (the current Memo is
  intentionally single-invoice/single-bill only), and interactive
  browser click-through testing — this session's environment has no
  browser-automation tool available (per the `browser-testing` skill, this
  project has none of Playwright/Puppeteer/Cypress installed), so the UI
  paths above are unverified by an actual click-through and should get a
  manual pass before being treated as fully signed off.

## Also Closed (2026-08-25)

- **Candidate hiring/archiving workflow (HR → Candidates ATS)** — explicit
  "Hire This Candidate" / "Reject Candidate" confirm modals replace the old
  bare status-dropdown flip for those two terminal statuses (Applied/
  Interviewing/Offer_Extended still change via the dropdown). Hire modal
  (hire_date, position_title) calls the rewritten `hireCandidate()`
  (`src/lib/employeesApi.js`) — now also moves the candidate's documents to
  the new employee record, writes a `StatusHistoryEntry`, and opens the new
  employee's profile on success. Reject modal (reason dropdown + "Other"
  free text, "Keep Documents" switch) calls the new `rejectCandidate()`,
  same file. 2 new entities: `candidate_documents` (resume/application/
  cover letter/other, uploaded per-candidate via the new
  `HiringDocumentsPanel.jsx`, blobs in the new `hiringDocumentStore.js`
  IndexedDB store per standing rule 4 — not localStorage, unlike the older
  `employee_documents`/`ComplianceDocumentCenter.jsx` pattern) and
  `employee_hiring_documents` (landing spot for the moved documents, shown
  alongside `ComplianceDocumentCenter` on `EmployeeProfileDialog.jsx`'s
  Documents tab). `moveCandidateDocumentsToEmployee`/
  `deleteAllCandidateDocuments` (`src/lib/hiringDocumentsApi.js`) do the
  actual move-on-hire / delete-on-reject-without-keep. New read-only
  "Candidate Archive" tab on `/human-resources` lists rejected candidates
  (name/position/rejected date/reason/View Documents); rejected candidates
  no longer show in the working ATS pipeline list. `candidate_profiles`
  gained `hire_date`/`rejection_date`/`rejection_reason` and — along with
  the 2 new entities — was added to `TENANT_SCOPED_ENTITIES`
  (`candidate_profiles` itself was missing from that list before this,
  a pre-existing company_id-scoping gap this closed as a side effect).
  Global Search gained a `candidates` category (HR roles only, matching
  ATS/Archive access), searching name/email/position across every status
  including archived ones.

- **ACH integration (Admin → Integrations)** — configuration/logging layer
  only, per the standing "no real backend" constraint — NOT a real bank/ACH
  processor integration; the actual webhook handlers/batch file
  generation/authentication are deferred to the VPS phase. 4 new entities:
  `BankIntegrationConfig` (admin-only ACH setup — bank name, API
  key/endpoint, company routing/account number, test mode, "Verify API
  Connection" simulated test — `AchConfigPanel.jsx`, mounted into the
  existing `IntegrationsGateway.jsx` alongside the API credential cards),
  `EmployeeBankAccount` (HR-managed, one active primary per employee,
  non-cryptographic obfuscation via `hrSecurity.js`'s new
  `obscureSecret`/`revealSecret` aliases — managed at `/payroll/setup`'s new
  "Direct Deposit" tab, `DirectDepositPanel.jsx`; employee's own view in
  EmployeeCenter.jsx's Profile tab is masked/read-only with a "Request
  Change" notification, mirroring the existing `requestInfoUpdate` pattern —
  never a self-service edit), `AchOutgoing` (payroll → bank; created
  automatically in `PayrollRunPanel.jsx`'s `handleLock` for every employee
  with `employees.direct_deposit_enabled` and an active bank account, one
  row per employee at net pay — guarded against duplicate creation on a
  reopen→re-lock cycle), `AchIncoming` (bank → AR; manual log entry in
  Accounting.jsx's new "Incoming ACH" sub-tab under Bank & Cash,
  `IncomingAchPanel.jsx` — auto-matches to a `purchase_orders` row by exact
  vendor name + amount only, never on amount alone; anything else lands in
  an "Unmatched ACH Deposits" widget with an Assign action (PO/Invoice/
  Customer/Custom) and a role-broadcast `Notification` to
  finance_department/controller/president/ceo via the new
  `src/lib/achEngine.js`). CSV reconciliation export on both the outgoing
  (admin panel) and incoming (Accounting panel) sides via the existing
  `csvExport.js` helper. Bank credential/account-number fields all match
  the existing `AUDIT_SENSITIVE_FIELD_PATTERN` naming convention so they're
  automatically excluded from `AuditLog`.

- **Time & Material project type** — `Bid.pricing_type`/`Project.pricing_type`
  (`fixed_price` | `time_and_material`, carried over on bid-won conversion in
  `createProjectFromWonBid`). 5 new entities: `TmLaborRate` (company-wide
  shop rates by position, effective-dated history, admin-managed at
  `/admin/tm-labor-rates` — mirrors `SalesmanRatesAdmin.jsx`'s pattern),
  `TmLaborEstimateLineItem`, `TmMaterialLineItem`, `TmSubcontractorLineItem`
  (estimate-side, bid_id-scoped), `TmMaterialUsage` (project-side actuals,
  posts `JobCostLedgerEntry` cost_class `MAT` guarded by `job_cost_posted`).
  Deliberately does NOT post a second `LAB` job-cost entry — actual labor
  cost keeps flowing through the existing payroll-period posting
  (`Payroll.jsx`); `TmLaborRate` is a customer bill rate, computed on the fly
  against `TimeEntry.hours` via new `src/lib/tmEngine.js`, never written to
  the ledger. Subcontractor actuals reuse the existing PO→job-cost wiring
  from commit `38ff5bc` entirely (`TmSubcontractorLineItem.purchase_order_id`
  just links to it — no new posting path). New `TmEstimateWorksheet.jsx` tab
  on `BidDetail.jsx` (shown instead of the fixed-price takeoff tabs when
  `pricing_type` is T&M) and `TmTrackingPanel.jsx` tab on `ProjectDetail.jsx`
  (labor/material/sub variance, material usage logging, PO linking).
  `InvoiceReceivableDetailModal`'s create/edit flow (in `Accounting.jsx`)
  gained a "Generate from Actuals" T&M billing mode
  (`InvoiceReceivable.billing_type`) alongside the existing SOV flow.
  Markup %: `Company.default_tm_markup_percentage` (Admin > Company
  Settings) pre-fills `Bid.tm_markup_percentage`, editable per bid/project.
  No demo seed data added for the new entities — matches the existing
  precedent that newer entities (`EmployeePayRate`, `SalesmanCommissionRate`)
  aren't seeded either.

- **Immutable field-level audit trail** — `AuditLog` (already existed as a
  hand-written event log — see AuditLog.jsonc) extended rather than
  replaced with a generic `action`/`field_name`/`old_value`/`new_value`/
  `change_summary`/`is_deleted` shape. Every `db.entities.*.create/update/
  delete/updateMany/bulkCreate` call across the WHOLE app now auto-writes
  AuditLog rows via `buildAuditLogEntries`/`persist()` in
  `src/api/localData.js` — one row per changed field on update, one row
  per populated field on create, one summary row (sanitized full-record
  snapshot) on delete. Excluded from auto-logging: `AuditLog`/
  `FailedAccessLog`/`SystemAuditEvent` themselves (recursion) and
  `UserSessionLog` (60s heartbeat churn would flood the ~5MB localStorage
  quota with zero audit value — see the comment above
  `AUDIT_EXCLUDED_ENTITIES`). Passwords/SSNs/PINs/tokens/secrets are never
  written, even redacted (`AUDIT_SENSITIVE_FIELD_PATTERN`). AuditLog rows
  are write-once — `update()` only permits `{is_deleted, delete_reason}`,
  `delete()` always throws — and are now tenant-scoped
  (`TENANT_SCOPED_ENTITIES`), which they were NOT before this change (a
  real cross-tenant leak this closed as a side effect). A 1-year retention
  purge runs on every app load (`purgeExpiredAuditLogs`, inside
  `migrateStore`) and logs itself to the new `SystemAuditEvent` entity.
  New `FailedAccessLog` entity captures failed logins (both
  `loginViaEmailPassword` and `loginViaEmployeePin`) and permission
  denials; only wired for auth failures and the new Audit Trail page
  itself, NOT retrofitted across every existing role-gated page (that's
  the pre-existing "Accounting tab-level permissions not enforced" gap
  below — out of scope here). New `/audit-trail` page (admin/super_admin
  only, gated the same way `Admin.jsx` is): filters (date range, entity
  type, user, action, entity ID), CSV export, drill-down detail dialog
  with a soft-delete action, and four breakdown cards (most-changed
  records, top changers this month, deletions by entity type, payroll
  changes in the current open/processing `PayPeriod`). The old
  `AuditLogViewer.jsx`/Admin.jsx "Audit Logs" tab was removed and replaced
  with a nav link to `/audit-trail` rather than kept as a second, weaker
  audit UI.

## Foundation Software Gaps — Closed

- Subcontract management
- Equipment job costing
- Certified payroll tracking
- Payroll

## Also Closed

- Payroll nav group + hours-at-a-glance view
- HR section rebuild (add-employee wizard, employee files/disciplinary
  storage, interview scheduling + widgets calendar hook, application PDF
  export/print)
- Equipment rental (PO column linked to PurchaseOrderDetailModal,
  PO-vendor-mismatch hard block w/ accounting-only override, asset edit
  path, off-rent overdue flags, rental burn vs PO)
- Equipment maintenance (PM-due reset-on-service fix, repair drill-down,
  job cost + AP bill posting)
- Parts/bolts/embeds + per-part yield tracking added to PieceMark (stock
  qty calc, bolt-vs-inventory comparison, pieces<->PieceMark FK bridge via
  piece_mark_id)
- Jobsite Receiving tab in Field Operations (erector-facing per-piece
  check-in, phase-broken-out tally, field rejections, inbound loads —
  additive to existing Yard Scanning master-receipt flow, not a
  replacement)
- Legacy shipping system cleanup — consolidated onto `loads` + `load_items`
  + `shipping_manifests` only. Removed `PieceMark.shipping_load_id` +
  `shipping_loads` (Shipping.jsx's Trailer Matrix tab, ProjectManagement.jsx's
  shipping form, and the dashboard shipments widget all touched it). A
  one-time `migrateLegacyShippingLoads` migration in `src/api/localData.js`
  folds any pre-existing legacy records/assignments forward on load rather
  than dropping them.
- Termination access-revocation cascade — `src/lib/employeeAuth.js`'s
  `isEmployeeActive()` is now checked by every employee-linked login path
  (kiosk PIN, Employee Center's manual PIN card, and `db.auth.me()`'s
  per-call re-validation for any already-open session). `User` accounts can
  now optionally link to an `employees` row via `employee_id` (Users.jsx's
  "Link to Employee" picker), so a portal (email/password) login is also
  revoked the instant that linked employee is terminated — not just kiosk
  access. `TerminationPanel.jsx` writes a `StatusHistoryEntry` on both
  termination ("Access Revoked") and the new Reinstate Employee action
  ("Access Restored"), and a forced logout mid-session shows "Your account
  has been deactivated. Please contact HR." on next auth check (route change
  or the existing 60s heartbeat). Kiosk-only nav/UI (NavBar's hidden groups,
  Employee Center's "Exit Terminal" button) now keys off an explicit
  `is_kiosk_pin_session` flag rather than employee_id presence, since
  employee_id no longer implies a shared shop-floor terminal.
- Kiosk/timeclock PIN scheme changed from a derived 5-digit formula to the
  employee's own last-4 SSN, entered directly as a 4-digit PIN (see
  `src/lib/pinFormula.js`'s security caveat). Demo seed employees now have
  distinct `ssn_last4` values, which also fixes the PIN-collision bug below.
- Sales & Commission system — 5 new entities (`SalesCommissionConfig`,
  `SalesmanCommissionRate`, `ProjectCommission`, `ProjectCommissionPayment`,
  `SalesCommissionPayout`) plus `src/lib/commissionEngine.js`
  (`calculateProjectCommission`, `triggerCommissionOnPayment`,
  `queueCommissionsForPayroll`). Admin config at `/admin/commission-setup`
  (profit %/bid amount %/flat rate, admin-only) and per-salesman rate
  history at `/admin/salesman-rates` (admin/payroll_admin/hr_admin), mirroring
  `EmployeePayRate`'s effective-dated-history convention. `employees.is_salesman`
  and `Bid.salesman_id`/`Project.salesman_id` added — salesman assigned on the
  bid (`BidDetail.jsx`, next to Estimator) and carried onto the won project.
  Wired end-to-end: `Accounting.jsx` triggers commission on an
  `InvoiceReceivable` payment-status flip to Released; `PayrollRunPanel.jsx`
  sweeps queued payouts into a run as `PayrollAdjustment` rows
  (`adjustment_type: 'commission'`, new GL-mappable cost type) when the run is
  created, and flips payouts/payments to `paid_out` when the run locks.
- Salesman Dashboard + RFI/CO/Addenda notification routing — new
  `salesman` BUILTIN_ROLE and `sales` company add-on module key, route
  `/sales/dashboard` (`src/pages/SalesDashboard.jsx`), 7 toggleable widgets
  (`src/components/sales/*Widget.jsx`, data helpers in
  `src/lib/salesDashboardData.js`): Sales Pipeline, My Active Projects
  (issues = pieces.workflow_status 'Rejected', open RFIs, Failed QA —
  pieces has no distinct "rework" state), Commission YTD (reuses
  `commissionEngine.js`'s `getSalesmanCommissionSummary`), Recent RFIs,
  Change Orders, Addenda/Bulletins (new `ProjectBulletin` entity — no
  addendum/bulletin entity existed before this), Quick Stats. Admin sets
  default widgets + `allow_salesmen_see_pipeline` in Commission Setup;
  each salesman's own on/off + refresh-rate choice persists via the
  existing `page_layouts_json` convention (`Dashboard.jsx`'s mechanism),
  not a new entity. Admin/payroll_admin can pick any salesman to view for
  support. Notification routing lives in `src/lib/salesNotifications.js`
  (RFI created by salesman → PM/QA/Shop/Estimating; by anyone else →
  salesman; CO marked "received from customer" → PM/Estimating; bulletin
  → PM/Shop/salesman) — extends the existing `Notification` entity
  (`entity_type`/`entity_id`/`creator_id` added) rather than a new one;
  `RFI.created_by_role`/`pending_salesman_response` and
  `change_orders.received_from_customer` added to drive it. `TopBar.jsx`'s
  notification bell is now clickable (marks read, navigates via `link`) —
  previously dead. Real-time cross-session toast delivery is not possible
  here (no backend/push) — a notification is created and visible on next
  load/navigation, not pushed live into an already-open other session.

## Given As Prompts — Not Yet Confirmed Landed

Verify these actually pushed and passed build/lint before treating as
closed:

- AI quote-to-PO reader + receiving kiosk one-click checkbox + fixed
  manual PO creation to generate real line items + expanded demo PO data
- AI invoice reader for VendorBill creation (feeds existing
  `runThreeWayMatch`, does not replace it)
- AI-drafted RFI responses (uses existing `ai_generated` flag, steel-
  expert prompt persona)
- AI MTR/heat-number reader at receiving (creates MillTestReport records)

## In Progress

- IRONSIGHT real-drawing-set testing (ongoing, done between other tasks)

## Queued

- **Mac flash drive chip auto-detect** (node-mac-arm64 / node-mac-x64 via
  `uname -m`)
- **RFI open/review workflow** — open individual RFIs, mark
  answered/unanswered; demo data shows status but Production+PM tab has
  no way to change it (note: distinct from the AI-drafted-response prompt
  above — that adds drafting, this adds status-change UI in a different
  tab)
- **IRONSIGHT bid link** — must be able to link a takeoff to a bid
  name/number; flagged as required for the module to function
- **Bid list 21-day flag** — bright red day-count badge in status column
  after 21+ days since bid submitted; preserve all existing status
  markers
- **Widgets panel click-outside-to-close** — currently stays open until
  page navigation
- **Super Admin employee center full access**
- **Landing page slideshow replace** — needs a real picture slideshow
- **Rigging inspection documentation** — NCCCO certifies people; OSHA
  1926.251 / ASME B30.9 covers equipment. Two separate record types;
  needs clarification before building.
- **Fab/Erect/Enterprise pack module-gating build** — module split
  largely agreed:
  - Fab only: shop-fabrication, shop-operations, shop-efficiency,
    production, inventory, quality (fab AISC content),
    receiving-kiosk, shipping*, IRONSIGHT
  - Erect only: field-operations, quality (erector AISC content)
  - Universal: core, estimating, accounting, HR, payroll, intelligence,
    shipping*, and the rest of the back office
  - Enterprise only: executive-analytics, system-integrations
  - *shipping ended up universal, not Fab-only, since erectors need
    inbound visibility — resolve this against whatever's actually
    implemented
  - Still needed: plan-vs-`enabled_modules` architecture decision (which
    one is the source of truth / which overrides which), super-admin-
    impersonation bypass of pack gating, `shop-efficiency` registration
    in `ALL_MODULES` (currently missing, which is why it's ungated today)
- **AISC Fab vs. Erector certification content split** in `Quality.jsx` —
  currently only has generic hardcoded Fab AISC cert content, no
  erector-specific section
- **AI Intelligence rework** — build a rule-based/deterministic anomaly
  engine across accounting/HR/equipment/etc. as the real-time monitor
  (see `steelos-architecture` skill: no backend exists for a truly
  always-on AI check, so detection should be rules; an LLM narrative
  layer on top is deferred to the VPS)
- **QR scan tie-in for piece production timing** — currently the
  employee types the piece mark manually in `EmployeeCenter.jsx`; a
  barcode-printing system already exists but nothing reads it back
- **`target_minutes` integrity fix** — currently employee-entered per
  piece, which is gameable; needs to come from a standards table instead

## Known Bugs

- `Settings.jsx` save button is fake — shows "Settings saved!" but
  persists nothing
- Accounting tab-level permissions not enforced — any role with
  `/accounting` sees Cash Management + Budget
- **`Project` vs `projects` entity split** (found while building the
  Salesman Dashboard) — two separate registered entities in
  `src/api/apiClient.js`, both seeded with the same `project-harbor` id at
  startup so they coincidentally line up for demo data. `Projects.jsx` /
  `ProjectDetail.jsx` / `RFIs.jsx` / bid-to-project auto-creation
  (`BidDetail.jsx`) all use PascalCase `Project`; `ProjectManagement.jsx`
  and `ChangeOrders.jsx` (the Change Order Hub) use lowercase `projects`.
  A project created going forward via a won bid exists in `Project` only,
  so it will not appear in the Change Order Hub's project picker or
  `ProjectManagement.jsx` until this is reconciled. Not fixed as part of
  the commission/sales-dashboard work — too large/risky a refactor to
  bundle into that scope.

## Deferred — Needs Real Backend/VPS

- File sharing / cloud storage
- VPS setup (unlocks ADP sync + AI proxy + file storage together)
