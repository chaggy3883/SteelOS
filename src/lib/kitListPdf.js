import { jsPDF } from 'jspdf';
import { generateLabelQrDataUrl } from '@/lib/labelQr';
import { kitTagValues } from '@/lib/kitList';
import { drawSteelOSLogo } from '@/lib/steelosLogoPdf';
import { normalizeKitTagSettings } from '@/lib/pieceLabelSettings';

// Kit List tags for the label printer: one tag per PDF page at the company's
// kit tag size (Admin → Piece Labels → Kit List tag, 4" x 3" by default).
// Layout: assembly mark + "KIT LIST" and the job number across the top, the
// main member's shape | size | grade | length | sequence | work package
// under it, the parts list (mark, each (total), description, length) with
// the kit's own QR code beside it, and "Pulled | when | who" + the print
// time along the bottom with the SteelOS logo in the bottom-right corner.

const PT = 72;

function fit(doc, text, startPt, widthIn, minPt = 4.5) {
  let pt = startPt;
  doc.setFontSize(pt);
  while (pt > minPt && doc.getTextWidth(text) > widthIn) {
    pt -= 0.25;
    doc.setFontSize(pt);
  }
  return pt;
}

// Cuts text to fit widthIn at the current font, with an ellipsis.
function clip(doc, text, widthIn) {
  let t = String(text || '');
  if (doc.getTextWidth(t) <= widthIn) return t;
  while (t.length > 1 && doc.getTextWidth(`${t}…`) > widthIn) t = t.slice(0, -1);
  return `${t}…`;
}

