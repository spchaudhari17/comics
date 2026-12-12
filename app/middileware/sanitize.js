// NoSQL injection se bachav: req.body / req.query / req.params me se
// "$" se shuru hone wali ya "." wali keys hata deta hai
// (jaise {"email": {"$ne": null}} -> {"email": {}}).
// Legit clients aisi keys kabhi nahi bhejte.

const clean = (obj, depth = 0) => {
    if (!obj || typeof obj !== "object" || depth > 20 || Buffer.isBuffer(obj)) return;
    for (const key of Object.keys(obj)) {
        if (key.startsWith("$") || key.includes(".")) {
            delete obj[key];
        } else {
            clean(obj[key], depth + 1);
        }
    }
};

const mongoSanitize = (req, res, next) => {
    clean(req.body);
    clean(req.query);
    clean(req.params);
    next();
};

module.exports = { mongoSanitize };
