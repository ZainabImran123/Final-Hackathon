import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import userModel from "../models/users.model.js";
import Notification from "../models/notification.model.js";
import { canSignIn } from "../services/account-access.js";

const sessionDurationMs = 7 * 24 * 60 * 60 * 1000;
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    maxAge: sessionDurationMs
};
const googleClient = new OAuth2Client();

function emailMatch(email) {
    const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return { email: { $regex: `^${escapedEmail}$`, $options: "i" } };
}

function publicUser(user) {
    return {
        _id: user._id,
        username: user.username,
        email: user.email,
        role: user.role === "user" ? "customer" : user.role,
        accountStatus: user.accountStatus || "approved",
        walletBalance: user.walletBalance ?? 0
    };
}

function createSession(user, res) {
    const token = jwt.sign(
        { id: user._id.toString(), role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: "7d" }
    );
    res.cookie("token", token, cookieOptions);
}

async function registerUser(req, res) {
    try {
        const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const password = typeof req.body?.password === "string" ? req.body.password : "";

        if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
            return res.status(400).json({ message: "Choose a username with 3–30 letters, numbers, dots, underscores, or hyphens." });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ message: "Enter a valid email address." });
        }
        if (password.length < 8) {
            return res.status(400).json({ message: "Password must be at least 8 characters." });
        }

        const userAlreadyExists = await userModel.findOne({
            $or: [{ username }, emailMatch(email)]
        });

        if (userAlreadyExists) {
            return res.status(409).json({ message: "An account with that username or email already exists." });
        }

        const hash = await bcrypt.hash(password, 10);
        const role = req.body?.role === "provider" ? "provider" : "customer";
        const user = await userModel.create({ username, email, password: hash, role, accountStatus: "pending" });
        const admins = await userModel.find({ role: "admin", accountStatus: { $ne: "rejected" } }).select("_id").lean();
        await Notification.insertMany(admins.map((admin) => ({
            userId: admin._id,
            accountId: user._id,
            title: "New account awaiting approval",
            message: `${username} requested to join as a ${role}.`
        })))

        return res.status(202).json({
            message: "Your account request was sent to the administrator. You can sign in after it is approved.",
            accountStatus: "pending"
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: "An account with that username or email already exists." });
        }
        console.error("Could not register user:", error);
        return res.status(500).json({ message: "Unable to create your account right now." });
    }
}

async function loginUser(req, res) {
    try {
        const identity = typeof req.body?.email === "string" ? req.body.email.trim() : "";
        const password = typeof req.body?.password === "string" ? req.body.password : "";
        if (!identity || !password) {
            return res.status(400).json({ message: "Enter your email and password." });
        }

        const user = await userModel.findOne({
            $or: [
                emailMatch(identity),
                { username: identity }
            ]
        });

        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({ message: "Invalid email or password." });
        }
        if (!canSignIn(user)) return res.status(403).json({
            code: user.accountStatus === "pending" ? "ACCOUNT_PENDING" : "ACCOUNT_REJECTED",
            message: user.accountStatus === "pending"
                ? "Your account is awaiting administrator approval."
                : "This account request was declined. Contact the Sahulat administrator for help."
        });

        createSession(user, res);
        return res.status(200).json({
            message: "Signed in successfully.",
            user: publicUser(user)
        });
    } catch (error) {
        console.error("Could not sign in user:", error);
        return res.status(500).json({ message: "Unable to sign in right now." });
    }
}

async function loginWithGoogle(req, res) {
    const credential = typeof req.body?.credential === "string" ? req.body.credential : "";
    const clientId = process.env.GOOGLE_CLIENT_ID;

    if (!clientId) {
        return res.status(503).json({ message: "Google sign-in is not configured on the server yet." });
    }
    if (!credential) {
        return res.status(400).json({ message: "Google did not provide a sign-in credential." });
    }

    let profile;
    try {
        const ticket = await googleClient.verifyIdToken({
            idToken: credential,
            audience: clientId
        });
        profile = ticket.getPayload();
    } catch (error) {
        console.warn("Google credential verification failed:", error.message);
        return res.status(401).json({ message: "Google could not verify this sign-in. Please try again." });
    }

    if (!profile?.sub || !profile.email || profile.email_verified !== true) {
        return res.status(401).json({ message: "Use a Google account with a verified email address." });
    }

    try {
        const email = profile.email.trim().toLowerCase();
        let user = await userModel.findOne({
            $or: [{ googleId: profile.sub }, emailMatch(email)]
        });

        if (user?.googleId && user.googleId !== profile.sub) {
            return res.status(409).json({ message: "This email is already linked to a different Google account." });
        }

        if (!user) {
            const base = email.split("@")[0]
                .toLowerCase()
                .replace(/[^a-z0-9._-]/g, "")
                .slice(0, 20) || "member";
            const username = `${base}-${profile.sub.slice(-8)}`;
            const password = await bcrypt.hash(randomBytes(32).toString("hex"), 10);
            user = await userModel.create({
                username,
                email,
                password,
                googleId: profile.sub,
                role: "customer",
                accountStatus: "pending"
            });
            const admins = await userModel.find({ role: "admin", accountStatus: { $ne: "rejected" } }).select("_id").lean();
            await Notification.insertMany(admins.map((admin) => ({
                userId: admin._id,
                accountId: user._id,
                title: "New account awaiting approval",
                message: `${username} requested to join as a customer.`
            })));
        } else if (!user.googleId) {
            user.googleId = profile.sub;
            await user.save();
        }

        if (!canSignIn(user)) return res.status(403).json({
            code: user.accountStatus === "pending" ? "ACCOUNT_PENDING" : "ACCOUNT_REJECTED",
            message: user.accountStatus === "pending"
                ? "Your account is awaiting administrator approval."
                : "This account request was declined. Contact the Sahulat administrator for help."
        });

        createSession(user, res);
        return res.status(200).json({
            message: "Signed in with Google.",
            user: publicUser(user)
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: "This Google account could not be linked to an existing account." });
        }
        console.error("Could not sign in with Google:", error);
        return res.status(500).json({ message: "Unable to sign in with Google right now." });
    }
}

function logoutUser(req, res) {
    res.clearCookie("token", cookieOptions);
    return res.status(200).json({ message: "Signed out successfully." });
}

async function getCurrentUser(req, res) {
    try {
        const user = await userModel.findById(req.user.id).select("-password -googleId -walletOperations -cart");
        if (!user) return res.status(401).json({ message: "Your account is no longer available." });
        return res.json({ user: publicUser(user), walletBalance: user.walletBalance });
    } catch (error) {
        console.error("Could not load current user:", error);
        return res.status(500).json({ message: "Unable to load your account right now." });
    }
}

export { registerUser, loginUser, logoutUser, loginWithGoogle, getCurrentUser, createSession, cookieOptions, publicUser };
