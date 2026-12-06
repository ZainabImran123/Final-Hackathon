import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import express from "express"
import multer from "multer"
import mongoose from "mongoose"
import bcrypt from "bcryptjs"
import userModel from "../models/users.model.js"
import Booking from "../models/booking.model.js"
import Service from "../models/service.model.js"
import ProviderProfile from "../models/provider-profile.model.js"
import ProviderDocument from "../models/provider-document.model.js"
import Notification from "../models/notification.model.js"
import WalletTransaction from "../models/wallet-transaction.model.js"
import AdminInvite from "../models/admin-invite.model.js"
import { authenticateToken, requireRole } from "../middlewares/auth.middleware.js"
import { createSession, publicUser } from "../controllers/auth.controller.js"
import { actorRole, bookingTransitions, canAccessBooking, canReviewBooking, providerBookingView } from "../services/booking-access.js"
import { escapeCsvCell } from "../services/csv.js"

const router = express.Router()
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter(req, file, callback) {
        const supported = ["application/pdf", "image/jpeg", "image/png"]
        if (!supported.includes(file.mimetype)) return callback(new Error("Only PDF, JPEG, and PNG documents are accepted."))
        callback(null, true)
    }
})

function documentMatchesMime(file) {
    const bytes = file.buffer
    if (file.mimetype === "application/pdf") return bytes.subarray(0, 5).toString() === "%PDF-"
    if (file.mimetype === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    if (file.mimetype === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return false
}

const statusLabels = {
    requested: "requested",
    accepted: "accepted",
    on_the_way: "on the way",
    in_progress: "in progress",
    completed: "completed",
    cancelled: "cancelled"
}

function hash(value) {
    return createHash("sha256").update(value).digest("hex")
}

function safeUser(user) {
    const result = {
        _id: user._id,
        username: user.username,
        email: user.email,
        role: user.role === "user" ? "customer" : user.role,
        accountStatus: user.accountStatus || "approved",
    }
    if (result.role === "customer") result.walletBalance = user.walletBalance ?? 0
    return result
}

async function notifyUser(userId, title, message, bookingId = null, accountId = null, serviceId = null) {
    return Notification.create({ userId, title, message, bookingId, accountId, serviceId })
}

function publicService(service) {
    return {
        id: service._id.toString(),
        name: service.name,
        category: service.category,
        description: service.description,
        price: service.price,
        duration: service.duration,
        color: service.category === "Health" ? "rose" : "mint"
    }
}

async function refundCancelledBooking(booking) {
    const idempotencyKey = `booking-refund:${booking._id}`
    let user = await userModel.findOneAndUpdate(
        { _id: booking.customerId, "walletOperations.idempotencyKey": { $ne: idempotencyKey } },
        {
            $inc: { walletBalance: booking.amount },
            $push: { walletOperations: { idempotencyKey, type: "booking_refund", amount: booking.amount, bookingId: booking._id } }
        },
        { new: true }
    )
    if (!user) {
        user = await userModel.findById(booking.customerId).select("walletOperations")
        const operation = user?.walletOperations.find((item) => item.idempotencyKey === idempotencyKey)
        if (!operation || operation.type !== "booking_refund" || operation.amount !== booking.amount || operation.bookingId?.toString() !== booking._id.toString()) {
            throw new Error("Could not safely refund the cancelled booking.")
        }
    }

    await WalletTransaction.findOneAndUpdate(
        { userId: booking.customerId, idempotencyKey },
        { $setOnInsert: { bookingId: booking._id, type: "booking_refund", amount: booking.amount, status: "completed", description: `Refund · ${booking.bookingNumber}` } },
        { new: true, upsert: true }
    )
    return Booking.findOneAndUpdate(
        { _id: booking._id, status: "cancelled", paymentStatus: "paid" },
        { $set: { paymentStatus: "refunded" } },
        { new: true }
    )
}

function validKey(value) {
    return typeof value === "string" && value.length >= 8 && value.length <= 128
}

function publicBooking(booking) {
    return {
        ...booking.toObject(),
        history: booking.history || []
    }
}

router.post("/auth/register-admin", async (req, res) => {
    const username = typeof req.body?.username === "string" ? req.body.username.trim() : ""
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : ""
    const password = typeof req.body?.password === "string" ? req.body.password : ""
    const inviteCode = typeof req.body?.inviteCode === "string" ? req.body.inviteCode.trim() : ""
    if (!process.env.ADMIN_EMAIL || email !== process.env.ADMIN_EMAIL.trim().toLowerCase()) {
        return res.status(403).json({ message: "Only the configured administrator email can create the single admin account." })
    }
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || !inviteCode) {
        return res.status(400).json({ message: "Enter a valid username, configured admin email, password of at least 12 characters, and one-time invite code." })
    }
    if (await userModel.exists({ role: "admin" })) {
        return res.status(409).json({ message: "The Sahulat administrator account has already been created." })
    }
    if (await userModel.findOne({ $or: [{ username }, { email }] })) {
        return res.status(409).json({ message: "An account with that username or email already exists." })
    }
    let invite = await AdminInvite.findOneAndUpdate(
        { codeHash: hash(inviteCode), usedAt: null, expiresAt: { $gt: new Date() } },
        { $set: { usedAt: new Date() } },
        { new: true }
    )
    const bootstrapCode = process.env.ADMIN_BOOTSTRAP_INVITE
    const isBootstrapCode = bootstrapCode
        && timingSafeEqual(Buffer.from(hash(inviteCode)), Buffer.from(hash(bootstrapCode)))
    if (!invite && isBootstrapCode && !(await userModel.exists({ role: "admin" }))) {
        try {
            invite = await AdminInvite.create({
                codeHash: hash(inviteCode),
                expiresAt: new Date(Date.now() + 60 * 1000),
                usedAt: new Date()
            })
        } catch (error) {
            if (error?.code !== 11000) throw error
        }
    }
    if (!invite) return res.status(403).json({ message: "That admin invite is invalid, expired, or already used." })

    try {
        const user = await userModel.create({
            username,
            email,
            password: await bcrypt.hash(password, 10),
            role: "admin",
            accountStatus: "approved"
        })
        invite.usedBy = user._id
        await invite.save()
        createSession(user, res)
        return res.status(201).json({ message: "Admin account created.", user: publicUser(user) })
    } catch (error) {
        await AdminInvite.updateOne({ _id: invite._id, usedAt: invite.usedAt }, { $set: { usedAt: null, usedBy: null } })
        if (error?.code === 11000) return res.status(409).json({ message: "An account with that username or email already exists." })
        throw error
    }
})

router.get("/services", authenticateToken, requireRole("customer", "user"), async (_req, res) => {
    const verifiedProviders = await ProviderProfile.find({ verificationStatus: "verified" }).distinct("userId")
    const services = await Service.find({ status: "approved", providerId: { $in: verifiedProviders } }).sort({ createdAt: -1 }).lean()
    return res.json({ services: services.map(publicService) })
})

router.get("/dashboard", authenticateToken, async (req, res) => {
    const userId = req.user.id
    const role = actorRole(req.user)
    const profile = role === "provider" ? await ProviderProfile.findOne({ userId }).lean() : null
    const [user, bookings, unreadCount] = await Promise.all([
        userModel.findById(userId).select("username email role accountStatus walletBalance"),
        role === "admin"
            ? Booking.find().sort({ createdAt: -1 }).limit(50).populate("customerId", "username email").populate("providerId", "username").lean()
            : role === "provider"
                ? Booking.find({ $or: [{ providerId: userId }, ...(profile?.verificationStatus === "verified" ? [{ providerId: null, status: "requested", category: { $in: profile.serviceCategories } }] : [])] }).sort({ createdAt: -1 }).limit(50).populate("customerId", "username").lean()
                : Booking.find({ customerId: userId }).sort({ createdAt: -1 }).limit(50).populate("providerId", "username").lean(),
        Notification.countDocuments({ userId, readAt: null })
    ])
    if (!user) return res.status(404).json({ message: "Account not found." })
    const visibleBookings = role === "provider"
        ? bookings.map((booking) => providerBookingView(booking, userId))
        : bookings
    return res.json({ user: safeUser(user), profile, bookings: visibleBookings, unreadCount })
})

router.post("/bookings", authenticateToken, requireRole("customer", "user"), async (req, res) => {
    const idempotencyKey = req.get("Idempotency-Key")
    const scheduledAt = new Date(req.body?.scheduledAt)
    const address = typeof req.body?.address === "string" ? req.body.address.trim() : ""
    const notes = typeof req.body?.notes === "string" ? req.body.notes.trim() : ""
    if (!validKey(idempotencyKey) || !mongoose.isValidObjectId(req.body?.serviceId) || !Number.isFinite(scheduledAt.getTime()) || scheduledAt <= new Date() || !address || address.length > 300 || notes.length > 1000) {
        return res.status(400).json({ message: "Choose a service and a future time, then enter a valid service address." })
    }
    const previousOperationUser = await userModel.findOne({
        _id: req.user.id,
        "walletOperations.idempotencyKey": idempotencyKey
    }).select("walletOperations")
    const previousOperation = previousOperationUser?.walletOperations.find((item) => item.idempotencyKey === idempotencyKey)
    if (previousOperation) {
        const previousBooking = previousOperation.type === "booking_payment"
            ? await Booking.findOne({ _id: previousOperation.bookingId, customerId: req.user.id, paymentKey: idempotencyKey })
            : null
        if (
            !previousBooking
            || previousOperation.amount !== previousBooking.amount
            || previousBooking.serviceId !== req.body.serviceId
            || previousBooking.scheduledAt.getTime() !== scheduledAt.getTime()
            || previousBooking.address !== address
            || previousBooking.notes !== notes
        ) return res.status(409).json({ message: "This idempotency key was already used for another wallet action or booking." })
    }

    let booking = await Booking.findOne({ customerId: req.user.id, paymentKey: idempotencyKey })
    if (booking) {
        if (
            booking.serviceId !== req.body.serviceId
            || booking.scheduledAt.getTime() !== scheduledAt.getTime()
            || booking.address !== address
            || booking.notes !== notes
        ) return res.status(409).json({ message: "This idempotency key was already used for a different booking." })
    } else {
        const service = await Service.findOne({ _id: req.body.serviceId, status: "approved" }).lean()
        if (!service || !(await ProviderProfile.exists({ userId: service.providerId, verificationStatus: "verified" }))) {
            return res.status(404).json({ message: "That service is no longer available." })
        }
        try {
            booking = await Booking.create({
                bookingNumber: `SH-${Date.now().toString().slice(-8)}-${randomBytes(2).toString("hex").toUpperCase()}`,
                customerId: req.user.id,
                providerId: service.providerId,
                serviceId: service._id.toString(),
                serviceName: service.name,
                category: service.category,
                amount: service.price,
                scheduledAt,
                address,
                notes,
                paymentStatus: "processing",
                paymentKey: idempotencyKey,
                history: [{ status: "requested", actorId: req.user.id, actorRole: "customer", note: "Booking requested." }]
            })
        } catch (error) {
            if (error?.code !== 11000) throw error
            booking = await Booking.findOne({ customerId: req.user.id, paymentKey: idempotencyKey })
            if (!booking) throw error
            if (booking.serviceId !== req.body.serviceId || booking.scheduledAt.getTime() !== scheduledAt.getTime() || booking.address !== address || booking.notes !== notes) {
                return res.status(409).json({ message: "This idempotency key was already used for a different booking." })
            }
        }
    }

    if (previousOperation && (previousOperation.type !== "booking_payment" || previousOperation.amount !== booking.amount || previousOperation.bookingId?.toString() !== booking._id.toString())) {
        return res.status(409).json({ message: "This idempotency key was already used for another wallet action." })
    }
    if (booking.paymentStatus === "paid" && !previousOperation) {
        return res.status(409).json({ message: "The booking is marked paid but its wallet operation could not be found. Contact support." })
    }

    if (booking.paymentStatus !== "paid" && !previousOperation) {
        const chargedUser = await userModel.findOneAndUpdate(
            {
                _id: req.user.id,
                role: { $in: ["customer", "user"] },
                accountStatus: "approved",
                walletBalance: { $gte: booking.amount },
                "walletOperations.idempotencyKey": { $ne: idempotencyKey }
            },
            {
                $inc: { walletBalance: -booking.amount },
                $push: { walletOperations: { idempotencyKey, type: "booking_payment", amount: booking.amount, bookingId: booking._id } }
            },
            { new: true }
        )
        if (!chargedUser) {
            const duplicate = await userModel.findOne({ _id: req.user.id, "walletOperations.idempotencyKey": idempotencyKey }).select("walletOperations")
            const operation = duplicate?.walletOperations.find((item) => item.idempotencyKey === idempotencyKey)
            if (operation?.type !== "booking_payment" || operation.amount !== booking.amount || operation.bookingId?.toString() !== booking._id.toString()) {
                await Booking.deleteOne({ _id: booking._id, paymentStatus: "processing", paymentKey: idempotencyKey })
                const currentUser = await userModel.findById(req.user.id).select("walletBalance")
                return res.status(currentUser ? 402 : 404).json({
                    message: currentUser
                        ? `Not enough wallet balance. Add Rs ${Math.max(0, booking.amount - currentUser.walletBalance)} to continue.`
                        : "Account not found.",
                    balance: currentUser?.walletBalance
                })
            }
        }
    }

    const transaction = await WalletTransaction.findOneAndUpdate(
        { userId: req.user.id, idempotencyKey },
        { $setOnInsert: { bookingId: booking._id, type: "booking_payment", amount: booking.amount, status: "completed", description: `${booking.serviceName} · ${booking.bookingNumber}` } },
        { new: true, upsert: true }
    )
    const paidBooking = await Booking.findOneAndUpdate(
        { _id: booking._id, customerId: req.user.id, paymentKey: idempotencyKey, paymentStatus: "processing" },
        { $set: { paymentStatus: "paid" } },
        { new: true }
    )
    const resultBooking = paidBooking || await Booking.findOne({ _id: booking._id, customerId: req.user.id, paymentKey: idempotencyKey, paymentStatus: "paid" })
    if (!resultBooking) return res.status(409).json({ message: "The wallet charge was recorded, but the booking is still processing. Retry this booking to finish it." })
    if (paidBooking && resultBooking.providerId) {
        await notifyUser(resultBooking.providerId, "New paid booking", `${resultBooking.bookingNumber} is ready for your response.`, resultBooking._id)
    }
    const customer = await userModel.findById(req.user.id).select("walletBalance")
    return res.status(paidBooking ? 201 : 200).json({ booking: publicBooking(resultBooking), transaction, balance: customer?.walletBalance })
})

router.get("/bookings", authenticateToken, async (req, res) => {
    const role = actorRole(req.user)
    const profile = role === "provider" ? await ProviderProfile.findOne({ userId: req.user.id }).lean() : null
    const filter = role === "admin"
        ? {}
        : role === "provider"
            ? { $or: [{ providerId: req.user.id }, ...(profile?.verificationStatus === "verified" ? [{ providerId: null, status: "requested", category: { $in: profile.serviceCategories } }] : [])] }
            : { customerId: req.user.id }
    const bookings = await Booking.find(filter).sort({ createdAt: -1 }).limit(100)
        .populate("customerId", "username")
        .populate("providerId", "username")
        .lean()
    return res.json({
        bookings: role === "provider"
            ? bookings.map((booking) => providerBookingView(booking, req.user.id))
            : bookings
    })
})

router.get("/bookings/:id", authenticateToken, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Booking not found." })
    const booking = await Booking.findById(req.params.id)
        .populate("customerId", "username email")
        .populate("providerId", "username")
        .populate("history.actorId", "username")
    if (!booking) return res.status(404).json({ message: "Booking not found." })
    if (!canAccessBooking(req.user, booking)) return res.status(403).json({ message: "You cannot view this booking." })
    return res.json({ booking, history: booking.history })
})

