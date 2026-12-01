import { useEffect, useMemo, useState } from "react";
import { formatDate } from "@/lib/report";
import { DateInput } from "@/components/ui/date-input";
import { supabase } from "@/lib/data-client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Search, Package, CalendarDays, Brain, Loader2, Pencil, X, SendHorizontal } from "lucide-react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { rememberMyIssue } from "@/lib/issue-watch";
import { notifyAdminQueue } from "@/lib/prefs";
import { Link } from "@tanstack/react-router";
import { useIssues } from "@/components/TroubleshootPanel";
import { deleteAsAdmin, useAccess } from "@/lib/access";
import { ensureDirectoryEntries } from "@/lib/directory";
import { toast } from "sonner";
import { resolvePartsSearchMachine, splitGenuineCrossRef, type PartPickRow } from "@/lib/parts-search";

import { linkedPartCatalog, type MachinePartLink } from "@/lib/machine-part-links";

type Mode = "parts" | "planner" | "issue";

type UnitLite = {
  id: string;
  serial_number: string;
  customer_sn?: string | null;
  seller: string | null;
  status: string | null;
  customers: { name: string | null; cust_id?: string | null } | null;
  compressor_models: { name: string | null; brands: { name: string | null } | null } | null;
};

type ApptLite = {
  id: string;
  customer_name: string | null;
  cust_id?: string | null;
  serial_number: string | null;
  service_type: string | null;
  visit_date: string;
  visit_time: string | null;
  vehicle_plate: string | null;
  staff_name: string | null;
  sales_rep: string | null;
  status: string | null;
};

/** เขียว = ปิดงาน, เหลือง = รอ/นัดหมายแล้ว, แดง = ยังไม่ไป (เหมือนหน้าแพลนเนอร์) */
type ApptStage = "pending" | "active" | "completed";
const apptStage = (status?: string | null): ApptStage =>
  status === "closed" ? "completed" : status === "scheduled" || status === "in_progress" ? "active" : "pending";
const APPT_STAGE_STYLE: Record<ApptStage, { rail: string; badge: string; label: string }> = {
  pending: { rail: "bg-red-500", badge: "border-red-300 bg-red-50 text-red-700", label: "ยังไม่ไป" },
  active: { rail: "bg-amber-400", badge: "border-amber-300 bg-amber-50 text-amber-800", label: "รอ / นัดหมายแล้ว" },
  completed: { rail: "bg-emerald-500", badge: "border-emerald-300 bg-emerald-50 text-emerald-700", label: "ปิดงานแล้ว" },
};

/** ระยะห่างคำแบบง่าย (Levenshtein) สำหรับดักคำพิมพ์ผิด */
function distance(a: string, b: string) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[n];
}

/** คะแนนความใกล้เคียง: 0 = ตรงเป๊ะ ยิ่งน้อยยิ่งใกล้ */
export function fuzzyScore(text: string, kw: string): number | null {
  const t = String(text ?? "").toLowerCase().slice(0, 400);
  const k = String(kw ?? "").toLowerCase().slice(0, 60);
  if (!k) return 0;
  if (t.includes(k)) return 0;
  let best: number | null = null;
  for (const word of t.split(/[\s•·|/,-]+/).filter(Boolean)) {
    const d = distance(word, k);
    const limit = Math.max(1, Math.floor(k.length / 3) + 1);
    if (d <= limit) best = best == null ? d : Math.min(best, d);
  }
  const dAll = distance(t, k);
  if (dAll <= Math.max(2, Math.floor(k.length / 2))) best = best == null ? dAll : Math.min(best, dAll);
  return best;
}

