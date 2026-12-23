// =====================================================================
// Kridemy Library - teacher side (catalogue, My Library, borrow / return / replace)
// =====================================================================
const mongoose = require("mongoose");

const LibraryItem = require("../../models/LibraryItem");
const LibraryBorrow = require("../../models/LibraryBorrow");
const ComicBundle = require("../../models/ComicBundle");
const Comic = require("../../models/Comic");
const ComicPage = require("../../models/ComicPage");
const ComicView = require("../../models/ComicView");
const Quiz = require("../../models/Quiz");
const QuizSubmission = require("../../models/QuizSubmission");
const HardcoreQuiz = require("../../models/HardcoreQuiz");
const HardcoreQuizSubmission = require("../../models/HardcoreQuizSubmission");
const User = require("../../models/User");

const { escapeRegex } = require("../../../utils/escapeRegex");
const { getBundleThumbnail } = require("../../../utils/bundleThumbnail");
const lib = require("../../../utils/library");

const isValidId = (v) => mongoose.Types.ObjectId.isValid(String(v || ""));
const getConceptName = (c) => c?.conceptId?.name || c?.concept || "N/A";
const getSubjectName = (c) => c?.subjectId?.name || c?.subject || "N/A";

const sendLibraryError = (res, err, fallback = "Something went wrong") => {
    if (err instanceof lib.LibraryError) {
        return res.status(err.status).json({ error: true, code: err.code, message: err.message, ...err.extra });
    }
    console.log("library error:", err);
    return res.status(500).json({ error: true, message: fallback });
};

// Har comic ka pehla page (thumbnail) + page count
const getPageStats = async (comicIds) => {
    if (!comicIds.length) return new Map();
    const stats = await ComicPage.aggregate([
        { $match: { comicId: { $in: comicIds } } },
        { $sort: { pageNumber: 1, createdAt: 1 } },
        { $group: { _id: "$comicId", pageCount: { $sum: 1 }, thumbnail: { $first: "$imageUrl" } } },
    ]);
    return new Map(stats.map((s) => [String(s._id), s]));
};

// ---------------------------------------------------------------------
// Student activity: teacher ke kitne students ne bundle ki comics par kuch kiya
// (comic view / quiz / hardcore quiz) - `since` ke baad
// ---------------------------------------------------------------------
const getStudentActivityMap = async (studentIds, comicIds) => {
    // result: Map<comicId, Map<studentId, lastActivityDate>>
    const result = new Map();
    if (!studentIds.length || !comicIds.length) return result;

    const [quizzes, hardcoreQuizzes] = await Promise.all([
        Quiz.find({ comicId: { $in: comicIds } }).select("_id comicId").lean(),
        HardcoreQuiz.find({ comicId: { $in: comicIds } }).select("_id comicId").lean(),
    ]);

    const quizToComic = new Map(quizzes.map((q) => [String(q._id), String(q.comicId)]));
    const hardcoreToComic = new Map(hardcoreQuizzes.map((q) => [String(q._id), String(q.comicId)]));

    const [views, quizSubs, hardcoreSubs] = await Promise.all([
        ComicView.aggregate([
            { $match: { comicId: { $in: comicIds }, userId: { $in: studentIds } } },
            { $group: { _id: { c: "$comicId", u: "$userId" }, last: { $max: "$createdAt" } } },
        ]),
        quizzes.length
            ? QuizSubmission.aggregate([
                { $match: { quizId: { $in: quizzes.map((q) => q._id) }, userId: { $in: studentIds } } },
                { $group: { _id: { q: "$quizId", u: "$userId" }, last: { $max: "$submittedAt" } } },
            ])
            : [],
        hardcoreQuizzes.length
            ? HardcoreQuizSubmission.aggregate([
                { $match: { quizId: { $in: hardcoreQuizzes.map((q) => q._id) }, userId: { $in: studentIds } } },
                { $group: { _id: { q: "$quizId", u: "$userId" }, last: { $max: "$updatedAt" } } },
            ])
            : [],
    ]);

    const add = (comicId, userId, last) => {
        if (!comicId) return;
        if (!result.has(comicId)) result.set(comicId, new Map());
        const m = result.get(comicId);
        const prev = m.get(userId);
        if (!prev || last > prev) m.set(userId, last);
    };

    views.forEach((v) => add(String(v._id.c), String(v._id.u), v.last));
    quizSubs.forEach((s) => add(quizToComic.get(String(s._id.q)), String(s._id.u), s.last));
    hardcoreSubs.forEach((s) => add(hardcoreToComic.get(String(s._id.q)), String(s._id.u), s.last));

    return result;
};

