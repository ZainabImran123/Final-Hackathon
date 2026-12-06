import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import express from "express"
import multer from "multer"
import mongoose from "mongoose"
import bcrypt from "bcryptjs"
import userModel from "../models/users.model.js"
import Booking from "../models/booking.model.js"
import ProviderProfile from "../models/provider-profile.model.js"
import ProviderDocument from "../models/provider-document.model.js"
import Notification from "../models/notification.model.js"
import WalletTransaction from "../models/wallet-transaction.model.js"
import AdminInvite from "../models/admin-invite.model.js"
import { authenticateToken, requireRole } from "../middlewares/auth.middleware.js"
import { createSession, publicUser } from "../controllers/auth.controller.js"
import { emitToAdmins, emitToProviders, emitToUser } from "../realtime/socket.js"
import { actorRole, bookingTransitions, canAccessBooking, providerBookingView } from "../services/booking-access.js"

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

const services = [
    { id: "home-cleaning", name: "Home cleaning", category: "Home", description: "A thoughtful reset for your home, from top to bottom.", price: 2500, duration: "2–3 hours", icon: "✦", color: "mint" },
    { id: "plumbing", name: "Plumbing", category: "Home", description: "Reliable repairs for leaks, taps, drains and more.", price: 1800, duration: "1–2 hours", icon: "⌁", color: "blue" },
    { id: "electrician", name: "Electrician", category: "Home", description: "Certified help for safe electrical repairs and fittings.", price: 2200, duration: "1–2 hours", icon: "ϟ", color: "yellow" },
    { id: "ac-repair", name: "AC repair", category: "Home", description: "Cooling care, maintenance and repairs when you need them.", price: 3500, duration: "1–2 hours", icon: "❋", color: "blue" },
    { id: "doctor", name: "Doctor at home", category: "Health", description: "A qualified doctor, bringing reassuring care to your door.", price: 5000, duration: "45 minutes", icon: "＋", color: "rose" },
    { id: "nursing", name: "Home nursing", category: "Health", description: "Compassionate, professional support for everyday recovery.", price: 4000, duration: "2 hours", icon: "♡", color: "rose" },
    { id: "physiotherapy", name: "Physiotherapy", category: "Health", description: "Personalized movement and rehabilitation support at home.", price: 3500, duration: "1 hour", icon: "↗", color: "mint" },
    { id: "lab-test", name: "Lab tests", category: "Health", description: "Convenient sample collection and trusted diagnostics.", price: 2000, duration: "30 minutes", icon: "◉", color: "yellow" }
]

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
    return {
        _id: user._id,
        username: user.username,
        email: user.email,
        role: user.role === "user" ? "customer" : user.role,
        walletBalance: user.walletBalance ?? 0
    }
}

async function notifyUser(userId, title, message, bookingId = null) {
    const notification = await Notification.create({ userId, title, message, bookingId })
    emitToUser(userId.toString(), "notification:new", notification)
    return notification
}