export function SmartSearchDialog({
  open,
  onOpenChange,
  onConfirm,
  onOpenPassport,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: (p: { text: string; seller: string | null; status: string | null }) => void;
  onOpenPassport: (serialNumber: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("parts");
  const [text, setText] = useState("");
  const [seller, setSeller] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState<string | null>(null);
  const [dateTo, setDateTo] = useState<string | null>(null);
  const [fSeller, setFSeller] = useState<string | null>(null);
  const [fStaff, setFStaff] = useState<string | null>(null);
  const [fStage, setFStage] = useState<ApptStage | null>(null);
  const [units, setUnits] = useState<UnitLite[]>([]);
  const [appts, setAppts] = useState<ApptLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchFeedback, setSearchFeedback] = useState<string | null>(null);
  const [products, setProducts] = useState<PartPickRow[]>([]);
  const [links, setLinks] = useState<MachinePartLink[]>([]);
  const [revision, setRevision] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { issues } = useIssues("published");

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
      const [u, a, pr, mp] = await Promise.all([
        supabase
          .from("machine_units")
          .select(
            "id, serial_number, customer_sn, seller, status, customers ( name, cust_id ), compressor_models ( name, brands ( name ) )",
          )
          .order("serial_number"),
        supabase
          .from("appointments")
          .select(
            "id, customer_name, cust_id, serial_number, service_type, visit_date, visit_time, vehicle_plate, staff_name, sales_rep, status",
          )
          .order("visit_date", { ascending: false }),
        supabase.from("products").select("id, name, part_number, cross_reference_parts, supported_serials"),
        supabase.from("machine_parts").select("machine_unit_id, product_id, cross_reference_parts, substitution_note"),
      ]);
      if (u.error) throw u.error;
      if (a.error) throw a.error;
      if (pr.error) throw pr.error;
      if (mp.error) throw mp.error;
      const safeUnits = ((u.data as unknown as UnitLite[]) ?? []).filter(Boolean).map((x) => ({ ...x, serial_number: String(x.serial_number ?? "") }));
      setUnits(safeUnits);
      setAppts(((a.data as unknown as ApptLite[]) ?? []).filter(Boolean).map((x) => ({ ...x, visit_date: String(x.visit_date ?? "") })));
      setProducts(((pr.data as unknown as PartPickRow[]) ?? []).filter(Boolean));
      setLinks(((mp.data as any[]) ?? []).filter((x) => x?.machine_unit_id && x?.product_id));
      } catch (e: any) {
        setLoadError(e?.message ? String(e.message) : "โหลดข้อมูลไม่สำเร็จ");
        toast.error("โหลดข้อมูลค้นหาไม่สำเร็จ ลองอีกครั้ง");
      } finally {
        setLoading(false);
      }
    })();
  }, [open, revision]);
  useEffect(() => {
    const refresh = () => setRevision(v => v + 1);
    window.addEventListener("app:data-changed", refresh);
    return () => window.removeEventListener("app:data-changed", refresh);
  }, []);

  const sellers = useMemo(
    () =>
      Array.from(new Set(units.map((u) => (u.seller ?? "").trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, "th"),
      ),
    [units],
  );
  const statuses = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of units) {
      const s = (u.status ?? "").trim() || "ไม่ระบุสถานะ";
      m.set(s, (m.get(s) ?? 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [units]);

  const kw = String(text ?? "").trim();

  const unitResults = useMemo(() => {
    const rows = units.filter((u) => {
      if (seller && (u.seller ?? "").trim() !== seller) return false;
      if (status && ((u.status ?? "").trim() || "ไม่ระบุสถานะ") !== status) return false;
      return true;
    });
    if (!kw) return rows.slice(0, 12).map((u) => ({ u, score: 0 }));
    return rows
      .map((u) => {
        const hay = `${u.serial_number} ${u.customer_sn ?? ""} ${u.customers?.cust_id ?? ""} ${u.customers?.name ?? ""} ${u.compressor_models?.brands?.name ?? ""} ${u.compressor_models?.name ?? ""} ${u.seller ?? ""}`;
        return { u, score: fuzzyScore(hay, kw) };
      })
      .filter((r) => r.score != null)
      .sort((a, b) => (a.score as number) - (b.score as number))
      .slice(0, 12) as { u: UnitLite; score: number }[];
  }, [units, kw, seller, status]);

  const apptSellers = useMemo(
    () => Array.from(new Set(appts.map((a) => (a.sales_rep ?? "").trim()).filter(Boolean))).sort((x, y) => x.localeCompare(y, "th")),
    [appts],
  );
  const apptStaff = useMemo(
    () =>
      Array.from(
        new Set(
          appts.flatMap((a) =>
            (a.staff_name ?? "").split(",").map((s) => s.trim()).filter(Boolean),
          ),
        ),
      ).sort((x, y) => x.localeCompare(y, "th")),
    [appts],
  );

  const apptResults = useMemo(() => {
    const rows = appts.filter((a) => {
      if (dateFrom && a.visit_date < dateFrom) return false;
      if (dateTo && a.visit_date > dateTo) return false;
      if (fSeller && (a.sales_rep ?? "").trim() !== fSeller) return false;
      if (fStaff && !(a.staff_name ?? "").split(",").map((s) => s.trim()).includes(fStaff)) return false;
      if (fStage && apptStage(a.status) !== fStage) return false;
      return true;
    });
    if (!kw) return rows.slice(0, 10);
    return rows
      .map((a) => ({
        a,
        score: fuzzyScore(
          `${a.cust_id ?? ""} ${a.customer_name ?? ""} ${a.serial_number ?? ""} ${a.vehicle_plate ?? ""} ${a.service_type ?? ""} ${a.staff_name ?? ""} ${a.sales_rep ?? ""}`,
          kw,
        ),
      }))
      .filter((r) => r.score != null)
      .sort((x, y) => (x.score as number) - (y.score as number))
      .slice(0, 10)
      .map((r) => r.a);
  }, [appts, kw, dateFrom, dateTo, fSeller, fStaff, fStage]);

  const issueResults = useMemo(() => {
    if (!kw) return issues.slice(0, 6);
    return issues
      .map((i) => ({ i, score: fuzzyScore(`${i?.title ?? ""} ${i?.keywords ?? ""}`, kw) }))
      .filter((r) => r.score != null)
      .sort((x, y) => (x.score as number) - (y.score as number))
      .map((r) => r.i);
  }, [issues, kw]);

  const partGroups = useMemo(() => {
    try {
      if (!kw) return { genuine: [], crossRef: [] };
      const serials = unitResults.map(({ u }) => u.serial_number).filter(Boolean);
      const unitIds = new Set(unitResults.map(({ u }) => u.id));
      const linked = links.filter((l) => unitIds.has(l.machine_unit_id ?? "")).map((l) => l.product_id);
      const matchingLinks = links.filter(l => unitIds.has(l.machine_unit_id ?? ""));
      // Code searches use all relations; S/N searches only expose that machine's replacements.
      const catalog = linkedPartCatalog(products, matchingLinks.length ? matchingLinks : links);
      return splitGenuineCrossRef(catalog, { keyword: kw, serials, linkedProductIds: linked.filter((id): id is string => !!id) });
    } catch {
      return { genuine: [], crossRef: [] };
    }
  }, [products, links, unitResults, kw]);

  const matchingParts = useMemo(
    () => [...partGroups.genuine, ...partGroups.crossRef],
    [partGroups],
  );

  const openPassport = (serialNumber: string) => {
    const serial = String(serialNumber ?? "").trim();
    if (!serial) {
      setSearchFeedback("ยังไม่มีข้อมูลในระบบ");
      return;
    }
    setSearchFeedback(null);
    onOpenPassport(serial);
    onOpenChange(false);
  };

  const togglePick = (id: string) =>
    setPicked((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const pickedRows = useMemo(
    () => [...partGroups.genuine.map((p) => ({ p, t: "แท้" })), ...partGroups.crossRef.map((p) => ({ p, t: "เทียบ" }))].filter((x) => picked.has(x.p.id)),
    [partGroups, picked],
  );

  const copyPicked = async () => {
    const lines = pickedRows.map(({ p, t }) => `${p.part_number ?? "-"} ${p.name ?? ""} (${t})`.trim());
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success(`คัดลอก ${lines.length} รายการแล้ว นำไปวางในใบงานหรือรายการเบิกได้เลย`);
    } catch {
      toast.error("คัดลอกไม่สำเร็จ");
    }
  };

  const confirm = () => {
    setSearchFeedback(null);
    if (mode === "parts") {
      if (loading) {
        setSearchFeedback("กำลังโหลดข้อมูล กรุณาลองอีกครั้ง");
        return;
      }
      if (loadError) {
        setSearchFeedback(loadError);
        return;
      }
      const target = resolvePartsSearchMachine({
        rankedMachines: unitResults.map(({ u, score }) => ({ machine: u, score })),
        matchingParts,
        units,
        links,
      });
      if (!kw || !target?.serial_number) {
        setSearchFeedback("ยังไม่มีข้อมูลในระบบ");
        return;
      }
      openPassport(target.serial_number);
      return;
    }
    try {
      onConfirm({ text: kw, seller, status });
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error("ค้นหาไม่สำเร็จ ลองอีกครั้ง");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-none overflow-y-auto sm:w-[calc(100vw-2rem)]">
        <DialogHeader>
          <DialogTitle>🔍 ค้นหาทางลัดอัจฉริยะ</DialogTitle>
          <DialogDescription>เลือกโหมดก่อน แล้วพิมพ์คำค้นหา ระบบดักคำพิมพ์ผิดให้อัตโนมัติ</DialogDescription>
        </DialogHeader>

        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              { k: "parts", label: "⚙️ ค้นหาอะไหล่", icon: Package },
              { k: "planner", label: "📅 ตารางนัดหมาย", icon: CalendarDays },
              { k: "issue", label: "🧠 อาการ/ปัญหา", icon: Brain },
            ] as const
          ).map((m) => (
            <button
              key={m.k}
              type="button"
              onClick={() => setMode(m.k)}
              className={
                "rounded-lg border px-2 py-2 text-xs font-medium transition-colors " +
                (mode === m.k ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")
              }
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setSearchFeedback(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  confirm();
                }
              }}
              placeholder={
                mode === "issue"
                  ? "พิมพ์อาการเสีย เช่น ลมไม่ขึ้น, ร้อนจัด"
                  : mode === "planner"
                    ? "พิมพ์รหัสลูกค้า, ชื่อลูกค้า, S/N, ช่าง หรือผู้ขาย"
                    : "พิมพ์รหัสลูกค้า, ชื่อลูกค้า, S/N, รุ่น หรืออะไหล่"
              }
              className="h-12 pl-9 text-base"
            />
          </div>
          <Button className="h-12 px-5" onClick={confirm} disabled={mode === "parts" && loading}>
            ตกลง
          </Button>
        </div>
        {searchFeedback && (
          <p role="status" aria-live="polite" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive">
            {searchFeedback}
          </p>
        )}

        {mode === "planner" && (
          <div className="grid min-w-0 grid-cols-1 items-end gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-muted-foreground">จากวันที่</label>
              <DateInput size="sm" value={dateFrom} onChange={(iso) => setDateFrom(iso || null)} aria-label="จากวันที่" />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-muted-foreground">ถึงวันที่</label>
              <DateInput size="sm" value={dateTo} onChange={(iso) => setDateTo(iso || null)} aria-label="ถึงวันที่" />
            </div>
            {(dateFrom || dateTo) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDateFrom(null);
                  setDateTo(null);
                }}
              >
                ล้างช่วงวันที่
              </Button>
            )}
          </div>
        )}

        {mode === "planner" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">เซลล์ผู้ขาย:</span>
              <Chip active={fSeller === null} onClick={() => setFSeller(null)}>
                ทั้งหมด
              </Chip>
              {apptSellers.map((s) => (
                <Chip key={s} active={fSeller === s} onClick={() => setFSeller(fSeller === s ? null : s)}>
                  {s}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">ช่าง:</span>
              <Chip active={fStaff === null} onClick={() => setFStaff(null)}>
                ทั้งหมด
              </Chip>
              {apptStaff.map((s) => (
                <Chip key={s} active={fStaff === s} onClick={() => setFStaff(fStaff === s ? null : s)}>
                  {s}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">สถานะงาน:</span>
              <Chip active={fStage === null} onClick={() => setFStage(null)}>
                ทั้งหมด
              </Chip>
              {(Object.keys(APPT_STAGE_STYLE) as ApptStage[]).map((k) => (
                <Chip key={k} active={fStage === k} onClick={() => setFStage(fStage === k ? null : k)}>
                  {APPT_STAGE_STYLE[k].label}
                </Chip>
              ))}
            </div>
            {(fSeller || fStaff || fStage) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFSeller(null);
                  setFStaff(null);
                  setFStage(null);
                }}
              >
                ล้างตัวกรองทั้งหมด
              </Button>
            )}
          </div>
        )}

        {mode === "parts" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">เซลล์ผู้ขาย:</span>
              <Chip active={seller === null} onClick={() => setSeller(null)}>
                ทั้งหมด
              </Chip>
              {sellers.map((s) => (
                <Chip key={s} active={seller === s} onClick={() => setSeller(seller === s ? null : s)}>
                  {s}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">ป้ายสถานะ:</span>
              <Chip active={status === null} onClick={() => setStatus(null)}>
                ทั้งหมด ({units.length})
              </Chip>
              {statuses.map(([s, n]) => (
                <Chip key={s} active={status === s} onClick={() => setStatus(status === s ? null : s)}>
                  {s} ({n})
                </Chip>
              ))}
            </div>
          </div>
        )}

        {!(kw || seller !== null || status !== null || dateFrom || dateTo || fSeller || fStaff || fStage) ? (
          <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
            เริ่มพิมพ์หรือเลือกตัวกรองเพื่อแสดงผลการค้นหา
          </p>
        ) : (
        <div className="space-y-2 rounded-xl border bg-muted/30 p-2">
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : loadError ? (
            <p className="py-4 text-center text-sm text-destructive">{loadError}</p>
          ) : mode === "parts" ? (
            unitResults.length === 0 && partGroups.genuine.length === 0 && partGroups.crossRef.length === 0 ? (
              <Empty />
            ) : (
              <>
              {(partGroups.genuine.length > 0 || partGroups.crossRef.length > 0) && (
                <div className="space-y-2 rounded-lg border bg-card p-2">
                  {([
                    ["✅ อะไหล่แท้ (Genuine Parts)", "แท้", partGroups.genuine],
                    ["🔁 อะไหล่เทียบ / พาร์ททดแทน (Cross-Reference)", "เทียบ", partGroups.crossRef],
                  ] as const).map(([title, tag, rows]) => (
                    <div key={tag}>
                      <div className="mb-1 text-xs font-semibold">{title} ({rows.length})</div>
                      {rows.length === 0 ? (
                        <p className="px-1 text-xs text-muted-foreground">ไม่พบข้อมูล</p>
                      ) : (
                        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                          {rows.map((p) => (
                            <label key={p.id} className="flex cursor-pointer items-start gap-2 rounded-md border px-2 py-1.5 text-sm hover:bg-accent">
                              <input type="checkbox" className="mt-1 h-4 w-4" checked={picked.has(p.id)} onChange={() => togglePick(p.id)} />
                              <span className="min-w-0">
                                <span className="font-mono font-semibold">{p.part_number || "-"}</span>{" "}
                                <span>{p.name ?? ""}</span>
                                {tag === "เทียบ" && (p.cross_reference_parts?.length ?? 0) > 0 && (
                                  <span className="block truncate text-xs text-muted-foreground">เทียบ: {(p.cross_reference_parts ?? []).join(", ")}</span>
                                )}
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {pickedRows.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                      <span className="text-xs">เลือกแล้ว {pickedRows.length} รายการ</span>
                      <Button size="sm" type="button" onClick={copyPicked}>คัดลอกไปใส่ใบงาน/ใบเบิก</Button>
                      <Button size="sm" type="button" variant="ghost" onClick={() => setPicked(new Set())}>ล้างที่เลือก</Button>
                    </div>
                  )}
                </div>
              )}
              {unitResults.map(({ u, score }) => (
                <div key={u.id} className="flex items-center gap-1 rounded-lg bg-card px-2 hover:bg-accent">
                  <button
                    type="button"
                    onClick={() => openPassport(u.serial_number)}
                    className="block min-w-0 flex-1 px-1 py-2 text-left text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {u.customers?.cust_id && <Badge variant="outline" className="font-mono">รหัส {u.customers.cust_id}</Badge>}
                      <span className="font-semibold">{u.customers?.name ?? "-"}</span>
                      <Badge variant="outline">{u.serial_number}</Badge>
                      {u.customer_sn && <Badge variant="secondary">S/N ลูกค้า: {u.customer_sn}</Badge>}
                      {score > 0 && <Badge variant="secondary">ใกล้เคียง</Badge>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[u.compressor_models?.brands?.name, u.compressor_models?.name, u.seller, u.status]
                        .filter(Boolean)
                        .join(" • ")}
                    </div>
                  </button>
                  <AdminRowActions
                    editTo={{ to: "/admin", search: {} }}
                    onEdit={() => onOpenChange(false)}
                    onDelete={async () => {
                      await deleteAsAdmin("machine_parts", { machine_unit_id: u.id });
                      const { error } = await deleteAsAdmin("machine_units", { id: u.id });
                      if (error) { toast.error("ลบไม่สำเร็จ: " + error.message); return; }
                      setUnits((rows) => rows.filter((r) => r.id !== u.id));
                      toast.success("ลบเครื่องจักรนี้แล้ว");
                    }}
                  />
                </div>
              ))}
              </>
            )
          ) : mode === "planner" ? (
            apptResults.length === 0 ? (
              <Empty />
            ) : (
              apptResults.map((a) => {
                const st = APPT_STAGE_STYLE[apptStage(a.status)];
                return (
                <div
                  key={a.id}
                  className="relative flex items-center gap-1 overflow-hidden rounded-lg bg-card py-2 pl-4 pr-2 hover:bg-accent"
                >
                  <span aria-hidden="true" className={`absolute inset-y-0 left-1 w-1.5 rounded-full ${st.rail}`} />
                  <Link
                    to="/planner"
                    search={{ date: a.visit_date }}
                    onClick={() => onOpenChange(false)}
                    className="block min-w-0 flex-1 px-1 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{formatDate(a.visit_date)}</Badge>
                      {a.cust_id && <Badge variant="outline" className="font-mono">รหัส {a.cust_id}</Badge>}
                      <span className="font-semibold">{a.customer_name ?? "-"}</span>
                      {a.vehicle_plate && <Badge variant="secondary">{a.vehicle_plate}</Badge>}
                      <Badge variant="outline" className={st.badge}>
                        {st.label}
                      </Badge>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[
                        a.service_type,
                        a.serial_number,
                        a.visit_time,
                        a.staff_name ? `ช่าง: ${a.staff_name}` : null,
                        a.sales_rep ? `ผู้ขาย: ${a.sales_rep}` : null,
                      ]
                        .filter(Boolean)
                        .join(" • ")}
                    </div>
                  </Link>
                  <AdminRowActions
                    onEdit={() => onOpenChange(false)}
                    editTo={{ to: "/planner", search: { date: a.visit_date } }}
                    onDelete={async () => {
                      const { error } = await deleteAsAdmin("appointments", { id: a.id });
                      if (error) { toast.error("ลบไม่สำเร็จ: " + error.message); return; }
                      setAppts((rows) => rows.filter((r) => r.id !== a.id));
                      toast.success("ลบนัดหมายแล้ว");
                    }}
                  />
                </div>
                );
              })
            )
          ) : issueResults.length === 0 ? (
            <div className="space-y-2 px-3 py-4 text-sm text-muted-foreground">
              ไม่พบอาการนี้ในคลัง — กดปุ่มด้านล่างเพื่อส่งเข้าคิวแอดมิน (AI ช่วยร่างคำตอบ)
            </div>
          ) : (
            issueResults.map((i) => (
              <div key={i.id} className="space-y-1 rounded-lg bg-card px-3 py-2 text-sm">
                <div className="font-semibold">{i.title}</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded bg-muted/50 p-2 text-xs">
                    <div className="mb-1 font-medium">วิธีการตรวจสอบ</div>
                    <pre className="whitespace-pre-wrap font-sans leading-relaxed">{i.check_steps ?? "-"}</pre>
                  </div>
                  <div className="rounded bg-primary/10 p-2 text-xs">
                    <div className="mb-1 font-medium">วิธีการแก้ไข</div>
                    <pre className="whitespace-pre-wrap font-sans leading-relaxed">{i.fix_steps ?? "-"}</pre>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
        )}

        {mode === "issue" && <ReportIssueButton title={kw} />}

        <AdminQuickAdd
          mode={mode}
          onAdded={(sn) => {
            setUnits([]);
            if (sn) setText(sn);
          }}
        />

      </DialogContent>
    </Dialog>
  );
}

function Empty() {
  return <div className="px-3 py-4 text-sm text-muted-foreground">ไม่พบข้อมูลที่ตรงกับคำค้นหา</div>;
}

/** ส่งอาการเสียใหม่เข้าคิวแอดมินทันที (พร้อมเสียงบี๊บ + สั่น) */
function ReportIssueButton({ title }: { title: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      className="w-full"
      disabled={busy}
      onClick={async () => {
        const t = title.trim();
        if (!t) return toast.error("พิมพ์อาการเสียก่อนส่ง");
        setBusy(true);
        const { data, error } = await supabase
          .from("troubleshooting_issues")
          .insert({ title: t, status: "pending" })
          .select("id")
          .single();
        setBusy(false);
        if (error) return toast.error("ส่งไม่สำเร็จ: " + error.message);
        if (data?.id) rememberMyIssue(data.id);
        notifyAdminQueue();
        toast.success("ส่งปัญหาเข้าคิวแอดมินแล้ว");
      }}
    >
      {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <SendHorizontal className="mr-1 h-4 w-4" />}
      📨 ส่งปัญหา / แจ้งอาการเสียใหม่ เข้าคิวแอดมิน
    </Button>
  );
}

/** ปุ่มไอคอนเล็ก แก้ไข/ลบ — แสดงเฉพาะแอดมิน (ปลดล็อกด้วยรหัส 1234) */
function AdminRowActions({
  editTo,
  onEdit,
  onDelete,
}: {
  editTo: { to: string; search?: Record<string, unknown> };
  onEdit?: () => void;
  onDelete: () => void | Promise<void>;
}) {
  const { isAdmin } = useAccess();
  if (!isAdmin) return null;
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Link
        to={editTo.to as any}
        search={(editTo.search ?? {}) as any}
        onClick={onEdit}
        title="แก้ไข"
        className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Pencil className="h-4 w-4" />
      </Link>
      <ConfirmButton
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-destructive"
        title="ยืนยันการลบ"
        description="ต้องการลบรายการนี้ออกจากระบบถาวรหรือไม่?"
        confirmText="ลบถาวร"
        onConfirm={onDelete}
      >
        <X className="h-4 w-4" />
      </ConfirmButton>
    </div>
  );
}

/** แอดมินพิมพ์เพิ่มข้อมูลใหม่ได้จากในป๊อปอัปค้นหา (ซิงก์เข้าฐานข้อมูลเดียวกับหน้าจัดการข้อมูล) */
function AdminQuickAdd({
  mode,
  onAdded,
}: {
  mode: Mode;
  onAdded: (serial?: string) => void;
}) {
  const { isAdmin } = useAccess();
  const [open, setOpen] = useState(false);
  const [customer, setCustomer] = useState("");
  const [custId, setCustId] = useState("");
  const [serial, setSerial] = useState("");
  const [phone, setPhone] = useState("");
  const [partName, setPartName] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [busy, setBusy] = useState(false);

  if (!isAdmin || mode !== "parts") return null;

  async function submit() {
    if (!customer.trim() && !serial.trim() && !partNumber.trim() && !partName.trim()) {
      toast.error("กรอกข้อมูลอย่างน้อย 1 ช่อง");
      return;
    }
    setBusy(true);
    try {
      if (customer.trim() || serial.trim()) {
        await ensureDirectoryEntries({
          customer_name: customer.trim() || null,
          cust_id: custId.trim() || null,
          contact_phone: phone.trim() || null,
          serial_number: serial.trim() || null,
        });
      }
      if (partNumber.trim() || partName.trim()) {
        const pn = partNumber.trim() || partName.trim();
        const { data: exist } = await supabase
          .from("products")
          .select("id")
          .ilike("part_number", pn)
          .maybeSingle();
        if (!exist) {
          const { error } = await supabase
            .from("products")
            .insert({ name: partName.trim() || pn, part_number: pn });
          if (error) throw error;
        }
      }
      toast.success("บันทึกข้อมูลใหม่เข้าระบบแล้ว");
      onAdded(serial.trim() || customer.trim() || undefined);
      setCustomer("");
      setCustId("");
      setSerial("");
      setPhone("");
      setPartName("");
      setPartNumber("");
    } catch (e: any) {
      toast.error("บันทึกไม่สำเร็จ: " + (e?.message ?? ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-dashed p-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full text-left text-xs font-medium text-primary"
      >
        {open ? "▾" : "▸"} ➕ แอดมิน: พิมพ์เพิ่มลูกค้า / เครื่องจักร / อะไหล่ ใหม่ที่นี่
      </button>
      {open && (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Input placeholder="รหัสลูกค้า (cust_id)" value={custId} onChange={(e) => setCustId(e.target.value)} />
          <Input placeholder="ชื่อลูกค้าใหม่" value={customer} onChange={(e) => setCustomer(e.target.value)} />
          <Input placeholder="เบอร์โทรลูกค้า" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input placeholder="S/N เครื่องใหม่" value={serial} onChange={(e) => setSerial(e.target.value)} />
          <Input placeholder="ชื่ออะไหล่ใหม่" value={partName} onChange={(e) => setPartName(e.target.value)} />
          <Input
            placeholder="รหัสพาร์ท (Part No.)"
            value={partNumber}
            onChange={(e) => setPartNumber(e.target.value)}
          />
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} บันทึกเข้าระบบ
          </Button>
        </div>
      )}
    </div>
  );
}


function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "rounded-full border px-3 py-1 text-xs transition-colors " +
        (active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")
      }
    >
      {children}
    </button>
  );
}
