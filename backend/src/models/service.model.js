import mongoose from "mongoose"

const serviceSchema = new mongoose.Schema({
    providerId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    category: { type: String, required: true, enum: ["Home", "Health"] },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    price: {
        type: Number,
        required: true,
        min: 1,
        max: 1000000,
        validate: Number.isInteger
    },
    duration: { type: String, required: true, trim: true, maxlength: 60 },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true }
}, { timestamps: true })

serviceSchema.index({ providerId: 1, status: 1, createdAt: -1 })

export default mongoose.model("Service", serviceSchema)
