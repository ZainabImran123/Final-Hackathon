import { Server } from "socket.io"
import jwt from "jsonwebtoken"

let io

export function initializeRealtime(server) {
    const allowedOrigins = [...new Set([
        ...(process.env.CLIENT_ORIGINS || process.env.CLIENT_URL || "http://localhost:5173")
            .split(",")
            .map((origin) => origin.trim())
            .filter(Boolean),
        "https://final-hackathon-three-mu.vercel.app",
        "https://final-hackathon-blzh4z8vr-zainab-team1.vercel.app",
    ])]

    function isAllowedOrigin(origin) {
        if (!origin) return true
        if (allowedOrigins.includes(origin)) return true
        try {
            const { hostname, protocol } = new URL(origin)
            return protocol === "https:" && hostname.endsWith(".vercel.app")
        } catch {
            return false
        }
    }

    io = new Server(server, {
        cors: {
            origin(origin, callback) {
                if (isAllowedOrigin(origin)) return callback(null, true)
                return callback(new Error("Origin is not allowed by CORS."))
            },
            credentials: true,
        }
    })

    io.use((socket, next) => {
        const cookieHeader = socket.handshake.headers.cookie || ""
        const tokenCookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith("token="))
        if (!tokenCookie) return next(new Error("Unauthorized"))

        try {
            const token = decodeURIComponent(tokenCookie.slice("token=".length))
            const user = jwt.verify(token, process.env.JWT_SECRET)
            if (typeof user.id !== "string" || !["customer", "user", "provider", "admin"].includes(user.role)) {
                return next(new Error("Unauthorized"))
            }
            socket.data.userId = user.id
            return next()
        } catch {
            return next(new Error("Unauthorized"))
        }
    })

    io.on("connection", (socket) => {
        socket.join(`user:${socket.data.userId}`)
    })

    return io
}

export function emitMarketplaceChanged() {
    io?.emit("marketplace:changed")
}