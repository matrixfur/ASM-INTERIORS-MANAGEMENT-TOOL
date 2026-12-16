import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { format } from "date-fns";
import defaultAsmLogo from "@/assets/asm-logo.jpg";

let cachedLogoImg: HTMLImageElement | null = null;
if (typeof Image !== "undefined") {
  cachedLogoImg = new Image();
  cachedLogoImg.src = defaultAsmLogo;
}

export interface ExportColumn<T> {
  header: string;
  accessor: (row: T) => string | number;
}

export function exportToExcel<T>(
  title: string,
  filenamePrefix: string,
  columns: ExportColumn<T>[],
  rows: T[]
) {
  const sheetData = rows.map((row) => {
    const obj: Record<string, string | number> = {};
    for (const col of columns) {
      obj[col.header] = col.accessor(row);
    }
    return obj;
  });

  const worksheet = XLSX.utils.json_to_sheet(sheetData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, title.slice(0, 31));
  const stamp = format(new Date(), "yyyy-MM-dd");
  XLSX.writeFile(workbook, `ASM_INTERIORS_${filenamePrefix}_${stamp}.xlsx`);
}

export function exportToPdf<T>(
  title: string,
  subtitle: string,
  filenamePrefix: string,
  columns: ExportColumn<T>[],
  rows: T[],
  summaryLines: Array<{ label: string; value: string }> = []
) {
  const doc = new jsPDF({ orientation: columns.length > 6 ? "landscape" : "portrait" });

  // ASM INTERIORS branded jet-black & electric cobalt blue header banner
  doc.setFillColor(9, 9, 12);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 28, "F");

  doc.setFillColor(10, 27, 255);
  doc.rect(0, 28, doc.internal.pageSize.getWidth(), 1.8, "F");

  let textStartX = 14;
  if (cachedLogoImg && cachedLogoImg.complete && cachedLogoImg.naturalWidth > 0) {
    try {
      doc.addImage(cachedLogoImg, "JPEG", 14, 4, 20, 20);
      textStartX = 38;
    } catch {
      textStartX = 14;
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text("ASM INTERIORS", textStartX, 13);

  doc.setTextColor(226, 232, 240);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text("Business Management System • Official Report", textStartX, 21);

  doc.text(
    `Generated: ${format(new Date(), "dd MMM yyyy, hh:mm a")}`,
    doc.internal.pageSize.getWidth() - 14,
    21,
    { align: "right" }
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text(title, 14, 39);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(subtitle, 14, 45);

  let startY = 51;
  if (summaryLines.length > 0) {
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    summaryLines.forEach((item, idx) => {
      doc.setFont("helvetica", "bold");
      doc.text(`${item.label}:`, 14, startY + idx * 5.5);
      doc.setFont("helvetica", "normal");
      doc.text(item.value, 65, startY + idx * 5.5);
    });
    startY += summaryLines.length * 5.5 + 4;
  }

  autoTable(doc, {
    startY,
    head: [columns.map((c) => c.header)],
    body: rows.map((row) => columns.map((c) => String(c.accessor(row) ?? "—"))),
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [9, 9, 12],
      textColor: [255, 255, 255],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didDrawPage: (data) => {
      const pageCount = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `ASM INTERIORS – Confidential Business Document | Page ${data.pageNumber} of ${pageCount}`,
        14,
        doc.internal.pageSize.getHeight() - 8
      );
    },
  });

  const stamp = format(new Date(), "yyyy-MM-dd");
  doc.save(`ASM_INTERIORS_${filenamePrefix}_${stamp}.pdf`);
}
