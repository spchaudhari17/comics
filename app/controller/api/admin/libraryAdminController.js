// =====================================================================
// Kridemy Library - admin side
// Settings (limits), library items (add / hide / remove), categories, usage
// =====================================================================
const mongoose = require("mongoose");

const LibrarySettings = require("../../../models/LibrarySettings");
const LibraryItem = require("../../../models/LibraryItem");
const LibraryBorrow = require("../../../models/LibraryBorrow");
const LibraryAccount = require("../../../models/LibraryAccount");
const ComicBundle = require("../../../models/ComicBundle");
const Comic = require("../../../models/Comic");
const ComicView = require("../../../models/ComicView");
const Quiz = require("../../../models/Quiz");
const QuizSubmission = require("../../../models/QuizSubmission");
const User = require("../../../models/User");

const { escapeRegex } = require("../../../../utils/escapeRegex");
const { getBundleThumbnail } = require("../../../../utils/bundleThumbnail");
const lib = require("../../../../utils/library");
const { getPageStats } = require("../libraryController");

const isValidId = (v) => mongoose.Types.ObjectId.isValid(String(v || ""));
const teacherName = (t) =>
    t ? `${t.firstname || ""} ${t.lastname || ""}`.trim() || t.username || t.email || "Unknown" : "Unknown";

// Bina borrow ke itne din purana item = "underutilized"
const UNDERUSED_AFTER_DAYS = 30;

