document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("generator-form");
  const targetUrlInput = document.getElementById("target-url");
  const submitBtn = document.getElementById("submit-btn");
  
  const progressContainer = document.getElementById("progress-container");
  const progressIndicator = document.getElementById("progress-indicator");
  
  const stepScrape = document.getElementById("step-scrape");
  const stepLlm = document.getElementById("step-llm");
  const stepPrompt = document.getElementById("step-prompt");
  const stepImage = document.getElementById("step-image");
  
  const resultsPanel = document.getElementById("results-panel");
  const resultImage = document.getElementById("result-image");
  const downloadBtn = document.getElementById("download-btn");
  const exportPdfBtn = document.getElementById("export-pdf-btn");
  const exportPptxBtn = document.getElementById("export-pptx-btn");
  const resultCaption = document.getElementById("result-caption");
  const resultPrompt = document.getElementById("result-prompt");
  
  const metricScrape = document.getElementById("metric-scrape");
  const metricLlm = document.getElementById("metric-llm");
  const metricImage = document.getElementById("metric-image");
  const metricTotal = document.getElementById("metric-total");
  
  const galleryGrid = document.getElementById("gallery-grid");

  // Load campaign history on startup
  loadCampaigns();

  // Handle Form Submission
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = targetUrlInput.value.trim();
    const styleSelect = document.getElementById("image-style");
    const style = styleSelect ? styleSelect.value : "poster";

    if (!url) return;

    // UI Reset for generating state
    submitBtn.disabled = true;
    submitBtn.querySelector("span").textContent = "Processing...";
    resultsPanel.classList.add("hidden");
    
    // Reset Progress indicators
    progressContainer.classList.remove("hidden");
    resetProgress();
    
    // Start progress step simulation
    const simulationIntervals = startStepSimulation();

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ url, style })
      });

      // Stop simulation timers
      clearIntervals(simulationIntervals);

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "An error occurred during pipeline execution.");
      }

      // Finalize progress visual to 100%
      completeAllSteps();
      
      setTimeout(() => {
        // Display new results
        const campaignId = data.imagePath.match(/campaign-(\d+)\.png/)?.[1] || "latest";
        resultImage.src = data.imagePath;
        downloadBtn.href = data.imagePath;
        exportPdfBtn.href = `/api/export/pdf?id=${campaignId}`;
        exportPptxBtn.href = `/api/export/pptx?id=${campaignId}`;
        resultCaption.textContent = data.caption;
        resultPrompt.textContent = data.imagePrompt;

        metricScrape.textContent = `${data.scrapeTimeMs}ms`;
        metricLlm.textContent = `${data.llmTimeMs}ms`;
        metricImage.textContent = `${data.imageTimeMs}ms`;
        metricTotal.textContent = `${data.totalTimeMs}ms`;

        resultsPanel.classList.remove("hidden");
        progressContainer.classList.add("hidden");
        
        // Scroll results into view
        resultsPanel.scrollIntoView({ behavior: "smooth" });

        // Reload history gallery
        loadCampaigns();
        
        // Restore buttons
        submitBtn.disabled = false;
        submitBtn.querySelector("span").textContent = "Generate Campaign";
      }, 600);

    } catch (err) {
      clearIntervals(simulationIntervals);
      progressContainer.classList.add("hidden");
      submitBtn.disabled = false;
      submitBtn.querySelector("span").textContent = "Generate Campaign";
      
      alert(`Pipeline Failed: ${err.message}`);
    }
  });

  // Clipboard Copier triggers
  setupCopyBtn("btn-copy-caption", "result-caption");
  setupCopyBtn("btn-copy-prompt", "result-prompt");

  // --- Helper Functions ---

  function resetProgress() {
    progressIndicator.style.width = "10%";
    const steps = [stepScrape, stepLlm, stepPrompt, stepImage];
    steps.forEach(s => {
      s.classList.remove("active", "completed");
    });
    stepScrape.classList.add("active");
  }

  function startStepSimulation() {
    const intervals = [];
    
    // Simulate Scrape completion (1.2s)
    const t1 = setTimeout(() => {
      stepScrape.classList.remove("active");
      stepScrape.classList.add("completed");
      stepLlm.classList.add("active");
      progressIndicator.style.width = "35%";
    }, 1200);
    intervals.push(t1);

    // Simulate LLM completion (2.8s)
    const t2 = setTimeout(() => {
      stepLlm.classList.remove("active");
      stepLlm.classList.add("completed");
      stepPrompt.classList.add("active");
      progressIndicator.style.width = "60%";
    }, 2800);
    intervals.push(t2);

    // Simulate Prompt completion (4.2s)
    const t3 = setTimeout(() => {
      stepPrompt.classList.remove("active");
      stepPrompt.classList.add("completed");
      stepImage.classList.add("active");
      progressIndicator.style.width = "80%";
    }, 4200);
    intervals.push(t3);

    return intervals;
  }

  function clearIntervals(intervals) {
    intervals.forEach(t => clearTimeout(t));
  }

  function completeAllSteps() {
    const steps = [stepScrape, stepLlm, stepPrompt, stepImage];
    steps.forEach(s => {
      s.classList.remove("active");
      s.classList.add("completed");
    });
    progressIndicator.style.width = "100%";
  }

  function setupCopyBtn(btnId, targetId) {
    const btn = document.getElementById(btnId);
    const target = document.getElementById(targetId);
    
    if (!btn || !target) return;

    btn.addEventListener("click", () => {
      const text = target.textContent || target.innerText;
      navigator.clipboard.writeText(text).then(() => {
        const originalText = btn.textContent;
        btn.textContent = "Copied!";
        btn.classList.add("copied");
        
        setTimeout(() => {
          btn.textContent = originalText;
          btn.classList.remove("copied");
        }, 2000);
      });
    });
  }

  async function loadCampaigns() {
    try {
      const res = await fetch("/api/campaigns");
      const campaigns = await res.json();

      if (campaigns.length === 0) {
        galleryGrid.innerHTML = '<div class="empty-gallery">No campaigns generated yet. Run the engine above!</div>';
        return;
      }

      galleryGrid.innerHTML = campaigns.map(campaign => {
        const dateStr = new Date(campaign.createdAt).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric"
        });

        const campaignId = campaign.imagePath.match(/campaign-(\d+)\.png/)?.[1] || "latest";

        return `
          <div class="gallery-card glass-card">
            <div class="gallery-img-wrapper">
              <img src="${campaign.imagePath}" alt="Campaign Preview" loading="lazy">
              <div class="gallery-img-overlay">
                <a href="/api/export/pdf?id=${campaignId}" target="_blank" class="gallery-action-btn" title="Export PDF">📄 PDF</a>
                <a href="/api/export/pptx?id=${campaignId}" target="_blank" class="gallery-action-btn" title="Export PowerPoint">📊 PPTX</a>
                <a href="${campaign.imagePath}" download="campaign-${campaignId}.png" class="gallery-action-btn" title="Download PNG">📥 PNG</a>
              </div>
            </div>
            <div class="gallery-content">
              <a href="${campaign.url}" target="_blank" class="gallery-url">${campaign.url}</a>
              <p class="gallery-caption">"${campaign.caption}"</p>
              <div class="gallery-footer">
                <span class="gallery-date">${dateStr}</span>
                <span class="gallery-duration">${campaign.totalTimeMs}ms</span>
              </div>
            </div>
          </div>
        `;
      }).join("");

    } catch (err) {
      console.error("Failed to load campaigns gallery:", err);
      galleryGrid.innerHTML = '<div class="empty-gallery">Failed to load historical campaigns catalog.</div>';
    }
  }
});
