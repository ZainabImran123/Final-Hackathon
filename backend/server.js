import { createServer } from "node:http"
import app from "./src/app.js"
import connectDB from "./src/db/db.js"
import { initializeRealtime } from "./src/realtime/socket.js"

const port = process.env.PORT || 5000
await connectDB()
const server = createServer(app)
initializeRealtime(server)
server.listen(port, () => console.log(`Sahulat API and realtime server listening on port ${port}`))