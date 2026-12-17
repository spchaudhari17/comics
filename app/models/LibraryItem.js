const mongoose = require("mongoose");
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

// Library me kaunsa bundle hai.
// Sirf existing ComicBundle ka reference: comics, images, audio, quiz kuch bhi copy NAHI hota.
const libraryItemSchema = new Schema({
    bundleId: { type: ObjectId, ref: "ComicBundle", required: true, unique: true },

    // false = catalogue me nahi dikhega, naya borrow nahi hoga
    // (jinhone pehle se borrow kiya hai unka access rehta hai)
    isVisible: { type: Boolean, default: true },

    category: { type: String, trim: true, default: "" },

    // Catalogue me upar dikhane ke liye (bada = upar)
    sortOrder: { type: Number, default: 0 },

    addedBy: { type: ObjectId, ref: "users", default: null },
}, { timestamps: true });

libraryItemSchema.index({ isVisible: 1, sortOrder: -1, createdAt: -1 });

module.exports = mongoose.model("LibraryItem", libraryItemSchema);