const countActiveStudents = (activityMap, comicIds, since) => {
    const students = new Set();
    comicIds.forEach((cid) => {
        const m = activityMap.get(String(cid));
        if (!m) return;
        m.forEach((last, uid) => {
            if (!since || new Date(last) >= new Date(since)) students.add(uid);
        });
    });
    return students.size;
};

// =====================================================================
// GET /library/catalogue  (public - login ke bina bhi browse)
// =====================================================================
const CATALOGUE_SORTS = ["latest", "popular", "title", "rating"];

const getCatalogue = async (req, res) => {
    try {
        const settings = await lib.getLibrarySettings();

        const {
            page = 1,
            limit = 12,
            search,
            category,
            subjectId,
            conceptId,
            grade,
            teacherId,
            sort = "latest",
            includeFacets,
        } = req.query;

        const pageNumber = Math.max(parseInt(page) || 1, 1);
        const limitNumber = Math.min(Math.max(parseInt(limit) || 12, 1), 60);

        if (!settings.enabled) {
            return res.json({
                error: false,
                enabled: false,
                data: [],
                pagination: { currentPage: 1, limit: limitNumber, totalItems: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
            });
        }

        // ---- Library items (visible) ----
        const itemFilter = { isVisible: true };
        if (category && String(category).trim()) itemFilter.category = String(category).trim();

        const items = await LibraryItem.find(itemFilter).select("bundleId category sortOrder createdAt").lean();
        const itemByBundle = new Map(items.map((i) => [String(i.bundleId), i]));

        // ---- Bundle filter (marketplace jaisa) ----
        const bundleFilter = { _id: { $in: items.map((i) => i.bundleId) } };

        if (teacherId && isValidId(teacherId)) bundleFilter.teacherId = teacherId;

        const comicConditions = [];
        if (subjectId) comicConditions.push(isValidId(subjectId) ? { subjectId } : { subject: String(subjectId) });
        if (conceptId) comicConditions.push(isValidId(conceptId) ? { conceptId } : { concept: String(conceptId) });
        if (grade) comicConditions.push({ grade: String(grade) });

        if (comicConditions.length) {
            const ids = await Comic.find({ $and: comicConditions }).distinct("_id");
            bundleFilter.comics = { $in: ids };
        }

        if (search && String(search).trim()) {
            const rx = new RegExp(escapeRegex(String(search).trim()), "i");
            const [comicIds, teacherIds] = await Promise.all([
                Comic.find({ $or: [{ title: rx }, { concept: rx }, { subject: rx }] }).distinct("_id"),
                User.find({ $or: [{ firstname: rx }, { lastname: rx }, { username: rx }] }).distinct("_id"),
            ]);
            bundleFilter.$or = [
                { title: rx },
                { description: rx },
                { comics: { $in: comicIds } },
                { teacherId: { $in: teacherIds } },
            ];
        }

        const matching = await ComicBundle.find(bundleFilter)
            .select("_id title averageRating createdAt")
            .lean();

        // ---- Popularity (abhi kitne teachers ne borrow kiya hai) ----
        const borrowCounts = await LibraryBorrow.aggregate([
            { $match: { bundleId: { $in: matching.map((b) => b._id) }, status: "active" } },
            { $group: { _id: "$bundleId", count: { $sum: 1 } } },
        ]);
        const borrowCountMap = new Map(borrowCounts.map((b) => [String(b._id), b.count]));

        const sortKey = CATALOGUE_SORTS.includes(sort) ? sort : "latest";
        const itemOf = (b) => itemByBundle.get(String(b._id)) || {};

        matching.sort((a, b) => {
            const pinned = (itemOf(b).sortOrder || 0) - (itemOf(a).sortOrder || 0);
            if (pinned !== 0 && sortKey === "latest") return pinned;

            if (sortKey === "popular") {
                return (borrowCountMap.get(String(b._id)) || 0) - (borrowCountMap.get(String(a._id)) || 0);
            }
            if (sortKey === "title") return String(a.title).localeCompare(String(b.title), undefined, { sensitivity: "base" });
            if (sortKey === "rating") return (b.averageRating || 0) - (a.averageRating || 0);
            return new Date(itemOf(b).createdAt || 0) - new Date(itemOf(a).createdAt || 0);
        });

        const totalItems = matching.length;
        const totalPages = Math.ceil(totalItems / limitNumber);
        const pageIds = matching
            .slice((pageNumber - 1) * limitNumber, pageNumber * limitNumber)
            .map((b) => b._id);

        const bundles = await ComicBundle.find({ _id: { $in: pageIds } })
            .select("_id title description price teacherId comics thumbnailComicId customThumbnail averageRating totalRatings status")
            .populate({ path: "teacherId", select: "firstname lastname username" })
            .populate({
                path: "comics",
                select: "title subject concept subjectId conceptId grade hasQuiz",
                populate: [{ path: "subjectId", select: "name" }, { path: "conceptId", select: "name" }],
            })
            .lean();

        const order = new Map(pageIds.map((id, i) => [String(id), i]));
        bundles.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));

        const pageMap = await getPageStats(bundles.flatMap((b) => (b.comics || []).map((c) => c._id)));

        const data = bundles.map((b) => {
            const comics = b.comics || [];
            const first = comics[0];
            return {
                _id: b._id,
                title: b.title,
                description: b.description || "",
                price: b.price, // permanent purchase (marketplace) price
                canBuyPermanently: b.status === "published",
                thumbnail: getBundleThumbnail(b, (id) => pageMap.get(id)?.thumbnail),
                comicsCount: comics.length,
                subjectName: first ? getSubjectName(first) : "N/A",
                conceptName: first ? getConceptName(first) : "N/A",
                grade: first?.grade || "",
                hasQuiz: comics.some((c) => c.hasQuiz),
                category: itemOf(b).category || "",
                featured: (itemOf(b).sortOrder || 0) > 0, // admin ne ⭐ pin kiya
                averageRating: b.averageRating || 0,
                totalRatings: b.totalRatings || 0,
                activeBorrowers: borrowCountMap.get(String(b._id)) || 0,
                creator: b.teacherId
                    ? {
                        _id: b.teacherId._id,
                        name: `${b.teacherId.firstname || ""} ${b.teacherId.lastname || ""}`.trim() || b.teacherId.username || "Kridemy",
                    }
                    : null,
            };
        });

        const response = {
            error: false,
            enabled: true,
            data,
            pagination: {
                currentPage: pageNumber,
                limit: limitNumber,
                totalItems,
                totalPages,
                hasNextPage: pageNumber < totalPages,
                hasPrevPage: pageNumber > 1,
            },
        };

        if (includeFacets) response.facets = await buildCatalogueFacets(settings);

        return res.json(response);
    } catch (err) {
        console.log("getCatalogue error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// Filter dropdowns: library bundles ki comics se
const buildCatalogueFacets = async (settings) => {
    const items = await LibraryItem.find({ isVisible: true }).select("bundleId category").lean();
    const bundles = await ComicBundle.find({ _id: { $in: items.map((i) => i.bundleId) } })
        .select("comics teacherId")
        .populate("teacherId", "firstname lastname username")
        .lean();

    const comics = await Comic.find({ _id: { $in: bundles.flatMap((b) => b.comics || []) } })
        .select("subject subjectId concept conceptId grade")
        .populate("subjectId", "name")
        .populate("conceptId", "name")
        .lean();

    const subjects = new Map();
    const concepts = new Map();
    const grades = new Set();
    const creators = new Map();

    comics.forEach((c) => {
        const s = getSubjectName(c);
        if (s && s !== "N/A") subjects.set(s, { value: String(c.subjectId?._id || s), label: s });
        const k = getConceptName(c);
        if (k && k !== "N/A") concepts.set(k, { value: String(c.conceptId?._id || k), label: k });
        if (c.grade) grades.add(c.grade);
    });

    bundles.forEach((b) => {
        if (!b.teacherId) return;
        const name = `${b.teacherId.firstname || ""} ${b.teacherId.lastname || ""}`.trim() || b.teacherId.username;
        if (name) creators.set(String(b.teacherId._id), { value: String(b.teacherId._id), label: name });
    });

    const byLabel = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true });
    const usedCategories = new Set(items.map((i) => i.category).filter(Boolean));

    return {
        subjects: [...subjects.values()].sort(byLabel),
        concepts: [...concepts.values()].sort(byLabel),
        grades: [...grades].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
        creators: [...creators.values()].sort(byLabel),
        categories: (settings.categories || []).filter((c) => usedCategories.has(c)),
    };
};

