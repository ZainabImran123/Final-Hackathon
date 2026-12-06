import assert from "node:assert/strict"
import test from "node:test"
import { canSignIn, isConfiguredAdminEmail } from "../src/services/account-access.js"

test("pending and rejected account requests cannot sign in", () => {
    assert.equal(canSignIn({ accountStatus: "pending" }), false)
    assert.equal(canSignIn({ accountStatus: "rejected" }), false)
})

test("approved and legacy accounts without a status can sign in", () => {
    assert.equal(canSignIn({ accountStatus: "approved" }), true)
    assert.equal(canSignIn({}), true)
})

test("configured administrator email matching is case-insensitive and exact", () => {
    assert.equal(isConfiguredAdminEmail(" Admin@Example.com ", "admin@example.com"), true)
    assert.equal(isConfiguredAdminEmail("admin@example.com.attacker.test", "admin@example.com"), false)
    assert.equal(isConfiguredAdminEmail("admin@example.com", undefined), false)
})