router.post("/bookings/:id/review", authenticateToken, requireRole("customer", "user"), async (req, res) => {
    const rating = Number(req.body?.rating)
    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim() : ""
    if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length > 500) {
        return res.status(400).json({ message: "Choose a rating from 1 to 5 and keep your comment under 500 characters." })
    }

    const existing = await Booking.findById(req.params.id).select("customerId providerId status review")
    if (!existing) return res.status(404).json({ message: "Booking not found." })
    if (existing.customerId.toString() !== req.user.id) return res.status(403).json({ message: "You can only review your own bookings." })
    if (existing.status !== "completed" || !existing.providerId) return res.status(409).json({ message: "Only completed bookings with an assigned provider can be reviewed." })
    if (!canReviewBooking(req.user, existing)) return res.status(409).json({ message: "This booking has already been reviewed." })

    const booking = await Booking.findOneAndUpdate(
        { _id: req.params.id, customerId: req.user.id, providerId: { $ne: null }, status: "completed", review: null },
        { $set: { review: { rating, comment, createdAt: new Date() } } },
        { new: true, runValidators: true }
    )
    if (!booking) {
        return res.status(409).json({ message: "This booking changed or has already been reviewed." })
    }

    await notifyUser(booking.providerId, "A new customer review", `You received a ${rating}-star review for ${booking.serviceName}.`, booking._id)
    return res.status(201).json({ review: booking.review })
})

