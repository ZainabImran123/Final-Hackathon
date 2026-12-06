import mongoose from "mongoose"

const notificationSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    accountId: { type: mongoose.Schema.Types.ObjectId, ref: "user", default: null },
    serviceId: { type: mongoose.Schema.Types.ObjectId, ref: "Service", default: null },
    title: { type: String, required: true, maxlength: 100 },
    message: { type: String, required: true, maxlength: 300 },
    readAt: { type: Date, default: null }
}, { timestamps: true })

notificationSchema.index({ userId: 1, createdAt: -1 })

export default mongoose.model("Notification", notificationSchema)
