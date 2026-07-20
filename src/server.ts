import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import PDFDocument from "pdfkit";
import pptxgen from "pptxgenjs";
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
  const { url, style } = req.body;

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
    const promptResult = await generateImagePrompt(scrapeResult.content, captionResult.caption, style as string);
    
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

/**
 * Helper to fetch campaign metadata and image path by ID/timestamp
 */
function getCampaignFiles(id: string) {
  const outputDir = path.join(process.cwd(), "output");
  let jsonPath = "";
  let imagePath = "";

  if (!id || id === "latest") {
    jsonPath = path.join(outputDir, "campaign.json");
    imagePath = path.join(outputDir, "campaign.png");
  } else {
    const safeId = id.replace(/[^0-9]/g, "");
    jsonPath = path.join(outputDir, `campaign-${safeId}.json`);
    imagePath = path.join(outputDir, `campaign-${safeId}.png`);
  }

  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Campaign with ID '${id}' not found`);
  }

  const content = fs.readFileSync(jsonPath, "utf-8");
  const metadata: CampaignMetadata = JSON.parse(content);
  
  const resolvedImagePath = fs.existsSync(imagePath) ? imagePath : "";
  return { metadata, imagePath: resolvedImagePath };
}

/**
 * API: Export campaign pitch as PDF
 */
app.get("/api/export/pdf", (req, res) => {
  const id = req.query.id as string;

  try {
    const { metadata, imagePath } = getCampaignFiles(id);
    
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const filename = `campaign-pitch-${id || "latest"}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    doc.pipe(res);

    // 1. Sleek Header Bar
    doc.rect(0, 0, doc.page.width, 90).fill("#1E1B4B"); // Indigo-950 dark header
    
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(20).text("Auto-Marketer AI", 40, 25);
    doc.fillColor("#E0E7FF").font("Helvetica").fontSize(11).text("Campaign Pitch & Concept Report", 40, 50);

    // 2. Metadata Section (Right side of header)
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(10).text("Date:", 360, 25);
    doc.font("Helvetica").text(new Date(metadata.createdAt).toLocaleDateString(), 420, 25);
    doc.font("Helvetica-Bold").text("Time:", 360, 38);
    doc.font("Helvetica").text(`${metadata.totalTimeMs}ms`, 420, 38);
    doc.font("Helvetica-Bold").text("Scraper:", 360, 51);
    doc.font("Helvetica").text(metadata.scrapeStrategy.toUpperCase(), 420, 51);

    // Reset cursor positioning
    let y = 110;

    // 3. Crawler Information
    doc.fillColor("#1E293B").font("Helvetica-Bold").fontSize(12).text("Target URL", 40, y);
    y += 18;
    doc.fillColor("#2563EB").font("Helvetica").fontSize(10).text(metadata.url, 40, y, { underline: true });
    y += 25;

    // 4. Campaign Poster (Left Column) and Image prompt (Right Column)
    const imageWidth = 240;
    const imageHeight = 240;

    doc.fillColor("#1E293B").font("Helvetica-Bold").fontSize(12).text("Visual Creative Poster", 40, y);
    doc.text("Creative Direction Prompt", 300, y);
    y += 18;

    const boxY = y;

    // Embed Image
    if (imagePath) {
      try {
        doc.image(imagePath, 40, boxY, { width: imageWidth, height: imageHeight });
      } catch (err) {
        doc.rect(40, boxY, imageWidth, imageHeight).fill("#F3F4F6");
        doc.fillColor("#94A3B8").font("Helvetica").fontSize(10).text("Image rendering failed", 45, boxY + imageHeight/2, { align: "center", width: imageWidth });
      }
    } else {
      doc.rect(40, boxY, imageWidth, imageHeight).fill("#F3F4F6");
      doc.fillColor("#94A3B8").font("Helvetica").fontSize(10).text("Graphic Not Found", 45, boxY + imageHeight/2, { align: "center", width: imageWidth });
    }

    // Prompt Block
    doc.rect(300, boxY, 255, imageHeight).fill("#F8FAFC");
    doc.rect(300, boxY, 3, imageHeight).fill("#4F46E5"); // Left border
    doc.fillColor("#334155").font("Helvetica-Oblique").fontSize(10).text(metadata.imagePrompt, 312, boxY + 12, {
      width: 230,
      align: "justify",
      lineGap: 3
    });

    y += imageHeight + 25;

    // 5. Marketing Copywriter Box
    doc.fillColor("#1E293B").font("Helvetica-Bold").fontSize(12).text("Marketing Copy & Caption", 40, y);
    y += 18;

    const textPadding = 12;
    const boxWidth = doc.page.width - 80;
    const measuredHeight = doc.heightOfString(metadata.caption, { width: boxWidth - (textPadding * 2), lineGap: 3 });
    const boxHeight = measuredHeight + (textPadding * 2);

    doc.rect(40, y, boxWidth, boxHeight).fill("#F0FDFA"); // Light teal background
    doc.rect(40, y, 3, boxHeight).fill("#0D9488"); // Teal border
    doc.fillColor("#0F766E").font("Helvetica-Bold").fontSize(11).text('"', 48, y + textPadding);
    doc.fillColor("#115E59").font("Helvetica").fontSize(10).text(metadata.caption, 58, y + textPadding, {
      width: boxWidth - 36,
      lineGap: 3
    });

    y += boxHeight + 25;

    // Footer note
    doc.fillColor("#94A3B8").font("Helvetica").fontSize(8).text("Generated autonomously by Auto-Marketer AI orchestration engine.", 40, doc.page.height - 40, { align: "center", width: doc.page.width - 80 });

    doc.end();
  } catch (err: any) {
    res.status(500).json({ error: "Failed to generate PDF: " + err.message });
  }
});

