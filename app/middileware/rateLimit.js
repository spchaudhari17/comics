// Simple in-memory rate limiter (brute-force se bachav).
// Key = route + email/username (body se). Proxy ke peeche saare users ka IP same dikh sakta hai,
// isliye IP sirf tab use hota hai jab body me identifier na ho.
// Note: server restart par counters reset ho jaate hain; multiple instances me har instance ka alag count.

const createLimiter = ({ windowMs, max, message }) => {
    const hits = new Map(); // key -> { count, resetAt }

    // Purane entries saaf karte raho (memory na bhare)
    setInterval(() => {
        const now = Date.now();
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }, 60 * 1000).unref();

    return (req, res, next) => {
        const body = req.body || {};
        const rawId = body.email || body.username || body.reset_key || body.token;
        const id = typeof rawId === "string" && rawId.trim()
            ? rawId.trim().toLowerCase()
            : `ip:${req.ip}`;
        const key = `${req.path}|${id}`;

        const now = Date.now();
        let entry = hits.get(key);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(key, entry);
        }
        entry.count += 1;

        if (entry.count > max) {
            const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
            res.set("Retry-After", String(retryAfterSec));
            return res.status(429).send({
                error: true,
                status: 429,
                message,
                message_desc: message,
                data: {}
            });
        }
        next();
    };
};

// Login / OTP verify / password reset: 10 tries per 15 min per account
const loginLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many attempts. Please try again after 15 minutes."
});

// OTP bhejne wale routes (signup, forgot, resend): 5 per 15 min per account
const otpLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: "Too many requests. Please try again after 15 minutes."
});

module.exports = { createLimiter, loginLimiter, otpLimiter };