router.patch("/bookings/:id/status", authenticateToken, async (req, res) => {
    const nextStatus = req.body?.status
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : ""
    if (!mongoose.isValidObjectId(req.params.id) || !Object.hasOwn(bookingTransitions, nextStatus)) {
        return res.status(400).json({ message: "Choose a valid booking status." })
    }
    const role = actorRole(req.user)
    const booking = await Booking.findById(req.params.id)
    if (!booking) return res.status(404).json({ message: "Booking not found." })

    const isCustomerOwner = role === "customer" && booking.customerId.toString() === req.user.id
    const isProviderOwner = role === "provider" && booking.providerId?.toString() === req.user.id
    const isProviderClaim = role === "provider" && !booking.providerId && booking.status === "requested" && nextStatus === "accepted"
    if (role !== "admin" && !isCustomerOwner && !isProviderOwner && !isProviderClaim) {
        return res.status(403).json({ message: "You cannot update this booking." })
    }
    if (isCustomerOwner && nextStatus !== "cancelled") return res.status(403).json({ message: "Customers can only cancel their own booking." })
    if (role === "provider" && !isProviderOwner && !isProviderClaim) return res.status(403).json({ message: "This job is assigned to another provider." })
    if (booking.status === "cancelled" && nextStatus === "cancelled" && booking.paymentStatus === "paid") {
        const refunded = await refundCancelledBooking(booking)
        const currentBooking = refunded || await Booking.findById(booking._id)
        return res.json({ booking: publicBooking(currentBooking) })
    }
    if (!bookingTransitions[booking.status]?.includes(nextStatus)) {
        return res.status(409).json({ message: `A booking cannot move from ${statusLabels[booking.status]} to ${statusLabels[nextStatus]}.` })
    }
    if (isProviderClaim) {
        const profile = await ProviderProfile.findOne({ userId: req.user.id, verificationStatus: "verified" })
        if (!profile || !profile.serviceCategories.includes(booking.category)) {
            return res.status(403).json({ message: "Your verified profile must include this service category before accepting jobs." })
        }
    }

    const filter = { _id: booking._id, status: booking.status }
    if (isCustomerOwner) filter.customerId = req.user.id
    if (isProviderOwner) filter.providerId = req.user.id
    if (isProviderClaim) filter.providerId = null
    const update = {
        $set: { status: nextStatus },
        $push: { history: { status: nextStatus, actorId: req.user.id, actorRole: role, note: note || `Booking ${statusLabels[nextStatus]}.` } }
    }
    if (isProviderClaim) update.$set.providerId = req.user.id
    const changed = await Booking.findOneAndUpdate(filter, update, { new: true, runValidators: true })
    if (!changed) return res.status(409).json({ message: "This booking changed just now. Refresh and try again." })
    let responseBooking = changed
    if (nextStatus === "cancelled" && changed.paymentStatus === "paid") {
        responseBooking = await refundCancelledBooking(changed) || await Booking.findById(changed._id)
    }
    const recipientIds = new Set([changed.customerId.toString()])
    if (changed.providerId) recipientIds.add(changed.providerId.toString())
    recipientIds.delete(req.user.id)
    await Promise.all([...recipientIds].map((recipientId) => notifyUser(
        recipientId,
        "Booking update",
        `${changed.serviceName} is now ${statusLabels[nextStatus]}.`,
        changed._id
    )))
    return res.json({ booking: publicBooking(responseBooking) })
})

