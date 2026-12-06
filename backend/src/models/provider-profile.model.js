import mongoose from "mongoose"

const providerProfileSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, unique: true },
    serviceCategories: [{ type: String, required: true }],
    phone: { type: String, required: true, maxlength: 30 },
    city: { type: String, required: true, maxlength: 80 },
    bio: { type: String, default: "", maxlength: 700 },
    verificationStatus: { type: String, enum: ["pending", "verified", "rejected"], default: "pending" },
    verifiedAt: { type: Date, default: null }
}, { timestamps: true })

export default mongoose.model("ProviderProfile", providerProfileSchema)
