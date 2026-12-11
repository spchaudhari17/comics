const User = require("../models/User");

// `authentication` ke baad lagao. Role DB se check hota hai (token ka purana role trust nahi karte).
const isAdmin = async (req, res, next) => {
    try {
        const userId = req.user?.login_data?._id;
        if (!userId) {
            return res.status(401).send({ error: true, message: "Unauthorized", message_desc: "Unauthorized", data: {} });
        }

        const user = await User.findById(userId).select("userType");
        if (!user || user.userType !== "admin") {
            return res.status(403).send({ error: true, message: "Admin access required", message_desc: "Forbidden", data: {} });
        }

        next();
    } catch (e) {
        return res.status(403).send({ error: true, message: "Admin access required", message_desc: "Forbidden", data: {} });
    }
};

module.exports = { isAdmin };
