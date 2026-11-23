const mongoose = require("mongoose");
const { Schema } = require("mongoose");
const { ObjectId } = Schema.Types

const comicSchema = new mongoose.Schema({
  seriesId: { type: ObjectId, ref: "ComicSeries" }, // NEW
  partNumber: { type: Number }, // NEW

  user_id: { type: ObjectId, ref: "users" },
  themeId: { type: ObjectId, ref: "Theme" },
  styleId: { type: ObjectId, ref: "Style" },
  customTheme: { type: String, trim: true, default: "" }, // list ke bahar ka theme (sirf is comic ke liye)
  customStyle: { type: String, trim: true, default: "" }, // list ke bahar ka style (sirf is comic ke liye)
  title: { type: String, required: true, trim: true },
  author: { type: String, trim: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
  subject: { type: String, trim: true },

  concept: { type: String, trim: true },
  conceptId: { type: mongoose.Schema.Types.ObjectId, ref: "Concept" },

  story: { type: String, required: true },
  userStory: { type: String, trim: true },
  thumbnailUrl: { type: String },
  prompt: { type: String, required: true },
  pdfUrl: { type: String },
  country: { type: String },
  countries: [{ type: String }],
  grade: { type: String },
  status: {
    type: String,
    enum: ["pending", "approved", "rejected"], // for admin
    default: "pending"
  },
  comicStatus: {
    type: String,
    enum: ["draft", "published"], // for user comic status
    default: "draft"
  },

  visibility: {
    type: String,
    enum: ["public", "teacher"],
    default: "public"
  },

  hasQuiz: { type: Boolean, default: false },
  total_view: { type: Number, default: 0 },

  isLocked: {
    type: Boolean,
    default: false
  },

  // Script background me banti hai (progressive flow). Purane comics me field nahi hota = ready.
  scriptStatus: { type: String, enum: ["pending", "ready", "failed"] },
  scriptError: { type: String },
  // Part ki info (keyTerms, storySnippet, characters, start, end) - script retry ke liye
  partInfo: { type: Schema.Types.Mixed },


  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model("Comic", comicSchema);
