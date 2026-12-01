import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { isOffline, loadOffline, offlineSavedAt, saveOffline } from "@/lib/offline";
import { useBundles } from "@/lib/bundles";
import { supabase } from "@/lib/data-client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { WorkOrderDialog } from "@/components/WorkOrderDialog";
import { PartsAlertPanel } from "@/components/PartsAlertPanel";
import { SmartSearchDialog } from "@/components/SmartSearchDialog";
import { AdminLockButton } from "@/components/AccessGate";
import { deleteAsAdmin, useAccess } from "@/lib/access";
import { invalidateData, isValueRemoved, markValueRemoved } from "@/lib/data-sync";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertToggles } from "@/lib/prefs";
import { ThemePicker } from "@/components/ThemePicker";
import { ConfirmButton } from "@/components/ConfirmButton";
import { ContractDialog } from "@/components/ContractDialog";
import { MachineHistoryDialog } from "@/components/MachineHistoryDialog";
import { MachineQrScannerDialog } from "@/components/MachineQrScannerDialog";
import { isMachineComplete } from "@/lib/report";
import { exportFilename } from "@/lib/export-filename";
import { partMatchesKeyword } from "@/lib/parts-search";
import { TagInput } from "@/components/TagInput";
import { aiPartLookup, type AiPartDraft } from "@/lib/ai-part-lookup.functions";
import { Textarea } from "@/components/ui/textarea";
import {
  CalendarDays,
  Search,
  Loader2,
  Sparkles,
  Camera,
  Package,
  MapPin,
  Clock,
  CalendarClock,
  MessageCircle,
  Phone,
  Wrench,
  Printer,
  Share2,
  QrCode,
  Download,
  Smartphone,
  ChevronDown,
  Trash2,
} from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { GoogleMapsPin } from "@/components/GoogleMapsPin";

function formatDate(d: string | null | undefined): string {
  if (!d) return "-";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return d;
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const yyyy = dt.getFullYear() + 543; // พ.ศ.
  return `${dd}/${mm}/${yyyy}`;
}


export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ค้นหาอะไหล่ปั๊มลม" },
      {
        name: "description",
        content: "ค้นหาอะไหล่ปั๊มลมด้วยรหัส ชื่อ หรือรุ่น พร้อมกรองตามหมวดหมู่และเช็กสต็อก",
      },
      { property: "og:title", content: "ค้นหาอะไหล่ปั๊มลม" },
      { property: "og:description", content: "ค้นหาอะไหล่ปั๊มลมตามรุ่นและ S/N พร้อมเช็กสต็อก" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HomePage,
});

type Category = { id: string; name: string; sort_order: number | null };
type Product = {
  id: string;
  name: string;
  part_number: string;
  price: number | null;
  image_url: string | null;
  description: string | null;
  stock_quantity: number | null;
  storage_location: string | null;
  service_interval_hours: number | null;
  category_id: string | null;
  cross_reference_parts: string[] | null;
  supported_serials: string[] | null;
  is_verified: boolean | null;
  reference_url: string | null;
  categories: { id: string; name: string } | null;
  compressor_models: { id: string; name: string; brands: { name: string } | null } | null;
};

