import mongoose from "mongoose"

const historySchema = new mongoose.Schema({
    status: { type: String, required: true },
    note: { type: String, default: "" },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
    actorRole: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
}, { _id: false })

const reviewSchema = new mongoose.Schema({
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "", trim: true, maxlength: 500 },
    createdAt: { type: Date, default: Date.now }
}, { _id: false })

const bookingSchema = new mongoose.Schema({
    bookingNumber: { type: String, required: true, unique: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    providerId: { type: mongoose.Schema.Types.ObjectId, ref: "user", default: null, index: true },
    serviceId: { type: String, required: true },
    serviceName: { type: String, required: true },
    category: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    scheduledAt: { type: Date, required: true },
    address: { type: String, required: true, maxlength: 300 },
    notes: { type: String, default: "", maxlength: 1000 },
    status: {
        type: String,
        enum: ["requested", "accepted", "on_the_way", "in_progress", "completed", "cancelled"],
        default: "requested",
        index: true
    },
    paymentStatus: { type: String, enum: ["unpaid", "processing", "paid", "refunded"], default: "unpaid" },
    paymentKey: { type: String, default: null },
    review: { type: reviewSchema, default: null },
    history: { type: [historySchema], default: [] }
}, { timestamps: true })

bookingSchema.index({ customerId: 1, createdAt: -1 })
bookingSchema.index({ customerId: 1, paymentKey: 1 }, { unique: true, partialFilterExpression: { paymentKey: { $type: "string" } } })
bookingSchema.index({ providerId: 1, status: 1, createdAt: -1 })

export default mongoose.model("Booking", bookingSchema)
