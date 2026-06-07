import axios from "axios";
import { ImageResult } from "./types";
import { performance } from "perf_hooks";
import { sleep } from "./utils";

const IMAGE_MODELS = [
  "black-forest-labs/FLUX.1-schnell",
  "stabilityai/stable-diffusion-3-medium-diffusers"
];

async function fetchImageFromHF(
  model: string,
  prompt: string,
  logCallback?: (msg: string) => void
): Promise<Buffer> {
  const url = `https://router.huggingface.co/hf-inference/models/${model}`;
  
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await axios.post(
        url,
        { inputs: prompt },
        {
          responseType: "arraybuffer",
          headers: {
            Authorization: `Bearer ${process.env.HF_API_KEY}`,
            Accept: "image/png",
          },
          timeout: 60000,
        }
      );
      
      return Buffer.from(response.data);
    } catch (error: any) {
      const status = error.response?.status;
      const data = error.response?.data;
      
      // Handle HTTP 503 (Model is currently loading/waking up)
      if (status === 503 && data) {
        let waitTime = 20;
        let errorMsg = "Model is loading";
        
        try {
          const bufferData = Buffer.isBuffer(data) ? data : Buffer.from(data);
          const json = JSON.parse(bufferData.toString("utf-8"));
          if (json.estimated_time) {
            waitTime = Math.ceil(json.estimated_time);
          }
          if (json.error) {
            errorMsg = json.error;
          }
        } catch {
          // Fallback to default if response isn't parseable
        }
        
        if (logCallback) {
          logCallback(`  [HF ${model}] ${errorMsg}. Waiting ${waitTime}s to warm up (Attempt ${attempt}/3)...`);
        }
        
        // Wait dynamically for the model to load
        await sleep(waitTime * 1000);
        continue;
      }
      
      // Retry transient/network issues
      if (attempt < 3) {
        const retryDelay = 3000 * attempt;
        if (logCallback) {
          logCallback(`  [HF ${model}] Request failed: ${error.message || error}. Retrying in ${retryDelay / 1000}s...`);
        }
        await sleep(retryDelay);
        continue;
      }
      
      throw error;
    }
  }
  
  throw new Error(`Failed to fetch image from Hugging Face model ${model} after retries.`);
}

export async function generateImage(
  prompt: string,
  logCallback?: (msg: string) => void
): Promise<ImageResult> {
  const startTime = performance.now();
  let lastError: any = null;

  for (const model of IMAGE_MODELS) {
    try {
      if (logCallback) logCallback(`Initiating image generation on model: ${model}...`);
      const buffer = await fetchImageFromHF(model, prompt, logCallback);
      
      // Simple payload sanity validation
      if (buffer.length < 1000) {
        const checkStr = buffer.toString("utf-8");
        if (checkStr.includes("error")) {
          throw new Error(`HF Response Error payload: ${checkStr}`);
        }
      }
      
      return {
        buffer,
        model,
        timeMs: Math.round(performance.now() - startTime),
      };
    } catch (err: any) {
      lastError = err;
      if (logCallback) {
        logCallback(`HF model ${model} failed: ${err.message || err}. Cascading to fallback model...`);
      }
    }
  }

  throw new Error(`All Hugging Face models failed to generate the image. Last error: ${lastError?.message || lastError}`);
}
