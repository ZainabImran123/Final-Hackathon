import "../src/load-env.js"
import bcrypt from "bcryptjs"
import mongoose from "mongoose"
import connectDB from "../src/db/db.js"
import userModel from "../src/models/users.model.js"
import ProviderProfile from "../src/models/provider-profile.model.js"

if (process.env.NODE_ENV === "production") {
    throw new Error("Demo accounts cannot be seeded in production.")
}

const password = process.env.DEMO_SEED_PASSWORD
if (!password || password.length < 12) {
    throw new Error("Set DEMO_SEED_PASSWORD to a local-only password of at least 12 characters.")
}

const demoAccounts = [
    { username: "demo.customer", email: "demo.customer@sahulat.local", role: "customer", walletBalance: 15000, accountStatus: "approved" },
    { username: "demo.provider", email: "demo.provider@sahulat.local", role: "provider", walletBalance: 0, accountStatus: "approved" }
]
const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
if (!adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    throw new Error("Set ADMIN_EMAIL to the single administrator email before seeding demo accounts.")
}

await connectDB()
try {
    const hashedPassword = await bcrypt.hash(password, 10)
    const accounts = {}
    for (const account of demoAccounts) {
        accounts[account.role] = await userModel.findOneAndUpdate(
            { email: account.email },
            { $setOnInsert: { ...account, password: hashedPassword } },
            { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
        )
    }

    let admin = await userModel.findOne({ role: "admin" })
    if (!admin) {
        const existingAccount = await userModel.findOne({ email: adminEmail })
        if (existingAccount) throw new Error("ADMIN_EMAIL already belongs to a non-admin account.")
        admin = await userModel.create({
            username: "sahulat.admin",
            email: adminEmail,
            password: hashedPassword,
            role: "admin",
            accountStatus: "approved"
        })
    } else if (admin.email.toLowerCase() !== adminEmail) {
        throw new Error("A different admin already exists; the single-admin account was not changed.")
    }

    await ProviderProfile.findOneAndUpdate(
        { userId: accounts.provider._id },
        {
            $set: {
                serviceCategories: ["Home", "Health"],
                phone: "+92 300 0000000",
                city: "Lahore",
                bio: "Sahulat demo provider account.",
                verificationStatus: "verified",
                verifiedAt: new Date()
            }
        },
        { upsert: true, runValidators: true, setDefaultsOnInsert: true }
    )

    console.info("Demo customer and provider accounts are ready. The single admin account is configured.")
    for (const account of demoAccounts) console.info(`${account.role}: ${account.email}`)
    console.info(`admin: ${admin.email}`)
} finally {
    await mongoose.disconnect()
}
