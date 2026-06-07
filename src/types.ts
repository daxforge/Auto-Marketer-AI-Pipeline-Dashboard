export interface CampaignMetadata {
  url: string;
  caption: string;
  imagePrompt: string;
  imageModel: string;
  llmModel: string;
  createdAt: string;
  imagePath: string;
  captionPath: string;
  scrapeStrategy: string;
  scrapeTimeMs: number;
  llmTimeMs: number;
  imageTimeMs: number;
  totalTimeMs: number;
}

export interface ScrapeResult {
  content: string;
  strategy: 'cheerio' | 'readability' | 'jina' | 'fallback-none';
  timeMs: number;
}

export interface LLMResult {
  caption: string;
  imagePrompt: string;
  model: string;
  timeMs: number;
}

export interface ImageResult {
  buffer: Buffer;
  model: string;
  timeMs: number;
}
