import mongoose from "mongoose"

const walletTransactionSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    idempotencyKey: { type: String, required: true },
    type: { type: String, enum: ["top_up", "booking_payment", "booking_refund"], required: true },
    amount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ["completed", "declined"], required: true },
    description: { type: String, required: true }
}, { timestamps: true })

walletTransactionSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true })

export default mongoose.model("WalletTransaction", walletTransactionSchema)
