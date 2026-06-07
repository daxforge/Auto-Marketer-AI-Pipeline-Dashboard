# Auto-Marketer AI Pipeline

A production-ready AI orchestration system built with Node.js and TypeScript that crawls target websites, generates punchy marketing copy via Groq, translates insights into a detailed visual creative prompt, and generates studio-quality marketing poster graphics using Hugging Face inference models.

---

## 🏗️ System Architecture

```mermaid
graph TD
    A[Input URL] --> B[Multi-Tier Scraper]
    
    subgraph Scraper Fallback Chain
        B -->|1. Try| C[Cheerio Scraper]
        C -->|Fallback| D[Mozilla Readability]
        D -->|Fallback| E[Jina Reader API]
    end
    
    E --> F[Clean Context Text]
    F --> G[Groq SDK]
    
    subgraph LLM Generation Chain
        G -->|Stage 1: Copywriting| H[Punchy Caption Generator]
        H -->|Stage 2: Creative Direction| I[Cinematic Image Prompt Translator]
    end
    
    I --> J[Hugging Face Inference API]
    
    subgraph Image Generation Reliability
        J -->|Primary Model| K[Stable Diffusion XL]
        K -->|If 503 loading| L[Dynamic Countdown & Retry]
        K -->|Fallback| M[FLUX.1 Schnell]
        M -->|Fallback| N[Stable Diffusion v1.5]
    end
    
    L & M & N --> O[Save Locally]
    
    subgraph Local Storage
        O --> P[output/campaign.png]
        O --> Q[output/campaign.txt]
        O --> R[output/campaign.json]
        O --> S[Versioned Backups campaign-timestamp.*]
    end
```

---

## 🛠️ Features & Reliability Engineering

1. **Scraping Resilience (Multi-Stage Fallbacks)**
   - **Primary**: Axios + Cheerio fetches raw HTML, removes styles, script blocks, navigation headers/footers, and extracts clean main body text.
   - **Secondary**: If Cheerio yields low-quality content, the scraper instantiates a `JSDOM` window and parses the document through `@mozilla/readability` (similar to reader modes) to isolate main body segments.
   - **Tertiary**: If both local HTML parses fail, the system queries Jina AI's Reader proxy (`https://r.jina.ai/<url>`), bypassing client-side rendering locks or scraper blocks and returning a rich markdown representation.

2. **API Reliability & Transient Fault Handling**
   - Implements a generic **Exponential Backoff Retry Engine** for Groq and Hugging Face calls.
   - If model rate-limits are hit, the LLM module cascades down a priority model stack: `llama-3.3-70b-specdec` ➔ `llama3-70b-8192` ➔ `llama-3.1-70b-versatile` ➔ `mixtral-8x7b-32768`.

3. **Active Hugging Face 503 Warming Handler**
   - Free Hugging Face models are often spun down/asleep. When queried, they return an `HTTP 503 Service Unavailable` error with a JSON response: `{"error": "Model currently loading", "estimated_time": 20.0}`.
   - The HF handler parses this response, extracts the precise `estimated_time` value, pauses execution, and dynamically retries right as the model is warmed up.

4. **Structured CLI UX**
   - Integrates stateful spinners (`ora`) and stylized console coloring (`chalk`) to report scraper strategy, model names, latency metrics, and API statuses dynamically.
   - Prints a gorgeous console dashboard summarizing results and key execution logs.

---

## 🚀 Getting Started

### 📋 Prerequisites
- Node.js (v18 or higher)
- npm (v9 or higher)

### 📥 Installation
1. Clone or copy this directory.
2. Install dependencies:
   ```bash
   npm install
   ```

### 🔑 Configuration
Create a `.env` file in the root directory and add your keys (see `.env.example`):
```env
GROQ_API_KEY=your_groq_api_key_here
HF_API_KEY=your_hugging_face_api_token_here
```

---

## 💻 Usage

Run the script by providing the target website URL.

### Direct Command Line Interface
You can run the pipeline directly using Node:
```bash
node index.js https://example.com
```

### Via NPM Scripts
Or run using standard npm scripts:
```bash
npm start https://example.com
```

---

## 💾 Outputs

All campaign assets are saved inside the `output/` directory:

1. `output/campaign.txt` / `campaign-<timestamp>.txt`:
   - Contains the generated copywriting copy and the visual image prompt.
2. `output/campaign.png` / `campaign-<timestamp>.png`:
   - The generated marketing graphic.
3. `output/campaign.json` / `campaign-<timestamp>.json`:
   - Complete execution metadata including latency metrics, model configurations, strategy logs, and timestamps.
