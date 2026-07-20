import Groq from "groq-sdk";
import { LLMResult } from "./types";
import { retry } from "./utils";
import { performance } from "perf_hooks";

// List of fallback models to ensure high availability
const GROQ_MODELS = [
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant"
];

function getGroqClient(): Groq {
  return new Groq({
    apiKey: process.env.GROQ_API_KEY,
  });
}

/**
 * Helper to call Groq with model fallback list and retry mechanism
 */
async function callGroqWithFallback(
  systemPrompt: string,
  userPrompt: string,
  temperature: number,
  logCallback?: (msg: string) => void
): Promise<{ text: string; modelUsed: string }> {
  const groq = getGroqClient();
  let lastError: any = null;

  for (const model of GROQ_MODELS) {
    try {
      if (logCallback) logCallback(`Trying Groq model: ${model}...`);
      
      const completion = await retry(
        () => groq.chat.completions.create({
          model,
          temperature,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt }
          ],
        }),
        3, // 3 retries per model
        1500,
        (err, attempt) => {
          if (logCallback) logCallback(`  [${model}] Attempt ${attempt} failed: ${err.message || err}. Retrying...`);
        }
      );

      const content = completion.choices[0]?.message?.content;
      if (content && content.trim()) {
        return {
          text: content.trim(),
          modelUsed: model
        };
      }
    } catch (err: any) {
      lastError = err;
      if (logCallback) logCallback(`Groq model ${model} failed: ${err.message || err}. Moving to fallback...`);
    }
  }

  throw new Error(`All Groq models failed. Last error: ${lastError?.message || lastError}`);
}

export async function generateCaption(content: string, logCallback?: (msg: string) => void): Promise<LLMResult> {
  const startTime = performance.now();
  
  const systemPrompt = "You are a marketing expert. Your job is to extract the core brand identity and write extremely punchy and engaging marketing copy.";
  const userPrompt = `
Generate a punchy, highly engaging 2-sentence marketing caption from this website content. 
It should be suitable for a premium social media post. Focus on value proposition and action.
Do not wrap it in quotes and do not include any introductory or conversational text, just output the caption itself.

Website Content:
${content}
  `;

  const result = await callGroqWithFallback(systemPrompt, userPrompt, 0.7, logCallback);
  
  return {
    caption: result.text,
    imagePrompt: "", // Will be filled in the next step
    model: result.modelUsed,
    timeMs: Math.round(performance.now() - startTime),
  };
}

export async function generateImagePrompt(
  content: string,
  caption: string,
  style?: string,
  logCallback?: (msg: string) => void
): Promise<LLMResult> {
  const startTime = performance.now();
  
  const styleGuides: Record<string, string> = {
    "poster": "The design must look like a cinematic, professional marketing poster. High contrast, clean margins, strong theatrical mood, bold center composition.",
    "product shot": "The design must be high-end studio commercial product photography. Close-up focal point, pristine minimal setup background, soft diffused side-lighting, razor-sharp textures, depth of field.",
    "social ad": "The design must look like a high-converting modern social media advertisement graphic. Vibrant colors, high contrast pop aesthetics, copy space built into the design for typography overlays.",
    "banner": "The design must fit an ultra-wide panoramic web banner aspect ratio. Expansive horizon scenery, left-and-right balanced subjects, spacious empty center area for text elements.",
    "square Instagram post": "The design must look like a 1:1 Instagram grid post. Centered framing, aesthetic lifestyle flat-lay or portrait, soft natural morning lighting, modern clean backdrop."
  };

  const selectedStyleText = style && styleGuides[style] 
    ? styleGuides[style] 
    : styleGuides["poster"];

  const systemPrompt = "You are a world class AI creative director. Your specialty is translating brand identities and ad copy into vivid, detailed, and visually stunning image prompts for Stable Diffusion.";
  const userPrompt = `
Brand Content:
${content}

Caption:
${caption}

Aesthetic Style & Composition Goal:
${selectedStyleText}

Analyze the brand tone (e.g. premium, minimalist, vibrant, dark, organic, high-tech) and create a highly detailed AI image generation prompt.
The prompt should be written in English, as a descriptive paragraph, optimized for Stable Diffusion XL.
Include details on:
- Lighting (e.g., soft cinematic glow, dramatic volumetric light, neon rims)
- Mood and Atmosphere (e.g., futuristic, serene, energetic, luxurious)
- Composition & Camera Angle (e.g., low angle shot, macro close-up, rule of thirds)
- Color Palette (e.g., obsidian black with electric blue highlights, warm terracottas)
- Product/Subject positioning (e.g., centered, floating, emerging from mist)
- Style (e.g., photorealistic, ultra-detailed 3D render, studio advertising photography, depth of field)
- Typography suggestion (Where text/overlay should fit, e.g. "with copy space on top")

IMPORTANT: Do not write any introduction (like "Here is the prompt:") or conversational commentary. Output ONLY the raw descriptive prompt paragraph itself so it can be passed directly to the generator.
  `;

  const result = await callGroqWithFallback(systemPrompt, userPrompt, 0.8, logCallback);
  
  return {
    caption,
    imagePrompt: result.text,
    model: result.modelUsed,
    timeMs: Math.round(performance.now() - startTime),
  };
}
