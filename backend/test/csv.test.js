import test from "node:test"
import assert from "node:assert/strict"
import { escapeCsvCell } from "../src/services/csv.js"

test("CSV cells quote commas and escape embedded quotes", () => {
    assert.equal(escapeCsvCell('Home, "deep clean"'), '"Home, ""deep clean"""')
})

test("CSV cells neutralize spreadsheet formulas", () => {
    assert.equal(escapeCsvCell("=HYPERLINK(\"https://example.test\")"), '"\'=HYPERLINK(""https://example.test"")"')
    assert.equal(escapeCsvCell("  @SUM(A1:A2)"), '"\'  @SUM(A1:A2)"')
})

test("CSV cells serialize null values as empty fields", () => {
    assert.equal(escapeCsvCell(null), '""')
})