function HomePage() {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("sn");
  const [searchOpen, setSearchOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<string | null>(null);
  const [historyInitialTab, setHistoryInitialTab] = useState<"timeline" | "parts">("timeline");
  const [seller, setSeller] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [focusToken, setFocusToken] = useState(0);

  // Check URL query parameters for ?history=SN or ?passport=SN
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const hist = sp.get("history") || sp.get("passport");
    if (hist) {
      setHistoryTarget(hist.trim());
    }
  }, []);

  return (
    <div className="min-w-0 space-y-5 pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {/* ===== แถวที่ 1: ปุ่มค้นหาทางลัดอัจฉริยะ & สแกนประวัติเครื่องจักร ===== */}
      <div className="sticky top-0 z-20 -mx-4 border-b bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border sm:bg-card sm:px-4 sm:shadow-sm">
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            className="h-14 flex-1 justify-start rounded-xl text-base"
            onClick={() => setSearchOpen(true)}
          >
            <Search className="mr-3 h-6 w-6" /> 🔍 ค้นหาทางลัดอัจฉริยะ (Smart Search Popup)
          </Button>
          <Button
            type="button"
            className="h-14 px-4 bg-primary/90 hover:bg-primary font-semibold text-sm gap-2 rounded-xl shrink-0 shadow-xs cursor-pointer text-primary-foreground"
            onClick={() => setScannerOpen(true)}
          >
            <QrCode className="h-5 w-5" />
            <span>สแกน QR / Digital Passport</span>
          </Button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/planner">
              <CalendarDays className="mr-1 h-4 w-4" /> ปฏิทินแพลนเนอร์
            </Link>
          </Button>
          <ThemePicker />
          <ShareAppButton />
          <AdminLockButton />
        </div>
        <div className="mt-2">
          <AlertToggles />
        </div>
      </div>

      {/* ===== แถวที่ 2: ปุ่มด่วนเพิ่มเครื่องใหม่ ===== */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <Button asChild size="sm">
          <Link to="/admin">
            <Wrench className="mr-1 h-4 w-4" /> ➕ เพิ่มเครื่องจักรใหม่ / ลูกค้าใหม่
          </Link>
        </Button>
        <span className="text-xs text-muted-foreground">เปิดหน้าจัดการข้อมูลเพื่อบันทึกเครื่องใหม่</span>
      </div>

      {/* ===== แถวที่ 3: แจ้งเตือนอายุอะไหล่ 30 วัน ===== */}
      <CollapsibleSection
        title="อะไหล่ครบกำหนดเปลี่ยนใน 30 วัน"
        subtitle="เปิดดูรายการอะไหล่ที่ใกล้ครบกำหนด"
      >
        <PartsAlertPanel />
      </CollapsibleSection>

      {/* ===== แถวที่ 4: ตารางข้อมูลทั้งหมด (ยุบแถว) ===== */}
      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="grid h-12 w-full grid-cols-2 sm:w-auto sm:inline-flex">
          <TabsTrigger value="sn" className="text-sm">ข้อมูลเครื่องจักรทั้งหมด</TabsTrigger>
          <TabsTrigger value="catalog" className="text-sm">คลังอะไหล่</TabsTrigger>
        </TabsList>
        <TabsContent value="sn" className="mt-4">
          <SnView
            q={q}
            setQ={setQ}
            seller={seller}
            setSeller={setSeller}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            focusToken={focusToken}
            onOpenHistory={(sn) => {
              setHistoryInitialTab("timeline");
              setHistoryTarget(sn);
            }}
          />
        </TabsContent>
        <TabsContent value="catalog" className="mt-4">
          <CatalogView />
        </TabsContent>
      </Tabs>

      <InstallPromptCard />

      <SmartSearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onConfirm={({ text, seller: s, status }) => {
          setSeller(s);
          setStatusFilter(status);
          setQ(String(text ?? ""));
          setTab("sn");
          setFocusToken((n) => n + 1);
        }}
        onOpenPassport={(sn) => {
          setHistoryInitialTab("parts");
          setHistoryTarget(sn);
        }}
      />

      {/* Dialog แฟ้มประวัติเครื่องจักร (Digital Passport & Maintenance Timeline) */}
      {historyTarget && (
        <MachineHistoryDialog
          open={!!historyTarget}
          onOpenChange={(open) => !open && setHistoryTarget(null)}
          serialNumber={historyTarget}
          initialTab={historyInitialTab}
        />
      )}

      {/* Dialog สแกน QR Code / ค้นหาเปิดประวัติเครื่องจักร */}
      <MachineQrScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onSelectMachine={(sn) => {
          setHistoryInitialTab("timeline");
          setHistoryTarget(sn);
        }}
      />

      {/* ปุ่มเขียนใบสั่งงานใหม่ — ขอบล่างสุดของหน้าจอ */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 py-2 backdrop-blur">
        <div className="flex w-full min-w-0 justify-center">
          <WorkOrderDialog />
        </div>
      </div>
    </div>
  );
}



function InstallPromptCard() {
  const [installEvt, setInstallEvt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsStandalone(window.matchMedia("(display-mode: standalone)").matches || (window as any).standalone === true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("install_card_dismissed");
    if (saved) setDismissed(true);
  }, []);

  const installApp = async () => {
    if (!installEvt) return;
    installEvt.prompt();
    const { outcome } = await installEvt.userChoice;
    if (outcome === "accepted") toast.success("ติดตั้งแอปแล้ว");
    setInstallEvt(null);
  };

  const dismiss = () => {
    localStorage.setItem("install_card_dismissed", "1");
    setDismissed(true);
  };

  if (dismissed || isStandalone) return null;

  return (
    <Card className="border-primary/20 bg-primary/5">
      <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-primary">
            <Download className="h-5 w-5" />
            ใช้งานเหมือนแอปบนมือถือ
          </div>
          <p className="text-sm text-muted-foreground">
            ติดตั้งลงหน้าจอโฮมเพื่อเปิดค้นหาได้ทันที ไม่ต้องเปิดเว็บไซต์ทุกครั้ง
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {installEvt ? (
            <Button size="sm" onClick={installApp}>
              <Download className="mr-1 h-4 w-4" /> ติดตั้งแอป
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => toast.info("iOS: กดแชร์ → เพิ่มลงหน้าจอโฮม\nAndroid: เมนู ⋮ → เพิ่มลงหน้าจอโฮม")}>
              <Smartphone className="mr-1 h-4 w-4" /> วิธีติดตั้ง
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={dismiss}>
            ซ่อน
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ShareAppButton() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [installEvt, setInstallEvt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setUrl(`${window.location.origin}/`);
    setIsStandalone(window.matchMedia("(display-mode: standalone)").matches || (window as any).standalone === true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const shareToLine = () => {
    const text = `ระบบค้นหาอะไหล่ปั๊มลม — ค้นหาอะไหล่ด้วย S/N หรือรุ่นเครื่อง\n${url}`;
    // Try native LINE app first, fallback to web
    const lineApp = `line://msg/text/${encodeURIComponent(text)}`;
    const lineWeb = `https://line.me/R/msg/text/?${encodeURIComponent(text)}`;
    const now = Date.now();
    window.location.href = lineApp;
    setTimeout(() => {
      if (Date.now() - now < 1500) {
        window.open(lineWeb, "_blank");
      }
    }, 800);
  };

  const nativeShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: "ระบบค้นหาอะไหล่ปั๊มลม",
          text: "ค้นหาอะไหล่ปั๊มลมด้วย S/N หรือรุ่นเครื่อง",
          url,
        });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("คัดลอกลิงก์แล้ว");
      }
    } catch {
      /* user cancelled */
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("คัดลอกลิงก์แล้ว");
    } catch {
      toast.error("คัดลอกไม่สำเร็จ");
    }
  };

  const saveQr = () => {
    const canvas = document.querySelector<HTMLCanvasElement>("#share-app-qr canvas");
    if (!canvas) return toast.error("ยังสร้าง QR ไม่สำเร็จ");
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "qr-ระบบค้นหาอะไหล่.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast.success("บันทึกรูป QR แล้ว");
    }, "image/png");
  };

  const installApp = async () => {
    if (!installEvt) return;
    installEvt.prompt();
    const { outcome } = await installEvt.userChoice;
    if (outcome === "accepted") toast.success("ติดตั้งแอปแล้ว");
    setInstallEvt(null);
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <QrCode className="mr-1 h-4 w-4" /> แชร์แอป
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-none overflow-y-auto sm:w-[calc(100vw-2rem)]">
          <DialogHeader>
            <DialogTitle>แชร์แอปให้ผู้อื่นใช้งาน</DialogTitle>
            <DialogDescription>
              ผู้รับสามารถกดเปิดแล้วค้นหาข้อมูลได้ทันที ไม่ต้องพิมพ์ URL
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4 py-2">
            {url && (
              <div id="share-app-qr" className="rounded-xl border-4 border-white bg-white p-3 shadow-sm">
                <QRCodeCanvas value={url} size={240} includeMargin />
              </div>
            )}
            <div className="w-full rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">วิธีใช้งาน</p>
              <ol className="mt-1 list-inside list-decimal space-y-0.5">
                <li>สแกน QR ด้วยกล้องในแอป LINE หรือกล้องมือถือ</li>
                <li>กดเปิดลิงก์ที่ขึ้นมา</li>
                <li>กด “เพิ่มลงหน้าจอโฮม” เพื่อใช้เหมือนแอป</li>
              </ol>
            </div>
            <div className="flex w-full flex-wrap justify-center gap-2">
              <Button variant="outline" size="sm" onClick={saveQr}>
                บันทึกรูป QR
              </Button>
              {installEvt && !isStandalone && (
                <Button variant="default" size="sm" onClick={installApp}>
                  ติดตั้งลงเครื่อง
                </Button>
              )}
            </div>
          </div>
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button variant="outline" onClick={copyLink} className="w-full sm:w-auto">
              คัดลอกลิงก์
            </Button>
            <Button variant="outline" onClick={nativeShare} className="w-full sm:w-auto">
              <Share2 className="mr-1 h-4 w-4" /> แชร์
            </Button>
            <Button onClick={shareToLine} className="w-full sm:w-auto">
              <MessageCircle className="mr-1 h-4 w-4" /> ส่งเข้า LINE
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}




/* ---------------- Catalog ---------------- */

