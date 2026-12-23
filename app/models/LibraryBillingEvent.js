const mongoose = require("mongoose");
const { Schema } = mongoose;

// Paid library plan ke state changes (history ke liye).
// Payments (amount/receipt) Stripe invoices se aati hain, yahan sirf events.
const libraryBillingEventSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, ref: "users", required: true },
    type: {
        type: String,
        enum: ["upgraded", "cancel_scheduled", "resumed", "payment_failed", "moved_to_free"],
        required: true,
    },
    stripeSubscriptionId: { type: String, default: null },
    // moved_to_free: { reason, kept, returned } | cancel_scheduled: { endsAt }
    meta: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });

libraryBillingEventSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model("LibraryBillingEvent", libraryBillingEventSchema);