async function drawKitTag(doc, kit, ctx, s) {
  const W = s.width_in;
  const H = s.height_in;
  const v = kitTagValues(kit, ctx);
  const m = Math.min(0.14, Math.min(W, H) * 0.045);
  const x0 = m;
  const xr = W - m;
  const w = xr - x0;
  const unit = Math.min(W / 4, H / 3); // 1 at 4" x 3"

  // --- Header: MARK  KIT LIST ............ JOB# / job name
  let y = m;
  const headH = 0.36 * unit;
  doc.setFont('helvetica', 'bold');
  const rightW = w * 0.4;
  const jobPt = fit(doc, v.jobNumber || '', 11 * unit, rightW);
  doc.setFontSize(jobPt);
  doc.text(v.jobNumber || '', xr, y + headH * 0.55, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  const namePt = fit(doc, v.jobName || '', 6 * unit, rightW, 4);
  doc.setFontSize(namePt);
  doc.text(clip(doc, v.jobName, rightW), xr, y + headH * 0.55 + namePt / PT + 0.02, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  const leftW = w - rightW - 0.1;
  const markPt = fit(doc, v.mark, 20 * unit, leftW * 0.55, 8);
  doc.setFontSize(markPt);
  doc.text(v.mark, x0, y + headH * 0.8);
  const markW = doc.getTextWidth(v.mark);
  const kitPt = Math.min(14 * unit, markPt * 0.72);
  doc.setFontSize(kitPt);
  if (markW + 0.15 + doc.getTextWidth('KIT LIST') <= leftW) doc.text('KIT LIST', x0 + markW + 0.18 * unit, y + headH * 0.8);
  y += headH + 0.03;

  // --- Spec line
  doc.setFont('helvetica', 'normal');
  const specPt = fit(doc, v.spec || '', 7.5 * unit, w, 5);
  doc.setFontSize(specPt);
  doc.text(v.spec || '', x0, y + specPt / PT);
  y += specPt / PT + 0.06;
  doc.setLineWidth(0.012);
  doc.line(x0, y, xr, y);
  y += 0.06;

  // --- Footer (reserved from the bottom)
  const logoH = 0.17 * unit;
  const footerH = Math.max(logoH, 0.28 * unit) + 0.04;
  const footerTop = H - m - footerH;

  // --- Body: parts list + QR
  const bodyH = footerTop - y - 0.04;
  const qrSize = v.qr ? Math.min(1.05 * unit, bodyH - 0.14, w * 0.3) : 0;
  const listW = w - (qrSize ? qrSize + 0.1 : 0);
  if (v.qr && qrSize > 0.3) {
    const url = await generateLabelQrDataUrl(v.qr, { widthPx: Math.round(qrSize * 300) });
    const qx = xr - qrSize;
    doc.addImage(url, 'PNG', qx, y, qrSize, qrSize, undefined, 'FAST');
    doc.setFont('helvetica', 'bold');
    const capPt = fit(doc, `KIT ${v.mark}`, 6.5 * unit, qrSize, 4);
    doc.setFontSize(capPt);
    doc.text(`KIT ${v.mark}`, qx + qrSize / 2, y + qrSize + capPt / PT + 0.01, { align: 'center' });
  }

  doc.setFont('helvetica', 'bold');
  const capPt = 6.5 * unit;
  doc.setFontSize(capPt);
  doc.text(`PARTS (${v.partCount})`, x0, y + capPt / PT);
  let ry = y + capPt / PT + 0.05;
  const rowsRoom = footerTop - 0.04 - ry;
  const rowCount = Math.max(1, v.rows.length);
  const rowH = Math.min(0.17 * unit, rowsRoom / rowCount);
  const rowPt = Math.max(4.5, Math.min(7.5 * unit, rowH * PT * 0.82));
  const maxRows = Math.max(1, Math.floor(rowsRoom / Math.max(rowH, 4.5 / PT * 1.15)));
  const shown = v.rows.length > maxRows ? v.rows.slice(0, maxRows - 1) : v.rows;
  const colMark = listW * 0.16;
  const colQty = listW * 0.2;
  const colLen = listW * 0.2;
  const colDesc = listW - colMark - colQty - colLen;
  shown.forEach((r, i) => {
    const by = ry + rowH * (i + 1) - rowH * 0.22;
    doc.setFontSize(rowPt);
    doc.setFont('helvetica', 'bold');
    doc.text(clip(doc, r.mark, colMark - 0.03), x0, by);
    doc.setFont('helvetica', 'normal');
    doc.text(clip(doc, `x${r.each} (${r.total})`, colQty - 0.03), x0 + colMark, by);
    doc.text(clip(doc, r.description, colDesc - 0.04), x0 + colMark + colQty, by);
    doc.text(clip(doc, r.length, colLen), x0 + listW, by, { align: 'right' });
  });
  if (shown.length < v.rows.length) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(rowPt);
    doc.text(`+ ${v.rows.length - shown.length} more — see the assembly drawing`, x0, ry + rowH * (shown.length + 1) - rowH * 0.22);
  }
  if (!v.rows.length) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(rowPt);
    doc.text('No parts list on file for this assembly.', x0, ry + rowH * 0.8);
  }

  // --- Footer: Pulled | when | who, Printed …, logo bottom-right
  doc.setLineWidth(0.012);
  doc.line(x0, footerTop, xr, footerTop);
  const logoW = drawSteelOSLogo(doc, { right: xr, bottom: H - m, h: logoH });
  const textW = w - logoW - 0.12;
  doc.setFont('helvetica', 'bold');
  const pulledPt = fit(doc, v.pulledText, 7 * unit, textW, 4.5);
  doc.setFontSize(pulledPt);
  doc.text(v.pulledText, x0, footerTop + 0.04 + pulledPt / PT);
  doc.setFont('helvetica', 'normal');
  const printedPt = Math.max(4.5, 5.5 * unit);
  doc.setFontSize(printedPt);
  doc.text(v.printedText, x0, H - m - 0.01);
}

// One page per kit. kits: groupKits(...) output. Returns { doc, blob, filename }.
export async function buildKitListPdf({ kits, project, sequenceAreas, settings, pulled = null, printedAt }) {
  const s = normalizeKitTagSettings(settings);
  const orientation = s.width_in >= s.height_in ? 'l' : 'p';
  const doc = new jsPDF({ unit: 'in', format: [s.width_in, s.height_in], orientation });
  for (let i = 0; i < kits.length; i += 1) {
    if (i > 0) doc.addPage([s.width_in, s.height_in], orientation);
    await drawKitTag(doc, kits[i], { project, sequenceAreas, pulled, printedAt }, s);
  }
  const job = String(project?.project_number || 'kits').replace(/[^A-Za-z0-9_-]/g, '');
  return { doc, blob: doc.output('blob'), filename: `Kit-List-Tags-${job}-${kits.length}.pdf` };
}
