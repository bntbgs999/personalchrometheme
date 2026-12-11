chrome.webNavigation.onBeforeNavigate.addListener(
  (details) => {
    const url = new URL(details.url);
    const params = new URLSearchParams(url.search);
    const query = params.get("q");

    if (query && query.startsWith("/")) {
      const lowerQuery = query.toLowerCase();
      const isGemini = lowerQuery.startsWith("/g ");
      const cleanQuery = isGemini ? query.substring(3) : query.substring(1);

      const targetUrl = isGemini
        ? `https://www.google.com/search?udm=50&source=searchlabs&q=${encodeURIComponent(cleanQuery)}`
        : `https://chatgpt.com/?q=${encodeURIComponent(cleanQuery)}`;

      chrome.tabs.update(details.tabId, { url: targetUrl });
    }
  },
  {
    url: [
      { hostContains: ".google.", pathPrefix: "/search" },
      { hostContains: ".google.", pathPrefix: "/webhp" },
    ],
  }
);

// -------------------------------------------------------
// Crypto Proxy dengan cache 5 menit
// Brave throttle network request dari extension lebih agresif.
// Jangan fetch ulang kalau data masih fresh.
// -------------------------------------------------------
let cryptoCache = null;
let cryptoCacheTime = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 menit

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "FETCH_CRYPTO") {
    const now = Date.now();

    // Kalau cache masih valid, langsung return — tidak hit network
    if (cryptoCache && (now - cryptoCacheTime) < CACHE_TTL) {
      sendResponse({ success: true, data: cryptoCache });
      return true;
    }

    fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd"
    )
      .then((res) => res.json())
      .then((data) => {
        cryptoCache = data;
        cryptoCacheTime = Date.now();
        sendResponse({ success: true, data });
      })
      .catch((error) => sendResponse({ success: false, error: error.toString() }));

    return true; // async response
  }
});
