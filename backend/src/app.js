import "./load-env.js";
import express from "express";
import passport from "./config/passport.js";
import authRoutes from "./routes/auth.routes.js";
import cookieParser from "cookie-parser";
import cors from "cors";
import connectDB from "./db/db.js";
import marketplaceRoutes from "./routes/marketplace.routes.js";
import mongoose from "mongoose";
import { emitMarketplaceChanged } from "./realtime/socket.js";

if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET environment variable is required");
}

const app = express();

const allowedOrigins = [...new Set([
    ...(process.env.CLIENT_ORIGINS || process.env.CLIENT_URL || "http://localhost:5173")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    "https://final-hackathon-three-mu.vercel.app",
    "https://final-hackathon-blzh4z8vr-zainab-team1.vercel.app",
])];

function isAllowedOrigin(origin) {
    if (!origin) return true;
    if (allowedOrigins.includes(origin)) return true;
    try {
        const { hostname, protocol } = new URL(origin);
        return protocol === "https:" && hostname.endsWith(".vercel.app");
    } catch {
        return false;
    }
}

app.use(cors({
    origin(origin, callback) {
        if (isAllowedOrigin(origin)) return callback(null, true);
        return callback(new Error("Origin is not allowed by CORS."));
    },
    credentials: true,
}));
app.use(express.json());
app.use(cookieParser());
app.use(passport.initialize());

app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        next(error);
    }
});

app.use((req, res, next) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
        res.once("finish", () => {
            if (res.statusCode >= 200 && res.statusCode < 300) emitMarketplaceChanged();
        });
    }
    next();
});

app.use("/api/auth", authRoutes);
app.use("/api", marketplaceRoutes);
app.get("/api/health", (req, res) => res.json({
    status: "ok",
    database: mongoose.connection.readyState === 1 ? "connected" : "disconnected"
}));

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.name === "MulterError") {
        return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Documents must be 5 MB or smaller." : "The uploaded document could not be accepted." });
    }
    if (error?.message === "Only PDF, JPEG, and PNG documents are accepted.") {
        return res.status(400).json({ message: error.message });
    }
    if (error?.message === "Origin is not allowed by CORS.") {
        return res.status(403).json({ message: error.message });
    }
    console.error("Unhandled API error:", error);
    return res.status(500).json({ message: "An unexpected server error occurred." });
});

export default app;