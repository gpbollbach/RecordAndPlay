const openButtons = [
  document.getElementById("openReviewWelcomeBtn"),
  document.getElementById("openReviewHeroBtn"),
].filter(Boolean);

for (const btn of openButtons) {
  btn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "OPEN_REVIEW_TAB" }, () => {
      if (chrome.runtime.lastError && chrome.tabs?.create) {
        chrome.tabs.create({ url: chrome.runtime.getURL("review.html"), active: true }).catch(() => {});
      }
    });
  });
}
