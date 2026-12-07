import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ClosetDetailsReport } from '../domain/closetDetailsReport';

function sanitizeFilename(name: string): string {
  const cleaned = (name || 'closet')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'closet';
}

function getNextY(doc: jsPDF, fallbackY: number): number {
  const lastTable = (doc as any).lastAutoTable;
  if (lastTable && typeof lastTable.finalY === 'number') {
    return lastTable.finalY + 8;
  }
  return fallbackY;
}

/**
 * Build a vector PDF document containing Closet Details (no pricing):
 * header info, selected materials, cabinets list, and custom parts list.
 */
export function createClosetDetailsPdfDocument(report: ClosetDetailsReport): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const marginX = 14;
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(30, 58, 138); // Sierra blue header accent
  doc.text('Closet Details', marginX, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Closet Name: ${report.closetName}`, marginX, 26);
  doc.text(`Order ID: ${report.orderId}`, marginX, 31);
  doc.text(`Generated: ${report.generatedAt}`, pageWidth - marginX, 26, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(marginX, 35, pageWidth - marginX, 35);

  let cursorY = 41;

  // Selected Materials Summary (if present)
  if (report.materials.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Selected Materials', marginX, cursorY);

    autoTable(doc, {
      startY: cursorY + 3,
      margin: { left: marginX, right: marginX },
      head: [['Material Type', 'Selection']],
      body: report.materials.map((m) => [m.label, m.value]),
      theme: 'grid',
      headStyles: {
        fillColor: [232, 237, 245],
        textColor: [30, 58, 138],
        fontStyle: 'bold',
        fontSize: 9.5,
      },
      bodyStyles: {
        fontSize: 9,
        textColor: [30, 41, 59],
      },
      columnStyles: {
        0: { cellWidth: 55, fontStyle: 'bold' },
        1: { cellWidth: 'auto' },
      },
    });

    cursorY = getNextY(doc, cursorY + 20);
  }

  // Cabinets Section (First)
  const totalCabinetQty = report.cabinets.reduce((sum, row) => sum + row.quantity, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Cabinets (${totalCabinetQty} ${totalCabinetQty === 1 ? 'item' : 'items'})`,
    marginX,
    cursorY,
  );

  if (report.cabinets.length > 0) {
    autoTable(doc, {
      startY: cursorY + 3,
      margin: { left: marginX, right: marginX },
      head: [['Qty', 'Item Code', 'Description']],
      body: report.cabinets.map((c) => [String(c.quantity), c.code, c.description]),
      theme: 'grid',
      headStyles: {
        fillColor: [232, 237, 245],
        textColor: [30, 58, 138],
        fontStyle: 'bold',
        fontSize: 9.5,
      },
      bodyStyles: {
        fontSize: 9,
        textColor: [30, 41, 59],
      },
      columnStyles: {
        0: { cellWidth: 16, halign: 'center' },
        1: { cellWidth: 42, fontStyle: 'bold' },
        2: { cellWidth: 'auto' },
      },
    });
    cursorY = getNextY(doc, cursorY + 20);
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No cabinets in this closet design.', marginX, cursorY + 6);
    cursorY += 13;
  }

  // Custom Parts Section (Second)
  const totalPartsQty = report.customParts.reduce((sum, row) => sum + row.quantity, 0);
  if (cursorY > doc.internal.pageSize.getHeight() - 35) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Custom Parts (${totalPartsQty} ${totalPartsQty === 1 ? 'item' : 'items'})`,
    marginX,
    cursorY,
  );

  if (report.customParts.length > 0) {
    autoTable(doc, {
      startY: cursorY + 3,
      margin: { left: marginX, right: marginX },
      head: [['Qty', 'Part Code / Name', 'Description']],
      body: report.customParts.map((p) => [String(p.quantity), p.code, p.description]),
      theme: 'grid',
      headStyles: {
        fillColor: [232, 237, 245],
        textColor: [30, 58, 138],
        fontStyle: 'bold',
        fontSize: 9.5,
      },
      bodyStyles: {
        fontSize: 9,
        textColor: [30, 41, 59],
      },
      columnStyles: {
        0: { cellWidth: 16, halign: 'center' },
        1: { cellWidth: 42, fontStyle: 'bold' },
        2: { cellWidth: 'auto' },
      },
    });
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No custom parts in this closet design.', marginX, cursorY + 6);
  }

  return doc;
}

export function downloadClosetDetailsPdf(report: ClosetDetailsReport): string {
  const doc = createClosetDetailsPdfDocument(report);
  const filename = `${sanitizeFilename(report.closetName)}-closet-details.pdf`;
  doc.save(filename);
  return filename;
}
