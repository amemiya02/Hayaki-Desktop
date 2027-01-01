// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactNode } from "react";

import { Checkbox, cn } from "@/components/ui";

import { splitFigure } from "./format";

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
  const subtitle = description?.replace(/[.。．]+$/, "");
  return (
    <section
      aria-label={title}
      className={cn(
        "@container/panel flex min-w-0 flex-col rounded-[12px] border border-line bg-surface p-5",
        wide && "@min-[1280px]:col-span-2",
        className,
      )}
    >
      <header className="mb-4">
        <div className="flex min-h-7 items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-title font-semibold text-ink" title={title}>
            {title}
          </h2>
          {controls && <div className="flex shrink-0 items-center gap-2">{controls}</div>}
        </div>
        {subtitle && (
          <p className="mt-1 truncate text-caption leading-[18px] text-ink-2" title={subtitle}>
            {subtitle}
          </p>
        )}
      </header>
      {children}
    </section>
  );
}

/** The figures under a graph: 15/600 value and 12px unit over a 12px label, divided by space. */
export function Figures({ items }: { items: { label: string; value: string }[] }) {
  const half = Math.ceil(items.length / 2);
  return (
    <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 @min-[560px]/panel:flex-nowrap">
      {[items.slice(0, half), items.slice(half)].map((line, i) => (
        <dl key={i} className="flex flex-wrap gap-x-6 gap-y-3 empty:hidden @min-[560px]/panel:flex-nowrap">
          {line.map((item) => {
            const { prefix, main, unit } = splitFigure(item.value);
            return (
              <div key={item.label} className="flex min-w-0 flex-col-reverse">
                <dt className="mt-0.5 text-caption text-ink-2">{item.label}</dt>
                <dd className="selectable flex items-baseline gap-1 whitespace-nowrap tabular">
                  {prefix && <span className="text-caption font-normal text-ink-2">{prefix}</span>}
                  <span className="text-title font-semibold text-ink">{main}</span>
                  {unit && <span className="text-caption font-normal text-ink-2">{unit}</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      ))}
    </div>
  );
}

/** A graph's option. Its label ends on the panel's edge, as the Segmented controls do. */
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Checkbox checked={checked} onChange={onChange} className="-me-1.5 h-7 min-h-7 items-center gap-1.5 py-0 pe-1.5 text-ink-2 hover:text-ink">
      {label}
    </Checkbox>
  );
}
