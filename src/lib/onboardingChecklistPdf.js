import { jsPDF } from 'jspdf';
import { PDF_MARGIN_MM, PDF_PAGE_FORMAT } from '@/lib/pdfLayout';
import { downloadPdfBlob } from '@/lib/pdfDownload';
import { PACK_LABELS } from '@/lib/modulePacks';
import {
  ONBOARDING_SECTIONS, OWNER_LABELS, KIND_LABELS, STATUS_OPTIONS,
  itemState, onboardingProgress, itemInPlan, addedByUpgrade,
} from '@/lib/onboardingChecklist';

const STATUS_LABEL = Object.fromEntries(STATUS_OPTIONS.map((o) => [o.value, o.label]));
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString() : '');
const fileSafe = (s) => String(s || 'Company').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');

// A SteelOS internal document (not the customer's letterhead): the
// onboarding checklist for one company, as the Super Admin page shows it.
// `visible(item)` limits it to the page's current filter; `filterLabel`
// names that filter in the header.
export function generateOnboardingChecklistPdf({ company, visible = () => true, filterLabel = '' }) {
  const doc = new jsPDF({ format: PDF_PAGE_FORMAT });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = PDF_MARGIN_MM;
  const maxWidth = pageWidth - marginX * 2;
  const textX = marginX + 7; // room for the checkbox
  const textWidth = pageWidth - textX - marginX - 34; // room for the status column
  const progress = onboardingProgress(company);
  const today = new Date().toLocaleDateString();

  const footer = () => {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i += 1) {
      doc.setPage(i);
      doc.setFontSize(7);
      doc.setTextColor(120);
      doc.text(`SteelOS onboarding — ${company?.name || ''}`, marginX, pageHeight - 6);
      doc.text(`Page ${i} of ${pages}`, pageWidth - marginX, pageHeight - 6, { align: 'right' });
      doc.setTextColor(0);
    }
  };
  const ensureRoom = (y, needed) => (y + needed > pageHeight - 14 ? (doc.addPage(), 16) : y);

  // Header
  doc.setFont(undefined, 'bold');
  doc.setFontSize(16);
  doc.text('SteelOS Onboarding Checklist', marginX, 18);
  doc.setFontSize(12);
  doc.text(company?.name || '', marginX, 25);
  doc.setFont(undefined, 'normal');
  doc.setFontSize(9);
  const started = company?.onboarding?.started_at ? `Started ${fmtDate(company.onboarding.started_at)}` : 'Not started yet';
  doc.text(`${progress.done} of ${progress.total} done (${progress.pct}%)  •  ${started}  •  Printed ${today}`, marginX, 31);
  doc.text(`Plan: ${PACK_LABELS[company?.subscription_plan] || 'All modules (legacy plan)'}${filterLabel ? `  •  Showing: ${filterLabel}` : ''}`, marginX, 36);
  // Progress bar
  const barY = 39;
  doc.setDrawColor(180);
  doc.setFillColor(235, 235, 235);
  doc.rect(marginX, barY, maxWidth, 2.5, 'F');
  doc.setFillColor(34, 160, 80);
  if (progress.pct) doc.rect(marginX, barY, (maxWidth * progress.pct) / 100, 2.5, 'F');
  let y = barY + 10;

  ONBOARDING_SECTIONS.forEach((section) => {
    const inPlan = section.items.filter((i) => itemInPlan(company, i));
    const items = inPlan.filter(visible);
    if (!items.length) return;
    const doneCount = inPlan.filter((i) => itemState(company, i.key).status === 'done').length;
    y = ensureRoom(y, 20);
    doc.setFillColor(240, 242, 245);
    doc.rect(marginX, y - 4.5, maxWidth, 7, 'F');
    doc.setFont(undefined, 'bold');
    doc.setFontSize(10.5);
    doc.text(section.title, marginX + 2, y);
    doc.setFont(undefined, 'normal');
    doc.setFontSize(8);
    doc.text(`${doneCount}/${inPlan.length} done`, pageWidth - marginX - 2, y, { align: 'right' });
    y += 8;

    items.forEach((item) => {
      const st = itemState(company, item.key);
      doc.setFontSize(8);
      const howLines = doc.splitTextToSize(item.how || '', textWidth);
      const upgrade = addedByUpgrade(company, item.key);
      const extra = [
        upgrade ? { text: `Added with the upgrade to ${PACK_LABELS[upgrade.plan] || upgrade.plan} on ${fmtDate(upgrade.at)}` } : null,
        item.provides ? { text: `Get from the customer: ${item.provides}` } : null,
        item.codeWork ? { text: `Needs code work first: ${item.codeWork}`, warn: true } : null,
        st.notes ? { text: `Notes: ${st.notes}` } : null,
      ].filter(Boolean).flatMap((e) => doc.splitTextToSize(e.text, textWidth).map((line) => ({ line, warn: !!e.warn })));
      const needed = 6 + howLines.length * 3.6 + extra.length * 3.6 + 4;
      y = ensureRoom(y, needed);

      // Checkbox
      doc.setDrawColor(90);
      doc.setLineWidth(0.3);
      doc.rect(marginX + 1, y - 3, 3.6, 3.6);
      if (st.status === 'done') {
        doc.setLineWidth(0.6);
        doc.line(marginX + 1.7, y - 1.2, marginX + 2.6, y - 0.1);
        doc.line(marginX + 2.6, y - 0.1, marginX + 4.1, y - 2.6);
      } else if (st.status === 'na') {
        doc.setLineWidth(0.4);
        doc.line(marginX + 1, y + 0.6, marginX + 4.6, y - 3);
      }
      doc.setLineWidth(0.2);

      // Title + tags
      doc.setFont(undefined, 'bold');
      doc.setFontSize(9.5);
      doc.text(doc.splitTextToSize(item.label, textWidth)[0], textX, y);
      doc.setFont(undefined, 'normal');
      // Status column
      doc.setFontSize(8.5);
      doc.text(STATUS_LABEL[st.status] || 'Not started', pageWidth - marginX, y, { align: 'right' });
      if (st.status === 'done' && st.done_at) {
        doc.setFontSize(7);
        doc.setTextColor(100);
        const who = [fmtDate(st.done_at), ...(st.done_by ? doc.splitTextToSize(st.done_by, 32) : [])];
        doc.text(who, pageWidth - marginX, y + 3.6, { align: 'right' });
        doc.setTextColor(0);
      }
      y += 4;
      doc.setFontSize(7.5);
      doc.setTextColor(90);
      doc.text(`${OWNER_LABELS[item.owner]}  •  ${KIND_LABELS[item.kind]}`, textX, y);
      doc.setTextColor(0);
      y += 4;
      doc.setFontSize(8);
      howLines.forEach((line) => { doc.text(line, textX, y); y += 3.6; });
      extra.forEach(({ line, warn }) => {
        if (warn) doc.setTextColor(170, 100, 0);
        doc.text(line, textX, y);
        doc.setTextColor(0);
        y += 3.6;
      });
      y += 1;
      doc.setDrawColor(225);
      doc.line(textX, y, pageWidth - marginX, y);
      y += 5;
    });
    y += 2;
  });

  footer();
  const blob = doc.output('blob');
  const filename = `Onboarding-Checklist-${fileSafe(company?.name)}-${new Date().toISOString().slice(0, 10)}.pdf`;
  downloadPdfBlob(blob, filename);
  return { blob, filename };
}
