const User = require("../models/User");

// `authentication` ke baad lagao. Role hamesha DB se check hota hai
// (token me purana role ho sakta hai, usko trust nahi karte).
const requireRoles = (roles) => async (req, res, next) => {
    try {
        const userId = req.user?.login_data?._id;
        if (!userId) {
            return res.status(401).send({ error: true, message: "Unauthorized", message_desc: "Unauthorized", data: {} });
        }

        const user = await User.findById(userId).select("userType");
        if (!user || !roles.includes(user.userType)) {
            return res.status(403).send({ error: true, message: "Access denied", message_desc: "Forbidden", data: {} });
        }

        req.currentUserType = user.userType;
        next();
    } catch (e) {
        return res.status(403).send({ error: true, message: "Access denied", message_desc: "Forbidden", data: {} });
    }
};

// Sirf admin
const isAdmin = requireRoles(["admin"]);

// Admin panel (admin + moderator) — comics review, contacts
const isAdminPanel = requireRoles(["admin", "moderator"]);

module.exports = { isAdmin, isAdminPanel, requireRoles };
