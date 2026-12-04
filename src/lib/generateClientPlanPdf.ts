import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { ClientRecord } from "@/types/clients";
import { SPECIALITY_LABEL } from "@/types/clients";

/**
 * A one-page plan a coach hands to her client after a consultation: who it is for and from, the latest measurements, the plan and
 * targets from the coach's most recent consultation, the habits suggested, and the next follow-up. Built only from the record as this
 * coach sees it (her specialities), so nothing outside them can end up on paper. The coach's private notes are never printed.
 * Loaded on demand (dynamic import), like the health report.
 */

type Rgb = [number, number, number];
const ACCENT: Rgb = [214, 0, 111];
const INK: Rgb = [10, 10, 10];
const MUTED: Rgb = [92, 92, 92];
const BORDER: Rgb = [230, 230, 230];
const W = 595.28;
const H = 841.89;
const M = 48;

const long = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const often = (n: number) => (n === 7 ? "Every day" : `${n} days a week`);

export function generateClientPlanPdf(record: ClientRecord, coachName: string, today: string): jsPDF {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  let y = M;

  // Header: the wordmark, then who it is for.
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...ACCENT);
  doc.text("Women360", M, y);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...MUTED);
  doc.text(long(today), W - M, y, { align: "right" });
  y += 28;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(...INK);
  doc.text(`Your plan, ${record.basic.name.split(" ")[0]}`, M, y);
  y += 18;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(`From ${coachName} (${record.mySpecialities.map((s) => SPECIALITY_LABEL[s]).join(", ")})`, M, y);
  y += 14;
  doc.setDrawColor(...BORDER);
  doc.line(M, y, W - M, y);
  y += 24;

  const heading = (t: string) => {
    if (y > H - 140) {
      doc.addPage();
      y = M;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...INK);
    doc.text(t, M, y);
    y += 14;
  };
  const para = (t: string) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(t, W - M * 2) as string[];
    doc.text(lines, M, y);
    y += lines.length * 14 + 10;
  };

  const latest = record.consultations[0];
  if (latest) {
    heading(`Your plan (${long(latest.date)})`);
    para(latest.planGiven || "No written plan was recorded at this consultation.");
    if (latest.targetWeightKg !== null || latest.targetDate) {
      para(`Target: ${[latest.targetWeightKg !== null ? `${latest.targetWeightKg} kg` : null, latest.targetDate ? `by ${long(latest.targetDate)}` : null].filter(Boolean).join(" ")}`);
    }
  }

  const habits = record.suggestions.filter((s) => s.status !== "DECLINED").slice(0, 8);
  if (habits.length) {
    heading("Habits to build");
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [["Habit", "How often", "Amount"]],
      body: habits.map((h) => [h.title, often(h.daysPerWeek), h.target ? `${h.target} ${h.unit ?? ""}`.trim() : ""]),
      styles: { font: "helvetica", fontSize: 10, textColor: INK, lineColor: BORDER, lineWidth: 0.5 },
      headStyles: { fillColor: [248, 248, 248], textColor: MUTED, fontStyle: "normal" },
      theme: "grid",
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24;
  }

  const m = (record.measurements ?? []).slice(0, 4);
  if (m.length) {
    heading("Your measurements");
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      head: [["Date", "Weight (kg)", "BMI", "Waist (cm)", "Hip (cm)", "Waist-hip"]],
      body: m.map((r) => [long(r.date), r.weightKg ?? "", r.bmi ?? "", r.waistCm ?? "", r.hipCm ?? "", r.waistHipRatio ?? ""].map(String)),
      styles: { font: "helvetica", fontSize: 10, textColor: INK, lineColor: BORDER, lineWidth: 0.5 },
      headStyles: { fillColor: [248, 248, 248], textColor: MUTED, fontStyle: "normal" },
      theme: "grid",
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24;
  }

  if (latest?.nextFollowUp) {
    heading("Next follow-up");
    para(long(latest.nextFollowUp));
  }

  // Footer on every page.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text("Prepared by your coach in Women360. It supports healthy habits and is not medical advice: for a health concern, see a doctor.", M, H - 28);
    doc.text(`${i} / ${pages}`, W - M, H - 28, { align: "right" });
  }
  return doc;
}
