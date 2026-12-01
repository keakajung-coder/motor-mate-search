import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * กล่องข้อมูลแบบพับเก็บได้ (ค่าเริ่มต้น = พับปิดไว้)
 * ใช้ปุ่มเปิด/ปิดเพียงจุดเดียวที่หัวแถว
 */
export function CollapsibleSection({
  title,
  subtitle,
  defaultOpen = false,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={"rounded-xl border bg-card " + (className ?? "")}>
      <button
        type="button"
        data-readonly-allow
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left hover:bg-accent/40"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{title}</span>
          {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
        </span>
        <span className="no-print flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          {open ? "ซ่อนข้อมูล" : "👁️ ดูเพิ่มเติม"}
          <ChevronDown className={"h-4 w-4 transition-transform " + (open ? "rotate-180" : "")} />
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t p-3">
          {children}
        </div>
      )}
    </div>
  );
}
