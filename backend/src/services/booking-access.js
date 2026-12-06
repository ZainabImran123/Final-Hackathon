export const bookingTransitions = {
    requested: ["accepted", "cancelled"],
    accepted: ["on_the_way", "cancelled"],
    on_the_way: ["in_progress", "cancelled"],
    in_progress: ["completed"],
    completed: [],
    cancelled: []
}

export function actorRole(actor) {
    return actor?.role === "user" ? "customer" : actor?.role
}

function idOf(value) {
    return value?._id?.toString() || value?.toString()
}

export function canAccessBooking(actor, booking) {
    const role = actorRole(actor)
    if (role === "admin") return true
    if (role === "customer") return idOf(booking.customerId) === idOf(actor.id || actor._id)
    if (role === "provider") return idOf(booking.providerId) === idOf(actor.id || actor._id)
    return false
}

export function canReviewBooking(actor, booking) {
    return actorRole(actor) === "customer"
        && idOf(booking.customerId) === idOf(actor.id || actor._id)
        && booking.status === "completed"
        && Boolean(idOf(booking.providerId))
        && !booking.review
}

export function providerBookingView(booking, providerId) {
    const assignedProviderId = idOf(booking.providerId)
    if (assignedProviderId === idOf(providerId)) return booking
    return { ...booking, customerId: null, address: null, notes: "" }
}