router.get("/wallet", authenticateToken, requireRole("customer", "user"), async (req, res) => {
    const user = await userModel.findById(req.user.id).select("walletBalance")
    if (!user) return res.status(404).json({ message: "Account not found." })
    const transactions = await WalletTransaction.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(30).lean()
    return res.json({ balance: user.walletBalance, transactions })
})

router.post("/wallet/top-up", authenticateToken, requireRole("customer", "user"), async (req, res) => {
    const idempotencyKey = req.get("Idempotency-Key")
    const amount = Number(req.body?.amount)
    if (!validKey(idempotencyKey) || !Number.isInteger(amount) || amount < 500 || amount > 50000) {
        return res.status(400).json({ message: "Enter a unique idempotency key and a top-up amount from Rs 500 to Rs 50,000." })
    }
    const previousOperation = await userModel.findOne({ _id: req.user.id, "walletOperations.idempotencyKey": idempotencyKey })
    if (previousOperation) {
        const operation = previousOperation.walletOperations.find((item) => item.idempotencyKey === idempotencyKey)
        if (operation.type !== "top_up" || operation.amount !== amount) return res.status(409).json({ message: "This idempotency key was already used for a different wallet action." })
        const transaction = await WalletTransaction.findOneAndUpdate(
            { userId: req.user.id, idempotencyKey },
            { $setOnInsert: { type: "top_up", amount, status: "completed", description: "Simulated wallet top-up" } },
            { new: true, upsert: true }
        )
        return res.json({ balance: previousOperation.walletBalance, transaction })
    }
    const user = await userModel.findOneAndUpdate(
        { _id: req.user.id, "walletOperations.idempotencyKey": { $ne: idempotencyKey } },
        { $inc: { walletBalance: amount }, $push: { walletOperations: { idempotencyKey, type: "top_up", amount } } },
        { new: true }
    )
    if (!user) {
        const duplicate = await userModel.findOne({ _id: req.user.id, "walletOperations.idempotencyKey": idempotencyKey })
        if (!duplicate) return res.status(404).json({ message: "Account not found." })
        const operation = duplicate.walletOperations.find((item) => item.idempotencyKey === idempotencyKey)
        if (operation.type !== "top_up" || operation.amount !== amount) return res.status(409).json({ message: "This idempotency key was already used for a different wallet action." })
        const transaction = await WalletTransaction.findOneAndUpdate(
            { userId: req.user.id, idempotencyKey },
            { $setOnInsert: { type: "top_up", amount, status: "completed", description: "Simulated wallet top-up" } },
            { new: true, upsert: true }
        )
        return res.json({ balance: duplicate.walletBalance, transaction })
    }
    const transaction = await WalletTransaction.findOneAndUpdate(
        { userId: req.user.id, idempotencyKey },
        { $setOnInsert: { type: "top_up", amount, status: "completed", description: "Simulated wallet top-up" } },
        { new: true, upsert: true }
    )
    return res.status(201).json({ balance: user.walletBalance, transaction })
})

