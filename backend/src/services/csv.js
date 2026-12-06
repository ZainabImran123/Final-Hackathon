export function escapeCsvCell(value) {
    const text = String(value ?? "")
    const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text
    return `"${safeText.replaceAll('"', '""')}"`
}
