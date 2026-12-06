import mongoose from "mongoose"

const userSchema = new mongoose.Schema({
    username:{
        type: String,
        unique: true,
        required:true,
        trim:true
    },
    email:  {
        type: String,
        unique: true,
        required:true,
        lowercase:true,
        trim:true
    },
    password: {
        type: String,
        required:true
    },
    googleId: {
        type: String,
        unique: true,
        sparse: true
    },
    role:{
        type: String,
        default: "customer",
        enum:["user","customer","provider","admin"]
    },
    accountStatus: {
        type: String,
        enum: ["pending", "approved", "rejected"],
        default: "approved",
        index: true
    },
    walletBalance: {
        type: Number,
        default: 0,
        min: 0
    },
    walletOperations: [{
        idempotencyKey: { type: String, required: true },
        type: { type: String, enum: ["top_up", "booking_payment", "booking_refund"], required: true },
        amount: { type: Number, required: true },
        bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking" },
        createdAt: { type: Date, default: Date.now }
    }],
    cart:[{
        product:{
            type:mongoose.Schema.Types.ObjectId,
            ref:"product",
            required:true
        },
        quantity:{
            type:Number,
            required:true,
            min:1,
            default:1
        }
    }]
})
userSchema.index({ role: 1 }, { unique: true, partialFilterExpression: { role: "admin" } })
const userModel = mongoose.model("user",userSchema)
export default userModel