// =====================================================================
// GET /library/me  - My Library (header numbers + borrowed table)
// =====================================================================
const getMyLibrary = async (req, res) => {
    try {
        const teacherId = req.user.login_data._id;
        const settings = await lib.getLibrarySettings();
        const account = await lib.getAccount(teacherId, { heal: true });

        const [borrows, studentIds, effectiveStudentLimit] = await Promise.all([
            LibraryBorrow.find({ teacherId, status: "active" }).sort({ borrowedAt: -1 }).lean(),
            lib.getTeacherStudentIds(teacherId),
            lib.getEffectiveStudentLimit(teacherId, settings),
        ]);

        const bundles = await ComicBundle.find({ _id: { $in: borrows.map((b) => b.bundleId) } })
            .select("_id title comics teacherId thumbnailComicId customThumbnail price status")
            .populate("teacherId", "firstname lastname username")
            .lean();
        const bundleMap = new Map(bundles.map((b) => [String(b._id), b]));

        const visibleItems = await LibraryItem.find({
            bundleId: { $in: borrows.map((b) => b.bundleId) },
            isVisible: true,
        }).distinct("bundleId");
        const visibleSet = new Set(visibleItems.map(String));

        const allComicIds = bundles.flatMap((b) => b.comics || []);
        const [pageMap, activityMap] = await Promise.all([
            getPageStats(allComicIds),
            getStudentActivityMap(studentIds, allComicIds),
        ]);

        const borrowed = borrows.map((br) => {
            const b = bundleMap.get(String(br.bundleId));
            return {
                borrowId: br._id,
                bundleId: br.bundleId,
                borrowedAt: br.borrowedAt,
                countedAsReplacement: br.countedAsReplacement,
                stillInLibrary: visibleSet.has(String(br.bundleId)),
                studentActivity: b ? countActiveStudents(activityMap, b.comics || [], br.borrowedAt) : 0,
                bundle: b
                    ? {
                        _id: b._id,
                        title: b.title,
                        comicsCount: (b.comics || []).length,
                        thumbnail: getBundleThumbnail(b, (id) => pageMap.get(id)?.thumbnail),
                        price: b.price,
                        canBuyPermanently: b.status === "published",
                        creator: b.teacherId
                            ? `${b.teacherId.firstname || ""} ${b.teacherId.lastname || ""}`.trim() || b.teacherId.username
                            : "Kridemy",
                    }
                    : null, // bundle delete ho gaya (normally nahi hota)
            };
        });

        return res.json({
            error: false,
            data: {
                enabled: settings.enabled,
                usage: lib.getUsageSummary(account, settings),
                students: {
                    count: studentIds.length,
                    limit: effectiveStudentLimit === Infinity ? null : effectiveStudentLimit,
                    overLimit: effectiveStudentLimit !== Infinity && studentIds.length > effectiveStudentLimit,
                },
                // Free teacher -> $4.99 paid plan le sakta hai
                upgradeAvailable: settings.enabled && account.plan !== "paid",
                paidPlan: lib.getPlanLimits(settings, "paid"),
                freePlan: lib.getPlanLimits(settings, "free"),
                borrowed,
            },
        });
    } catch (err) {
        return sendLibraryError(res, err, "Failed to load My Library");
    }
};

