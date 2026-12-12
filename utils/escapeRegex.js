// User input ko regex me safe banata hai (ReDoS / regex injection se bachav)
const escapeRegex = (text) => String(text ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

module.exports = { escapeRegex };