router.post("/bookings/:id/pay", authenticateToken, requireRole("customer", "user"), async (req, res) => {
    const idempotencyKey = req.get("Idempotency-Key")
    if (!validKey(idempotencyKey) || !mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ message: "A valid booking and idempotency key are required." })
    }
    const booking = await Booking.findOne({ _id: req.params.id, customerId: req.user.id })
    if (!booking) return res.status(404).json({ message: "Booking not found." })
    if (booking.status === "cancelled") return res.status(409).json({ message: "Cancelled bookings cannot be paid." })
    const previousOperation = await userModel.findOne({ _id: req.user.id, "walletOperations.idempotencyKey": idempotencyKey })
    if (previousOperation) {
        const operation = previousOperation.walletOperations.find((item) => item.idempotencyKey === idempotencyKey)
        if (operation.type !== "booking_payment" || operation.amount !== booking.amount || operation.bookingId?.toString() !== booking._id.toString()) {
            return res.status(409).json({ message: "This idempotency key was already used for another wallet action." })
        }
    }
    if (booking.paymentStatus === "paid") {
        if (booking.paymentKey !== idempotencyKey) return res.status(409).json({ message: "This booking has already been paid." })
        const transaction = await WalletTransaction.findOneAndUpdate(
            { userId: req.user.id, idempotencyKey },
            { $setOnInsert: { bookingId: booking._id, type: "booking_payment", amount: booking.amount, status: "completed", description: `${booking.serviceName} · ${booking.bookingNumber}` } },
            { new: true, upsert: true }
        )
        return res.json({ booking, transaction })
    }
    if (booking.paymentKey && booking.paymentKey !== idempotencyKey) {
        return res.status(409).json({ message: "A different payment attempt is already in progress." })
    }
    if (!booking.paymentKey) {
        const claimed = await Booking.updateOne(
            { _id: booking._id, customerId: req.user.id, paymentStatus: "unpaid", paymentKey: null },
            { $set: { paymentKey: idempotencyKey, paymentStatus: "processing" } }
        )
        if (!claimed.modifiedCount) return res.status(409).json({ message: "This payment is already being processed." })
    }

    if (!previousOperation) {
        const chargedUser = await userModel.findOneAndUpdate(
            { _id: req.user.id, walletBalance: { $gte: booking.amount }, "walletOperations.idempotencyKey": { $ne: idempotencyKey } },
            { $inc: { walletBalance: -booking.amount }, $push: { walletOperations: { idempotencyKey, type: "booking_payment", amount: booking.amount, bookingId: booking._id } } },
            { new: true }
        )
        if (!chargedUser) {
            const duplicate = await userModel.findOne({ _id: req.user.id, "walletOperations.idempotencyKey": idempotencyKey })
            const operation = duplicate?.walletOperations.find((item) => item.idempotencyKey === idempotencyKey)
            if (operation?.type === "booking_payment" && operation.amount === booking.amount && operation.bookingId?.toString() === booking._id.toString()) {
                // A concurrent retry already reserved this payment against the wallet.
            } else {
                await Booking.updateOne({ _id: booking._id, paymentKey: idempotencyKey, paymentStatus: "processing" }, { $set: { paymentKey: null, paymentStatus: "unpaid" } })
                const currentUser = await userModel.findById(req.user.id).select("walletBalance")
                return res.status(402).json({ message: `Not enough wallet balance. Add Rs ${Math.max(0, booking.amount - (currentUser?.walletBalance || 0))} to continue.`, balance: currentUser?.walletBalance || 0 })
            }
        }
    }

    const transaction = await WalletTransaction.findOneAndUpdate(
        { userId: req.user.id, idempotencyKey },
        { $setOnInsert: { bookingId: booking._id, type: "booking_payment", amount: booking.amount, status: "completed", description: `${booking.serviceName} · ${booking.bookingNumber}` } },
        { new: true, upsert: true }
    )
    const paidBooking = await Booking.findOneAndUpdate(
        { _id: booking._id, customerId: req.user.id, paymentKey: idempotencyKey, paymentStatus: "processing" },
        { $set: { paymentStatus: "paid" } },
        { new: true }
    )
    if (!paidBooking) return res.status(409).json({ message: "Payment was recorded but the booking could not be updated. Contact support with your receipt." })
    if (paidBooking.providerId) await notifyUser(paidBooking.providerId, "Booking paid", `${paidBooking.bookingNumber} has been paid by the customer.`, paidBooking._id)
    return res.json({ booking: paidBooking, transaction })
})

router.get("/notifications", authenticateToken, async (req, res) => {
    const notifications = await Notification.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(30).lean()
    const unreadCount = await Notification.countDocuments({ userId: req.user.id, readAt: null })
    return res.json({ notifications, unreadCount })
})