// =====================================================================
// POST /library/borrow { bundleId }
// =====================================================================
const borrow = async (req, res) => {
    try {
        const teacherId = req.user.login_data._id;
        const { bundleId } = req.body;

        const { borrow: record, countedAsReplacement } = await lib.borrowBundle(teacherId, bundleId);

        const settings = await lib.getLibrarySettings();
        const account = await lib.getAccount(teacherId);

        return res.json({
            error: false,
            message: countedAsReplacement
                ? "Bundle added to My Library. 1 monthly replacement used."
                : "Bundle added to My Library.",
            data: { borrow: record, usage: lib.getUsageSummary(account, settings) },
        });
    } catch (err) {
        return sendLibraryError(res, err, "Failed to borrow bundle");
    }
};

// ---------------------------------------------------------------------
// Return se pehle warning: students kya kar rahe hain
// ---------------------------------------------------------------------
const buildReturnPreview = async (teacherId, bundleId) => {
    const borrowRecord = await LibraryBorrow.findOne({ teacherId, bundleId, status: "active" }).lean();
    if (!borrowRecord) {
        throw new lib.LibraryError("NOT_BORROWED", "This bundle is not in My Library.", 404);
    }

    const bundle = await ComicBundle.findById(bundleId).select("_id title comics").lean();
    const comicIds = bundle?.comics || [];
    const studentIds = await lib.getTeacherStudentIds(teacherId);

    let activeHardcoreAttempts = 0;
    let studentsActiveLast24h = 0;

    if (studentIds.length && comicIds.length) {
        const hardcoreQuizIds = await HardcoreQuiz.find({ comicId: { $in: comicIds } }).distinct("_id");

        const [activeSubs, activityMap] = await Promise.all([
            hardcoreQuizIds.length
                ? HardcoreQuizSubmission.distinct("userId", {
                    quizId: { $in: hardcoreQuizIds },
                    userId: { $in: studentIds },
                    isActive: true,
                    isFinished: false,
                })
                : [],
            getStudentActivityMap(studentIds, comicIds),
        ]);

        activeHardcoreAttempts = activeSubs.length;
        studentsActiveLast24h = countActiveStudents(activityMap, comicIds, new Date(Date.now() - 24 * 60 * 60 * 1000));
    }

    const settings = await lib.getLibrarySettings();
    const account = await lib.getAccount(teacherId);
    const usage = lib.getUsageSummary(account, settings);

    const warnings = [];
    if (activeHardcoreAttempts > 0) {
        warnings.push(`${activeHardcoreAttempts} student${activeHardcoreAttempts === 1 ? " has" : "s have"} an unfinished Hardcore Quiz in this bundle.`);
    }
    if (studentsActiveLast24h > 0) {
        warnings.push(`${studentsActiveLast24h} student${studentsActiveLast24h === 1 ? " used" : "s used"} this bundle in the last 24 hours.`);
    }
    if (!usage.firstBorrowFree && !usage.replacementsUnlimited && usage.remainingReplacements === 0) {
        warnings.push(`You have no swaps left this month, so you won't be able to borrow another bundle until ${lib.formatResetDate(usage.replacementsResetAt)}.`);
    }

    return {
        bundle: { _id: bundleId, title: bundle?.title || "" },
        borrowedAt: borrowRecord.borrowedAt,
        activeHardcoreAttempts,
        studentsActiveLast24h,
        studentsWithAccess: studentIds.length,
        usage,
        warnings,
        note: "Students lose access to this bundle. Their quiz results and progress are kept.",
    };
};

