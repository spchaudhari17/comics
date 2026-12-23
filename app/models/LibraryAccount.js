const mongoose = require("mongoose");
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

// Teacher ka library account (counters).
// Har teacher automatic free plan pe hai (Option B): ye document pehli baar library use karne par
// apne aap ban jata hai, signup flow ya Stripe me kuch nahi badalta.
const libraryAccountSchema = new Schema({
    userId: { type: ObjectId, ref: "users", required: true, unique: true },

    // Abhi sirf "free". "paid" Stripe ($4.99) integration ke saath aayega.
    plan: { type: String, enum: ["free", "paid"], default: "free" },

    // Abhi kitne bundles active hain (atomic limit check ke liye counter)
    activeCount: { type: Number, default: 0, min: 0 },

    // Monthly replacements: koi cron nahi. Period (YYYY-MM) badla to count 0 maana jata hai.
    replacementPeriod: { type: String, default: null },
    replacementsUsed: { type: Number, default: 0, min: 0 },

    // Pehla borrow kab hua (pehla borrow replacement me nahi ginta)
    firstBorrowAt: { type: Date, default: null },

    totalBorrows: { type: Number, default: 0 },

    // ---------------- Paid library plan ($4.99, Stripe) ----------------
    // Creation/dashboard "Subscription" model se bilkul alag (dono saath chal sakte hain)
    stripeCustomerId: { type: String, default: null },
    stripeSubscriptionId: { type: String, default: null, index: true },
    // Stripe ka status: active | trialing | past_due | unpaid | canceled | incomplete | incomplete_expired
    subscriptionStatus: { type: String, default: null },
    currentPeriodStart: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    paidSince: { type: Date, default: null },
    // Downgrade par kaunsa borrowed bundle rakhna hai (teacher cancel ke waqt chunta hai)
    keepBundleId: { type: Schema.Types.ObjectId, ref: "ComicBundle", default: null },
    lastDowngradeAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model("LibraryAccount", libraryAccountSchema);
