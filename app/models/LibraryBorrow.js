const mongoose = require("mongoose");
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

// Teacher ka har borrow ek record. Return hone par delete NAHI hota (status = "returned"),
// taaki history aur reporting bani rahe. Students ka quiz/performance data alag collections
// me hai, wo kabhi touch nahi hota.
const libraryBorrowSchema = new Schema({
    teacherId: { type: ObjectId, ref: "users", required: true },
    bundleId: { type: ObjectId, ref: "ComicBundle", required: true },

    status: { type: String, enum: ["active", "returned"], default: "active" },

    // Borrow ke waqt teacher kis plan pe tha
    plan: { type: String, enum: ["free", "paid"], default: "free" },

    // true = is borrow ne ek monthly replacement use kiya (pehla borrow free hota hai)
    countedAsReplacement: { type: Boolean, default: false },
    // Kis mahine ka replacement (YYYY-MM, UTC)
    replacementPeriod: { type: String, default: null },

    borrowedAt: { type: Date, default: Date.now },
    returnedAt: { type: Date, default: null },
    returnReason: {
        type: String,
        enum: [null, "teacher", "replaced", "admin_removed", "downgraded"],
        default: null
    },
}, { timestamps: true });

// Ek bundle ek teacher ke paas ek hi baar active ho sakta hai (duplicate borrow DB level pe bhi band)
libraryBorrowSchema.index(
    { teacherId: 1, bundleId: 1 },
    { unique: true, partialFilterExpression: { status: "active" } }
);
libraryBorrowSchema.index({ teacherId: 1, status: 1, borrowedAt: -1 });
libraryBorrowSchema.index({ bundleId: 1, status: 1 });

module.exports = mongoose.model("LibraryBorrow", libraryBorrowSchema);