// GET /library/return-preview/:bundleId
const getReturnPreview = async (req, res) => {
    try {
        const preview = await buildReturnPreview(req.user.login_data._id, req.params.bundleId);
        return res.json({ error: false, data: preview });
    } catch (err) {
        return sendLibraryError(res, err);
    }
};

// =====================================================================
// POST /library/return { bundleId, confirm }
// confirm=true ke bina, warning ho to 409 CONFIRM_REQUIRED
// =====================================================================
const returnBorrowed = async (req, res) => {
    try {
        const teacherId = req.user.login_data._id;
        const { bundleId, confirm } = req.body;

        if (confirm !== true) {
            const preview = await buildReturnPreview(teacherId, bundleId);
            if (preview.warnings.length) {
                return res.status(409).json({
                    error: true,
                    code: "CONFIRM_REQUIRED",
                    message: "Please confirm returning this bundle.",
                    data: preview,
                });
            }
        }

        await lib.returnBundle(teacherId, bundleId, "teacher");

        const settings = await lib.getLibrarySettings();
        const account = await lib.getAccount(teacherId);

        return res.json({
            error: false,
            message: "Bundle returned. Student progress has been kept.",
            data: { usage: lib.getUsageSummary(account, settings) },
        });
    } catch (err) {
        return sendLibraryError(res, err, "Failed to return bundle");
    }
};

