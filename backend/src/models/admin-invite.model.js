import mongoose from "mongoose"

const adminInviteSchema = new mongoose.Schema({
    codeHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "user", default: null },
    usedBy: { type: mongoose.Schema.Types.ObjectId, ref: "user", default: null }
}, { timestamps: true })

adminInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export default mongoose.model("AdminInvite", adminInviteSchema)
