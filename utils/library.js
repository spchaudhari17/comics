// =====================================================================
// Kridemy Library - core logic (free plan)
// Controllers (teacher + admin) aur access checks (reader, student app) sab yahi use karte hain.
// =====================================================================
const mongoose = require("mongoose");

const LibrarySettings = require("../app/models/LibrarySettings");
const LibraryItem = require("../app/models/LibraryItem");
const LibraryBorrow = require("../app/models/LibraryBorrow");
const LibraryAccount = require("../app/models/LibraryAccount");
const ComicBundle = require("../app/models/ComicBundle");
const Purchase = require("../app/models/Purchase");
const Subscription = require("../app/models/Subscription");
const User = require("../app/models/User");

const UNLIMITED = -1;

// Library kaun use kar sakta hai (web teacher = "user")
const LIBRARY_ROLES = ["user", "teacher", "admin"];

const DEFAULT_PLANS = {
    free: { activeBundles: 1, monthlyReplacements: 5, studentLimit: 20 },
    paid: { activeBundles: 5, monthlyReplacements: UNLIMITED, studentLimit: 100 },
};

class LibraryError extends Error {
    constructor(code, message, status = 400, extra = {}) {
        super(message);
        this.code = code;
        this.status = status;
        this.extra = extra;
    }
}

const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));
const isValidId = (v) => mongoose.Types.ObjectId.isValid(String(v || ""));

// ---------------------------------------------------------------------
// Monthly cycle: har teacher ka apna, signup date (anchor) se 1-1 mahina.
// Example: signup 18 Dec -> reset 18 Jan, 18 Feb... Koi cron nahi:
// cycle badla to replacements 0 (lazy reset).
// 31 tareekh wala anchor chhote mahine me us mahine ki aakhri tareekh pe.
// ---------------------------------------------------------------------
const addMonthsClamped = (anchor, months) => {
    const y = anchor.getUTCFullYear();
    const m = anchor.getUTCMonth() + months;
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(
        y, m, Math.min(anchor.getUTCDate(), lastDay),
        anchor.getUTCHours(), anchor.getUTCMinutes(), anchor.getUTCSeconds()
    ));
};