// =====================================================================
// POST /library/replace { returnBundleId, borrowBundleId, confirm }
// Ek step me: purana wapas + naya borrow. Naya fail ho to purana wapas active.
// =====================================================================
const replaceBorrowed = async (req, res) => {
    try {
        const teacherId = req.user.login_data._id;
        const { returnBundleId, borrowBundleId, confirm } = req.body;

        if (!isValidId(returnBundleId) || !isValidId(borrowBundleId)) {
            return res.status(400).json({ error: true, message: "Invalid bundle id" });
        }
        if (String(returnBundleId) === String(borrowBundleId)) {
            return res.status(400).json({ error: true, message: "Choose a different bundle to replace with." });
        }

        // Pehle check: naya bundle mil sakta hai? (warna purana bina wajah return ho jata)
        const settings = await lib.getLibrarySettings();
        if (!settings.enabled) {
            throw new lib.LibraryError("LIBRARY_DISABLED", "The Kridemy Library is currently unavailable.", 403);
        }

        const [item, newBundle, alreadyNew] = await Promise.all([
            LibraryItem.findOne({ bundleId: borrowBundleId, isVisible: true }).lean(),
            ComicBundle.findById(borrowBundleId).select("_id teacherId").lean(),
            LibraryBorrow.exists({ teacherId, bundleId: borrowBundleId, status: "active" }),
        ]);
        if (!item || !newBundle) {
            throw new lib.LibraryError("NOT_IN_LIBRARY", "This bundle is not available in the library.", 404);
        }
        if (alreadyNew) {
            throw new lib.LibraryError("ALREADY_BORROWED", "This bundle is already in My Library.", 409);
        }
        if (await lib.ownsBundlePermanently(teacherId, newBundle)) {
            throw new lib.LibraryError("ALREADY_OWNED", "You already have permanent access to this bundle.", 409);
        }

        const account = await lib.getAccount(teacherId);
        const usage = lib.getUsageSummary(account, settings);
        if (!usage.firstBorrowFree && !usage.replacementsUnlimited && usage.remainingReplacements <= 0) {
            throw new lib.LibraryError(
                "REPLACEMENTS_EXHAUSTED",
                `You have used all ${usage.monthlyReplacements} swaps for this month. You can swap again from ${lib.formatResetDate(usage.replacementsResetAt)}.`,
                409,
                { usage, canUpgrade: true }
            );
        }

        if (confirm !== true) {
            const preview = await buildReturnPreview(teacherId, returnBundleId);
            if (preview.warnings.length) {
                return res.status(409).json({
                    error: true,
                    code: "CONFIRM_REQUIRED",
                    message: "Please confirm replacing this bundle.",
                    data: preview,
                });
            }
        }

        const returned = await lib.returnBundle(teacherId, returnBundleId, "replaced");

        try {
            await lib.borrowBundle(teacherId, borrowBundleId);
        } catch (e) {
            await lib.restoreBorrow(returned);
            throw e;
        }

        const after = await lib.getAccount(teacherId);
        return res.json({
            error: false,
            message: "Bundle replaced. Student progress on the old bundle has been kept.",
            data: { usage: lib.getUsageSummary(after, settings) },
        });
    } catch (err) {
        return sendLibraryError(res, err, "Failed to replace bundle");
    }
};