/**
 * API: Export campaign pitch as PPTX
 */
app.get("/api/export/pptx", async (req, res) => {
  const id = req.query.id as string;

  try {
    const { metadata, imagePath } = getCampaignFiles(id);
    const pptx = new pptxgen();

    // Set Layout 16:9
    pptx.layout = "LAYOUT_16x9";

    // Slide 1: Dark Title Page
    const slide1 = pptx.addSlide();
    slide1.background = { fill: "0F172A" }; // Deep slate

    slide1.addText("Auto-Marketer AI", {
      x: 1.0,
      y: 2.0,
      w: 8.0,
      h: 0.8,
      fontSize: 44,
      bold: true,
      color: "FFFFFF",
      fontFace: "Arial"
    });

    slide1.addText("Campaign Pitch & Concept Deck", {
      x: 1.0,
      y: 2.8,
      w: 8.0,
      h: 0.5,
      fontSize: 20,
      color: "38BDF8", // Light sky blue
      fontFace: "Arial"
    });

    slide1.addText(`Target: ${metadata.url}\nGenerated: ${new Date(metadata.createdAt).toLocaleString()}`, {
      x: 1.0,
      y: 4.5,
      w: 8.0,
      h: 1.0,
      fontSize: 12,
      color: "94A3B8",
      fontFace: "Arial"
    });

    // Slide 2: Visual Concept
    const slide2 = pptx.addSlide();
    
    // Slide Header
    slide2.addText("Visual Concept & Creative Direction", {
      x: 0.5,
      y: 0.4,
      w: 9.0,
      h: 0.5,
      fontSize: 24,
      bold: true,
      color: "1E293B",
      fontFace: "Arial"
    });

    // Left Column: Campaign Image
    if (imagePath) {
      slide2.addImage({
        path: imagePath,
        x: 0.5,
        y: 1.1,
        w: 4.2,
        h: 4.2,
        sizing: { type: "contain", w: 4.2, h: 4.2 }
      });
    } else {
      slide2.addText("[Campaign Graphic Not Found]", {
        x: 0.5,
        y: 2.5,
        w: 4.2,
        h: 1.0,
        align: "center",
        color: "EF4444",
        fontSize: 14,
        fontFace: "Arial"
      });
    }

    // Right Column: Prompt Box
    slide2.addText("AI Image Generation Prompt", {
      x: 5.0,
      y: 1.1,
      w: 4.5,
      h: 0.4,
      fontSize: 16,
      bold: true,
      color: "4F46E5",
      fontFace: "Arial"
    });

    slide2.addText(metadata.imagePrompt, {
      x: 5.0,
      y: 1.5,
      w: 4.5,
      h: 2.4,
      fontSize: 11,
      color: "334155",
      italic: true,
      fontFace: "Arial",
      fill: { color: "F8FAFC" }
    });

    // Render stats
    slide2.addText(`Model: ${metadata.imageModel}\nLatency: ${metadata.imageTimeMs}ms`, {
      x: 5.0,
      y: 4.1,
      w: 4.5,
      h: 0.8,
      fontSize: 11,
      color: "64748B",
      fontFace: "Arial"
    });

    // Slide 3: Copywriting & Execution
    const slide3 = pptx.addSlide();
    
    // Slide Header
    slide3.addText("Marketing Copy & Campaign Analytics", {
      x: 0.5,
      y: 0.4,
      w: 9.0,
      h: 0.5,
      fontSize: 24,
      bold: true,
      color: "1E293B",
      fontFace: "Arial"
    });

    // Left Column: Caption
    slide3.addText("Generated Copywriting (Caption)", {
      x: 0.5,
      y: 1.1,
      w: 4.5,
      h: 0.4,
      fontSize: 16,
      bold: true,
      color: "4F46E5",
      fontFace: "Arial"
    });

    slide3.addText(metadata.caption, {
      x: 0.5,
      y: 1.5,
      w: 4.5,
      h: 3.5,
      fontSize: 12,
      color: "1E293B",
      fontFace: "Arial",
      fill: { color: "F0FDFA" }
    });

    // Right Column: Diagnostics
    slide3.addText("Pipeline Diagnostic Metrics", {
      x: 5.3,
      y: 1.1,
      w: 4.2,
      h: 0.4,
      fontSize: 16,
      bold: true,
      color: "0F172A",
      fontFace: "Arial"
    });

    const diagnosticsText = 
      `• Crawled URL: ${metadata.url}\n` +
      `• Scrape Strategy: ${metadata.scrapeStrategy.toUpperCase()}\n` +
      `• Scrape Latency: ${metadata.scrapeTimeMs}ms\n` +
      `• LLM Model: ${metadata.llmModel}\n` +
      `• Copywriting Latency: ${metadata.llmTimeMs}ms\n` +
      `• Total Execution Time: ${metadata.totalTimeMs}ms`;

    slide3.addText(diagnosticsText, {
      x: 5.3,
      y: 1.5,
      w: 4.2,
      h: 3.5,
      fontSize: 12,
      color: "334155",
      fontFace: "Arial"
    });

    // Build buffer and stream
    const data = await pptx.write({ outputType: "nodebuffer" }) as Buffer;
    const filename = `campaign-pitch-${id || "latest"}.pptx`;
    
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(data);
  } catch (err: any) {
    res.status(500).json({ error: "Failed to generate PPTX: " + err.message });
  }
});

// Run server
app.listen(PORT, () => {
  console.log(`🚀 Auto-Marketer Dashboard running at http://localhost:${PORT}`);
});
