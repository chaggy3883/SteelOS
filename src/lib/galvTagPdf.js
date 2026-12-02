import { jsPDF } from 'jspdf';
import { generateLabelQrDataUrl } from '@/lib/labelQr';
import { galvTagCodes } from '@/lib/galvanizing';
import { normalizeGalvTagSettings } from '@/lib/pieceLabelSettings';
import { drawSteelOSLogo } from '@/lib/steelosLogoPdf';

// Galvanized QR Labels (kettle tags) as a PDF — one tag per page at the
// company's kettle tag size (Admin → Piece Labels, 3" x 1.5" by default), for
// a kettle tag printer that prints through a Windows driver. A LabeLase-style
// printer that uses its own software takes the CSV instead (galvCsvRows).
//
// The QR is the piece's own code (the same as its sticker), or that code +
// "-U##" for each small part, so the piece scans the same after the zinc bath.
// Big, high-contrast text: job number, piece mark, part n of N, serial,
// sequence and weight.

const PT = 72;

function fit(doc, text, startPt, widthIn, minPt = 4.5) {
  let pt = startPt;
  doc.setFontSize(pt);
  while (pt > minPt && doc.getTextWidth(String(text)) > widthIn) {
    pt -= 0.25;
    doc.setFontSize(pt);
  }
  return pt;
}

async function drawTag(doc, pm, tag, project, s) {
  const W = s.width_in;
  const H = s.height_in;
  const m = Math.min(0.1, Math.min(W, H) * 0.06);
  const qr = Math.min(H - m * 2, W * 0.42);
  if (tag.code) {
    const url = await generateLabelQrDataUrl(tag.code, { widthPx: Math.round(qr * 300) });
    doc.addImage(url, 'PNG', m, (H - qr) / 2, qr, qr, undefined, 'FAST');
  }
  const x = m + qr + 0.08;
  const w = W - x - m;
  let y = m;

  // Job number
  doc.setFont('helvetica', 'bold');
  const job = project?.project_number || project?.name || '';
  const jobPt = fit(doc, job, 9 * (H / 1.5), w, 5);
  doc.setFontSize(jobPt);
  y += jobPt / PT;
  doc.text(job, x, y);

  // Piece mark (largest)
  const mark = pm.piece_mark || '';
  const markPt = fit(doc, mark, 22 * (H / 1.5), w, 8);
  doc.setFontSize(markPt);
  y += markPt / PT + 0.02;
  doc.text(mark, x, y);

  // Part n of N (small parts)
  doc.setFont('helvetica', 'bold');
  if (tag.unit) {
    const unitText = `PART ${tag.unit} OF ${tag.of}`;
    const pt = fit(doc, unitText, 9 * (H / 1.5), w, 5);
    doc.setFontSize(pt);
    y += pt / PT + 0.03;
    doc.text(unitText, x, y);
  }

  // Serial | Seq | weight
  doc.setFont('helvetica', 'normal');
  // Weight only on a one-tag piece (a small part's stored weight may be the
  // whole lot's, so it isn't split across part tags).
  const weight = !tag.unit && Number(pm.weight_lbs) > 0 ? `${Math.round(Number(pm.weight_lbs)).toLocaleString()} LBS` : '';
  const line = [pm.serial_number, pm.sequence ? `SEQ ${pm.sequence}` : '', weight].filter(Boolean).join(' | ');
  if (line) {
    const pt = fit(doc, line, 7 * (H / 1.5), w, 4.5);
    doc.setFontSize(pt);
    y += pt / PT + 0.04;
    doc.text(line, x, y);
  }

  // GALV + logo along the bottom
  const logoH = Math.min(0.14, H * 0.1);
  const logoW = drawSteelOSLogo(doc, { right: W - m, bottom: H - m, h: logoH });
  doc.setFont('helvetica', 'bold');
  const galvPt = fit(doc, 'GALVANIZE', 7 * (H / 1.5), Math.max(0.3, w - logoW - 0.06), 4.5);
  doc.setFontSize(galvPt);
  doc.text('GALVANIZE', x, H - m - 0.01);
}

// pieceMarks: PieceMarks to tag (one page per tag). Returns { doc, blob, filename, tagCount }.
export async function buildGalvTagsPdf({ pieceMarks, projectsById = new Map(), settings }) {
  const s = normalizeGalvTagSettings(settings);
  const orientation = s.width_in >= s.height_in ? 'l' : 'p';
  const doc = new jsPDF({ unit: 'in', format: [s.width_in, s.height_in], orientation });
  let count = 0;
  for (const pm of pieceMarks) {
    for (const tag of galvTagCodes(pm)) {
      if (count > 0) doc.addPage([s.width_in, s.height_in], orientation);
      await drawTag(doc, pm, tag, projectsById.get(pm.project_id), s);
      count += 1;
    }
  }
  return { doc, blob: doc.output('blob'), filename: `Galvanized-QR-Labels-${count}.pdf`, tagCount: count };
}
