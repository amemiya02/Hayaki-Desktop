// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactNode } from "react";

import { Checkbox, cn } from "@/components/ui";

/** One titled section of the Statistics screen. */
export function Panel({
  title,
  description,
  controls,
  children,
  wide,
  className,
}: {
  title: string;
  description?: string;
  controls?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "@container/panel flex min-w-0 flex-col rounded-[12px] border border-line bg-surface p-5",
        wide && "@min-[1280px]:col-span-2",
        className,
      )}
    >
      <header className="mb-4 flex flex-wrap items-start gap-x-2 gap-y-2.5">
        <div className="min-w-[220px] flex-1">
          <h2 className="text-title font-semibold leading-tight text-ink">{title}</h2>
          {description && <p className="mt-1 text-caption leading-snug text-ink-3">{description}</p>}
        </div>
        {controls && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
      </header>
      {children}
    </section>
  );
}

/** The figures under a graph: label above value. Without room for one line they break in the middle, not before the last. */
export function Figures({ items }: { items: { label: string; value: string }[] }) {
  const half = Math.ceil(items.length / 2);
  return (
    <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-line pt-4">
      {[items.slice(0, half), items.slice(half)].map((line, i) => (
        <dl key={i} className="flex flex-wrap gap-x-8 gap-y-3 empty:hidden">
          {line.map((item) => (
            <div key={item.label} className="min-w-[104px]">
              <dt className="text-caption text-ink-3">{item.label}</dt>
              <dd className="selectable mt-0.5 whitespace-nowrap text-body font-medium tabular text-ink">{item.value}</dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  );
}

/** A graph's option. Its label ends on the panel's edge, as the Segmented controls do. */
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Checkbox checked={checked} onChange={onChange} className="-me-1.5 gap-1.5 pe-1.5 text-ink-2 hover:text-ink">
      {label}
    </Checkbox>
  );
}
