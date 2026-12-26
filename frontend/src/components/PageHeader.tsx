import type { ReactNode } from "react";
import { Reveal } from "./Reveal";

interface PageHeaderProps {
  kicker: string;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ kicker, title, subtitle, icon, actions }: PageHeaderProps) {
  return (
    <Reveal className="mb-8">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <div className="mb-3 flex items-center gap-2.5">
            {icon ? (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-soft text-gold">
                {icon}
              </span>
            ) : null}
            <span className="kicker">{kicker}</span>
          </div>
          <h1 className="text-balance text-3xl font-extrabold leading-tight text-ink sm:text-4xl">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">{subtitle}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </Reveal>
  );
}
