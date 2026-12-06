import jwt from "jsonwebtoken";

export function authenticateToken(req,res,next){
    const token = req.cookies?.token;

    if(!token) {
        return res.status(401).json({ message: "Unauthorized" });
    }

    try{
        req.user = jwt.verify(token, process.env.JWT_SECRET)
        if (req.user.role === "user") req.user.role = "customer"
        next()
    }catch{
        res.status(401).json({
            message:"Invalid or expired session."
        })
    }

}
export function requireAdmin(req,res,next){
    if( req.user.role !== "admin"){
        return res.status(403).json({
            message:"Forbidden"
        })
    }
    next()
}

export function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ message: "You do not have permission to perform this action." })
        }
        next()
    }
}
