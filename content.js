// InstaTracker Content Script
// Runs on Instagram pages to detect session information

// This content script provides a way to extract data from the page if needed
// Currently, the extension uses the Instagram API directly via the background script,
// so this content script is minimal.

// Listen for messages from the background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'ping') {
    // Simple ping to check if content script is loaded
    sendResponse({ loaded: true, url: window.location.href });
    return true;
  }

  if (message.action === 'getPageData') {
    // Extract any useful data from the current Instagram page
    try {
      const pageData = extractPageData();
      sendResponse(pageData);
    } catch (error) {
      sendResponse({ error: error.message });
    }
    return true;
  }
});

// Extract data from the Instagram page's shared data
function extractPageData() {
  // Try to find the __initialData script tag
  const scripts = document.querySelectorAll('script[type="application/json"]');

  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent);
      if (data?.require?.[0]?.[3]?.[0]?.__bbox?.require) {
        return { found: true, type: 'bbox' };
      }
    } catch {
      // Continue to next script
    }
  }

  // Check for window._sharedData (older Instagram format)
  if (window._sharedData) {
    return {
      found: true,
      type: 'sharedData',
      isLoggedIn: !!window._sharedData.config?.viewer
    };
  }

  return { found: false };
}

// Notify background script that content script is ready
chrome.runtime.sendMessage({ action: 'contentScriptReady', url: window.location.href });

console.log('InstaTracker content script loaded on:', window.location.href);
