const mongoose = require("mongoose");
const { Schema } = mongoose;

// Kridemy Library ki settings (sirf EK document, key = "default").
// Saari limits admin panel se badalti hain, code me hardcode nahi.
// -1 = unlimited
const planLimitsSchema = new Schema({
    activeBundles: { type: Number, default: 1 },        // ek time pe kitne borrowed bundles
    monthlyReplacements: { type: Number, default: 5 },  // mahine me kitni baar bundle badal sakte hain (-1 = unlimited)
    studentLimit: { type: Number, default: 20 },        // kitne students ko access
}, { _id: false });

const librarySettingsSchema = new Schema({
    key: { type: String, default: "default", unique: true },

    // Library band ho to: catalogue khali, naya borrow nahi.
    // Jo bundles pehle se borrowed hain wo chalte rahenge (classroom beech me na toote).
    enabled: { type: Boolean, default: true },

    plans: {
        free: {
            type: planLimitsSchema,
            default: () => ({ activeBundles: 1, monthlyReplacements: 5, studentLimit: 20 })
        },
        // Paid plan ($4.99) abhi Stripe se juda nahi hai, sirf limits yahan rakhi hain
        paid: {
            type: planLimitsSchema,
            default: () => ({ activeBundles: 5, monthlyReplacements: -1, studentLimit: 100 })
        },
    },

    // Library categories (admin manage karta hai)
    categories: { type: [String], default: [] },

    updatedBy: { type: Schema.Types.ObjectId, ref: "users", default: null },
}, { timestamps: true });

module.exports = mongoose.model("LibrarySettings", librarySettingsSchema);