// =====================================================================
// Settings
// =====================================================================
const getSettings = async (req, res) => {
    try {
        const settings = await lib.getLibrarySettings({ fresh: true });
        return res.json({ error: false, data: settings });
    } catch (err) {
        console.log("library getSettings error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// Number validate: integer >= min, ya -1 (unlimited) agar allowed
const readLimit = (value, { min = 0, allowUnlimited = false, max = 100000 } = {}) => {
    if (value === undefined) return undefined;
    const n = Number(value);
    if (!Number.isInteger(n)) return null;
    if (allowUnlimited && n === lib.UNLIMITED) return n;
    if (n < min || n > max) return null;
    return n;
};

// PUT /admin/library/settings
// body: { enabled, plans: { free: {activeBundles, monthlyReplacements, studentLimit}, paid: {...} }, categories: [] }
const updateSettings = async (req, res) => {
    try {
        const { enabled, plans, categories } = req.body;
        const $set = { updatedBy: req.user.login_data._id };

        if (enabled !== undefined) $set.enabled = !!enabled;

        for (const planKey of ["free", "paid"]) {
            const p = plans?.[planKey];
            if (!p) continue;

            const activeBundles = readLimit(p.activeBundles, { min: 1, max: 1000 });
            const monthlyReplacements = readLimit(p.monthlyReplacements, { min: 0, allowUnlimited: true, max: 10000 });
            const studentLimit = readLimit(p.studentLimit, { min: 1, max: 100000 });

            if (activeBundles === null || monthlyReplacements === null || studentLimit === null) {
                return res.status(400).json({
                    error: true,
                    message: `Invalid ${planKey} plan limits. Use whole numbers (replacements can be -1 for unlimited).`,
                });
            }

            if (activeBundles !== undefined) $set[`plans.${planKey}.activeBundles`] = activeBundles;
            if (monthlyReplacements !== undefined) $set[`plans.${planKey}.monthlyReplacements`] = monthlyReplacements;
            if (studentLimit !== undefined) $set[`plans.${planKey}.studentLimit`] = studentLimit;
        }

        if (categories !== undefined) {
            if (!Array.isArray(categories)) {
                return res.status(400).json({ error: true, message: "Categories must be a list" });
            }
            const clean = [...new Set(categories.map((c) => String(c || "").trim()).filter(Boolean))];
            if (clean.some((c) => c.length > 60)) {
                return res.status(400).json({ error: true, message: "Category names must be 60 characters or less" });
            }
            $set.categories = clean;
        }

        await LibrarySettings.findOneAndUpdate(
            { key: "default" },
            { $set },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        // Delete hui category items se bhi hatao
        if ($set.categories) {
            await LibraryItem.updateMany(
                { category: { $nin: ["", ...$set.categories] } },
                { $set: { category: "" } }
            );
        }

        lib.clearSettingsCache();
        const settings = await lib.getLibrarySettings({ fresh: true });

        return res.json({ error: false, message: "Library settings saved", data: settings });
    } catch (err) {
        console.log("library updateSettings error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// =====================================================================
// Overview (cards on top of admin page)
// =====================================================================
const getOverview = async (req, res) => {
    try {
        const [totalItems, visibleItems, activeBorrows, teachersBorrowing, totalBorrows, top] = await Promise.all([
            LibraryItem.countDocuments({}),
            LibraryItem.countDocuments({ isVisible: true }),
            LibraryBorrow.countDocuments({ status: "active" }),
            LibraryBorrow.distinct("teacherId", { status: "active" }),
            LibraryBorrow.countDocuments({}),
            LibraryBorrow.aggregate([
                { $match: { status: "active" } },
                { $group: { _id: "$bundleId", count: { $sum: 1 } } },
                { $sort: { count: -1 } },
                { $limit: 5 },
                { $lookup: { from: ComicBundle.collection.name, localField: "_id", foreignField: "_id", as: "bundle" } },
                { $unwind: "$bundle" },
                { $project: { _id: 0, bundleId: "$_id", title: "$bundle.title", activeBorrowers: "$count" } },
            ]),
        ]);

        const [freeUsers, libraryComicIds, paidSubscribers] = await Promise.all([
            LibraryAccount.countDocuments({ plan: "free", firstBorrowAt: { $ne: null } }),
            LibraryItem.distinct("bundleId").then((ids) => ComicBundle.find({ _id: { $in: ids } }).distinct("comics")),
            LibraryAccount.countDocuments({ plan: "paid" }),
        ]);

        return res.json({
            error: false,
            data: {
                totalItems,
                visibleItems,
                totalLibraryComics: libraryComicIds.length,
                activeBorrows,
                teachersBorrowing: teachersBorrowing.length,
                freeUsersWhoBorrowed: freeUsers,
                paidSubscribers,
                totalBorrowsAllTime: totalBorrows,
                mostBorrowed: top,
            },
        });
    } catch (err) {
        console.log("library getOverview error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// =====================================================================
// GET /admin/library/items?page&limit&search&category&visibility&sort
// =====================================================================
const listItems = async (req, res) => {
    try {
        const page = Math.max(parseInt(req.query.page) || 1, 1);
        const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);
        const { search, category, visibility, sort = "latest" } = req.query;

        const filter = {};
        if (category) filter.category = String(category);
        if (visibility === "visible") filter.isVisible = true;
        if (visibility === "hidden") filter.isVisible = false;

        if (search && String(search).trim()) {
            const rx = new RegExp(escapeRegex(String(search).trim()), "i");
            const bundleIds = await ComicBundle.find({ title: rx }).distinct("_id");
            filter.bundleId = { $in: bundleIds };
        }

        const items = await LibraryItem.find(filter).lean();
        const bundleIds = items.map((i) => i.bundleId);

        // Borrow stats sabke liye (sort ke liye chahiye)
        const stats = await LibraryBorrow.aggregate([
            { $match: { bundleId: { $in: bundleIds } } },
            {
                $group: {
                    _id: "$bundleId",
                    totalBorrows: { $sum: 1 },
                    activeBorrowers: { $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] } },
                    lastBorrowedAt: { $max: "$borrowedAt" },
                },
            },
        ]);
        const statMap = new Map(stats.map((s) => [String(s._id), s]));
        const statOf = (i) => statMap.get(String(i.bundleId)) || { totalBorrows: 0, activeBorrowers: 0, lastBorrowedAt: null };

        const sorters = {
            latest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
            popular: (a, b) => statOf(b).activeBorrowers - statOf(a).activeBorrowers || statOf(b).totalBorrows - statOf(a).totalBorrows,
            least: (a, b) => statOf(a).totalBorrows - statOf(b).totalBorrows || statOf(a).activeBorrowers - statOf(b).activeBorrowers,
            order: (a, b) => (b.sortOrder || 0) - (a.sortOrder || 0),
        };
        items.sort(sorters[sort] || sorters.latest);

        const totalItems = items.length;
        const pageItems = items.slice((page - 1) * limit, page * limit);

        const bundles = await ComicBundle.find({ _id: { $in: pageItems.map((i) => i.bundleId) } })
            .select("_id title price status comics teacherId thumbnailComicId customThumbnail")
            .populate("teacherId", "firstname lastname username email userType")
            .lean();
        const bundleMap = new Map(bundles.map((b) => [String(b._id), b]));

        // Engagement (pichhle 30 din): comic views + quiz attempts, sirf is page ke bundles
        const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const pageComicIds = bundles.flatMap((b) => b.comics || []);
        const quizzes = await Quiz.find({ comicId: { $in: pageComicIds } }).select("_id comicId").lean();
        const quizToComic = new Map(quizzes.map((q) => [String(q._id), String(q.comicId)]));

        const [views, quizSubs, pageMap] = await Promise.all([
            ComicView.aggregate([
                { $match: { comicId: { $in: pageComicIds }, createdAt: { $gte: since } } },
                { $group: { _id: "$comicId", count: { $sum: 1 }, users: { $addToSet: "$userId" } } },
            ]),
            quizzes.length
                ? QuizSubmission.aggregate([
                    { $match: { quizId: { $in: quizzes.map((q) => q._id) }, submittedAt: { $gte: since } } },
                    { $group: { _id: "$quizId", count: { $sum: 1 }, users: { $addToSet: "$userId" } } },
                ])
                : [],
            getPageStats(pageComicIds),
        ]);

        const viewsByComic = new Map(views.map((v) => [String(v._id), v]));
        const quizByComic = new Map();
        quizSubs.forEach((s) => {
            const cid = quizToComic.get(String(s._id));
            if (!cid) return;
            const prev = quizByComic.get(cid) || { count: 0, users: [] };
            quizByComic.set(cid, { count: prev.count + s.count, users: [...prev.users, ...s.users] });
        });

        const underusedBefore = Date.now() - UNDERUSED_AFTER_DAYS * 24 * 60 * 60 * 1000;

        const data = pageItems.map((item) => {
            const b = bundleMap.get(String(item.bundleId));
            const s = statOf(item);
            const comics = b?.comics || [];

            let views30d = 0;
            let quizAttempts30d = 0;
            const users = new Set();
            comics.forEach((cid) => {
                const v = viewsByComic.get(String(cid));
                const q = quizByComic.get(String(cid));
                if (v) { views30d += v.count; v.users.forEach((u) => users.add(String(u))); }
                if (q) { quizAttempts30d += q.count; q.users.forEach((u) => users.add(String(u))); }
            });

            let usageTag = "normal";
            if (s.activeBorrowers >= 3) usageTag = "popular";
            else if (s.activeBorrowers === 0 && new Date(item.createdAt).getTime() < underusedBefore
                && (!s.lastBorrowedAt || new Date(s.lastBorrowedAt).getTime() < underusedBefore)) {
                usageTag = "underutilized";
            }

            return {
                _id: item._id,
                bundleId: item.bundleId,
                isVisible: item.isVisible,
                category: item.category || "",
                sortOrder: item.sortOrder || 0,
                addedAt: item.createdAt,
                bundle: b
                    ? {
                        _id: b._id,
                        title: b.title,
                        price: b.price,
                        status: b.status,
                        comicsCount: comics.length,
                        thumbnail: getBundleThumbnail(b, (id) => pageMap.get(id)?.thumbnail),
                        owner: teacherName(b.teacherId),
                        ownerIsAdmin: b.teacherId?.userType === "admin",
                    }
                    : null,
                stats: {
                    activeBorrowers: s.activeBorrowers,
                    totalBorrows: s.totalBorrows,
                    lastBorrowedAt: s.lastBorrowedAt,
                    views30d,
                    quizAttempts30d,
                    engagedUsers30d: users.size,
                },
                usageTag,
            };
        });

        return res.json({
            error: false,
            data,
            pagination: {
                currentPage: page,
                limit,
                totalItems,
                totalPages: Math.ceil(totalItems / limit),
            },
        });
    } catch (err) {
        console.log("library listItems error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// =====================================================================
// GET /admin/library/candidates?search&page - bundles jo abhi library me nahi
// =====================================================================
const listCandidates = async (req, res) => {
    try {
        const page = Math.max(parseInt(req.query.page) || 1, 1);
        const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);
        const { search, ownerType } = req.query;

        const inLibrary = await LibraryItem.distinct("bundleId");
        const filter = { _id: { $nin: inLibrary } };

        if (search && String(search).trim()) {
            const rx = new RegExp(escapeRegex(String(search).trim()), "i");
            const teacherIds = await User.find({ $or: [{ firstname: rx }, { lastname: rx }, { username: rx }, { email: rx }] }).distinct("_id");
            filter.$or = [{ title: rx }, { teacherId: { $in: teacherIds } }];
        }

        // Sirf Kridemy (admin) ke bundles
        if (ownerType === "admin") {
            const adminIds = await User.find({ userType: "admin" }).distinct("_id");
            filter.teacherId = { $in: adminIds };
        }

        const [total, bundles] = await Promise.all([
            ComicBundle.countDocuments(filter),
            ComicBundle.find(filter)
                .select("_id title price status comics teacherId createdAt thumbnailComicId customThumbnail")
                .populate("teacherId", "firstname lastname username email userType")
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
        ]);

        const pageMap = await getPageStats(bundles.flatMap((b) => b.comics || []));

        return res.json({
            error: false,
            data: bundles.map((b) => ({
                _id: b._id,
                title: b.title,
                price: b.price,
                status: b.status,
                comicsCount: (b.comics || []).length,
                thumbnail: getBundleThumbnail(b, (id) => pageMap.get(id)?.thumbnail),
                owner: teacherName(b.teacherId),
                ownerIsAdmin: b.teacherId?.userType === "admin",
                createdAt: b.createdAt,
            })),
            pagination: { currentPage: page, limit, totalItems: total, totalPages: Math.ceil(total / limit) },
        });
    } catch (err) {
        console.log("library listCandidates error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// =====================================================================
// POST /admin/library/items { bundleIds: [], category, isVisible }
// Sirf reference banta hai, koi asset copy nahi
// =====================================================================
const addItems = async (req, res) => {
    try {
        const { bundleIds, category = "", isVisible = true } = req.body;

        if (!Array.isArray(bundleIds) || !bundleIds.length) {
            return res.status(400).json({ error: true, message: "Select at least one bundle" });
        }
        const ids = [...new Set(bundleIds.map(String))];
        if (ids.some((id) => !isValidId(id))) {
            return res.status(400).json({ error: true, message: "Invalid bundle id" });
        }

        const settings = await lib.getLibrarySettings({ fresh: true });
        const cleanCategory = String(category || "").trim();
        if (cleanCategory && !settings.categories.includes(cleanCategory)) {
            return res.status(400).json({ error: true, message: "Unknown category. Add it in Library settings first." });
        }

        const bundles = await ComicBundle.find({ _id: { $in: ids } }).select("_id comics").lean();
        if (bundles.length !== ids.length) {
            return res.status(400).json({ error: true, message: "Some bundles were not found" });
        }
        if (bundles.some((b) => !(b.comics || []).length)) {
            return res.status(400).json({ error: true, message: "Empty bundles can't be added to the library" });
        }

        // Sirf approved comics wale bundles (students tak pahunchenge)
        const notApproved = await Comic.exists({ _id: { $in: bundles.flatMap((b) => b.comics) }, status: { $ne: "approved" } });
        if (notApproved) {
            return res.status(400).json({ error: true, message: "Only bundles with approved comics can be added to the library" });
        }

        const existing = new Set((await LibraryItem.find({ bundleId: { $in: ids } }).distinct("bundleId")).map(String));
        const toCreate = ids.filter((id) => !existing.has(id));

        if (toCreate.length) {
            await LibraryItem.insertMany(
                toCreate.map((bundleId) => ({
                    bundleId,
                    category: cleanCategory,
                    isVisible: !!isVisible,
                    addedBy: req.user.login_data._id,
                })),
                { ordered: false }
            );
        }

        return res.json({
            error: false,
            message: `${toCreate.length} bundle${toCreate.length === 1 ? "" : "s"} added to the library`,
            data: { added: toCreate.length, skipped: ids.length - toCreate.length },
        });
    } catch (err) {
        // Do admin ek saath add karein to duplicate - jo bana wo theek
        if (err?.code === 11000) {
            return res.json({ error: false, message: "Bundles added to the library" });
        }
        console.log("library addItems error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// =====================================================================
// PUT /admin/library/items/:itemId { isVisible, category, sortOrder, price }
// price sirf Kridemy (admin) ke apne bundle ka badal sakte hain - teacher ka marketplace price nahi
// =====================================================================
const updateItem = async (req, res) => {
    try {
        const { itemId } = req.params;
        if (!isValidId(itemId)) {
            return res.status(400).json({ error: true, message: "Invalid item id" });
        }

        const item = await LibraryItem.findById(itemId);
        if (!item) {
            return res.status(404).json({ error: true, message: "Library item not found" });
        }

        const { isVisible, category, sortOrder, price } = req.body;

        if (isVisible !== undefined) item.isVisible = !!isVisible;

        if (category !== undefined) {
            const clean = String(category || "").trim();
            const settings = await lib.getLibrarySettings({ fresh: true });
            if (clean && !settings.categories.includes(clean)) {
                return res.status(400).json({ error: true, message: "Unknown category" });
            }
            item.category = clean;
        }

        if (sortOrder !== undefined) {
            const n = Number(sortOrder);
            if (!Number.isInteger(n) || n < -1000 || n > 1000) {
                return res.status(400).json({ error: true, message: "Sort order must be a whole number between -1000 and 1000" });
            }
            item.sortOrder = n;
        }

        if (price !== undefined) {
            const priceNumber = Number(price);
            if (!Number.isFinite(priceNumber) || priceNumber <= 0) {
                return res.status(400).json({ error: true, message: "Price must be greater than 0" });
            }
            const bundle = await ComicBundle.findById(item.bundleId).populate("teacherId", "userType");
            if (!bundle) {
                return res.status(404).json({ error: true, message: "Bundle not found" });
            }
            if (bundle.teacherId?.userType !== "admin") {
                return res.status(403).json({
                    error: true,
                    message: "This bundle belongs to a teacher. Only Kridemy-owned bundle prices can be changed here.",
                });
            }
            bundle.price = Math.round(priceNumber * 100) / 100;
            await bundle.save();
        }

        await item.save();
        return res.json({ error: false, message: "Library item updated", data: item });
    } catch (err) {
        console.log("library updateItem error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// =====================================================================
// DELETE /admin/library/items/:itemId?force=true
// Teachers ne borrow kiya ho to force ke bina nahi hatega.
// force=true -> unke borrows return (replacement nahi katta), phir item delete.
// =====================================================================
const removeItem = async (req, res) => {
    try {
        const { itemId } = req.params;
        if (!isValidId(itemId)) {
            return res.status(400).json({ error: true, message: "Invalid item id" });
        }

        const item = await LibraryItem.findById(itemId).lean();
        if (!item) {
            return res.status(404).json({ error: true, message: "Library item not found" });
        }

        const activeBorrows = await LibraryBorrow.find({ bundleId: item.bundleId, status: "active" })
            .select("teacherId")
            .lean();

        const force = req.query.force === "true" || req.body?.force === true;

        if (activeBorrows.length && !force) {
            return res.status(409).json({
                error: true,
                code: "HAS_ACTIVE_BORROWERS",
                message: `${activeBorrows.length} teacher${activeBorrows.length === 1 ? " is" : "s are"} using this bundle. Hide it instead, or remove anyway to return it from their libraries.`,
                data: { activeBorrowers: activeBorrows.length },
            });
        }

        for (const b of activeBorrows) {
            try {
                await lib.returnBundle(b.teacherId, item.bundleId, "admin_removed");
            } catch (e) {
                if (!(e instanceof lib.LibraryError)) throw e;
            }
        }

        await LibraryItem.deleteOne({ _id: item._id });

        return res.json({
            error: false,
            message: activeBorrows.length
                ? `Removed from the library and returned from ${activeBorrows.length} teacher librar${activeBorrows.length === 1 ? "y" : "ies"}`
                : "Removed from the library",
        });
    } catch (err) {
        console.log("library removeItem error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// =====================================================================
// GET /admin/library/items/:itemId/borrowers - kaun teachers is bundle ko use kar rahe hain
// =====================================================================
const listBorrowers = async (req, res) => {
    try {
        const { itemId } = req.params;
        if (!isValidId(itemId)) {
            return res.status(400).json({ error: true, message: "Invalid item id" });
        }
        const item = await LibraryItem.findById(itemId).lean();
        if (!item) {
            return res.status(404).json({ error: true, message: "Library item not found" });
        }

        const borrows = await LibraryBorrow.find({ bundleId: item.bundleId })
            .sort({ status: 1, borrowedAt: -1 })
            .limit(200)
            .populate("teacherId", "firstname lastname username email")
            .lean();

        return res.json({
            error: false,
            data: borrows.map((b) => ({
                _id: b._id,
                teacher: teacherName(b.teacherId),
                email: b.teacherId?.email || "",
                status: b.status,
                plan: b.plan,
                borrowedAt: b.borrowedAt,
                returnedAt: b.returnedAt,
                returnReason: b.returnReason,
            })),
        });
    } catch (err) {
        console.log("library listBorrowers error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

module.exports = {
    getSettings,
    updateSettings,
    getOverview,
    listItems,
    listCandidates,
    addItems,
    updateItem,
    removeItem,
    listBorrowers,
};
