import mongoose from "mongoose"

const providerDocumentSchema = new mongoose.Schema({
    providerId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    data: { type: Buffer, required: true, select: false },
    size: { type: Number, required: true }
}, { timestamps: true })

export default mongoose.model("ProviderDocument", providerDocumentSchema)
