import assert from "node:assert/strict"
import test from "node:test"
import { actorRole, bookingTransitions, canAccessBooking, canReviewBooking, providerBookingView } from "../src/services/booking-access.js"

const booking = {
    customerId: { _id: "customer-1" },
    providerId: "provider-1"
}

test("booking access is restricted to the customer, assigned provider, or admin", () => {
    assert.equal(canAccessBooking({ id: "customer-1", role: "customer" }, booking), true)
    assert.equal(canAccessBooking({ id: "other-customer", role: "customer" }, booking), false)
    assert.equal(canAccessBooking({ id: "provider-1", role: "provider" }, booking), true)
    assert.equal(canAccessBooking({ id: "other-provider", role: "provider" }, booking), false)
    assert.equal(canAccessBooking({ id: "admin-1", role: "admin" }, booking), true)
    assert.equal(canAccessBooking({ id: "customer-1", role: "user" }, booking), true)
    assert.equal(canAccessBooking({ id: "stranger", role: "unknown" }, booking), false)
})

test("booking transitions only allow forward progress and cancellation before work begins", () => {
    assert.deepEqual(bookingTransitions.requested, ["accepted", "cancelled"])
    assert.equal(bookingTransitions.in_progress.includes("completed"), true)
    assert.equal(bookingTransitions.completed.length, 0)
    assert.equal(bookingTransitions.cancelled.length, 0)
    assert.equal(actorRole({ role: "user" }), "customer")
})

test("available requests hide customer identity, address, and notes until assignment", () => {
    const request = { ...booking, providerId: null, address: "Private address", notes: "Private details" }
    const visible = providerBookingView(request, "provider-2")
    assert.equal(visible.customerId, null)
    assert.equal(visible.address, null)
    assert.equal(visible.notes, "")
    assert.equal(providerBookingView(booking, "provider-1"), booking)
})

test("only the customer who owns a completed provider booking may submit one review", () => {
    const completedBooking = { ...booking, status: "completed" }
    assert.equal(canReviewBooking({ id: "customer-1", role: "customer" }, completedBooking), true)
    assert.equal(canReviewBooking({ id: "other-customer", role: "customer" }, completedBooking), false)
    assert.equal(canReviewBooking({ id: "customer-1", role: "provider" }, completedBooking), false)
    assert.equal(canReviewBooking({ id: "customer-1", role: "customer" }, { ...completedBooking, status: "in_progress" }), false)
    assert.equal(canReviewBooking({ id: "customer-1", role: "customer" }, { ...completedBooking, review: { rating: 5 } }), false)
})