router.patch("/notifications/:id/read", authenticateToken, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Notification not found." })
    const notification = await Notification.findOneAndUpdate(
        { _id: req.params.id, userId: req.user.id, readAt: null },
        { $set: { readAt: new Date() } },
        { new: true }
    )
    if (!notification) return res.status(404).json({ message: "Notification not found or already read." })
    return res.json({ notification })
})

router.put("/provider/profile", authenticateToken, requireRole("provider"), async (req, res) => {
    const serviceCategories = Array.isArray(req.body?.serviceCategories)
        ? [...new Set(req.body.serviceCategories.filter((item) => ["Home", "Health"].includes(item)))]
        : []
    const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : ""
    const city = typeof req.body?.city === "string" ? req.body.city.trim() : ""
    const bio = typeof req.body?.bio === "string" ? req.body.bio.trim() : ""
    if (!serviceCategories.length || !/^[+0-9 ()-]{7,30}$/.test(phone) || !city || city.length > 80 || bio.length > 700) {
        return res.status(400).json({ message: "Choose a service category and enter a valid phone number and city." })
    }
    const profile = await ProviderProfile.findOneAndUpdate(
        { userId: req.user.id },
        { $set: { serviceCategories, phone, city, bio, verificationStatus: "pending", verifiedAt: null } },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    )
    return res.json({ profile })
})

