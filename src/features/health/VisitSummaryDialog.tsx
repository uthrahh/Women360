import { useEffect, useState } from "react";
import { request } from "@/services/apiClient";
import { localDateISO } from "@/services/mappers";
import { visitSections, visitText, type VisitSummary } from "@/lib/visitSummary";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/TextArea";
import { LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/Toast";

/**
 * "For my appointment": the facts from her own logs a doctor usually asks for (periods, symptoms, medicines, measurements, sleep and
 * mood), with room for her own questions, to copy into a message or save as a PDF. Nothing is interpreted; her questions aren't stored.
 */
export function VisitSummaryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [summary, setSummary] = useState<VisitSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [questions, setQuestions] = useState("");
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    request<VisitSummary>(`/health/visit-summary?today=${localDateISO()}`).then(setSummary).catch(() => setFailed(true));
  }, [open]);

  const sections = summary ? visitSections(summary, questions) : [];
  return (
    <Modal open={open} onClose={onClose} title="For my appointment">
      {failed ? (
        <p className="text-sm text-red-600 dark:text-red-400">Your summary couldn't be put together just now. Please try again.</p>
      ) : !summary ? (
        <LoadingState variant="rows" />
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-[var(--w360-text-muted)]">From your own records, as you logged them. Nothing here is a diagnosis.</p>
          {sections.filter((s) => s.heading !== "My questions").length === 0 ? (
            <p className="text-sm">There isn't much logged yet. Add your questions below; as you log, this summary fills in.</p>
          ) : (
            sections
              .filter((s) => s.heading !== "My questions")
              .map((s) => (
                <section key={s.heading} className="flex flex-col gap-1">
                  <h3 className="font-medium">{s.heading}</h3>
                  <ul className="list-disc pl-5 text-sm flex flex-col gap-0.5 tabular-nums">
                    {s.lines.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </section>
              ))
          )}
          <TextArea
            label="Questions I want to ask"
            optional
            note="One per line. They go into the copy and the PDF, and aren't saved anywhere."
            value={questions}
            onChange={(e) => setQuestions(e.target.value)}
            maxLength={1500}
            rows={4}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(visitText(summary, questions));
                  toast.show("Copied. Paste it into a message or your notes.");
                } catch {
                  toast.show("Couldn't copy. Try the PDF instead.", { tone: "error" });
                }
              }}
            >
              Copy as text
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  const { jsPDF } = await import("jspdf");
                  const doc = new jsPDF({ unit: "pt", format: "a4" });
                  const lines = doc.splitTextToSize(visitText(summary, questions), 595.28 - 96) as string[];
                  let y = 56;
                  doc.setFont("helvetica", "normal");
                  doc.setFontSize(10.5);
                  for (const line of lines) {
                    if (y > 800) {
                      doc.addPage();
                      y = 56;
                    }
                    doc.text(line, 48, y);
                    y += 15;
                  }
                  doc.save(`for-my-appointment-${summary.generatedOn}.pdf`);
                } catch {
                  toast.show("Couldn't make the PDF. Please try again.", { tone: "error" });
                }
              }}
            >
              Save as PDF
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
