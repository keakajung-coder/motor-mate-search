import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRepairReport, inShopSummaryRows, isInShop, repairSearch, repairStatus, type RepairOrder, type RepairOrderSummarySource } from "./repair-orders";

const row = (over: Partial<RepairOrder>): RepairOrder => ({
  id: "1", company_name: "บริษัท เอ", contact_person: null, contact_phone: null, sales_person: null,
  equipment_model: null, serial_number: null, issue_description: null, check_in_date: "2026-11-01",
  status: "Pending", next_action: null, assigned_tech: null, target_delivery_date: null,
  actual_delivery_date: null, created_at: "", updated_at: "", ...over,
});

test("unknown status falls back to Pending; completed machines leave the shop", () => {
  assert.equal(repairStatus("bogus"), "Pending");
  assert.equal(isInShop(row({ status: "Ready" })), true);
  assert.equal(isInShop(row({ status: "Completed" })), false);
});

test("search matches company, model, serial, sales and phone digits", () => {
  const o = row({ company_name: "Siam Air", equipment_model: "GA37", serial_number: "SN-990", sales_person: "โจ้", contact_phone: "081-234-5678" });
  assert.equal(repairSearch(o, "siam"), true);
  assert.equal(repairSearch(o, "ga37"), true);
  assert.equal(repairSearch(o, "sn-990"), true);
  assert.equal(repairSearch(o, "โจ้"), true);
  assert.equal(repairSearch(o, "081234"), true);
  assert.equal(repairSearch(o, "ไม่มี"), false);
  assert.equal(repairSearch(o, "  "), true);
});

test("weekly report counts in-shop machines by status and deliveries in range", () => {
  const orders = [
    row({ id: "a", status: "Pending" }),
    row({ id: "b", status: "Waiting Parts" }),
    row({ id: "c", status: "Ready" }),
    row({ id: "d", status: "Completed", actual_delivery_date: "2026-11-05" }),
    row({ id: "e", status: "Completed", actual_delivery_date: "2026-10-20" }),
    row({ id: "f", status: "Completed", actual_delivery_date: null }),
  ];
  const report = buildRepairReport(orders, "2026-11-02", "2026-11-08");
  assert.equal(report.inShopTotal, 3);
  assert.equal(report.byStatus.find((s) => s.status === "Pending")?.count, 1);
  assert.equal(report.byStatus.find((s) => s.status === "Completed")?.count, 3);
  assert.deepEqual(report.delivered.map((o) => o.id), ["d"]);
});

test("weekly meeting rows include only in-shop repairs and preserve the recorded summary fields", () => {
  const rows: RepairOrderSummarySource[] = [
    { id: "later", status: "Ready", equipment_model: "GA37", serial_number: "SN-37", check_in_date: "2026-11-05", company_name: "บริษัท บี", issue_description: "เสียงดัง", next_action: "รอส่ง" },
    { id: "earlier", status: "Waiting Parts", equipment_model: "GA22", serial_number: null, check_in_date: "2026-11-01", company_name: "บริษัท เอ", issue_description: null, next_action: "รออะไหล่" },
    { id: "delivered", status: "Completed", equipment_model: "GA11", serial_number: "SN-11", check_in_date: "2026-10-30", company_name: "บริษัท ซี", issue_description: "ซ่อมแล้ว", next_action: null },
  ];

  assert.deepEqual(inShopSummaryRows(rows).map((row) => row.id), ["earlier", "later"]);
  assert.equal(inShopSummaryRows(rows)[1]?.equipment_model, "GA37");
  assert.equal(inShopSummaryRows(rows)[1]?.serial_number, "SN-37");
  assert.equal(inShopSummaryRows(rows)[1]?.check_in_date, "2026-11-05");
  assert.equal(inShopSummaryRows(rows)[1]?.company_name, "บริษัท บี");
  assert.equal(inShopSummaryRows(rows)[1]?.issue_description, "เสียงดัง");
});