// { start, nextReset, key } - abhi wala cycle
const getCycle = (anchorInput, now = new Date()) => {
    const anchor = new Date(anchorInput || now);
    let n = (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (now.getUTCMonth() - anchor.getUTCMonth());
    if (n < 0) n = 0;
    if (addMonthsClamped(anchor, n) > now && n > 0) n -= 1;
    const start = addMonthsClamped(anchor, n);
    return { start, nextReset: addMonthsClamped(anchor, n + 1), key: start.toISOString() };
};

// Teacher ki signup date (purane account me na ho to library account ki date)
const getCycleAnchor = async (userId, account) => {
    const user = await User.findById(userId).select("createdAt").lean();
    return user?.createdAt || account?.createdAt || new Date();
};

// ---------------------------------------------------------------------
// Settings (30 sec cache; admin update pe turant clear)
// ---------------------------------------------------------------------
let settingsCache = null;
let settingsCachedAt = 0;
const SETTINGS_TTL_MS = 30 * 1000;

const normalizePlan = (plan, fallback) => ({
    activeBundles: Number.isFinite(plan?.activeBundles) ? plan.activeBundles : fallback.activeBundles,
    monthlyReplacements: Number.isFinite(plan?.monthlyReplacements) ? plan.monthlyReplacements : fallback.monthlyReplacements,
    studentLimit: Number.isFinite(plan?.studentLimit) ? plan.studentLimit : fallback.studentLimit,
});

const getLibrarySettings = async ({ fresh = false } = {}) => {
    if (!fresh && settingsCache && Date.now() - settingsCachedAt < SETTINGS_TTL_MS) {
        return settingsCache;
    }

    // Pehli baar document nahi hoga -> defaults ke saath ban jayega
    const doc = await LibrarySettings.findOneAndUpdate(
        { key: "default" },
        { $setOnInsert: { key: "default" } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    settingsCache = {
        enabled: doc.enabled !== false,
        plans: {
            free: normalizePlan(doc.plans?.free, DEFAULT_PLANS.free),
            paid: normalizePlan(doc.plans?.paid, DEFAULT_PLANS.paid),
        },
        categories: doc.categories || [],
        updatedAt: doc.updatedAt,
    };
    settingsCachedAt = Date.now();
    return settingsCache;
};

const clearSettingsCache = () => {
    settingsCache = null;
    settingsCachedAt = 0;
};

// Messages me date (UTC, jaise "Jan 18, 2027")
const formatResetDate = (d) =>
    new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const getPlanLimits = (settings, plan = "free") =>
    settings.plans[plan] || settings.plans.free;

const isUnlimited = (n) => n === UNLIMITED;

// ---------------------------------------------------------------------
// Account (lazy create + lazy monthly reset)
// ---------------------------------------------------------------------
const getAccount = async (userId, { heal = false } = {}) => {
    const anchor = await getCycleAnchor(userId);
    const cycle = getCycle(anchor);
    const period = cycle.key;

    try {
        await LibraryAccount.updateOne(
            { userId },
            { $setOnInsert: { userId, plan: "free", replacementPeriod: period, replacementsUsed: 0 } },
            { upsert: true }
        );
    } catch (e) {
        // Do request ek saath aayi to dusri duplicate key degi - account ban chuka hai, aage badho
        if (e?.code !== 11000) throw e;
    }

    // Naya mahina -> replacements reset
    await LibraryAccount.updateOne(
        { userId, replacementPeriod: { $ne: period } },
        { $set: { replacementPeriod: period, replacementsUsed: 0 } }
    );

    let account = await LibraryAccount.findOne({ userId }).lean();

    // activeCount counter kabhi galat ho jaye (server crash beech me) to asli count se theek karo.
    // Sirf tab jab pichhle 1 min me account update nahi hua (koi borrow/return chal na raha ho).
    if (heal && account && Date.now() - new Date(account.updatedAt).getTime() > 60 * 1000) {
        const actual = await LibraryBorrow.countDocuments({ teacherId: userId, status: "active" });
        if (actual !== account.activeCount) {
            await LibraryAccount.updateOne({ _id: account._id }, { $set: { activeCount: actual } });
            account = { ...account, activeCount: actual };
        }
    }

    return account ? { ...account, cycle } : account;
};

// Teacher ki abhi ki usage + limits (My Library header ke liye)
const getUsageSummary = (account, settings) => {
    const limits = getPlanLimits(settings, account.plan);
    const replacementsUnlimited = isUnlimited(limits.monthlyReplacements);

    return {
        plan: account.plan,
        activeBundles: account.activeCount,
        maxActiveBundles: limits.activeBundles,
        replacementsUsed: account.replacementsUsed,
        monthlyReplacements: limits.monthlyReplacements,
        replacementsUnlimited,
        remainingReplacements: replacementsUnlimited
            ? null
            : Math.max(0, limits.monthlyReplacements - account.replacementsUsed),
        replacementsResetAt: account.cycle?.nextReset || getCycle(account.createdAt).nextReset,
        // Pehla borrow abhi baaki hai -> wo replacement me nahi ginega
        firstBorrowFree: !account.firstBorrowAt,
        studentLimit: limits.studentLimit,
    };
};

// ---------------------------------------------------------------------
// Student limit: library plan ya creation/dashboard subscription - jo zyada ho.
// Library ki wajah se kisi existing subscription ki limit kabhi kam nahi hoti.
// ---------------------------------------------------------------------
const getEffectiveStudentLimit = async (teacherId, settings) => {
    const s = settings || (await getLibrarySettings());

    const [user, sub, account] = await Promise.all([
        User.findById(teacherId).select("isUnlimited").lean(),
        Subscription.findOne({
            userId: teacherId,
            status: { $in: ["active", "to_cancel"] },
            endDate: { $gte: new Date() },
        }).select("studentsLimit").lean(),
        LibraryAccount.findOne({ userId: teacherId }).select("plan").lean(),
    ]);

    if (user?.isUnlimited) return Infinity;

    const libraryLimit = getPlanLimits(s, account?.plan || "free").studentLimit;
    const subLimit = Number(sub?.studentsLimit) || 0;

    // Subscription hai par uski limit set nahi (purana data) -> pehle jaisa unlimited
    if (sub && !sub.studentsLimit) return Infinity;

    return Math.max(libraryLimit, subLimit);
};

// Teacher ke students (createdBy array me teacher)
const getTeacherStudentIds = (teacherId) =>
    User.find({ createdBy: teacherId, userType: "student" }).distinct("_id");

// Limit se zyada students hon to: sabse purane N students ko access, baaki restricted (delete nahi).
// Teacher students hata ke ya upgrade karke adjust kar sakta hai.
const isStudentWithinLibraryCapacity = async (teacherId, studentId, settings) => {
    const limit = await getEffectiveStudentLimit(teacherId, settings);
    if (limit === Infinity) return true;

    const total = await User.countDocuments({ createdBy: teacherId, userType: "student" });
    if (total <= limit) return true;

    const allowed = await User.find({ createdBy: teacherId, userType: "student" })
        .sort({ createdAt: 1, _id: 1 })
        .limit(limit)
        .select("_id")
        .lean();

    return allowed.some((s) => String(s._id) === String(studentId));
};

// ---------------------------------------------------------------------
// Borrowed content lookups
// ---------------------------------------------------------------------
const getActiveBorrowedBundleIds = (teacherId) =>
    LibraryBorrow.find({ teacherId, status: "active" }).distinct("bundleId");

const getBorrowedComicIds = async (teacherId) => {
    const bundleIds = await getActiveBorrowedBundleIds(teacherId);
    if (!bundleIds.length) return [];
    return ComicBundle.find({ _id: { $in: bundleIds } }).distinct("comics");
};

// Student app (subjects / concepts): teacher ke borrowed comics.
// studentId mila aur student capacity ke bahar hai -> borrowed comics nahi.
const getBorrowedComicIdsForStudentView = async (teacherId, studentId) => {
    if (!isValidId(teacherId)) return [];

    const comicIds = await getBorrowedComicIds(teacherId);
    if (!comicIds.length) return [];

    if (studentId && isValidId(studentId)) {
        const ok = await isStudentWithinLibraryCapacity(teacherId, studentId);
        if (!ok) return [];
    }

    return comicIds;
};

// Kya is user ne ye comic (kisi bundle ke through) abhi borrow kiya hua hai
const hasBorrowedComic = async (userId, comicId) => {
    const bundleIds = await getActiveBorrowedBundleIds(userId);
    if (!bundleIds.length) return false;
    return !!(await ComicBundle.exists({ _id: { $in: bundleIds }, comics: comicId }));
};

// Bundle teacher ka apna hai ya permanently khareeda hua (borrow ki zarurat nahi)
const ownsBundlePermanently = async (userId, bundle) => {
    if (String(bundle.teacherId) === String(userId)) return "own";
    const bought = await Purchase.exists({ userId, bundleId: bundle._id, paymentStatus: "success" });
    return bought ? "purchased" : null;
};

// ---------------------------------------------------------------------
// Borrow
// ---------------------------------------------------------------------
const borrowBundle = async (teacherId, bundleId) => {
    const settings = await getLibrarySettings();

    if (!settings.enabled) {
        throw new LibraryError("LIBRARY_DISABLED", "The Kridemy Library is currently unavailable.", 403);
    }

    if (!isValidId(bundleId)) {
        throw new LibraryError("INVALID_BUNDLE", "Invalid bundle id");
    }

    const [item, bundle] = await Promise.all([
        LibraryItem.findOne({ bundleId, isVisible: true }).lean(),
        ComicBundle.findById(bundleId).select("_id teacherId title").lean(),
    ]);

    if (!item || !bundle) {
        throw new LibraryError("NOT_IN_LIBRARY", "This bundle is not available in the library.", 404);
    }

    const already = await LibraryBorrow.exists({ teacherId, bundleId, status: "active" });
    if (already) {
        throw new LibraryError("ALREADY_BORROWED", "This bundle is already in My Library.", 409);
    }

    const owned = await ownsBundlePermanently(teacherId, bundle);
    if (owned) {
        throw new LibraryError(
            "ALREADY_OWNED",
            owned === "own"
                ? "This is your own bundle, you already have permanent access."
                : "You have purchased this bundle, you already have permanent access.",
            409
        );
    }

    const account = await getAccount(teacherId);
    const limits = getPlanLimits(settings, account.plan);
    const usage = getUsageSummary(account, settings);

    if (account.activeCount >= limits.activeBundles) {
        throw new LibraryError(
            "ACTIVE_LIMIT_REACHED",
            `You can have ${limits.activeBundles} active library bundle${limits.activeBundles === 1 ? "" : "s"} at a time. Return a bundle to borrow another.`,
            409,
            { usage }
        );
    }

    // Pehla borrow free, uske baad har borrow = 1 replacement
    const countsAsReplacement = !!account.firstBorrowAt;
    const limitedReplacements = !isUnlimited(limits.monthlyReplacements);

    if (countsAsReplacement && limitedReplacements && account.replacementsUsed >= limits.monthlyReplacements) {
        throw new LibraryError(
            "REPLACEMENTS_EXHAUSTED",
            `You have used all ${limits.monthlyReplacements} swaps for this month. You can swap again from ${formatResetDate(usage.replacementsResetAt)}.`,
            409,
            { usage, canUpgrade: true }
        );
    }

    // Atomic: limit check + counter update ek hi query me (do tab se ek saath borrow kare to bhi limit nahi tootegi)
    const period = account.cycle.key;
    const filter = {
        userId: teacherId,
        replacementPeriod: period,
        activeCount: { $lt: limits.activeBundles },
        firstBorrowAt: countsAsReplacement ? { $ne: null } : null,
    };
    if (countsAsReplacement && limitedReplacements) {
        filter.replacementsUsed = { $lt: limits.monthlyReplacements };
    }

    const update = {
        $inc: { activeCount: 1, totalBorrows: 1, replacementsUsed: countsAsReplacement ? 1 : 0 },
    };
    if (!countsAsReplacement) update.$set = { firstBorrowAt: new Date() };

    const updated = await LibraryAccount.findOneAndUpdate(filter, update, { new: true });
    if (!updated) {
        throw new LibraryError("TRY_AGAIN", "Your library limits changed. Please refresh and try again.", 409);
    }

    try {
        const borrow = await LibraryBorrow.create({
            teacherId,
            bundleId,
            status: "active",
            plan: account.plan,
            countedAsReplacement: countsAsReplacement,
            replacementPeriod: countsAsReplacement ? period : null,
            borrowedAt: new Date(),
        });
        return { borrow, countedAsReplacement: countsAsReplacement };
    } catch (e) {
        // Counter wapas (borrow bana hi nahi)
        const revert = { $inc: { activeCount: -1, totalBorrows: -1, replacementsUsed: countsAsReplacement ? -1 : 0 } };
        if (!countsAsReplacement) revert.$set = { firstBorrowAt: null };
        await LibraryAccount.updateOne({ userId: teacherId }, revert);

        if (e?.code === 11000) {
            throw new LibraryError("ALREADY_BORROWED", "This bundle is already in My Library.", 409);
        }
        throw e;
    }
};

// ---------------------------------------------------------------------
// Return (history delete nahi hoti)
// ---------------------------------------------------------------------
const returnBundle = async (teacherId, bundleId, reason = "teacher") => {
    if (!isValidId(bundleId)) {
        throw new LibraryError("INVALID_BUNDLE", "Invalid bundle id");
    }

    const borrow = await LibraryBorrow.findOneAndUpdate(
        { teacherId, bundleId, status: "active" },
        { $set: { status: "returned", returnedAt: new Date(), returnReason: reason } },
        { new: true }
    );

    if (!borrow) {
        throw new LibraryError("NOT_BORROWED", "This bundle is not in My Library.", 404);
    }

    await LibraryAccount.updateOne(
        { userId: teacherId, activeCount: { $gt: 0 } },
        { $inc: { activeCount: -1 } }
    );

    return borrow;
};

// Replace fail ho jaye to purana bundle wapas active (teacher ka kuch na jaye)
const restoreBorrow = async (borrow) => {
    const stillFree = !(await LibraryBorrow.exists({
        teacherId: borrow.teacherId,
        bundleId: borrow.bundleId,
        status: "active",
    }));
    if (!stillFree) return;

    await LibraryBorrow.updateOne(
        { _id: borrow._id },
        { $set: { status: "active", returnedAt: null, returnReason: null } }
    );
    await LibraryAccount.updateOne({ userId: borrow.teacherId }, { $inc: { activeCount: 1 } });
};

module.exports = {
    UNLIMITED,
    LIBRARY_ROLES,
    LibraryError,
    toObjectId,
    isValidId,
    getCycle,
    formatResetDate,
    getLibrarySettings,
    clearSettingsCache,
    getPlanLimits,
    isUnlimited,
    getAccount,
    getUsageSummary,
    getEffectiveStudentLimit,
    getTeacherStudentIds,
    isStudentWithinLibraryCapacity,
    getActiveBorrowedBundleIds,
    getBorrowedComicIds,
    getBorrowedComicIdsForStudentView,
    hasBorrowedComic,
    ownsBundlePermanently,
    borrowBundle,
    returnBundle,
    restoreBorrow,
};
