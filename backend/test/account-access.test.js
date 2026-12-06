import assert from "node:assert/strict"
import test from "node:test"
import { canSignIn } from "../src/services/account-access.js"

test("pending and rejected account requests cannot sign in", () => {
    assert.equal(canSignIn({ accountStatus: "pending" }), false)
    assert.equal(canSignIn({ accountStatus: "rejected" }), false)
})

test("approved and legacy accounts without a status can sign in", () => {
    assert.equal(canSignIn({ accountStatus: "approved" }), true)
    assert.equal(canSignIn({}), true)
})
