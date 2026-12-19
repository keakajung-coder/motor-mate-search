import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  canGenerateContractVisit,
  getContractStatus,
  isValidContractPeriod,
} from "./contract-expiry.ts";

describe("contract expiry rules", () => {
  test("the contract remains active through its expiry date", () => {
    const contract = { active: true, startDate: "2026-01-01", endDate: "2026-12-19" };
    assert.equal(getContractStatus(contract, "2026-12-19"), "active");
    assert.equal(canGenerateContractVisit(contract, "2026-12-19", "2026-12-19"), true);
  });

  test("an expired contract cannot generate quota after its expiry date", () => {
    const contract = { active: true, startDate: "2026-01-01", endDate: "2026-12-19" };
    assert.equal(getContractStatus(contract, "2026-12-20"), "expired");
    assert.equal(canGenerateContractVisit(contract, "2026-12-20", "2026-12-20"), false);
  });

  test("a visit after the expiry date is excluded even before expiry", () => {
    const contract = { active: true, startDate: "2026-01-01", endDate: "2026-12-19" };
    assert.equal(canGenerateContractVisit(contract, "2026-12-20", "2026-12-18"), false);
  });

  test("legacy contracts without expiry retain quota until a date is entered", () => {
    const contract = { active: true, startDate: "2026-01-01", endDate: null };
    assert.equal(getContractStatus(contract, "2026-12-20"), "missing_expiry");
    assert.equal(canGenerateContractVisit(contract, "2026-12-20", "2026-12-20"), true);
  });

  test("inactive contracts cannot generate quota and invalid periods are rejected", () => {
    assert.equal(
      canGenerateContractVisit(
        { active: false, startDate: "2026-01-01", endDate: "2026-12-31" },
        "2026-02-01",
        "2026-02-01",
      ),
      false,
    );
    assert.equal(isValidContractPeriod("2026-02-30", "2026-12-31"), false);
    assert.equal(isValidContractPeriod("2026-12-31", "2026-01-01"), false);
  });
});