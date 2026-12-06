import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import User from "../models/users.model.js";
import Notification from "../models/notification.model.js";

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_CALLBACK_URL) {
    passport.use(
        new GoogleStrategy(
        {
            clientID: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            callbackURL: process.env.GOOGLE_CALLBACK_URL,
        },
        async (_accessToken, _refreshToken, profile, done) => {
            try {
                const email = profile.emails?.[0]?.value;
                if (!email) return done(null, false, { message: "Your Google account must have an email address." });

                let user = await User.findOne({
                    $or: [{ googleId: profile.id }, { email }],
                });

                if (!user) {
                    const base = email.split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 20) || "member";
                    user = await User.create({
                        username: `${base}-${profile.id.slice(-8)}`,
                        email,
                        googleId: profile.id,
                        password: await bcrypt.hash(randomBytes(32).toString("hex"), 10),
                        role: "customer",
                        accountStatus: "pending",
                    });
                    const admins = await User.find({ role: "admin", accountStatus: { $ne: "rejected" } }).select("_id").lean();
                    await Notification.insertMany(admins.map((admin) => ({
                        userId: admin._id,
                        accountId: user._id,
                        title: "New account awaiting approval",
                        message: `${user.username} requested to join as a customer.`
                    })));
                } else if (!user.googleId) {
                    user.googleId = profile.id;
                    await user.save();
                }

                return done(null, user);
            } catch (err) {
                return done(err, null);
            }
        }
        )
    );
}

export default passport;