export function canSignIn(account) {
    return !["pending", "rejected"].includes(account?.accountStatus)
}

export function isConfiguredAdminEmail(email, configuredEmail = process.env.ADMIN_EMAIL) {
    return typeof email === "string"
        && typeof configuredEmail === "string"
        && email.trim().toLowerCase() === configuredEmail.trim().toLowerCase()
}