router.post("/provider/documents", authenticateToken, requireRole("provider"), upload.single("document"), async (req, res) => {
    if (!req.file) return res.status(400).json({ message: "Choose a PDF, JPEG, or PNG document to upload." })
    if (!documentMatchesMime(req.file)) return res.status(400).json({ message: "The document content does not match its file type." })
    const profile = await ProviderProfile.findOne({ userId: req.user.id })
    if (!profile) return res.status(400).json({ message: "Save your provider profile before uploading verification documents." })
    const document = await ProviderDocument.create({
        providerId: req.user.id,
        originalName: req.file.originalname.replace(/[\r\n"\\/]/g, "_").slice(0, 200),
        mimeType: req.file.mimetype,
        data: req.file.buffer,
        size: req.file.size
    })
    profile.verificationStatus = "pending"
    profile.verifiedAt = null
    await profile.save()
    return res.status(201).json({ document: { _id: document._id, originalName: document.originalName, size: document.size, createdAt: document.createdAt } })
})

router.get("/provider/services", authenticateToken, requireRole("provider"), async (req, res) => {
    const services = await Service.find({ providerId: req.user.id }).sort({ createdAt: -1 }).lean()
    return res.json({ services: services.map((service) => ({ ...publicService(service), status: service.status })) })
})

router.post("/provider/services", authenticateToken, requireRole("provider"), async (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : ""
    const category = req.body?.category
    const description = typeof req.body?.description === "string" ? req.body.description.trim() : ""
    const duration = typeof req.body?.duration === "string" ? req.body.duration.trim() : ""
    const price = Number(req.body?.price)
    if (!name || name.length > 80 || !["Home", "Health"].includes(category) || !description || description.length > 500 || !duration || duration.length > 60 || !Number.isInteger(price) || price < 1 || price > 1000000) {
        return res.status(400).json({ message: "Enter a service name, category, description, whole-number price, and duration using the allowed limits." })
    }
    const profile = await ProviderProfile.findOne({ userId: req.user.id, verificationStatus: "verified" })
    if (!profile || !profile.serviceCategories.includes(category)) {
        return res.status(403).json({ message: "Only verified providers can submit services within their approved service categories." })
    }
    const service = await Service.create({ providerId: req.user.id, name, category, description, price, duration })
    const admins = await userModel.find({ role: "admin" }).select("_id").lean()
    await Promise.all(admins.map((admin) => notifyUser(admin._id, "Service awaiting approval", `${name} was submitted by a provider for review.`, null, null, service._id)))
    return res.status(201).json({ service: { ...publicService(service), status: service.status } })
})

router.get("/provider/documents", authenticateToken, requireRole("provider"), async (req, res) => {
    const documents = await ProviderDocument.find({ providerId: req.user.id }).select("-data").sort({ createdAt: -1 }).lean()
    return res.json({ documents })
})

router.get("/provider/reviews", authenticateToken, requireRole("provider"), async (req, res) => {
    const [reviews, summary] = await Promise.all([
        Booking.find({ providerId: req.user.id, "review.rating": { $exists: true } })
            .select("bookingNumber serviceName review customerId")
            .populate("customerId", "username")
            .sort({ "review.createdAt": -1 })
            .limit(50)
            .lean(),
        Booking.aggregate([
            { $match: { providerId: new mongoose.Types.ObjectId(req.user.id), "review.rating": { $exists: true } } },
            { $group: { _id: null, count: { $sum: 1 }, average: { $avg: "$review.rating" } } }
        ])
    ])
    return res.json({
        reviews,
        stats: { count: summary[0]?.count || 0, average: summary[0]?.average || 0 }
    })
})

router.get("/admin/accounts", authenticateToken, requireRole("admin"), async (req, res) => {
    const accounts = await userModel.find({
        role: { $in: ["customer", "user", "provider"] },
        accountStatus: { $in: ["pending", "rejected"] }
    })
        .select("username email role accountStatus createdAt")
        .sort({ createdAt: -1 })
        .limit(200)
        .lean()
    return res.json({ accounts })
})

router.patch("/admin/accounts/:id/status", authenticateToken, requireRole("admin"), async (req, res) => {
    const status = req.body?.status
    if (!mongoose.isValidObjectId(req.params.id) || !["approved", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Choose a valid account approval outcome." })
    }
    const account = await userModel.findOneAndUpdate(
        {
            _id: req.params.id,
            role: { $in: ["customer", "user", "provider"] },
            accountStatus: { $in: ["pending", "rejected"] }
        },
        { $set: { accountStatus: status } },
        { new: true, runValidators: true }
    ).select("username email role accountStatus createdAt")
    if (!account) return res.status(404).json({ message: "Pending account request not found." })

    await notifyUser(
        account._id,
        status === "approved" ? "Your account is approved" : "Your account request was declined",
        status === "approved"
            ? "You can now sign in to Sahulat."
            : "Your account request was declined. Contact the Sahulat administrator if you believe this is a mistake.",
        null,
        account._id
    )
    return res.json({ account })
})

router.get("/admin/overview", authenticateToken, requireRole("admin"), async (req, res) => {
    const monthStart = new Date()
    monthStart.setUTCDate(1)
    monthStart.setUTCHours(0, 0, 0, 0)
    monthStart.setUTCMonth(monthStart.getUTCMonth() - 5)
    const [bookingCount, pendingProviders, users, revenue, bookings, monthlyBookings, categoryBookings] = await Promise.all([
        Booking.countDocuments(),
        ProviderProfile.countDocuments({ verificationStatus: "pending" }),
        userModel.countDocuments(),
        WalletTransaction.aggregate([{ $match: { type: "booking_payment", status: "completed" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
        Booking.find().sort({ createdAt: -1 }).limit(8).populate("customerId", "username").populate("providerId", "username").lean(),
        Booking.aggregate([
            { $match: { createdAt: { $gte: monthStart } } },
            { $group: { _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } }, count: { $sum: 1 } } },
            { $sort: { "_id.year": 1, "_id.month": 1 } }
        ]),
        Booking.aggregate([
            { $group: { _id: "$category", count: { $sum: 1 } } },
            { $sort: { _id: 1 } }
        ])
    ])
    return res.json({
        metrics: {
            bookings: bookingCount,
            pendingProviders,
            users,
            simulatedRevenue: revenue[0]?.total || 0,
            activeBookings: await Booking.countDocuments({ status: { $in: ["requested", "accepted", "on_the_way", "in_progress"] } })
        },
        bookings,
        charts: {
            monthlyBookings: monthlyBookings.map((item) => ({
                month: `${item._id.year}-${String(item._id.month).padStart(2, "0")}`,
                count: item.count
            })),
            categoryBookings: categoryBookings.map((item) => ({ category: item._id, count: item.count }))
        }
    })
})

router.get("/admin/providers", authenticateToken, requireRole("admin"), async (req, res) => {
    const profiles = await ProviderProfile.find().sort({ createdAt: -1 }).populate("userId", "username email").lean()
    const documents = await ProviderDocument.aggregate([
        { $match: { providerId: { $in: profiles.map((profile) => profile.userId._id) } } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: "$providerId", items: { $push: { id: "$_id", name: "$originalName", mimeType: "$mimeType", size: "$size", createdAt: "$createdAt" } } } }
    ])
    const documentMap = new Map(documents.map((entry) => [entry._id.toString(), entry.items]))
    return res.json({
        providers: profiles.map((profile) => ({
            ...profile,
            documents: documentMap.get(profile.userId._id.toString()) || []
        }))
    })
})

router.post("/admin/providers", authenticateToken, requireRole("admin"), async (req, res) => {
    const rawName = typeof req.body?.username === "string"
        ? req.body.username.trim()
        : typeof req.body?.name === "string"
            ? req.body.name.trim()
            : ""
    const username = rawName
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "_")
        .replace(/^[._-]+|[._-]+$/g, "")
        .slice(0, 30)
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : ""
    const password = typeof req.body?.password === "string" ? req.body.password : ""
    const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : ""
    const city = typeof req.body?.city === "string" ? req.body.city.trim() : ""
    const rawCategories = Array.isArray(req.body?.serviceCategories)
        ? req.body.serviceCategories
        : typeof req.body?.serviceCategory === "string"
            ? [req.body.serviceCategory]
            : ["Home", "Health"]
    const categories = [...new Set(rawCategories.filter((item) => ["Home", "Health"].includes(item)))]

    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        || password.length < 8
        || !/^[+0-9 ()-]{7,30}$/.test(phone)
        || !city
        || city.length > 80
        || !categories.length) {
        return res.status(400).json({ message: "Enter a valid provider name, email, password, phone, city, and service category." })
    }

    const existingUser = await userModel.findOne({ $or: [{ username }, { email }] }).lean()
    if (existingUser) {
        return res.status(409).json({ message: "An account with that username or email already exists." })
    }

    let provider
    let profile
    try {
        provider = await userModel.create({
            username,
            email,
            password: await bcrypt.hash(password, 10),
            role: "provider",
            accountStatus: "approved"
        })
        profile = await ProviderProfile.create({
            userId: provider._id,
            serviceCategories: categories,
            phone,
            city,
            verificationStatus: "verified",
            verifiedAt: new Date()
        })
        await notifyUser(provider._id, "Your provider account is ready", "You can now submit services for administrator approval.")
        return res.status(201).json({
            provider: {
                ...profile.toObject(),
                userId: { _id: provider._id, username: provider.username, email: provider.email }
            }
        })
    } catch (error) {
        if (profile) await ProviderProfile.deleteOne({ _id: profile._id })
        if (provider) await userModel.deleteOne({ _id: provider._id })
        if (error?.code === 11000) return res.status(409).json({ message: "An account with that username or email already exists." })
        if (error?.name === "ValidationError") return res.status(400).json({ message: error.message })
        throw error
    }
})

router.get("/admin/services", authenticateToken, requireRole("admin"), async (_req, res) => {
    const services = await Service.find().sort({ createdAt: -1 }).populate("providerId", "username email").lean()
    return res.json({ services })
})

router.patch("/admin/services/:id/status", authenticateToken, requireRole("admin"), async (req, res) => {
    const status = req.body?.status
    if (!mongoose.isValidObjectId(req.params.id) || !["approved", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Choose a valid service approval outcome." })
    }
    const service = await Service.findOneAndUpdate(
        { _id: req.params.id, status: "pending" },
        { $set: { status } },
        { new: true, runValidators: true }
    ).populate("providerId", "username email")
    if (!service) return res.status(404).json({ message: "Pending service request not found." })
    await notifyUser(
        service.providerId,
        status === "approved" ? "Your service is approved" : "Your service was declined",
        status === "approved" ? `${service.name} is now available to customers.` : `${service.name} was not approved. Contact the administrator for guidance.`,
        null,
        null,
        service._id
    )
    return res.json({ service })
})

router.get("/admin/providers/:id/documents/:documentId", authenticateToken, requireRole("admin"), async (req, res) => {
    const document = await ProviderDocument.findOne({ _id: req.params.documentId, providerId: req.params.id }).select("+data")
    if (!document) return res.status(404).json({ message: "Provider document not found." })
    res.set("Content-Type", document.mimeType)
    res.set("Content-Disposition", `attachment; filename="${document.originalName.replace(/[\r\n"\\/]/g, "_")}"`)
    res.set("Cache-Control", "private, no-store")
    return res.send(document.data)
})

router.patch("/admin/providers/:id/verification", authenticateToken, requireRole("admin"), async (req, res) => {
    const status = req.body?.status
    if (!["verified", "rejected"].includes(status) || !mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ message: "Choose a valid provider review outcome." })
    }
    if (status === "verified" && !(await ProviderDocument.exists({ providerId: req.params.id }))) {
        return res.status(409).json({ message: "At least one verification document is required before approving this provider." })
    }
    const profile = await ProviderProfile.findOneAndUpdate(
        { userId: req.params.id },
        { $set: { verificationStatus: status, verifiedAt: status === "verified" ? new Date() : null } },
        { new: true }
    ).populate("userId", "username email")
    if (!profile) return res.status(404).json({ message: "Provider profile not found." })
    await notifyUser(profile.userId._id, status === "verified" ? "You’re verified" : "Provider application update",
        status === "verified" ? "Your provider profile is verified. You can now accept service requests." : "Your provider application needs an update. Please review your profile and documents.")
    return res.json({ profile })
})

router.get("/admin/bookings", authenticateToken, requireRole("admin"), async (req, res) => {
    const bookings = await Booking.find().sort({ createdAt: -1 }).limit(200)
        .populate("customerId", "username email")
        .populate("providerId", "username email")
        .lean()
    return res.json({ bookings })
})

router.get("/admin/bookings/export.csv", authenticateToken, requireRole("admin"), async (req, res) => {
    const statuses = ["requested", "accepted", "on_the_way", "in_progress", "completed", "cancelled"]
    if (["status", "category", "q"].some((key) => req.query[key] !== undefined && typeof req.query[key] !== "string")) {
        return res.status(400).json({ message: "Choose valid booking export filters." })
    }
    const status = typeof req.query.status === "string" ? req.query.status : "all"
    const category = typeof req.query.category === "string" ? req.query.category : "all"
    const search = typeof req.query.q === "string" ? req.query.q.trim() : ""
    if ((status !== "all" && !statuses.includes(status)) || !["all", "Home", "Health"].includes(category) || search.length > 100) {
        return res.status(400).json({ message: "Choose valid booking export filters." })
    }

    const filter = {}
    if (status !== "all") filter.status = status
    if (category !== "all") filter.category = category
    if (search) {
        const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        const matchingUsers = await userModel.find({ username: { $regex: escaped, $options: "i" } }).distinct("_id")
        filter.$or = [
            { bookingNumber: { $regex: escaped, $options: "i" } },
            { serviceName: { $regex: escaped, $options: "i" } },
            { address: { $regex: escaped, $options: "i" } },
            { customerId: { $in: matchingUsers } },
            { providerId: { $in: matchingUsers } }
        ]
    }

    res.set({
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="sahulat-bookings.csv"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
    })
    const columns = ["Booking", "Service", "Category", "Status", "Payment", "Amount (PKR)", "Scheduled at", "Created at", "Customer", "Provider"]
    res.write(`${columns.map(escapeCsvCell).join(",")}\r\n`)
    const cursor = Booking.find(filter)
        .sort({ createdAt: -1 })
        .select("bookingNumber serviceName category status paymentStatus amount scheduledAt createdAt customerId providerId")
        .populate("customerId", "username")
        .populate("providerId", "username")
        .cursor()
    for await (const booking of cursor) {
        const row = [
            booking.bookingNumber,
            booking.serviceName,
            booking.category,
            booking.status,
            booking.paymentStatus,
            booking.amount,
            booking.scheduledAt?.toISOString(),
            booking.createdAt?.toISOString(),
            booking.customerId?.username,
            booking.providerId?.username
        ]
        if (!res.write(`${row.map(escapeCsvCell).join(",")}\r\n`)) {
            await new Promise((resolve) => res.once("drain", resolve))
        }
    }
    return res.end()
})

router.get("/wallet/receipt/:transactionId", authenticateToken, requireRole("customer", "user"), async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.transactionId)) return res.status(404).json({ message: "Receipt not found." })
    const transaction = await WalletTransaction.findOne({ _id: req.params.transactionId, userId: req.user.id }).populate("bookingId").lean()
    if (!transaction) return res.status(404).json({ message: "Receipt not found." })
    return res.json({ transaction })
})

export default router