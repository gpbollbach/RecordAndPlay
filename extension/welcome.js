const extVersionLabel = document.getElementById("extVersionLabel");
if (extVersionLabel) {
  const version = chrome.runtime?.getManifest?.()?.version;
  if (version) {
    extVersionLabel.textContent = `v${version}`;
  }
}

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
