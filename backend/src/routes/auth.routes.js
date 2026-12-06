import express from "express";
import jwt from "jsonwebtoken";
import passport from "../config/passport.js";
import {
    registerUser,
    loginUser,
    logoutUser,
    loginWithGoogle,
    getCurrentUser,
    updateProfile,
} from "../controllers/auth.controller.js";
import { authenticateToken } from "../middlewares/auth.middleware.js";
import { canSignIn } from "../services/account-access.js";

const router = express.Router();
const clientUrl = process.env.CLIENT_URL || "https://final-hackathon-three-mu.vercel.app";
const googleConfigured = (req, res, next) => {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_CALLBACK_URL) {
        return res.status(503).json({ message: "Google sign-in is not configured on the server yet." });
    }
    return next();
};

router.post("/register", registerUser);
router.post("/login", loginUser);
router.post("/google", loginWithGoogle);
router.post("/logout", logoutUser);
router.get("/me", authenticateToken, getCurrentUser);
router.patch("/profile", authenticateToken, updateProfile);

router.get(
    "/google",
    googleConfigured,
    passport.authenticate("google", {
        scope: ["profile", "email"],
        prompt: "select_account",
        session: false,
    })
);

router.get(
    "/google/callback",
    googleConfigured,
    passport.authenticate("google", {
        failureRedirect: `${clientUrl}/?error=google_auth_failed`,
        session: false,
    }),
    (req, res) => {
        if (!canSignIn(req.user)) {
            const reason = req.user.accountStatus === "pending" ? "account_pending" : "account_rejected";
            return res.redirect(`${clientUrl}/?error=${reason}`);
        }
        const token = jwt.sign({ id: req.user._id, role: req.user.role }, process.env.JWT_SECRET, {
            expiresIn: "7d",
        });

        res.cookie("token", token, {
            httpOnly: true,
            sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
            secure: process.env.NODE_ENV === "production",
            maxAge: 7 * 24 * 60 * 60 * 1000,
        });

        res.redirect(`${clientUrl}/dashboard`);
    }
);

export default router;