function getService(id) {
    return services.find((service) => service.id === id)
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
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || !inviteCode) {
        return res.status(400).json({ message: "Enter a valid username, email, password, and admin invite code." })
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
            role: "admin"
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

router.get("/services", (req, res) => res.json({ services }))

router.get("/dashboard", authenticateToken, async (req, res) => {
    const userId = req.user.id
    const role = actorRole(req.user)
    const profile = role === "provider" ? await ProviderProfile.findOne({ userId }).lean() : null
    const [user, bookings, unreadCount] = await Promise.all([
        userModel.findById(userId).select("username email role walletBalance"),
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
    const service = getService(req.body?.serviceId)
    const scheduledAt = new Date(req.body?.scheduledAt)
    const address = typeof req.body?.address === "string" ? req.body.address.trim() : ""
    const notes = typeof req.body?.notes === "string" ? req.body.notes.trim() : ""
    if (!service || !Number.isFinite(scheduledAt.getTime()) || scheduledAt <= new Date() || !address || address.length > 300 || notes.length > 1000) {
        return res.status(400).json({ message: "Choose a service and a future time, then enter a valid service address." })
    }
    const bookingNumber = `SH-${Date.now().toString().slice(-8)}-${randomBytes(2).toString("hex").toUpperCase()}`
    const booking = await Booking.create({
        bookingNumber,
        customerId: req.user.id,
        serviceId: service.id,
        serviceName: service.name,
        category: service.category,
        amount: service.price,
        scheduledAt,
        address,
        notes,
        history: [{ status: "requested", actorId: req.user.id, actorRole: "customer", note: "Booking requested." }]
    })
    const updateEvent = { bookingId: booking._id, status: booking.status }
    emitToAdmins("booking:updated", updateEvent)
    emitToProviders("booking:updated", updateEvent)
    const providers = await ProviderProfile.find({ verificationStatus: "verified", serviceCategories: service.category }).select("userId").lean()
    await Promise.all(providers.map((provider) => notifyUser(provider.userId, "A new service request", `${service.name} is available in your area.`, booking._id)))
    return res.status(201).json({ booking: publicBooking(booking) })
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
    const eventNote = note || `Booking ${statusLabels[nextStatus]}.`
    const updateEvent = { bookingId: changed._id, status: nextStatus }
    emitToAdmins("booking:updated", updateEvent)
    emitToProviders("booking:updated", updateEvent)

    const recipientIds = new Set([changed.customerId.toString()])
    if (changed.providerId) recipientIds.add(changed.providerId.toString())
    recipientIds.delete(req.user.id)
    await Promise.all([...recipientIds].map((recipientId) => notifyUser(
        recipientId,
        "Booking update",
        `${changed.serviceName} is now ${statusLabels[nextStatus]}.`,
        changed._id
    )))
    return res.json({ booking: publicBooking(changed) })
})

router.get("/wallet", authenticateToken, async (req, res) => {
    const user = await userModel.findById(req.user.id).select("walletBalance")
    if (!user) return res.status(404).json({ message: "Account not found." })
    const transactions = await WalletTransaction.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(30).lean()
    return res.json({ balance: user.walletBalance, transactions })
})

router.post("/wallet/top-up", authenticateToken, async (req, res) => {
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
    emitToAdmins("booking:updated", { bookingId: paidBooking._id, paymentStatus: paidBooking.paymentStatus })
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
    emitToAdmins("providers:updated", { providerId: req.user.id })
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
    emitToAdmins("providers:updated", { providerId: req.user.id })
    return res.status(201).json({ document: { _id: document._id, originalName: document.originalName, size: document.size, createdAt: document.createdAt } })
})

router.get("/provider/documents", authenticateToken, requireRole("provider"), async (req, res) => {
    const documents = await ProviderDocument.find({ providerId: req.user.id }).select("-data").sort({ createdAt: -1 }).lean()
    return res.json({ documents })
})

router.get("/admin/overview", authenticateToken, requireRole("admin"), async (req, res) => {
    const [bookingCount, pendingProviders, users, revenue, bookings] = await Promise.all([
        Booking.countDocuments(),
        ProviderProfile.countDocuments({ verificationStatus: "pending" }),
        userModel.countDocuments(),
        WalletTransaction.aggregate([{ $match: { type: "booking_payment", status: "completed" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
        Booking.find().sort({ createdAt: -1 }).limit(8).populate("customerId", "username").populate("providerId", "username").lean()
    ])
    return res.json({
        metrics: {
            bookings: bookingCount,
            pendingProviders,
            users,
            simulatedRevenue: revenue[0]?.total || 0,
            activeBookings: await Booking.countDocuments({ status: { $in: ["requested", "accepted", "on_the_way", "in_progress"] } })
        },
        bookings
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
    emitToAdmins("providers:updated", { providerId: req.params.id })
    await notifyUser(profile.userId._id, status === "verified" ? "You’re verified" : "Provider application update",
        status === "verified" ? "Your provider profile is verified. You can now accept service requests." : "Your provider application needs an update. Please review your profile and documents.")
    return res.json({ profile })
})

router.post("/admin/invites", authenticateToken, requireRole("admin"), async (req, res) => {
    const code = randomBytes(18).toString("base64url")
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    await AdminInvite.create({ codeHash: hash(code), expiresAt, createdBy: req.user.id })
    return res.status(201).json({ code, expiresAt })
})

router.get("/admin/bookings", authenticateToken, requireRole("admin"), async (req, res) => {
    const bookings = await Booking.find().sort({ createdAt: -1 }).limit(200)
        .populate("customerId", "username email")
        .populate("providerId", "username email")
        .lean()
    return res.json({ bookings })
})

router.get("/wallet/receipt/:transactionId", authenticateToken, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.transactionId)) return res.status(404).json({ message: "Receipt not found." })
    const transaction = await WalletTransaction.findOne({ _id: req.params.transactionId, userId: req.user.id }).populate("bookingId").lean()
    if (!transaction) return res.status(404).json({ message: "Receipt not found." })
    return res.json({ transaction })
})

export default router
