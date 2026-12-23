const Subscription = require("../app/models/Subscription");
const User = require("../app/models/User");
const { getLibrarySettings, isPaidActive } = require("./library");
const LibraryAccount = require("../app/models/LibraryAccount");

const getUserAccess = async (userId) => {

  const user = await User.findById(userId);

  // 🔥 UNLIMITED USER
  if (user?.isUnlimited) {
    return {
      type: "UNLIMITED",
      comicsAllowed: true,
      comicsPerWeek: Infinity,
      studentsAllowed: true
    };
  }

  const sub = await Subscription.findOne({
    userId,
    status: { $in: ["active", "to_cancel"] },
    endDate: { $gte: new Date() },
  });

  // 🆓 FREE
  if (!sub) {
    // Kridemy Library free plan: bina subscription ke bhi students (limit admin settings se, default 20).
    // Library band ho to pehle jaisa (students nahi).
    const library = await getLibrarySettings();
    if (library.enabled) {
      return {
        type: "FREE",
        comicsAllowed: true,
        comicsPerWeek: 1,
        studentsAllowed: true,
        // Paid library ($4.99) ho to uski limit, warna free
        studentsLimit: isPaidActive(await LibraryAccount.findOne({ userId }).lean())
          ? library.plans.paid.studentLimit
          : library.plans.free.studentLimit
      };
    }

    return {
      type: "FREE",
      comicsAllowed: true,
      comicsPerWeek: 1,
      studentsAllowed: false
    };
  }

  // 📊 DASHBOARD PLAN
  if (sub.comicsPerWeek === 0) {
    return {
      type: "DASHBOARD",
      comicsAllowed: false,
      comicsPerWeek: 0,
      studentsAllowed: true
    };
  }

  // 📦 BUNDLE PLAN
  return {
    type: "BUNDLE",
    comicsAllowed: true,
    comicsPerWeek: sub.comicsPerWeek,
    studentsAllowed: true
  };
};

module.exports = { getUserAccess };
