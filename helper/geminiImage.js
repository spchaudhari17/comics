const { GoogleGenAI } = require("@google/genai");
const { IMAGE_MODEL } = require("./aiModels");

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// Image banane se pehle model kitna "soche". LOW = kaafi fast.
// Pehle `generationConfig: { thinking_level: "high" }` likha tha, par SDK woh key padhta hi nahi tha
// (sahi jagah `config.thinkingConfig` hai). Khaali chhodo (IMAGE_THINKING_LEVEL=) to model ka default.
const IMAGE_THINKING_LEVEL = (process.env.IMAGE_THINKING_LEVEL ?? "LOW").trim().toUpperCase();

// Model thinkingConfig support na kare to ek baar pata chalte hi bhejna band
let thinkingSupported = !!IMAGE_THINKING_LEVEL;

const buildConfig = (aspectRatio, withThinking) => ({
  // Sirf image chahiye - text bhi maangne se response lamba / slow hota tha
  responseModalities: ["IMAGE"],
  ...(aspectRatio ? { imageConfig: { aspectRatio } } : {}),
  ...(withThinking ? { thinkingConfig: { thinkingLevel: IMAGE_THINKING_LEVEL } } : {})
});

const isThinkingUnsupported = (err) =>
  /thinking/i.test(err?.message || "") &&
  (err?.status === 400 || /INVALID_ARGUMENT|not supported|unsupported|400/i.test(err?.message || ""));

// options (optional, purane callers pe asar nahi):
//   referenceImages: [{ data: Buffer, mimeType: "image/jpeg" }] -> characters / style copy karne ke liye
//   aspectRatio: "4:3" jaisa
async function generateGeminiComicImage(prompt, options = {}) {
  const { referenceImages = [], aspectRatio } = options;

  const request = (withThinking) => ai.models.generateContent({
    model: IMAGE_MODEL, // helper/aiModels.js (Nano Banana 2.1)
    contents: [
      {
        role: "user",
        parts: [
          ...referenceImages.map((img) => ({
            inlineData: { mimeType: img.mimeType || "image/jpeg", data: img.data.toString("base64") }
          })),
          { text: prompt }
        ]
      }
    ],
    config: buildConfig(aspectRatio, withThinking)
  });

  let response;
  try {
    response = await request(thinkingSupported);
  } catch (err) {
    if (!thinkingSupported || !isThinkingUnsupported(err)) throw err;
    console.error("⚠️ Image model does not support thinkingConfig, sending without it from now on");
    thinkingSupported = false;
    response = await request(false);
  }

  const parts = response.candidates?.[0]?.content?.parts || [];

  for (const part of parts) {
    if (part.inlineData?.data) {
      return Buffer.from(part.inlineData.data, "base64");
    }
  }

  throw new Error("❌ Gemini did not return image data");
}

module.exports = { generateGeminiComicImage };