function CatalogView() {
  const [q, setQ] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Product | null>(null);
  const [lineUrl, setLineUrl] = useState("https://line.me/");
  const [contact, setContact] = useState("");
  const [serialsByProduct, setSerialsByProduct] = useState<Record<string, string[]>>({});
  const [crossRefsByProduct, setCrossRefsByProduct] = useState<Record<string, string[]>>({});
  const [aiOpen, setAiOpen] = useState(false);

  useEffect(() => {
    const load = async () => {
      const [cats, prods, settings, mp] = await Promise.all([
        supabase.from("categories").select("id, name, sort_order").order("sort_order"),
        supabase
          .from("products")
          .select(
            `id, name, part_number, price, image_url, description, stock_quantity,
             storage_location, service_interval_hours, category_id,
             cross_reference_parts, supported_serials, is_verified, reference_url,
             categories ( id, name ),
             compressor_models ( id, name, brands ( name ) )`
          )
          .order("name"),
        supabase.from("app_settings").select("key, value"),
        supabase.from("machine_parts").select("product_id, cross_reference_parts, machine_units(serial_number)"),
      ]);
      if (cats.data) setCategories(cats.data as Category[]);
      if (prods.data) setProducts(prods.data as unknown as Product[]);
      const map: Record<string, string[]> = {};
      const refs: Record<string, string[]> = {};
      for (const r of (mp.data ?? []) as unknown as { product_id: string | null; cross_reference_parts?: string[] | null; machine_units: { serial_number: string } | null }[]) {
        if (r.product_id) (refs[r.product_id] ??= []).push(...(r.cross_reference_parts ?? []));
        if (!r.product_id || !r.machine_units?.serial_number) continue;
        (map[r.product_id] ||= []).push(r.machine_units.serial_number);
      }
      setSerialsByProduct(map);
      setCrossRefsByProduct(refs);
      if (settings.data) {
        const m = new Map(settings.data.map((s) => [s.key, s.value]));
        setLineUrl(m.get("line_url") || "https://line.me/");
        setContact(m.get("purchase_contact") || "");
      }
      setLoading(false);
    };
    void load();
    window.addEventListener("app:connection-restored", load);
    window.addEventListener("app:data-changed", load);
    return () => { window.removeEventListener("app:connection-restored", load); window.removeEventListener("app:data-changed", load); };
  }, []);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (selectedCat && p.category_id !== selectedCat) return false;
      return partMatchesKeyword(
        {
          name: p.name,
          part_number: p.part_number,
          cross_reference_parts: [...(p.cross_reference_parts ?? []), ...(crossRefsByProduct[p.id] ?? [])],
          supported_serials: p.supported_serials,
          brandName: p.compressor_models?.brands?.name,
          categoryName: p.categories?.name,
          modelName: p.compressor_models?.name,
          linkedSerials: serialsByProduct[p.id] ?? [],
        },
        q,
      );
    });
  }, [products, q, selectedCat, serialsByProduct, crossRefsByProduct]);

  const PAGE_SIZE = 50;
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    setPage(1);
  }, [q, selectedCat]);
  const pageItems = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  return (
    <div className="space-y-5">
      <div className="grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหารหัสอะไหล่ / พาร์ทเทียบ / ชื่อ / ยี่ห้อ / หมวด / S/N เครื่อง"
            className="h-12 pl-10 text-base"
          />
        </div>
        <Button className="h-12 px-5" onClick={() => setQ((v) => v.trim())}>
          <Search className="mr-1 h-4 w-4" /> ค้นหา
        </Button>
      </div>


      <div className="flex flex-wrap gap-2">
        <FilterChip active={selectedCat === null} onClick={() => setSelectedCat(null)}>
          ทั้งหมด
        </FilterChip>
        {categories.map((c) => (
          <FilterChip
            key={c.id}
            active={selectedCat === c.id}
            onClick={() => setSelectedCat(c.id)}
          >
            {c.name}
          </FilterChip>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 py-10 text-center text-sm text-muted-foreground">
            <p>ไม่พบอะไหล่ที่ตรงกับเงื่อนไข</p>
            {q.trim() && (
              <Button variant="outline" onClick={() => setAiOpen(true)}>
                <Sparkles className="mr-1 h-4 w-4" /> 🔍 ค้นหาข้อมูลด้วย AI / Web Search
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            พบ {filtered.length} รายการ · แสดงหน้า {page} จาก {totalPages} (หน้าละ {PAGE_SIZE} รายการ)
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pageItems.map((p) => (
              <ProductCard key={p.id} product={p} onOpen={() => setSelected(p)} />
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
                ก่อนหน้า
              </Button>
              <span className="text-sm text-muted-foreground">
                {page} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((n) => n + 1)}
              >
                ถัดไป
              </Button>
            </div>
          )}
        </>
      )}

      <ProductModal
        product={selected}
        onClose={() => setSelected(null)}
        lineUrl={lineUrl}
        contact={contact}
      />
      <AiPartDraftDialog
        open={aiOpen}
        onOpenChange={setAiOpen}
        query={q}
        categories={categories}
        onSaved={(p) => setProducts((rows) => [...rows, p])}
      />
    </div>
  );
}

/** ฟอร์มร่างจาก AI — ช่างตรวจสอบแล้วกดยืนยันเพื่อบันทึกเข้าคลังพร้อมสถานะตรวจสอบแล้ว */
function AiPartDraftDialog({
  open,
  onOpenChange,
  query,
  categories,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  query: string;
  categories: Category[];
  onSaved: (p: Product) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<AiPartDraft | null>(null);
  const [categoryId, setCategoryId] = useState("");

  useEffect(() => {
    if (!open) return;
    setDraft(null);
    setCategoryId("");
    setLoading(true);
    aiPartLookup({ data: { query: query.trim(), categories: categories.map((c) => c.name) } })
      .then((res) => {
        setDraft(res.draft);
        const match = categories.find(
          (c) => c.name.trim().toLowerCase() === res.draft.category_name.trim().toLowerCase(),
        );
        if (match) setCategoryId(match.id);
      })
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : "ค้นหาด้วย AI ไม่สำเร็จ");
        onOpenChange(false);
      })
      .finally(() => setLoading(false));
  }, [open]);

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim() || !draft.part_number.trim())
      return toast.error("กรอกชื่อและ Part Number ก่อนบันทึก");
    setSaving(true);
    const { data, error } = await supabase
      .from("products")
      .insert({
        name: draft.name.trim(),
        part_number: draft.part_number.trim(),
        description: draft.description.trim() || null,
        category_id: categoryId || null,
        cross_reference_parts: draft.cross_reference_parts,
        reference_url: draft.reference_url || null,
        is_verified: true,
        stock_quantity: 0,
      })
      .select(
        `id, name, part_number, price, image_url, description, stock_quantity,
         storage_location, service_interval_hours, category_id,
         cross_reference_parts, supported_serials, is_verified, reference_url,
         categories ( id, name ),
         compressor_models ( id, name, brands ( name ) )`,
      )
      .single();
    setSaving(false);
    if (error) return toast.error("บันทึกไม่สำเร็จ: " + error.message);
    onSaved(data as unknown as Product);
    toast.success("✅ ยืนยันและบันทึกเข้าคลังอะไหล่แล้ว");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-none overflow-y-auto sm:w-[calc(100vw-2rem)]">
        <DialogHeader>
          <DialogTitle>🔍 ผลค้นหาด้วย AI — ตรวจสอบก่อนบันทึก</DialogTitle>
          <DialogDescription>
            AI ร่างข้อมูลจากเว็บให้แล้ว กรุณาตรวจสอบความถูกต้องก่อนกดยืนยันบันทึก
          </DialogDescription>
        </DialogHeader>
        {loading || !draft ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> AI กำลังค้นหาข้อมูล “{query.trim()}” …
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">ชื่ออะไหล่</label>
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Part Number</label>
                <Input value={draft.part_number} onChange={(e) => setDraft({ ...draft, part_number: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">หมวดอะไหล่</label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger><SelectValue placeholder="เลือกหมวด" /></SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">แหล่งอ้างอิง (URL)</label>
                <Input value={draft.reference_url} onChange={(e) => setDraft({ ...draft, reference_url: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">พาร์ทเทียบ (พิมพ์แล้วกด Enter)</label>
              <TagInput
                value={draft.cross_reference_parts}
                onChange={(tags) => setDraft({ ...draft, cross_reference_parts: tags })}
                placeholder="เช่น CF-500, P181001"
                aria-label="พาร์ทเทียบ"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">รายละเอียด</label>
              <Textarea
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                rows={3}
              />
            </div>
            <DialogFooter className="gap-2 sm:justify-start">
              <Button onClick={save} disabled={saving}>
                {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                ✅ ยืนยันข้อมูลถูกต้องและบันทึก
              </Button>
              <Button variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FilterChip({
  children,
  active,
  onClick,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "rounded-full border px-3 py-1.5 text-sm transition-colors " +
        (active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-accent")
      }
    >
      {children}
    </button>
  );
}

function ProductCard({ product, onOpen }: { product: Product; onOpen: () => void }) {
  const stock = product.stock_quantity ?? 0;
  const inStock = stock > 0;
  const model = product.compressor_models
    ? `${product.compressor_models.brands?.name ?? ""} ${product.compressor_models.name}`.trim()
    : null;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="aspect-square w-full overflow-hidden bg-muted">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            className="h-full w-full object-cover transition-transform group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Package className="h-10 w-10 text-muted-foreground/50" />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold">{product.name}</h3>
            <p className="truncate text-xs text-muted-foreground">
              Part# {product.part_number}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Badge variant={inStock ? "default" : "secondary"}>
              {inStock ? `มี ${stock}` : "หมด"}
            </Badge>
            {product.is_verified && (
              <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-700">
                ✓ ตรวจสอบแล้ว
              </Badge>
            )}
          </div>
        </div>
        {(product.cross_reference_parts?.length ?? 0) > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-muted-foreground">พาร์ทเทียบ:</span>
            {product.cross_reference_parts!.slice(0, 3).map((c) => (
              <Badge key={c} variant="outline" className="font-mono text-[10px]">
                {c}
              </Badge>
            ))}
            {product.cross_reference_parts!.length > 3 && (
              <span className="text-[10px] text-muted-foreground">+{product.cross_reference_parts!.length - 3}</span>
            )}
          </div>
        )}
        {product.categories && (
          <div className="text-xs text-muted-foreground">{product.categories.name}</div>
        )}
        {model && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Wrench className="h-3 w-3" /> {model}
          </div>
        )}
        {product.storage_location && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" /> ชั้น {product.storage_location}
          </div>
        )}
      </div>
    </button>
  );
}

function ProductModal({
  product,
  onClose,
  lineUrl,
  contact,
}: {
  product: Product | null;
  onClose: () => void;
  lineUrl: string;
  contact: string;
}) {
  return (
    <Dialog open={!!product} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-none overflow-y-auto sm:w-[calc(100vw-2rem)]">
        {product && (
          <>
            <DialogHeader>
              <DialogTitle>{product.name}</DialogTitle>
              <DialogDescription>Part# {product.part_number}</DialogDescription>
            </DialogHeader>
            {product.image_url && (
              <img
                src={product.image_url}
                alt={product.name}
                className="w-full rounded-lg object-cover"
              />
            )}
            <div className="grid min-w-0 grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <Info
                label="สถานะ"
                value={(product.stock_quantity ?? 0) > 0 ? `มีสินค้า (${product.stock_quantity})` : "สินค้าหมด"}
              />
              <Info label="หมวดหมู่" value={product.categories?.name ?? "-"} />
              <Info
                label="ตำแหน่งจัดเก็บ"
                value={product.storage_location ? `ชั้น ${product.storage_location}` : "-"}
              />
              <Info
                label="ราคา"
                value={product.price != null ? `฿${Number(product.price).toLocaleString()}` : "-"}
              />
              <Info
                label="รุ่นที่รองรับ"
                value={
                  product.compressor_models
                    ? `${product.compressor_models.brands?.name ?? ""} ${product.compressor_models.name}`.trim()
                    : "-"
                }
              />
              <Info
                label="รอบเปลี่ยน (ชม.)"
                value={
                  product.service_interval_hours ? `${product.service_interval_hours} ชม.` : "-"
                }
              />
              <Info
                label="สถานะข้อมูล"
                value={product.is_verified ? "✓ ตรวจสอบแล้วโดยช่าง" : "ยังไม่ได้ตรวจสอบ"}
              />
            </div>
            {(product.cross_reference_parts?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground">พาร์ทเทียบ (Cross-Ref):</span>
                {(product.cross_reference_parts ?? []).map((c) => (
                  <Badge key={c} variant="outline" className="font-mono text-xs">
                    {c}
                  </Badge>
                ))}
              </div>
            )}
            {(product.supported_serials?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground">S/N ที่รองรับ:</span>
                {(product.supported_serials ?? []).map((s) => (
                  <Badge key={s} variant="secondary" className="font-mono text-xs">
                    {s}
                  </Badge>
                ))}
              </div>
            )}
            {product.reference_url && (
              <a
                href={product.reference_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-primary underline break-all"
              >
                แหล่งอ้างอิง: {product.reference_url}
              </a>
            )}
            {product.description && (
              <div className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
                {product.description}
              </div>
            )}
            <DialogFooter className="gap-2 sm:justify-start">
              <Button asChild>
                <a href={lineUrl} target="_blank" rel="noreferrer">
                  <MessageCircle className="mr-2 h-4 w-4" /> ส่งข้อมูลเข้า LINE
                </a>
              </Button>
              {contact && (
                <Button variant="outline" asChild>
                  <a href={`tel:${contact}`}>
                    <Phone className="mr-2 h-4 w-4" /> ติดต่อฝ่ายจัดซื้อ
                  </a>
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Info({ label, value, action }: { label: string; value: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-md border bg-card/50 p-2.5">
      <div className="flex items-center justify-between text-[11px] uppercase tracking-wide text-muted-foreground">
        <span>{label}</span>
        {action}
      </div>
      <div className="mt-0.5 font-medium">{value}</div>
    </div>
  );
}

/* ---------------- S/N View ---------------- */

type MachinePart = {
  id: string;
  quantity: number;
  cross_reference_parts?: string[] | null;
  substitution_note?: string | null;
  note: string | null;
  hours_used: number | null;
  last_changed_at: string | null;
  service_interval_hours: number | null;
  products: {
    id: string;
    name: string;
    part_number: string;
    price: number | null;
    image_url: string | null;
    storage_location: string | null;
    service_interval_hours: number | null;
    stock_quantity: number | null;
    categories: { id: string; name: string; sort_order: number | null } | null;
  } | null;
};

type MachineResult = {
  id: string;
  serial_number: string;
  customer_sn?: string | null;
  install_date: string | null;
  daily_hours: number | null;
  note: string | null;
  customers: { id: string; cust_id?: string | null; name: string; phone: string | null } | null;
  compressor_models:
    | { id: string; name: string; brands: { id: string; name: string } | null }
    | null;
  data_complete?: boolean | null;
  machine_parts: MachinePart[];
};

function SnView({
  q,
  setQ,
  seller,
  setSeller,
  statusFilter,
  setStatusFilter,
  focusToken,
  onOpenHistory,
}: {
  q: string;
  setQ: (v: string) => void;
  seller: string | null;
  setSeller: (v: string | null) => void;
  statusFilter: string | null;
  setStatusFilter: (v: string | null) => void;
  focusToken: number;
  onOpenHistory?: (sn: string) => void;
}) {
  const [sellerQ, setSellerQ] = useState("");
  const [zoneFilter, setZoneFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [units, setUnits] = useState<MachineResult[]>([]);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());


  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("machine_units")
      .select(
        `id, serial_number, customer_sn, install_date, daily_hours, note,
         site_name, address_line, district, province, seller, status, data_complete,
         warranty_end, contract_service,
         customers ( id, cust_id, name, phone ),
         compressor_models ( id, name, brands ( id, name ) ),
         machine_parts (
           id, quantity, note, cross_reference_parts, substitution_note, hours_used, last_changed_at, service_interval_hours,
           products (
             id, name, part_number, price, image_url, storage_location,
             service_interval_hours, stock_quantity,
             categories ( id, name, sort_order )
           )
         )`
      )
      .order("serial_number");
    setLoading(false);
    if (error || !data) {
      const cached = isOffline() ? loadOffline<MachineResult[]>("machine_units") : null;
      if (cached?.length) {
        setUnits(cached);
        const at = offlineSavedAt("machine_units");
        toast.warning(
          "ออฟไลน์อยู่ — แสดงข้อมูลที่บันทึกไว้ในเครื่อง" +
            (at ? ` (ล่าสุด ${at.toLocaleString("th-TH-u-ca-buddhist")})` : ""),
        );
        return;
      }
      const msg = error?.message ?? "";
      if (/401|เข้าใช้งานอีกครั้ง/.test(msg) || (error as { code?: string })?.code === "401")
        return toast.warning("เซสชันหมดอายุ กรุณาใส่รหัสเข้าใช้งานอีกครั้ง");
      return toast.error("สัญญาณไม่เสถียร โหลดข้อมูลไม่สำเร็จ (ลองซ้ำ 3 ครั้งแล้ว) — ระบบจะโหลดใหม่อัตโนมัติเมื่อเชื่อมต่อได้", { id: "load-error" });
    }
    const rows = (data as unknown as MachineResult[]).filter(
      (u) => !isValueRemoved(u.serial_number) && !isValueRemoved(u.id),
    );
    setUnits(rows);
    saveOffline("machine_units", rows);
  }
  useEffect(() => {
    void load();
    const onOptionRemoved = () => {
      setUnits((prev) =>
        prev.filter((u) => !isValueRemoved(u.serial_number) && !isValueRemoved(u.id)),
      );
    };
    window.addEventListener("app:connection-restored", load);
    window.addEventListener("app:data-changed", load);
    window.addEventListener("app:option-removed", onOptionRemoved);
    return () => {
      window.removeEventListener("app:connection-restored", load);
      window.removeEventListener("app:data-changed", load);
      window.removeEventListener("app:option-removed", onOptionRemoved);
    };
  }, []);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const sn = sp.get("sn");
    if (sn) setQ(sn);
  }, []);


  const sellers = useMemo(
    () =>
      Array.from(
        new Set(units.map((u) => ((u as any).seller ?? "").trim()).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b, "th")),
    [units],
  );

  const visibleSellers = useMemo(() => {
    const kw = sellerQ.trim().toLowerCase();
    if (!kw) return sellers;
    return sellers.filter((s) => s.toLowerCase().includes(kw));
  }, [sellers, sellerQ]);

  const statusCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of units) {
      const s = ((u as any).status ?? "").trim() || "ไม่ระบุสถานะ";
      map.set(s, (map.get(s) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [units]);

  // Distinct zones/provinces/areas
  const availableZones = useMemo(() => {
    const set = new Set<string>();
    for (const u of units) {
      const p = ((u as any).province ?? "").trim();
      if (p) set.add(p);
      const d = ((u as any).district ?? "").trim();
      if (d) set.add(d);
      const s = ((u as any).site_name ?? "").trim();
      if (s) set.add(s);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "th"));
  }, [units]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    const sellerKw = sellerQ.trim().toLowerCase();
    return units.filter((u) => {
      const unitSeller = ((u as any).seller ?? "").trim();
      const unitStatus = ((u as any).status ?? "").trim() || "ไม่ระบุสถานะ";
      if (seller && unitSeller !== seller) return false;
      if (statusFilter && unitStatus !== statusFilter) return false;
      if (sellerKw && !unitSeller.toLowerCase().includes(sellerKw)) return false;
      if (zoneFilter) {
        const uProv = ((u as any).province ?? "").trim().toLowerCase();
        const uDist = ((u as any).district ?? "").trim().toLowerCase();
        const uSite = ((u as any).site_name ?? "").trim().toLowerCase();
        const uAddr = ((u as any).address_line ?? "").trim().toLowerCase();
        const z = zoneFilter.toLowerCase();
        if (!uProv.includes(z) && !uDist.includes(z) && !uSite.includes(z) && !uAddr.includes(z)) {
          return false;
        }
      }
      if (!kw) return true;
      const brand = u.compressor_models?.brands?.name ?? "";
      const model = u.compressor_models?.name ?? "";
      const cust = `${(u.customers as any)?.cust_id ?? ""} ${u.customers?.name ?? ""}`;
      const phone = u.customers?.phone ?? "";
      const parts = (u.machine_parts ?? [])
        .map((mp) =>
          `${mp.products?.name ?? ""} ${mp.products?.part_number ?? ""} ${mp.products?.categories?.name ?? ""}`
        )
        .join(" ");
      const loc = `${(u as any).site_name ?? ""} ${(u as any).district ?? ""} ${(u as any).province ?? ""} ${unitSeller} ${unitStatus}`;
      return `${u.serial_number ?? ""} ${u.customer_sn ?? ""} ${brand} ${model} ${cust} ${phone} ${parts} ${loc}`
        .toLowerCase()
        .includes(kw);
    }).sort((a, b) => String(a.serial_number ?? "").localeCompare(String(b.serial_number ?? ""), "th"));
  }, [units, q, seller, sellerQ, statusFilter, zoneFilter]);


  // ค่าเริ่มต้น: พับปิดทุกเครื่อง
  useEffect(() => {
    setOpenIds(new Set());
  }, [q, seller, statusFilter, zoneFilter]);

  // กด "ตกลง" ในป๊อปอัป → กางแถวที่ตรงและเลื่อนหน้าจอไปหา
  useEffect(() => {
    if (!focusToken) return;
    const first = filtered[0];
    if (!first) return;
    setOpenIds(new Set([first.id]));
    setTimeout(() => {
      document.getElementById(`machine-${first.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 150);
  }, [focusToken, filtered.length]);


  return (
    <div className="space-y-5">
      <datalist id="sn-search-options">
        {units.map((u) => {
          const label = [
            u.serial_number,
            u.customer_sn ? `S/N ลูกค้า ${u.customer_sn}` : null,
            u.compressor_models?.brands?.name,
            u.compressor_models?.name,
            u.customers?.cust_id ? `รหัส ${u.customers.cust_id}` : null,
            u.customers?.name,
          ].filter(Boolean).join(" • ");
          return <option key={u.id} value={u.serial_number}>{label}</option>;
        })}
      </datalist>


      {sellers.length > 0 && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="ค้นหาด้วยชื่อผู้ขาย"
              value={sellerQ}
              onChange={(e) => setSellerQ(e.target.value)}
              className="h-10 pl-10 text-base"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">ผู้ขาย:</span>
            <FilterChip active={seller === null} onClick={() => setSeller(null)}>
              ทั้งหมด
            </FilterChip>
            {visibleSellers.map((s) => (
              <FilterChip key={s} active={seller === s} onClick={() => setSeller(s)}>
                {s}
              </FilterChip>
            ))}
          </div>
        </div>
      )}

      {/* กรองตามโซน / พื้นที่ติดตั้ง */}
      {availableZones.length > 0 && (
        <CollapsibleSection
          title={`โซน / พื้นที่ติดตั้ง (${availableZones.length} พื้นที่)`}
          subtitle="กรองรายการตามโซน จังหวัด หรือสถานที่ติดตั้งเครื่อง"
        >
          <div className="flex flex-wrap items-center gap-2">
            <FilterChip active={zoneFilter === null} onClick={() => setZoneFilter(null)}>
              ทุกพื้นที่
            </FilterChip>
            {availableZones.map((z) => (
              <FilterChip
                key={z}
                active={zoneFilter === z}
                onClick={() => setZoneFilter(zoneFilter === z ? null : z)}
              >
                {z}
              </FilterChip>
            ))}
          </div>
        </CollapsibleSection>
      )}

      {units.length > 0 && (
        <CollapsibleSection
          title={`สถานะเครื่อง (ทั้งหมด ${units.length} เครื่อง)`}
          subtitle="กรองรายการตามสถานะเครื่อง"
        >
          <div className="flex flex-wrap items-center gap-2">
            <FilterChip active={statusFilter === null} onClick={() => setStatusFilter(null)}>
              ทั้งหมด ({units.length})
            </FilterChip>
            {statusCounts.map(([s, n]) => (
              <FilterChip
                key={s}
                active={statusFilter === s}
                onClick={() => setStatusFilter(statusFilter === s ? null : s)}
              >
                {s} ({n})
              </FilterChip>
            ))}
          </div>
        </CollapsibleSection>
      )}


      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            ไม่พบเครื่องที่ตรงกับคำค้นหา
          </CardContent>
        </Card>
      ) : (
        <CollapsibleSection
          title={`ข้อมูลเครื่องจักรทั้งหมด (พบ ${filtered.length} เครื่อง)`}
          subtitle="แสดงชื่อลูกค้าและ S/N — กด แฟ้มประวัติ เพื่อดูประวัติการบริการ"
        >
          <div className="space-y-2">
            {filtered.map((u) => (
              <MachineCard
                key={u.id}
                unit={u}
                open={openIds.has(u.id)}
                onDeleted={load}
                onOpenHistory={onOpenHistory}
                onToggle={() =>
                  setOpenIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(u.id)) next.delete(u.id);
                    else next.add(u.id);
                    return next;
                  })
                }
              />
            ))}
          </div>
        </CollapsibleSection>
      )}


    </div>
  );
}

/** เลือก "ชุดอะไหล่" สำเร็จรูป แล้วเพิ่มอะไหล่ทั้งชุดลงเครื่องในคลิกเดียว */
function BundleApply({ unitId, onApplied }: { unitId: string; onApplied: () => void }) {
  const { bundles } = useBundles();
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  if (bundles.length === 0) return null;

  const apply = async () => {
    const b = bundles.find((x) => x.id === pick);
    if (!b) return toast.error("เลือกชุดอะไหล่ก่อน");
    if (b.items.length === 0) return toast.error("ชุดนี้ยังไม่มีรายการอะไหล่");
    setBusy(true);
    const { data: exist } = await supabase
      .from("machine_parts")
      .select("product_id")
      .eq("machine_unit_id", unitId);
    const has = new Set((exist ?? []).map((r: any) => r.product_id));
    const rows = b.items
      .filter((it) => !has.has(it.product_id))
      .map((it) => ({ machine_unit_id: unitId, product_id: it.product_id, quantity: it.quantity }));
    if (rows.length === 0) {
      setBusy(false);
      return toast.info("อะไหล่ในชุดนี้อยู่ในเครื่องครบแล้ว");
    }
    const { error } = await supabase.from("machine_parts").insert(rows);
    setBusy(false);
    if (error) return toast.error("เพิ่มชุดอะไหล่ไม่สำเร็จ: " + error.message);
    toast.success(`เพิ่ม "${b.name}" (${rows.length} รายการ) ลงเครื่องแล้ว`);
    onApplied();
  };

  return (
    <div className="no-print mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2">
      <span className="text-xs text-muted-foreground">📦 ใส่ชุดอะไหล่สำเร็จรูป:</span>
      <div className="w-full sm:w-64">
        <Select value={pick} onValueChange={setPick}>
          <SelectTrigger className="h-9 w-full">
            <SelectValue placeholder="— เลือกชุด —" />
          </SelectTrigger>
          <SelectContent>
            {bundles.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name} ({b.items.length} รายการ)
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button size="sm" onClick={apply} disabled={busy || !pick}>
        {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}เพิ่มทั้งชุด
      </Button>
    </div>
  );
}

function MachineCard({
  unit,
  open,
  onToggle,
  onDeleted,
  onOpenHistory,
}: {
  unit: MachineResult;
  open: boolean;
  onToggle: () => void;
  onDeleted?: () => void;
  onOpenHistory?: (sn: string) => void;
}) {
  const { isAdmin } = useAccess();
  const grouped = groupByCategory(unit.machine_parts ?? []);
  const [logs, setLogs] = useState<any[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [contractOpen, setContractOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    supabase
      .from("maintenance_logs")
      .select("id, done_date, service_type, job_detail, result, note")
      .eq("machine_unit_id", unit.id)
      .order("done_date", { ascending: false })
      .then(({ data }) => setLogs(data ?? []));
  }, [open, unit.id]);
  const model = unit.compressor_models
    ? `${unit.compressor_models.brands?.name ?? ""} ${unit.compressor_models.name}`.trim()
    : "-";
  const complete = isMachineComplete(unit as any);

  async function deleteUnit() {
    setDeleting(true);
    await deleteAsAdmin("machine_parts", { machine_unit_id: unit.id });
    const { error } = await deleteAsAdmin("machine_units", { id: unit.id });
    setDeleting(false);
    if (error) return toast.error("ลบไม่สำเร็จ: " + error.message);
    markValueRemoved(unit.serial_number);
    markValueRemoved(unit.id);
    void invalidateData(["machine_units", "machine_parts", "directory"]);
    toast.success(`ลบเครื่อง S/N ${unit.serial_number} แล้ว`);
    onDeleted?.();
  }

  return (
    <Card id={`machine-${unit.id}`} className="overflow-hidden">
      <div className="flex items-center gap-1 pr-2">
      <button
        type="button"
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent/40"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold">{unit.customers?.cust_id ? `[${unit.customers.cust_id}] ` : ""}{unit.customers?.name ?? "-"}</span>
          <GoogleMapsPin
            customerName={unit.customers?.name}
            address={(unit as any).address_line}
            district={(unit as any).district}
            province={(unit as any).province}
            siteName={(unit as any).site_name}
          />
          <Badge variant="outline" className="shrink-0 font-mono text-xs">
            {unit.serial_number}
          </Badge>
          {unit.customer_sn && (
            <Badge variant="secondary" className="shrink-0 font-mono text-xs">
              S/N ลูกค้า: {unit.customer_sn}
            </Badge>
          )}
          <span
            className={
              "shrink-0 rounded-full px-2 py-0.5 text-[11px] " +
              (complete
                ? "bg-emerald-500/15 text-emerald-700"
                : "bg-orange-500/15 text-orange-700")
            }
          >
            {complete ? "✅ ข้อมูลครบถ้วน" : "⚠️ ข้อมูลยังไม่ครบ"}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onOpenHistory?.(unit.serial_number);
            }}
            className="h-8 px-2.5 text-xs gap-1 border-primary/40 text-primary hover:bg-primary/10 cursor-pointer font-semibold shadow-2xs"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden xs:inline">แฟ้มประวัติ</span>
          </Button>
          <span className="flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
            {open ? "👁️ ซ่อนข้อมูล" : "👁️ ดูเพิ่มเติม"}
            <ChevronDown className={"h-4 w-4 transition-transform " + (open ? "rotate-180" : "")} />
          </span>
        </div>
      </button>
      {isAdmin && (
        <ConfirmButton
          variant="ghost"
          size="icon"
          className="shrink-0 text-destructive hover:bg-destructive/10"
          title={`ลบข้อมูลเครื่องจักรนี้ (S/N ${unit.serial_number})?`}
          description="ระบบจะลบหมายเลขเครื่องนี้และรายการอะไหล่ทั้งหมดออกจากฐานข้อมูลถาวร ย้อนกลับไม่ได้"
          confirmText="ยืนยันลบถาวร"
          onConfirm={deleteUnit}
        >
          {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        </ConfirmButton>
      )}
      </div>


      {open && (
        <CardContent id={`print-${unit.id}`} className="space-y-4 border-t pt-4">
          <div className="no-print flex flex-wrap gap-2">
            <Button
              size="sm"
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs gap-1.5 cursor-pointer"
              onClick={() => onOpenHistory?.(unit.serial_number)}
            >
              <Sparkles className="h-4 w-4" /> แฟ้มประวัติเครื่อง (Digital Passport)
            </Button>
            <PdfPreviewButton unitId={unit.id} serial={unit.serial_number} />
            <Button size="sm" variant="outline" onClick={() => shareMachine(unit)}>
              <Share2 className="mr-1 h-4 w-4" /> ส่งออก / แชร์
            </Button>
            <Button size="sm" variant="outline" onClick={() => setContractOpen(true)}>
              <CalendarClock className="mr-1 h-4 w-4" /> สัญญาคอนแทร
            </Button>
          </div>
          <ContractDialog
            open={contractOpen}
            onOpenChange={setContractOpen}
            machineUnitId={unit.id}
            serialNumber={unit.serial_number}
            machineLabel={model}
            customerId={(unit as any).customer_id ?? null}
            customerName={unit.customers?.name ?? ""}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Info label="S/N" value={unit.serial_number} />
            <Info label="S/N ลูกค้า" value={unit.customer_sn || "-"} />
            <Info label="สถานะเครื่อง" value={(unit as any).status ?? "-"} />
            <Info label="รุ่นเครื่อง" value={model} />
            <Info
              label="ลูกค้า"
              value={unit.customers?.name ?? "-"}
              action={
                unit.customers?.name ? (
                  <GoogleMapsPin
                    variant="badge"
                    label="นำทาง"
                    customerName={unit.customers.name}
                    address={(unit as any).address_line}
                    district={(unit as any).district}
                    province={(unit as any).province}
                  />
                ) : undefined
              }
            />
            <Info label="รหัสลูกค้า" value={(unit.customers as any)?.cust_id ?? "-"} />
            <Info label="เบอร์โทร" value={unit.customers?.phone ?? "-"} />
            <Info
              label="ชม.ทำงาน/วัน"
              value={unit.daily_hours != null ? `${unit.daily_hours} ชม.` : "-"}
            />
            {unit.install_date && <Info label="วันที่ติดตั้ง" value={formatDate(unit.install_date)} />}
            {(unit as any).site_name && (
              <Info
                label="สถานที่ติดตั้ง"
                value={(unit as any).site_name}
                action={
                  <GoogleMapsPin
                    variant="badge"
                    label="นำทาง"
                    siteName={(unit as any).site_name}
                    customerName={unit.customers?.name}
                    address={(unit as any).address_line}
                    district={(unit as any).district}
                    province={(unit as any).province}
                  />
                }
              />
            )}
            {((unit as any).address_line || (unit as any).district || (unit as any).province) && (
              <Info
                label="ที่อยู่"
                value={[(unit as any).address_line, (unit as any).district, (unit as any).province].filter(Boolean).join(" • ")}
                action={
                  <GoogleMapsPin
                    variant="badge"
                    label="Google Maps นำทาง"
                    customerName={unit.customers?.name}
                    address={(unit as any).address_line}
                    district={(unit as any).district}
                    province={(unit as any).province}
                    siteName={(unit as any).site_name}
                  />
                }
              />
            )}
            {(unit as any).seller && <Info label="ผู้ขาย" value={(unit as any).seller} />}
          </div>

          {logs.length > 0 && (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-sm font-semibold">ประวัติซ่อมบำรุงย้อนหลัง ({logs.length})</p>
              {logs.map((l) => (
                <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    {formatDate(l.done_date)} · {l.service_type ?? "-"} · {l.job_detail ?? ""}
                    {l.note ? ` (${l.note})` : ""}
                  </span>
                  <Badge variant={l.result === "not_ok" ? "destructive" : "secondary"}>
                    {l.result === "not_ok" ? "ไม่เรียบร้อย" : "เรียบร้อย"}
                  </Badge>
                </div>
              ))}
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Package className="h-4 w-4" /> รายการอะไหล่
            </div>
            <div className="no-print">
              <BundleApply unitId={unit.id} onApplied={() => onDeleted?.()} />
            </div>
            {grouped.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                ยังไม่มีรายการอะไหล่สำหรับเครื่องนี้
              </p>
            ) : (
              <div className="space-y-3">
                {grouped.map((g) => (
                  <CollapsibleSection
                    key={g.name}
                    title={g.name}
                    subtitle={`${g.items.length} รายการ`}
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      {g.items.map((mp) => (
                        <PartRow key={mp.id} mp={mp} dailyHours={unit.daily_hours ?? null} />
                      ))}
                    </div>
                  </CollapsibleSection>
                ))}
              </div>

            )}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

function PartRow({ mp, dailyHours }: { mp: MachinePart; dailyHours: number | null }) {
  const [lastChanged, setLastChanged] = useState<string | null>(mp.last_changed_at);
  const [savingDate, setSavingDate] = useState(false);

  async function saveDate(value: string | null) {
    setSavingDate(true);
    const prev = lastChanged;
    setLastChanged(value);
    const { error } = await supabase
      .from("machine_parts")
      .update({ last_changed_at: value })
      .eq("id", mp.id);
    setSavingDate(false);
    if (error) {
      setLastChanged(prev);
      return toast.error("บันทึกวันที่ไม่สำเร็จ: " + error.message);
    }
    toast.success("อัปเดตวันที่เปลี่ยนอะไหล่แล้ว");
  }

  const interval = mp.service_interval_hours ?? mp.products?.service_interval_hours ?? null;
  const nextChange = computeNextChange(lastChanged, interval, dailyHours);
  const usedHours =
    mp.hours_used != null && mp.hours_used > 0
      ? mp.hours_used
      : lastChanged && dailyHours && dailyHours > 0
        ? Math.round(
            Math.max(0, Math.floor((Date.now() - new Date(lastChanged).getTime()) / 86400000)) * dailyHours,
          )
        : null;
  const remaining = usedHours != null && interval ? interval - usedHours : null;
  return (
    <div className="flex gap-3 rounded-lg border bg-card p-3">
      {mp.products?.image_url ? (
        <img
          src={mp.products.image_url}
          alt={mp.products.name}
          className="h-20 w-20 shrink-0 rounded object-cover"
        />
      ) : (
        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded bg-muted">
          <Package className="h-6 w-6 text-muted-foreground" />
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="truncate font-medium">{mp.products?.name}</div>
        <div className="truncate text-xs text-muted-foreground">
          อะไหล่แท้ Part# {mp.products?.part_number}
        </div>
        <div className="flex flex-wrap gap-1"><span className="text-xs text-muted-foreground">อะไหล่เทียบ:</span>{(mp.cross_reference_parts ?? []).map(code => <Badge key={code} variant="outline">{code}</Badge>)}</div>
        {mp.substitution_note && <p className="text-xs text-muted-foreground">{mp.substitution_note}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">จำนวน {mp.quantity}</Badge>
          {usedHours != null && (
            <Badge variant="outline" className="gap-1">
              <Clock className="h-3 w-3" /> ใช้แล้ว {usedHours.toLocaleString()} ชม.
            </Badge>
          )}
          {remaining != null && (
            <Badge variant={remaining <= 0 ? "destructive" : "outline"}>
              {remaining <= 0 ? "ถึงกำหนดเปลี่ยน" : `เหลือ ${remaining.toLocaleString()} ชม.`}
            </Badge>
          )}
          {mp.products?.storage_location && (
            <Badge variant="outline" className="gap-1">
              <MapPin className="h-3 w-3" /> {mp.products.storage_location}
            </Badge>
          )}
        </div>
        <div className="mt-1 grid min-w-0 grid-cols-1 gap-2 text-xs lg:grid-cols-2">
          <div className="no-print grid min-w-0 grid-cols-1 items-center gap-1 rounded bg-muted/50 px-2 py-1 lg:grid-cols-[auto_auto_minmax(0,1fr)_auto]">
            <CalendarClock className="h-3 w-3 shrink-0 text-muted-foreground" />
            <span className="shrink-0 text-muted-foreground">เปลี่ยนล่าสุด:</span>
            <DateInput
              value={lastChanged ?? ""}
              onChange={(v) => saveDate(v || null)}
              disabled={savingDate}
              size="sm"
              className="min-w-0 w-full"
            />
            <Button
              size="sm"
              variant="outline"
              className="h-7 shrink-0 px-2 text-xs"
              disabled={savingDate}
              onClick={() => saveDate(new Date().toISOString().slice(0, 10))}
            >
              วันนี้
            </Button>
          </div>
          <div className="hidden min-w-0 flex-wrap items-center gap-1 rounded bg-muted/50 px-2 py-1 print:flex">
            <span className="shrink-0 text-muted-foreground">เปลี่ยนล่าสุด:</span>
            <span className="flex-1 font-medium">{formatDate(lastChanged)}</span>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1 rounded bg-primary/10 px-2 py-1">
            <CalendarClock className="h-3 w-3 shrink-0 text-primary" />
            <span className="shrink-0 text-muted-foreground">ครั้งถัดไป:</span>
            <span className="flex-1 font-medium text-primary">{formatDate(nextChange)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function computeNextChange(
  lastChanged: string | null,
  interval: number | null,
  dailyHours: number | null,
): string | null {
  if (!lastChanged || !interval || !dailyHours || dailyHours <= 0) return null;
  const last = new Date(lastChanged);
  const days = Math.round(interval / dailyHours);
  const next = new Date(last);
  next.setDate(next.getDate() + days);
  return next.toISOString().slice(0, 10);
}

function groupByCategory(parts: MachinePart[]) {
  const map = new Map<string, { name: string; sort: number; items: MachinePart[] }>();
  for (const p of parts) {
    const cat = p.products?.categories;
    const key = cat?.id ?? "__none__";
    const name = cat?.name ?? "อื่นๆ";
    const sort = cat?.sort_order ?? 999;
    if (!map.has(key)) map.set(key, { name, sort, items: [] });
    map.get(key)!.items.push(p);
  }
  return Array.from(map.values()).sort((a, b) => a.sort - b.sort);
}

function PdfPreviewButton({ unitId, serial }: { unitId: string; serial: string }) {
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState(0); // 0 = อัตโนมัติ (ไม่ย่อ แบ่งหน้าตามความยาวจริง)
  const [orientation, setOrientation] = useState<"portrait" | "landscape">("portrait");
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [size, setSize] = useState<string>("");

  async function build(p = pages, o = orientation) {
    const el = document.getElementById(`print-${unitId}`);
    if (!el) return;
    setBusy(true);
    // โหมดส่งออก A4: บังคับความกว้างตามแนวกระดาษ + ตัวหนังสือใหญ่ขึ้น แล้วคืนค่าเดิมเมื่อจบ
    el.classList.add("export-a4");
    el.style.setProperty("width", o === "landscape" ? "1123px" : "794px", "important");
    el.style.setProperty("max-width", "none", "important");
    try {
      // รอให้เบราว์เซอร์จัดเลย์เอาต์/โหลดรูปตามขนาดใหม่ก่อนจับภาพ
      await new Promise((r) => setTimeout(r, 120));
      const { elementToPdfBlobPaged, formatBytes } = await import("@/lib/report");
      const b = await elementToPdfBlobPaged(el, p, {
        orientation: o,
        interactive: false,
        pixelRatio: 3,
        maxBytes: 12 * 1024 * 1024,
        pageBreakSelector: ".rounded-lg.border",
      });
      setBlob(b);
      setSize(formatBytes(b.size));
      setUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(b);
      });
    } catch (err) {
      console.error(err);
      toast.error("สร้าง PDF ไม่สำเร็จ");
    } finally {
      el.classList.remove("export-a4");
      el.style.width = "";
      el.style.removeProperty("max-width");
      setBusy(false);
    }
  }

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setOpen(true);
          setTimeout(() => build(), 150);
        }}
      >
        <Printer className="mr-1 h-4 w-4" /> พรีวิว / พิมพ์ PDF
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-none sm:w-[calc(100vw-2rem)]">
          <DialogHeader>
            <DialogTitle>พรีวิว PDF — {serial}</DialogTitle>
            <DialogDescription>
              กำหนดจำนวนหน้ากระดาษที่ต้องการ ระบบจะย่อเนื้อหาให้พอดีตามจำนวนหน้า
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">จำนวนหน้ากระดาษ (0 = อัตโนมัติ)</label>
              <Input
                type="number"
                min={0}
                max={20}
                value={pages}
                onChange={(e) => { const n = Math.max(0, Math.min(20, Math.floor(Number(e.target.value) || 0))); setPages(n); build(n, orientation); }}
                disabled={busy}
                className="h-9 w-24"
              />
            </div>
            <div className="flex max-w-full gap-1 overflow-x-auto pb-1">
              <Button
                size="sm"
                disabled={busy}
                variant={pages === 0 ? "default" : "outline"}
                onClick={() => { setPages(0); build(0, orientation); }}
              >
                อัตโนมัติ
              </Button>
              {[1, 2, 3, 4].map((n) => (
                <Button
                  key={n}
                  size="sm"
                  disabled={busy}
                  variant={pages === n ? "default" : "outline"}
                  onClick={() => { setPages(n); build(n, orientation); }}
                >
                  {n} หน้า
                </Button>
              ))}
            </div>
            <div className="flex max-w-full gap-1 overflow-x-auto pb-1">
              <Button
                size="sm"
                disabled={busy}
                variant={orientation === "portrait" ? "default" : "outline"}
                onClick={() => { setOrientation("portrait"); build(pages, "portrait"); }}
              >
                แนวตั้ง
              </Button>
              <Button
                size="sm"
                disabled={busy}
                variant={orientation === "landscape" ? "default" : "outline"}
                onClick={() => { setOrientation("landscape"); build(pages, "landscape"); }}
              >
                แนวนอน
              </Button>
            </div>
            <Button size="sm" onClick={() => build()} disabled={busy}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              อัปเดตพรีวิว
            </Button>
          </div>

          <div className="h-[55vh] overflow-hidden rounded border bg-muted">
            {busy ? (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : url ? (
              <iframe src={url} title="pdf-preview" className="h-full w-full" />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                ยังไม่มีพรีวิว
              </div>
            )}
          </div>

          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <span className="text-xs text-muted-foreground">
              {size ? `ขนาดไฟล์: ${size} • ${pages === 0 ? "แบ่งหน้าอัตโนมัติ" : `ไม่เกิน ${pages} หน้า`}` : ""}
            </span>
            <div className="flex min-w-0 flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!blob}
                onClick={async () => {
                  if (!blob) return;
                  const { downloadBlob } = await import("@/lib/report");
                  downloadBlob(blob, exportFilename(`ข้อมูลเครื่อง-${serial}`, new Date(), "pdf"));
                }}
              >
                <Download className="mr-1 h-4 w-4" /> ดาวน์โหลด
              </Button>
              <Button
                disabled={!blob}
                onClick={async () => {
                  if (!blob) return;
                  const { shareOrDownload } = await import("@/lib/report");
                  await shareOrDownload(blob, exportFilename(`ข้อมูลเครื่อง-${serial}`, new Date(), "pdf"), `ข้อมูลเครื่อง ${serial}`);
                }}
              >
                <Share2 className="mr-1 h-4 w-4" /> แชร์
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}


async function shareMachine(unit: MachineResult) {
  const model = unit.compressor_models
    ? `${unit.compressor_models.brands?.name ?? ""} ${unit.compressor_models.name}`.trim()
    : "-";
  const lines: string[] = [
    `S/N: ${unit.serial_number}`,
    `S/N ลูกค้า: ${unit.customer_sn || "-"}`,
    `รุ่น: ${model}`,
    `รหัสลูกค้า: ${unit.customers?.cust_id || "-"}`,
    `ลูกค้า: ${unit.customers?.name ?? "-"}`,
    `เบอร์: ${unit.customers?.phone ?? "-"}`,
    `ติดตั้ง: ${formatDate(unit.install_date)}`,
    `ชม./วัน: ${unit.daily_hours ?? "-"}`,
    "",
    "รายการอะไหล่:",
  ];
  for (const mp of unit.machine_parts ?? []) {
    const interval = mp.service_interval_hours ?? mp.products?.service_interval_hours ?? null;
    const next = (() => {
      if (!mp.last_changed_at || !interval || !unit.daily_hours || unit.daily_hours <= 0) return null;
      const d = new Date(mp.last_changed_at);
      d.setDate(d.getDate() + Math.round(interval / unit.daily_hours));
      return d.toISOString().slice(0, 10);
    })();
    lines.push(
      `- [${mp.products?.categories?.name ?? "-"}] ${mp.products?.name ?? ""} (${mp.products?.part_number ?? ""}) x${mp.quantity} | เปลี่ยนล่าสุด ${formatDate(mp.last_changed_at)} | ครั้งถัดไป ${formatDate(next)}`,
    );
  }
  const shareUrl = `${window.location.origin}/?sn=${encodeURIComponent(unit.serial_number)}`;
  const text = lines.join("\n") + `\n\nเปิดค้นหา: ${shareUrl}`;
  const title = `ข้อมูลเครื่อง ${unit.serial_number}`;
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url: shareUrl });
      return;
    }
  } catch {
    /* user cancelled */
  }
  // Fallback: open LINE share
  const lineUrl = `https://line.me/R/msg/text/?${encodeURIComponent(text)}`;
  window.open(lineUrl, "_blank");
}


