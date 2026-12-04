import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { clientService } from "@/services/clientService";
import type { CoachToday as Today } from "@/types/clients";
import { shortDate } from "@/types/clients";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { Badge } from "@/components/ui/Badge";

const open = (id: string) => `/coach?tab=clients&client=${id}`;

/**
 * The coach's morning, in one place: follow-ups due or overdue (from the latest consultation she can see), clients who have gone quiet
 * in her areas, habits clients took up this week, and programme help requests waiting. Every name opens that client's record.
 */
export function CoachToday() {
  const [t, setT] = useState<Today | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    clientService.today().then(setT).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  if (failed) return <ErrorState title="Couldn't load your day" onRetry={load} />;
  if (!t) return <LoadingState variant="rows" />;

  const due = t.followUps.filter((f) => f.state !== "soon");
  const soon = t.followUps.filter((f) => f.state === "soon");
  const nothing = due.length === 0 && t.quiet.length === 0 && t.tookUp.length === 0 && t.programmeHelp === 0;

  return (
    <div className="flex flex-col gap-8">
      {t.programmeHelp > 0 && (
        <p className="text-sm">
          <Badge tone="accent">{t.programmeHelp} waiting</Badge>{" "}
          {t.programmeHelp === 1 ? "A programme participant asked" : "Programme participants asked"} for help.{" "}
          <Link to="/coach?tab=programme" className="font-medium text-maroon-700 dark:text-maroon-300">Answer in Programme</Link>
        </p>
      )}

      {nothing && (
        <section className="flex flex-col gap-1">
          <h2 className="font-display text-xl font-semibold">Nothing needs you today</h2>
          <p className="text-sm text-[var(--w360-text-muted)] measure">
            {t.clients === 0 ? "Add your first client under Clients." : `No follow-ups are due and all ${t.clients === 1 ? "your client is" : `${t.clients} clients are`} logging.`}
          </p>
        </section>
      )}

      {due.length > 0 && (
        <section aria-labelledby="t-due" className="flex flex-col gap-2">
          <h2 id="t-due" className="font-display text-xl font-semibold">Follow-ups due</h2>
          <ul className="flex flex-col divide-y divide-[var(--w360-border)] border-y border-[var(--w360-border)]">
            {due.map((f) => (
              <li key={f.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <Link to={open(f.id)} className="font-medium text-maroon-700 dark:text-maroon-300">{f.name}</Link>
                <span className="text-sm tabular-nums text-[var(--w360-text-muted)]">
                  {f.state === "today" ? "Today" : `${f.daysLate} ${f.daysLate === 1 ? "day" : "days"} overdue (${shortDate(f.date)})`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {soon.length > 0 && (
        <section aria-labelledby="t-soon" className="flex flex-col gap-2">
          <h2 id="t-soon" className="font-display text-lg font-semibold">This week</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {soon.map((f) => (
              <li key={f.id} className="flex flex-wrap gap-2">
                <Link to={open(f.id)} className="font-medium text-maroon-700 dark:text-maroon-300">{f.name}</Link>
                <span className="tabular-nums text-[var(--w360-text-muted)]">{shortDate(f.date)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.quiet.length > 0 && (
        <section aria-labelledby="t-quiet" className="flex flex-col gap-2">
          <h2 id="t-quiet" className="font-display text-lg font-semibold">Gone quiet</h2>
          <p className="text-xs text-[var(--w360-text-muted)]">Nothing logged in your areas for a week or more. A short message often helps.</p>
          <ul className="flex flex-col gap-1 text-sm">
            {t.quiet.map((q) => (
              <li key={q.id} className="flex flex-wrap gap-2">
                <Link to={open(q.id)} className="font-medium text-maroon-700 dark:text-maroon-300">{q.name}</Link>
                <span className="tabular-nums text-[var(--w360-text-muted)]">{q.lastLogged ? `last logged ${shortDate(q.lastLogged)}` : "hasn't logged yet"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.tookUp.length > 0 && (
        <section aria-labelledby="t-took" className="flex flex-col gap-2">
          <h2 id="t-took" className="font-display text-lg font-semibold">Took up your habits this week</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {t.tookUp.map((x, i) => (
              <li key={i}>
                <Link to={open(x.clientId)} className="font-medium text-maroon-700 dark:text-maroon-300">{x.name}</Link> added “{x.title}”
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
