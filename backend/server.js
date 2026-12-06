import app from "./src/app.js"
import connectDB from "./src/db/db.js"

const port = process.env.PORT || 5000
await connectDB()
app.listen(port, () => console.log(`Sahulat API listening on port ${port}`))