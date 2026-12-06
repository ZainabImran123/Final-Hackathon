export function canSignIn(account) {
    return !["pending", "rejected"].includes(account?.accountStatus)
}