// =====================================================================
// GET /library/bundle/:bundleId - preview (catalogue) / borrowed bundle details
// PDF URL kabhi nahi bheja jata
// =====================================================================
const getLibraryBundle = async (req, res) => {
    try {
        const userId = req.user.login_data._id;
        const { bundleId } = req.params;

        if (!isValidId(bundleId)) {
            return res.status(400).json({ error: true, message: "Invalid bundle id" });
        }

        const [item, borrowRecord] = await Promise.all([
            LibraryItem.findOne({ bundleId }).lean(),
            LibraryBorrow.findOne({ teacherId: userId, bundleId, status: "active" }).lean(),
        ]);

        // Catalogue me nahi (ya hidden) aur borrowed bhi nahi -> nahi dikhega
        if (!borrowRecord && (!item || !item.isVisible)) {
            return res.status(404).json({ error: true, message: "This bundle is not available in the library." });
        }

        const bundle = await ComicBundle.findById(bundleId)
            .select("_id title description price teacherId comics thumbnailComicId customThumbnail averageRating totalRatings status")
            .populate("teacherId", "firstname lastname username profile_pic")
            .populate({
                path: "comics",
                // pdfUrl jaan-boojh ke nahi
                select: "_id title subject concept subjectId conceptId grade hasQuiz partNumber seriesId",
                populate: [{ path: "subjectId", select: "name" }, { path: "conceptId", select: "name" }],
            })
            .lean();

        if (!bundle) {
            return res.status(404).json({ error: true, message: "Bundle not found" });
        }

        const owned = await lib.ownsBundlePermanently(userId, bundle);
        const pageMap = await getPageStats((bundle.comics || []).map((c) => c._id));

        return res.json({
            error: false,
            data: {
                _id: bundle._id,
                title: bundle.title,
                description: bundle.description || "",
                price: bundle.price,
                canBuyPermanently: bundle.status === "published" && !owned,
                category: item?.category || "",
                averageRating: bundle.averageRating || 0,
                totalRatings: bundle.totalRatings || 0,
                thumbnail: getBundleThumbnail(bundle, (id) => pageMap.get(id)?.thumbnail),
                creator: bundle.teacherId
                    ? {
                        _id: bundle.teacherId._id,
                        name: `${bundle.teacherId.firstname || ""} ${bundle.teacherId.lastname || ""}`.trim() || bundle.teacherId.username,
                        profile_pic: bundle.teacherId.profile_pic || "",
                    }
                    : null,
                isBorrowed: !!borrowRecord,
                borrowedAt: borrowRecord?.borrowedAt || null,
                ownership: owned, // "own" | "purchased" | null
                pdfDownload: false, // borrowed resources = no PDF
                comics: (bundle.comics || []).map((c) => ({
                    _id: c._id,
                    title: c.title,
                    subjectName: getSubjectName(c),
                    conceptName: getConceptName(c),
                    grade: c.grade || "",
                    hasQuiz: !!c.hasQuiz,
                    partNumber: c.partNumber || null,
                    pageCount: pageMap.get(String(c._id))?.pageCount || 0,
                    thumbnail: pageMap.get(String(c._id))?.thumbnail || null,
                })),
            },
        });
    } catch (err) {
        console.log("getLibraryBundle error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

// GET /library/my-bundle-ids - catalogue cards pe "In My Library" / "Owned" badge ke liye (halka)
const getMyLibraryBundleIds = async (req, res) => {
    try {
        const userId = req.user.login_data._id;
        const borrowedBundleIds = await lib.getActiveBorrowedBundleIds(userId);
        return res.json({ error: false, data: { borrowedBundleIds } });
    } catch (err) {
        console.log("getMyLibraryBundleIds error:", err);
        return res.status(500).json({ error: true, message: "Server error" });
    }
};

module.exports = {
    getCatalogue,
    getMyLibrary,
    borrow,
    getReturnPreview,
    returnBorrowed,
    replaceBorrowed,
    getLibraryBundle,
    getMyLibraryBundleIds,
    // admin controller bhi use karta hai
    getStudentActivityMap,
    getPageStats,
};
