import { Server } from "socket.io"
import jwt from "jsonwebtoken"

let io

function readCookie(header, name) {
    const cookie = header?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))
    return cookie ? decodeURIComponent(cookie.slice(name.length + 1)) : null
}

export function initializeRealtime(server) {
    const origins = (process.env.CLIENT_URL || "http://localhost:5173").split(",").map((origin) => origin.trim())
    io = new Server(server, {
        cors: { origin: origins, credentials: true }
    })

    io.use((socket, next) => {
        try {
            const token = readCookie(socket.handshake.headers.cookie, "token")
            if (!token) return next(new Error("Authentication required"))
            socket.data.user = jwt.verify(token, process.env.JWT_SECRET)
            return next()
        } catch {
            return next(new Error("Invalid session"))
        }
    })

    io.on("connection", (socket) => {
        socket.join(`user:${socket.data.user.id}`)
        if (socket.data.user.role === "admin") socket.join("admins")
        if (socket.data.user.role === "provider") socket.join("providers")
    })
    return io
}

export function emitToUser(userId, event, payload) {
    if (io) io.to(`user:${userId}`).emit(event, payload)
}

export function emitToAdmins(event, payload) {
    if (io) io.to("admins").emit(event, payload)
}

export function emitToProviders(event, payload) {
    if (io) io.to("providers").emit(event, payload)
}
