import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { scrapeWebsite } from "./scraper";
import { generateCaption, generateImagePrompt } from "./llm";
import { generateImage } from "./image";
import { checkEnv } from "./utils";
import { CampaignMetadata } from "./types";
import { performance } from "perf_hooks";

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());

// Serve static frontend assets from "public" directory
app.use(express.static(path.join(process.cwd(), "public")));

// Serve generated campaign output folder (to show images/txt in UI)
app.use("/output", express.static(path.join(process.cwd(), "output")));

// Verify keys on startup
try {
  checkEnv();
  console.log("🟢 API keys verified successfully.");
} catch (err: any) {
  console.error("🔴 Server start warning:", err.message);
}

/**
 * API: Get all campaigns
 */
app.get("/api/campaigns", (req, res) => {
  const outputDir = path.join(process.cwd(), "output");
  
  if (!fs.existsSync(outputDir)) {
    return res.json([]);
  }

  try {
    const files = fs.readdirSync(outputDir);
    const campaigns: CampaignMetadata[] = [];

    // Filter and parse all dynamic metadata files
    for (const file of files) {
      if (file.startsWith("campaign-") && file.endsWith(".json")) {
        try {
          const content = fs.readFileSync(path.join(outputDir, file), "utf-8");
          const metadata: CampaignMetadata = JSON.parse(content);
          
          // Re-write absolute paths to relative web URLs for frontend access
          const filename = path.basename(metadata.imagePath);
          const txtFilename = path.basename(metadata.captionPath);
          metadata.imagePath = `/output/${filename}`;
          metadata.captionPath = `/output/${txtFilename}`;
          
          campaigns.push(metadata);
        } catch (e) {
          // Skip corrupt JSON files
        }
      }
    }

    // Sort campaigns: newest first
    campaigns.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json(campaigns);
  } catch (err: any) {
    res.status(500).json({ error: "Failed to read campaigns catalog: " + err.message });
  }
});

/**
 * API: Trigger campaign generation pipeline
 */
app.post("/api/generate", async (req, res) => {
  const { url } = req.body;

  if (!url || typeof url !== "string" || !url.startsWith("http")) {
    return res.status(400).json({ error: "Invalid target URL. Please provide a valid web link." });
  }

  try {
    checkEnv();
  } catch (err: any) {
    return res.status(500).json({ error: "Environment configuration issue: " + err.message });
  }

  const pipelineStart = performance.now();
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), "output");

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  try {
    // 1. Scrape Content
    console.log(`[Web API] Scraping content from: ${url}`);
    const scrapeResult = await scrapeWebsite(url);
    
    // 2. Generate Caption
    console.log(`[Web API] Generating caption...`);
    const captionResult = await generateCaption(scrapeResult.content);
    
    // 3. Generate Visual Prompt
    console.log(`[Web API] Translating to image prompt...`);
    const promptResult = await generateImagePrompt(scrapeResult.content, captionResult.caption);
    
    // 4. Generate Graphic
    console.log(`[Web API] Querying Hugging Face generator...`);
    const imageResult = await generateImage(promptResult.imagePrompt);

    // Save outputs
    const dynamicTxtName = `campaign-${timestamp}.txt`;
    const dynamicPngName = `campaign-${timestamp}.png`;
    const dynamicJsonName = `campaign-${timestamp}.json`;

    const txtContent = `CAPTION:\n\n${captionResult.caption}\n\nIMAGE PROMPT:\n\n${promptResult.imagePrompt}`;
    const totalDuration = Math.round(performance.now() - pipelineStart);

    const metadata: CampaignMetadata = {
      url,
      caption: captionResult.caption,
      imagePrompt: promptResult.imagePrompt,
      imageModel: imageResult.model,
      llmModel: captionResult.model,
      createdAt: new Date().toISOString(),
      imagePath: path.join(outputDir, dynamicPngName),
      captionPath: path.join(outputDir, dynamicTxtName),
      scrapeStrategy: scrapeResult.strategy,
      scrapeTimeMs: scrapeResult.timeMs,
      llmTimeMs: captionResult.timeMs + promptResult.timeMs,
      imageTimeMs: imageResult.timeMs,
      totalTimeMs: totalDuration,
    };

    // Save versioned history files
    fs.writeFileSync(path.join(outputDir, dynamicTxtName), txtContent);
    fs.writeFileSync(path.join(outputDir, dynamicPngName), imageResult.buffer);
    fs.writeFileSync(path.join(outputDir, dynamicJsonName), JSON.stringify(metadata, null, 2));

    // Update the static "latest" reference files
    fs.writeFileSync(path.join(outputDir, "campaign.txt"), txtContent);
    fs.writeFileSync(path.join(outputDir, "campaign.png"), imageResult.buffer);
    fs.writeFileSync(path.join(outputDir, "campaign.json"), JSON.stringify(metadata, null, 2));

    // Set relative path response for the UI client
    const clientResponse: CampaignMetadata = {
      ...metadata,
      imagePath: `/output/${dynamicPngName}`,
      captionPath: `/output/${dynamicTxtName}`,
    };

    console.log(`[Web API] Pipeline finished successfully in ${totalDuration}ms`);
    res.json(clientResponse);
  } catch (err: any) {
    console.error(`[Web API] Generation failed:`, err.message || err);
    res.status(500).json({ error: err.message || "Failed during pipeline execution" });
  }
});

// Run server
app.listen(PORT, () => {
  console.log(`🚀 Auto-Marketer Dashboard running at http://localhost:${PORT}`);
});
