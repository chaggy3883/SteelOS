// The SteelOS logo drawn as vectors into a jsPDF doc (no image file): the
// blue rounded square with the stacked-layers mark (same as the app's top
// bar, lucide "Layers") and the "Steel" + "OS" wordmark. Crisp at any label
// size and on any printer. Units are whatever the doc uses.

const BRAND_BLUE = [18, 101, 202]; // --primary (214 84% 43%)

// Draws with its right edge at `right` and bottom at `bottom`, `h` tall.
// Returns the width used.
export function drawSteelOSLogo(doc, { right, bottom, h }) {
  const fontPt = h * (doc.internal.scaleFactor || 72) * 0.78;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontPt);
  const steelW = doc.getTextWidth('Steel');
  const osW = doc.getTextWidth('OS');
  const gap = h * 0.22;
  const w = h + gap + steelW + osW;
  const x = right - w;
  const y = bottom - h;

  // Rounded blue square
  doc.setFillColor(...BRAND_BLUE);
  doc.roundedRect(x, y, h, h, h * 0.2, h * 0.2, 'F');

  // Stacked layers mark: a diamond on top, two chevrons under it.
  const cx = x + h / 2;
  const s = h * 0.32; // half-width
  const t = h * 0.16; // half-height of the diamond
  const top = y + h * 0.3;
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(h * 0.07);
  doc.setLineJoin?.('round');
  doc.setLineCap?.('round');
  doc.lines([[s, t], [-s, t], [-s, -t], [s, -t]], cx, top - t, [1, 1], 'S', true);
  [0.2, 0.36].forEach((dy) => {
    const yy = top + h * dy;
    doc.line(cx - s, yy, cx, yy + t);
    doc.line(cx, yy + t, cx + s, yy);
  });

  // Wordmark
  const baseline = bottom - h * 0.2;
  doc.setTextColor(20, 20, 20);
  doc.text('Steel', x + h + gap, baseline);
  doc.setTextColor(...BRAND_BLUE);
  doc.text('OS', x + h + gap + steelW, baseline);
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  return w;
}
