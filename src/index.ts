import "dotenv/config";
import fs from "fs";
import path from "path";
import chalk from "chalk";
import ora from "ora";
import { performance } from "perf_hooks";
import { scrapeWebsite } from "./scraper";
import { generateCaption, generateImagePrompt } from "./llm";
import { generateImage } from "./image";
import { checkEnv } from "./utils";
import { CampaignMetadata } from "./types";

async function run() {
  console.log(chalk.bold.magenta("\n🚀 AUTO-MARKETER AI ORCHESTRATION PIPELINE 🚀"));
  console.log(chalk.dim("================================================"));

  const url = process.argv[2];

  if (!url) {
    console.error(chalk.red.bold("\n❌ Error: Please provide a URL."));
    console.log(chalk.yellow("Usage: npm start <url>   OR   node index.js <url>"));
    console.log(chalk.yellow("Example: npm start https://apple.com\n"));
    process.exit(1);
  }

  // 1. Verify environment setup
  try {
    checkEnv();
  } catch (error: any) {
    console.error(chalk.red.bold(`\n❌ Environment Error: ${error.message}`));
    console.log(chalk.cyan("\n💡 Setup Instructions:"));
    console.log("  1. Create a " + chalk.bold(".env") + " file in the root directory.");
    console.log("  2. Add the following keys:");
    console.log(chalk.green("     GROQ_API_KEY=your_groq_api_key"));
    console.log(chalk.green("     HF_API_KEY=your_hugging_face_api_token"));
    console.log("\n  You can get keys from https://console.groq.com and https://huggingface.co/settings/tokens\n");
    process.exit(1);
  }

  // Ensure output directory exists
  const outputDir = path.join(process.cwd(), "output");
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const pipelineStart = performance.now();
  const timestamp = Date.now();

  let scrapeStrategy = "none";
  let scrapeTime = 0;
  let llmModel = "";
  let llmTime = 0;
  let imageModel = "";
  let imageTime = 0;

  let scrapedText = "";
  let caption = "";
  let imagePrompt = "";
  let imageBuffer: Buffer | null = null;

  // 2. Scraping Phase
  const scrapeSpinner = ora({
    text: chalk.blue("Scraping website content..."),
    color: "blue"
  }).start();

  try {
    const scrapeResult = await scrapeWebsite(url, (msg) => {
      scrapeSpinner.text = chalk.blue(msg);
    });
    scrapedText = scrapeResult.content;
    scrapeStrategy = scrapeResult.strategy;
    scrapeTime = scrapeResult.timeMs;
    scrapeSpinner.succeed(chalk.green(`Scraped website successfully using [${scrapeStrategy.toUpperCase()}] strategy (${scrapeTime}ms)`));
  } catch (error: any) {
    scrapeSpinner.fail(chalk.red(`Scraping failed: ${error.message || error}`));
    process.exit(1);
  }

  // 3. Caption Generation Phase
  const captionSpinner = ora({
    text: chalk.cyan("Generating marketing caption..."),
    color: "cyan"
  }).start();

  try {
    const captionResult = await generateCaption(scrapedText, (msg) => {
      captionSpinner.text = chalk.cyan(msg);
    });
    caption = captionResult.caption;
    llmModel = captionResult.model;
    llmTime += captionResult.timeMs;
    captionSpinner.succeed(chalk.green(`Caption generated successfully using [${llmModel}] (${captionResult.timeMs}ms)`));
  } catch (error: any) {
    captionSpinner.fail(chalk.red(`Caption generation failed: ${error.message || error}`));
    process.exit(1);
  }

  // 4. Image Prompt Translation Phase
  const promptSpinner = ora({
    text: chalk.magenta("Translating content and caption to cinematic image prompt..."),
    color: "magenta"
  }).start();

  try {
    const promptResult = await generateImagePrompt(scrapedText, caption, (msg) => {
      promptSpinner.text = chalk.magenta(msg);
    });
    imagePrompt = promptResult.imagePrompt;
    llmTime += promptResult.timeMs;
    promptSpinner.succeed(chalk.green(`Image prompt translated successfully (${promptResult.timeMs}ms)`));
  } catch (error: any) {
    promptSpinner.fail(chalk.red(`Image prompt generation failed: ${error.message || error}`));
    process.exit(1);
  }

  // 5. Image Generation Phase
  const imageSpinner = ora({
    text: chalk.yellow("Generating marketing graphic (this might take a while)..."),
    color: "yellow"
  }).start();

  try {
    const imageResult = await generateImage(imagePrompt, (msg) => {
      imageSpinner.text = chalk.yellow(msg);
    });
    imageBuffer = imageResult.buffer;
    imageModel = imageResult.model;
    imageTime = imageResult.timeMs;
    imageSpinner.succeed(chalk.green(`Image generated successfully using [${imageModel}] (${imageTime}ms)`));
  } catch (error: any) {
    imageSpinner.fail(chalk.red(`Image generation failed: ${error.message || error}`));
    process.exit(1);
  }

  // 6. Output & Saving Phase
  const totalDuration = Math.round(performance.now() - pipelineStart);
  const savingSpinner = ora(chalk.white("Saving campaign materials locally...")).start();

  try {
    const dynamicTxtName = `campaign-${timestamp}.txt`;
    const dynamicPngName = `campaign-${timestamp}.png`;
    const dynamicJsonName = `campaign-${timestamp}.json`;

    const txtContent = `CAPTION:\n\n${caption}\n\nIMAGE PROMPT:\n\n${imagePrompt}`;

    const metadata: CampaignMetadata = {
      url,
      caption,
      imagePrompt,
      imageModel,
      llmModel,
      createdAt: new Date().toISOString(),
      imagePath: path.join(outputDir, dynamicPngName),
      captionPath: path.join(outputDir, dynamicTxtName),
      scrapeStrategy,
      scrapeTimeMs: scrapeTime,
      llmTimeMs: llmTime,
      imageTimeMs: imageTime,
      totalTimeMs: totalDuration,
    };

    // Save dynamic files
    fs.writeFileSync(path.join(outputDir, dynamicTxtName), txtContent);
    fs.writeFileSync(path.join(outputDir, dynamicPngName), imageBuffer!);
    fs.writeFileSync(path.join(outputDir, dynamicJsonName), JSON.stringify(metadata, null, 2));

    // Save standard "latest" reference files
    fs.writeFileSync(path.join(outputDir, "campaign.txt"), txtContent);
    fs.writeFileSync(path.join(outputDir, "campaign.png"), imageBuffer!);
    fs.writeFileSync(path.join(outputDir, "campaign.json"), JSON.stringify(metadata, null, 2));

    savingSpinner.succeed(chalk.green(`Campaign outputs successfully saved to the output/ directory!`));

    // Print summary dashboard
    console.log("\n" + chalk.bold.green("✨ CAMPAIGN CREATION DASHBOARD ✨"));
    console.log(chalk.cyan("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"));
    console.log(chalk.bold.yellow("🎯 TARGET URL: ") + chalk.white(url));
    console.log(chalk.bold.yellow("🤖 LLM MODEL:  ") + chalk.white(llmModel));
    console.log(chalk.bold.yellow("🎨 IMAGE MODEL:") + chalk.white(imageModel));
    console.log(chalk.cyan("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"));

    console.log(chalk.bold.green("\n📝 GENERATED MARKETING CAPTION:"));
    console.log(chalk.italic.white(`"${caption}"`));

    console.log(chalk.bold.green("\n👁️  GENERATED IMAGE PROMPT:"));
    console.log(chalk.dim(imagePrompt.length > 300 ? imagePrompt.slice(0, 300) + "..." : imagePrompt));

    console.log(chalk.cyan("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"));
    console.log(chalk.bold.green("💾 OUTPUT FILES SAVED:"));
    console.log(chalk.white(` • Caption: `) + chalk.cyan(`./output/campaign.txt`) + chalk.dim(`  (and campaign-${timestamp}.txt)`));
    console.log(chalk.white(` • Graphic: `) + chalk.cyan(`./output/campaign.png`) + chalk.dim(`  (and campaign-${timestamp}.png)`));
    console.log(chalk.white(` • Metadata:`) + chalk.cyan(`./output/campaign.json`) + chalk.dim(` (and campaign-${timestamp}.json)`));

    console.log(chalk.cyan("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"));
    console.log(chalk.bold.green("📊 PERFORMANCE INDEX:"));
    console.log(` • Scraping [${scrapeStrategy.toUpperCase()}]:`.padEnd(25) + chalk.yellow(`${scrapeTime}ms`));
    console.log(` • LLM Orchestration:`.padEnd(25) + chalk.yellow(`${llmTime}ms`));
    console.log(` • Image Generation:`.padEnd(25) + chalk.yellow(`${imageTime}ms`));
    console.log(chalk.bold(` • Total Pipeline Time:`.padEnd(25) + chalk.green(`${totalDuration}ms`)));
    console.log(chalk.cyan("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"));

  } catch (error: any) {
    savingSpinner.fail(chalk.red(`Saving outputs failed: ${error.message || error}`));
    process.exit(1);
  }
}

run();
