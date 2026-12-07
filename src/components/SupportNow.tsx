import { useEffect, useState } from "react";
import { Phone } from "lucide-react";
import { userService } from "@/services/userService";
import { buttonClasses } from "@/components/ui/Button";

/**
 * Shown when she logs that she is struggling, or her last check-ins have been low: a direct, plain route to a person, never a tip.
 * The numbers are India's: Tele-MANAS is the Government of India's free, 24-hour mental-health helpline (14416, or 1-800-891-4416) and 112
 * is the national emergency number (the AI chat's brief gives the same two). Her own emergency contact is offered when she has added one.
 * It is plain text, not a hint: it must never be hidden.
 */
export function SupportNow() {
  const [contact, setContact] = useState<{ name: string; phone: string } | null>(null);
  useEffect(() => {
    userService
      .getEmergencyContact()
      .then((c) => setContact(c && c.phone ? { name: c.name, phone: c.phone } : null))
      .catch(() => setContact(null));
  }, []);
  const tel = (n: string) => `tel:${n.replace(/[^\d+]/g, "")}`;
  return (
    <section aria-labelledby="support-now" className="rounded-xl border-2 border-maroon-600 dark:border-maroon-300 p-5 flex flex-col gap-3">
      <h2 id="support-now" className="font-display text-xl font-semibold">If today feels very hard</h2>
      <p className="text-sm measure">
        You don't have to work it out alone. Tele-MANAS, the Government of India's free mental-health helpline, answers at any hour: call{" "}
        <a href={tel("14416")} className="font-medium text-maroon-700 dark:text-maroon-300 tabular-nums">14416</a> or{" "}
        <a href={tel("18008914416")} className="font-medium text-maroon-700 dark:text-maroon-300 tabular-nums">1-800-891-4416</a>. If you might be in danger
        right now, call <a href={tel("112")} className="font-medium text-maroon-700 dark:text-maroon-300 tabular-nums">112</a>.
      </p>
      <div className="flex flex-wrap gap-2">
        <a href={tel("14416")} className={buttonClasses({ size: "sm" })}>
          <Phone size={14} aria-hidden /> Call Tele-MANAS
        </a>
        {contact && (
          <a href={tel(contact.phone)} className={buttonClasses({ size: "sm", variant: "secondary" })}>
            <Phone size={14} aria-hidden /> Call {contact.name}
          </a>
        )}
      </div>
    </section>
  );
}
