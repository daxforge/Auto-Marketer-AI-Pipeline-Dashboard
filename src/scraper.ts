import axios from "axios";
import * as cheerio from "cheerio";
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import { ScrapeResult } from "./types";
import { performance } from "perf_hooks";

const SCRAPER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.5",
};

function cleanText(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000); // 6k characters is a solid balance of context vs tokens
}

export async function scrapeWebsite(url: string, logCallback?: (msg: string) => void): Promise<ScrapeResult> {
  const startTime = performance.now();
  let htmlContent = "";

  // 1. Try Primary Scraper: Axios + Cheerio
  try {
    if (logCallback) logCallback("Attempting Cheerio scraping...");
    const response = await axios.get(url, {
      timeout: 10000,
      headers: SCRAPER_HEADERS,
    });
    
    htmlContent = response.data;
    
    if (typeof htmlContent === "string") {
      const $ = cheerio.load(htmlContent);
      $("script, style, iframe, noscript, footer, nav, header").remove();
      const text = $("body").text();
      const cleaned = cleanText(text);
      
      // If we got sufficient content, return it
      if (cleaned.length > 200) {
        return {
          content: cleaned,
          strategy: "cheerio",
          timeMs: Math.round(performance.now() - startTime),
        };
      }
    }
  } catch (error: any) {
    if (logCallback) logCallback(`Cheerio scraping failed: ${error.message || error}`);
  }

  // 2. Try Secondary Scraper: Axios + Mozilla Readability
  try {
    if (logCallback) logCallback("Cheerio failed or returned low content. Attempting Mozilla Readability...");
    
    // If htmlContent is already fetched, we reuse it; otherwise we fetch it
    if (!htmlContent) {
      const response = await axios.get(url, {
        timeout: 10000,
        headers: SCRAPER_HEADERS,
      });
      htmlContent = response.data;
    }

    if (typeof htmlContent === "string") {
      const dom = new JSDOM(htmlContent, { url });
      const reader = new Readability(dom.window.document);
      const article = reader.parse();
      
      if (article && article.textContent) {
        const cleaned = cleanText(article.textContent);
        if (cleaned.length > 150) {
          return {
            content: cleaned,
            strategy: "readability",
            timeMs: Math.round(performance.now() - startTime),
          };
        }
      }
    }
  } catch (error: any) {
    if (logCallback) logCallback(`Readability parser failed: ${error.message || error}`);
  }

  // 3. Try Tertiary Scraper: Jina Reader API (https://r.jina.ai/<url>)
  try {
    if (logCallback) logCallback("Readability failed. Attempting Jina AI Reader API...");
    const jinaUrl = `https://r.jina.ai/${encodeURIComponent(url)}`;
    
    const response = await axios.get(jinaUrl, {
      timeout: 15000,
      headers: {
        "User-Agent": SCRAPER_HEADERS["User-Agent"],
      },
    });

    if (response.data && typeof response.data === "string") {
      const cleaned = cleanText(response.data);
      if (cleaned.length > 100) {
        return {
          content: cleaned,
          strategy: "jina",
          timeMs: Math.round(performance.now() - startTime),
        };
      }
    }
  } catch (error: any) {
    if (logCallback) logCallback(`Jina Reader API failed: ${error.message || error}`);
  }

  // Fallback: If everything failed, try to return whatever body text we got initially
  if (htmlContent && typeof htmlContent === "string") {
    const $ = cheerio.load(htmlContent);
    const cleaned = cleanText($("body").text());
    if (cleaned.length > 50) {
      if (logCallback) logCallback("All strategies failed, falling back to raw body dump.");
      return {
        content: cleaned,
        strategy: "fallback-none",
        timeMs: Math.round(performance.now() - startTime),
      };
    }
  }

  throw new Error("Failed to extract meaningful text content from the URL across all fallback strategies.");
}
