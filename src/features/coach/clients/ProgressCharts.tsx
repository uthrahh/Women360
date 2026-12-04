import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Measurement } from "@/types/clients";
import { shortDate } from "@/types/clients";

type Key = "weightKg" | "waistCm" | "bmi" | "waistHipRatio";
const SERIES: { key: Key; label: string; unit: string }[] = [
  { key: "weightKg", label: "Weight", unit: "kg" },
  { key: "waistCm", label: "Waist", unit: "cm" },
];

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Weight and waist across her visits, with the change since the first one. Drawn only for a measure taken on two or more visits.
 * A plain line, no colour judgement: the coach reads the direction with her.
 */
export function ProgressCharts({ measurements }: { measurements: Measurement[] }) {
  const oldestFirst = [...measurements].reverse();
  const charts = SERIES.map((s) => ({ ...s, points: oldestFirst.filter((m) => m[s.key] !== null).map((m) => ({ date: m.date, value: m[s.key] as number })) })).filter((s) => s.points.length >= 2);
  if (charts.length === 0) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
      {charts.map((c) => {
        const first = c.points[0];
        const last = c.points[c.points.length - 1];
        const change = round(last.value - first.value);
        return (
          <figure key={c.key} className="flex flex-col gap-1 min-w-0">
            <figcaption className="text-sm">
              <span className="font-medium">{c.label}</span>{" "}
              <span className="tabular-nums text-[var(--w360-text-muted)]">
                {last.value} {c.unit} · {change === 0 ? "no change" : `${change > 0 ? "+" : "−"}${Math.abs(change)} ${c.unit}`} since {shortDate(first.date)}
              </span>
            </figcaption>
            <div className="h-28" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={c.points} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="var(--w360-border)" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(d: string) => shortDate(d).replace(/,? \d{4}$/, "")} tick={{ fontSize: 11, fill: "var(--w360-text-muted)" }} axisLine={false} tickLine={false} />
                  <YAxis domain={["dataMin - 1", "dataMax + 1"]} tick={{ fontSize: 11, fill: "var(--w360-text-muted)" }} axisLine={false} tickLine={false} width={44} allowDecimals />
                  <Tooltip formatter={(v: number) => [`${v} ${c.unit}`, c.label]} labelFormatter={(d: string) => shortDate(d)} contentStyle={{ background: "var(--w360-bg-raised)", border: "1px solid var(--w360-border)", borderRadius: 8, fontSize: 12 }} />
                  <Line type="monotone" dataKey="value" stroke="var(--w360-accent)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </figure>
        );
      })}
    </div>
  );
}
