// ============================================================
// BRAVE-OPTIMIZED newtab.js
// Perubahan utama:
//  1. setInterval ticker → sekali load + manual refresh (hemat timer)
//  2. Debounce input suggestions (kurangi fetch/DOM thrash)
//  3. renderHistory pakai DocumentFragment (500 item = 1 reflow)
//  4. Debounce notes autosave (kurangi chrome.storage.local.set spam)
//  5. History load via requestIdleCallback (tidak blok main thread)
//  6. Avoid forced layout read: tidak akses offsetWidth/offsetHeight setelah write
// ============================================================

// --- Elements ---
const searchInput = document.getElementById("searchInput");
const suggestionsBox = document.getElementById("suggestions");

// Bookmarks
const bookmarkList = document.getElementById("bookmarkList");
const addBookmarkBtn = document.getElementById("addBookmarkBtn");
const bookmarkModal = document.getElementById("bookmarkModal");
const bookmarkNameInput = document.getElementById("bookmarkName");
const bookmarkUrlInput = document.getElementById("bookmarkUrl");
const saveBookmarkBtn = document.getElementById("saveBookmark");
const cancelBookmarkBtn = document.getElementById("cancelBookmark");

// Widgets
const notesToggleBtn = document.getElementById("notesToggleBtn");
const notesContainer = document.getElementById("notesContainer");
const notesArea = document.getElementById("notesArea");
const tickerContainer = document.getElementById("tickerContainer");

// Projects
const projectToggleBtn = document.getElementById("projectToggleBtn");
const projectContainer = document.getElementById("projectContainer");
const projectList = document.getElementById("projectList");
const addProjectBtnMain = document.getElementById("addProjectBtnMain");
const projectModal = document.getElementById("projectModal");
const projectNameInput = document.getElementById("projectName");
const projectUrlInput = document.getElementById("projectUrl");
const saveProjectBtn = document.getElementById("saveProject");
const cancelProjectBtn = document.getElementById("cancelProject");

// History & Tabs
const tabHistory = document.getElementById("tabHistory");
const tabBookmarks = document.getElementById("tabBookmarks");
const historyPanel = document.getElementById("historyPanel");
const bookmarksPanel = document.getElementById("bookmarksPanel");
const historyList = document.getElementById("historyList");

// --- State ---
let bookmarks = [];
let projects = [];
let todos = [];
let historyLoaded = false;

// --- Initial Load ---
searchInput.focus();
setTimeout(() => searchInput.focus(), 100);

window.addEventListener("load", () => {
  loadUtils();
});

// Auto-focus search input if user types anywhere on the page (except inside other inputs)
document.addEventListener("keydown", (e) => {
  const active = document.activeElement;
  if (
    active.tagName !== "INPUT" &&
    active.tagName !== "TEXTAREA" &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    e.key.length === 1 // Only capture printable characters
  ) {
    searchInput.focus();
  }
});

function loadUtils() {
  chrome.storage.local.get(
    ["bookmarks", "user_notes", "projects", "todos"],
    (result) => {
      let storageBookmarks = result.bookmarks;
      let storageNotes = result.user_notes;
      let storageProjects = result.projects;
      let storageTodos = result.todos;

      // Fallback ke localStorage jika chrome.storage kosong
      if (!storageBookmarks) {
        try {
          const lb = localStorage.getItem("bookmarks_backup");
          if (lb) {
            storageBookmarks = JSON.parse(lb);
            chrome.storage.local.set({ bookmarks: storageBookmarks });
          }
        } catch (_) { }
      }
      if (!storageNotes) {
        const ln = localStorage.getItem("notes_backup");
        if (ln) {
          storageNotes = ln;
          chrome.storage.local.set({ user_notes: storageNotes });
        }
      }
      if (!storageProjects) {
        try {
          const lp = localStorage.getItem("projects_backup");
          if (lp) {
            storageProjects = JSON.parse(lp);
            chrome.storage.local.set({ projects: storageProjects });
          }
        } catch (_) { }
      }

      if (!storageTodos) {
        try {
          const lt = localStorage.getItem("todos_backup");
          if (lt) {
            storageTodos = JSON.parse(lt);
            chrome.storage.local.set({ todos: storageTodos });
          }
        } catch (_) { }
      }

      bookmarks = storageBookmarks || [];
      renderBookmarks();

      projects = storageProjects || [];
      renderProjects();

      todos = storageTodos || [];
      if (typeof renderTodos === "function") renderTodos();

      if (notesArea) notesArea.value = storageNotes || "";
    }
  );

  // Ticker: fetch sekali di load, tidak perlu polling terus
  // Brave throttle setInterval agresif — gunakan sekali saja
  updateTicker();
  // Refresh hanya jika user masih di tab setelah 5 menit (page visibility aware)
  scheduleTickerRefresh();

  // History load lewat requestIdleCallback agar tidak bersaing dengan Brave NTP lifecycle
  loadHistoryIdle();
}

// --- Ticker Refresh: Visibility-aware, NO setInterval ---
let tickerTimeoutId = null;
function scheduleTickerRefresh() {
  // Bersihkan timer lama jika ada
  if (tickerTimeoutId) clearTimeout(tickerTimeoutId);
  tickerTimeoutId = setTimeout(() => {
    // Hanya fetch kalau tab visible
    if (!document.hidden) {
      updateTicker();
    }
    scheduleTickerRefresh(); // reschedule
  }, 5 * 60 * 1000); // 5 menit
}

// Bersihkan timer saat page disembunyikan
document.addEventListener("visibilitychange", () => {
  if (document.hidden && tickerTimeoutId) {
    clearTimeout(tickerTimeoutId);
    tickerTimeoutId = null;
  } else if (!document.hidden && !tickerTimeoutId) {
    scheduleTickerRefresh();
  }
});

// --- Data Redundancy Helper ---
function saveData(key, value) {
  const obj = {};
  obj[key] = value;
  chrome.storage.local.set(obj);

  // localStorage mirror (notes are a raw string, everything else JSON)
  try {
    if (key === "user_notes") localStorage.setItem("notes_backup", value);
    else localStorage.setItem(key + "_backup", JSON.stringify(value));
  } catch (_) { }
}

// --- Debounce Utility ---
function debounce(fn, delay) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

// --- Search Logic ---
let activeSuggestionIndex = -1;

const defaultPrompts = [
  "Explain quantum computing",
  "Write a Python script",
  "Translate to Japanese",
  "Create a workout plan",
  "Summarize this concept",
  "Debug this code",
  "Creative story",
  "Latest tech trends",
];

// Debounce: tunggu 250ms setelah berhenti mengetik sebelum fetch/render
const handleInput = debounce(() => {
  activeSuggestionIndex = -1;
  const value = searchInput.value;
  if (value.startsWith("/")) {
    showActionSuggestions(value.substring(1));
  } else if (value.length > 0) {
    fetchGoogleSuggestions(value);
  } else {
    hideSuggestions();
  }
}, 250);

searchInput.addEventListener("input", handleInput);

searchInput.addEventListener("keydown", (e) => {
  const items = suggestionsBox.querySelectorAll(".suggestion-item");

  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (!suggestionsBox.classList.contains("hidden") && items.length > 0) {
      if (activeSuggestionIndex < items.length - 1) activeSuggestionIndex++;
      updateSuggestionSelection(items);
    }
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (!suggestionsBox.classList.contains("hidden") && items.length > 0) {
      if (activeSuggestionIndex > 0) activeSuggestionIndex--;
      else if (activeSuggestionIndex === 0) activeSuggestionIndex = -1;
      updateSuggestionSelection(items);
    }
  } else if (e.key === "Enter") {
    if (!bookmarkModal.classList.contains("hidden")) {
      saveBookmark();
    } else if (!suggestionsBox.classList.contains("hidden") && activeSuggestionIndex >= 0 && items.length > 0) {
      items[activeSuggestionIndex].click();
    } else {
      handleSearch(searchInput.value);
    }
  } else if (e.key === "Escape") {
    hideSuggestions();
    if (!bookmarkModal.classList.contains("hidden")) closeModal();
    if (!projectModal.classList.contains("hidden")) closeProjectModal();
  }
});

function updateSuggestionSelection(items) {
  items.forEach((item, index) => {
    if (index === activeSuggestionIndex) {
      item.classList.add("selected");
      item.scrollIntoView({ block: "nearest" });
    } else {
      item.classList.remove("selected");
    }
  });
}

function handleSearch(query) {
  if (!query) return;
  let targetUrl;

  const domainRegex = /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/.*)?$/;
  if (!query.startsWith("/") && domainRegex.test(query) && !query.includes(" ")) {
    targetUrl = query.startsWith("http://") || query.startsWith("https://") ? query : `https://${query}`;
    window.location.href = targetUrl;
    return;
  }

  if (query.startsWith("/")) {
    const lowerQuery = query.toLowerCase();
    if (lowerQuery.startsWith("/g ")) {
      const cleanQuery = query.substring(3);
      targetUrl = `https://www.google.com/search?udm=50&source=searchlabs&q=${encodeURIComponent(cleanQuery)}`;
    } else {
      const cleanQuery = query.substring(1).trim();
      targetUrl = `https://chatgpt.com/?q=${encodeURIComponent(cleanQuery)}`;
    }
  } else {
    targetUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  }
  window.location.href = targetUrl;
}

// --- Suggestions ---
async function fetchGoogleSuggestions(query) {
  try {
    let combinedSuggestions = [];

    if (chrome.history) {
      const historyResults = await new Promise(resolve => {
        chrome.history.search({ text: query, maxResults: 4 }, (items) => {
          resolve(items.map(item => ({ type: 'history', text: item.url, title: item.title })));
        });
      });
      combinedSuggestions = combinedSuggestions.concat(historyResults);
    }

    const res = await fetch(
      `https://www.google.com/complete/search?client=chrome&q=${encodeURIComponent(query)}`
    );
    const data = await res.json();
    const suggestions = data[1];

    if (suggestions && suggestions.length > 0) {
      const googleSuggestions = suggestions.map(text => ({ type: 'search', text: text }));
      combinedSuggestions = combinedSuggestions.concat(googleSuggestions);
    }

    if (combinedSuggestions.length > 0) {
      renderSimpleSuggestions(combinedSuggestions.slice(0, 8)); // Limit 8 items
    } else {
      hideSuggestions();
    }
  } catch (e) {
    hideSuggestions();
  }
}

function renderSimpleSuggestions(list) {
  // Pakai DocumentFragment — 1x DOM insert, tidak trigger reflow per item
  const frag = document.createDocumentFragment();
  list.forEach((item) => {
    const div = document.createElement("div");
    div.className = "suggestion-item";

    const icon = document.createElement("span");
    icon.textContent = item.type === 'history' ? "🕒" : "🔍";
    icon.style.marginRight = "10px";

    const label = document.createElement("span");
    if (item.type === 'history') {
      const titleSpan = document.createElement("span");
      titleSpan.textContent = item.title || item.text;
      titleSpan.style.marginRight = "10px";

      const urlSpan = document.createElement("span");
      urlSpan.textContent = item.text;
      urlSpan.style.opacity = "0.5";
      urlSpan.style.fontSize = "12px";
      urlSpan.style.whiteSpace = "nowrap";
      urlSpan.style.overflow = "hidden";
      urlSpan.style.textOverflow = "ellipsis";
      urlSpan.style.flex = "1";

      label.style.display = "flex";
      label.style.flex = "1";
      label.style.overflow = "hidden";
      label.style.alignItems = "center";
      label.appendChild(titleSpan);
      label.appendChild(urlSpan);
    } else {
      label.textContent = " " + item.text;
    }

    div.appendChild(icon);
    div.appendChild(label);
    div.addEventListener("click", () => {
      if (item.type === 'history') {
        window.location.href = item.text;
      } else {
        searchInput.value = item.text;
        handleSearch(item.text);
      }
    });
    frag.appendChild(div);
  });
  suggestionsBox.innerHTML = "";
  suggestionsBox.appendChild(frag);
  suggestionsBox.classList.remove("hidden");
  activeSuggestionIndex = -1;
}

function showActionSuggestions(filterText) {
  activeSuggestionIndex = -1;
  const lowerFilter = filterText.toLowerCase();
  const frag = document.createDocumentFragment();

  const models = [
    { label: "ChatGPT", prefix: "/ ", tag: "DEFAULT", desc: "OpenAI" },
    { label: "Gemini", prefix: "/g ", tag: "GOOGLE", desc: "Google AI" },
  ];

  models.forEach((model) => {
    const div = document.createElement("div");
    div.className = "suggestion-item";

    const tag = document.createElement("span");
    tag.className = "suggestion-tag";
    tag.textContent = model.tag;

    const name = document.createElement("span");
    name.style.fontWeight = "600";
    name.textContent = model.label;

    const desc = document.createElement("span");
    desc.className = "suggestion-desc";
    desc.textContent = model.desc;

    div.appendChild(tag);
    div.appendChild(name);
    div.appendChild(desc);
    div.addEventListener("click", () => {
      searchInput.value = model.prefix;
      searchInput.focus();
      hideSuggestions();
    });
    frag.appendChild(div);
  });

  // Separator
  const sep = document.createElement("div");
  sep.style.cssText = "border-bottom:1px solid rgba(255,255,255,0.1);margin:8px 0;";
  frag.appendChild(sep);

  // Prompts
  defaultPrompts
    .filter((p) => p.toLowerCase().includes(lowerFilter))
    .forEach((prompt) => {
      const div = document.createElement("div");
      div.className = "suggestion-item";
      const label = document.createElement("span");
      label.style.opacity = "0.7";
      label.textContent = prompt;
      div.appendChild(label);
      div.addEventListener("click", () => {
        const prefix = searchInput.value.toLowerCase().startsWith("/g") ? "/g " : "/ ";
        searchInput.value = prefix + prompt;
        searchInput.focus();
        hideSuggestions();
      });
      frag.appendChild(div);
    });

  suggestionsBox.innerHTML = "";
  suggestionsBox.appendChild(frag);
  suggestionsBox.classList.remove("hidden");
}

function hideSuggestions() {
  activeSuggestionIndex = -1;
  suggestionsBox.classList.add("hidden");
}

// --- Bookmark Logic ---
function renderBookmarks() {
  const frag = document.createDocumentFragment();
  bookmarks.forEach((bm, index) => {
    const item = document.createElement("div");
    item.className = "bookmark-item";
    item.onclick = () => { window.location.href = bm.url; };

    const iconDiv = document.createElement("div");
    iconDiv.className = "bookmark-icon";

    let domain = "google.com";
    try { domain = new URL(bm.url).hostname; } catch (_) { }

    const img = document.createElement("img");
    img.src = `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    img.loading = "lazy";
    img.onerror = () => { img.style.display = "none"; };
    iconDiv.appendChild(img);

    const text = document.createElement("span");
    text.className = "bookmark-name";
    text.textContent = bm.name;

    const actions = document.createElement("div");
    actions.className = "bookmark-actions";

    const menuBtn = document.createElement("button");
    menuBtn.className = "menu-btn";
    menuBtn.textContent = "⋮";
    menuBtn.title = "Options";

    const menu = document.createElement("div");
    menu.className = "kebab-menu";

    const editBtn = document.createElement("button");
    editBtn.textContent = "Edit";
    editBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModal(index);
      menu.classList.remove("show");
    };

    const delBtn = document.createElement("button");
    delBtn.textContent = "Delete";
    delBtn.className = "danger";
    delBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteBookmark(index);
    };

    menu.appendChild(editBtn);
    menu.appendChild(delBtn);

    menuBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Close other menus first
      document.querySelectorAll(".kebab-menu.show").forEach(m => {
        if (m !== menu) m.classList.remove("show");
      });
      menu.classList.toggle("show");
    };

    // Close menu when clicking outside
    document.addEventListener("click", (e) => {
      if (!actions.contains(e.target)) {
        menu.classList.remove("show");
      }
    });

    actions.appendChild(menuBtn);
    actions.appendChild(menu);

    item.appendChild(iconDiv);
    item.appendChild(text);
    item.appendChild(actions);
    frag.appendChild(item);
  });
  bookmarkList.innerHTML = "";
  bookmarkList.appendChild(frag);
}

let editingBookmarkIndex = -1;

function saveBookmark() {
  const name = bookmarkNameInput.value.trim();
  let url = bookmarkUrlInput.value.trim();
  if (!name || !url) return;
  if (!url.startsWith("http://") && !url.startsWith("https://")) url = "https://" + url;

  if (editingBookmarkIndex >= 0) {
    bookmarks[editingBookmarkIndex] = { name, url };
  } else {
    bookmarks.push({ name, url });
  }
  saveData("bookmarks", bookmarks);
  renderBookmarks();
  closeModal();
}

function deleteBookmark(index) {
  bookmarks.splice(index, 1);
  saveData("bookmarks", bookmarks);
  renderBookmarks();
}

function openModal(editIndex = -1) {
  editingBookmarkIndex = editIndex;
  const titleEl = bookmarkModal.querySelector(".modal-title");

  if (typeof editIndex === "number" && editIndex >= 0) {
    bookmarkNameInput.value = bookmarks[editIndex].name;
    bookmarkUrlInput.value = bookmarks[editIndex].url;
    if (titleEl) titleEl.textContent = "Edit Bookmark";
    if (saveBookmarkBtn) saveBookmarkBtn.textContent = "Save";
  } else {
    editingBookmarkIndex = -1;
    bookmarkNameInput.value = "";
    bookmarkUrlInput.value = "";
    if (titleEl) titleEl.textContent = "Add Bookmark";
    if (saveBookmarkBtn) saveBookmarkBtn.textContent = "Add";
  }

  bookmarkModal.classList.remove("hidden");
  bookmarkNameInput.focus();
}

function closeModal() {
  bookmarkModal.classList.add("hidden");
  searchInput.focus();
}

addBookmarkBtn.addEventListener("click", openModal);
saveBookmarkBtn.addEventListener("click", saveBookmark);
cancelBookmarkBtn.addEventListener("click", closeModal);
bookmarkModal.addEventListener("click", (e) => {
  if (e.target === bookmarkModal) closeModal();
});

// --- Tab Switching ---
tabHistory.addEventListener("click", () => switchTab("history"));
tabBookmarks.addEventListener("click", () => switchTab("bookmarks"));

function switchTab(tabName) {
  if (tabName === "history") {
    tabHistory.classList.add("active");
    tabBookmarks.classList.remove("active");
    historyPanel.classList.remove("hidden");
    bookmarksPanel.classList.add("hidden");
  } else {
    tabBookmarks.classList.add("active");
    tabHistory.classList.remove("active");
    bookmarksPanel.classList.remove("hidden");
    historyPanel.classList.add("hidden");
  }
}

// --- History Logic ---
// Load via requestIdleCallback: tidak bersaing dengan Brave NTP init
function loadHistoryIdle() {
  if (historyLoaded) return;
  const doLoad = () => {
    const oneMonthAgo = Date.now() - (1000 * 60 * 60 * 24 * 28);
    chrome.history.search(
      { text: "", startTime: oneMonthAgo, maxResults: 150 }, // 500→150: lebih ringan
      (historyItems) => {
        renderHistory(historyItems);
        historyLoaded = true;
      }
    );
  };

  if ("requestIdleCallback" in window) {
    requestIdleCallback(doLoad, { timeout: 2000 });
  } else {
    setTimeout(doLoad, 500);
  }
}

// Alias untuk backward-compat
function loadHistory() { loadHistoryIdle(); }

function renderHistory(items) {
  if (items.length === 0) {
    historyList.innerHTML =
      '<div style="padding:20px;text-align:center;color:rgba(255,255,255,0.4)">No history found.</div>';
    return;
  }

  // Pakai DocumentFragment — INSERT SEKALI, tidak 500x reflow
  const frag = document.createDocumentFragment();
  let lastDateStr = "";

  items.forEach((item) => {
    if (!item.url) return;

    const date = new Date(item.lastVisitTime);
    const dateStr = date.toLocaleDateString(undefined, {
      weekday: "short", month: "short", day: "numeric",
    });

    if (dateStr !== lastDateStr) {
      const groupHeader = document.createElement("div");
      groupHeader.className = "history-date-header";
      groupHeader.textContent = dateStr;
      frag.appendChild(groupHeader);
      lastDateStr = dateStr;
    }

    let domain = "google.com";
    try { domain = new URL(item.url).hostname; } catch (_) { }

    const div = document.createElement("div");
    div.className = "history-item";
    div.title = `${item.title}\n${item.url}`;

    // Build DOM node-by-node (bukan innerHTML) → tidak parse HTML string 150x
    const iconWrap = document.createElement("div");
    iconWrap.className = "history-icon";
    const img = document.createElement("img");
    img.src = `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    img.loading = "lazy";
    img.onerror = function () { this.style.display = "none"; };
    iconWrap.appendChild(img);

    const contentWrap = document.createElement("div");
    contentWrap.className = "history-content";

    const titleEl = document.createElement("div");
    titleEl.className = "history-title";
    titleEl.textContent = item.title || domain;

    const timeEl = document.createElement("div");
    timeEl.className = "history-time";
    timeEl.textContent = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

    contentWrap.appendChild(titleEl);
    contentWrap.appendChild(timeEl);
    div.appendChild(iconWrap);
    div.appendChild(contentWrap);

    div.addEventListener("click", () => { window.location.href = item.url; });
    frag.appendChild(div);
  });

  historyList.innerHTML = "";
  historyList.appendChild(frag); // SATU kali DOM mutation
}

// --- Notes Logic ---
if (notesToggleBtn) {
  notesToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    notesContainer.classList.toggle("hidden");
    if (!notesContainer.classList.contains("hidden")) {
      notesArea.focus();
      if (projectContainer) projectContainer.classList.add("hidden");
      const todoContainer = document.getElementById("todoContainer");
      if (todoContainer) todoContainer.classList.add("hidden");
    }
  });

  window.addEventListener("click", (e) => {
    if (
      !notesContainer.classList.contains("hidden") &&
      !notesContainer.contains(e.target) &&
      e.target !== notesToggleBtn
    ) {
      notesContainer.classList.add("hidden");
    }
  });

  notesContainer.addEventListener("click", (e) => e.stopPropagation());
}

if (notesArea) {
  // Debounce autosave: tunggu 500ms setelah berhenti mengetik
  // Brave throttles storage writes — jangan spam setiap keypress
  const saveNotes = debounce(() => {
    saveData("user_notes", notesArea.value);
  }, 500);
  notesArea.addEventListener("input", saveNotes);
}

// --- Ticker Logic ---
function updateTicker() {
  chrome.runtime.sendMessage({ action: "FETCH_CRYPTO" }, (response) => {
    if (chrome.runtime.lastError) {
      const row = tickerContainer.querySelector(".ticker-row");
      if (row) row.innerHTML = '<span style="opacity:0.5;font-size:12px">Connecting...</span>';
      return;
    }
    if (response && response.success) {
      renderTicker(response.data);
    } else {
      const row = tickerContainer.querySelector(".ticker-row");
      if (row) row.innerHTML = '<span style="opacity:0.5;font-size:12px">Market Offline</span>';
    }
  });
}

function renderTicker(data) {
  const assets = [
    { id: "bitcoin", name: "BTC" },
    { id: "ethereum", name: "ETH" },
    { id: "solana", name: "SOL" },
  ];

  const frag = document.createDocumentFragment();
  assets.forEach((asset) => {
    if (data[asset.id]) {
      const usd = data[asset.id].usd;
      const row = document.createElement("div");
      row.className = "ticker-row";

      const sym = document.createElement("span");
      sym.className = "ticker-symbol";
      sym.textContent = asset.name;

      const price = document.createElement("span");
      price.className = "ticker-price";
      price.textContent = "$" + usd.toLocaleString();

      row.appendChild(sym);
      row.appendChild(price);
      frag.appendChild(row);
    }
  });

  tickerContainer.innerHTML = "";
  tickerContainer.appendChild(frag);
}

// --- Project Logic ---
function renderProjects() {
  const frag = document.createDocumentFragment();
  projects.forEach((proj, index) => {
    const item = document.createElement("div");
    item.className = "project-item";
    item.onclick = () => { window.location.href = proj.url; };

    let domain = "github.com";
    try { domain = new URL(proj.url).hostname; } catch (_) { }

    const iconWrap = document.createElement("div");
    iconWrap.className = "project-icon";
    const img = document.createElement("img");
    img.src = `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    img.loading = "lazy";
    img.onerror = () => { img.src = "https://github.githubassets.com/favicons/favicon.png"; };
    iconWrap.appendChild(img);

    const nameEl = document.createElement("div");
    nameEl.className = "project-name";
    nameEl.textContent = proj.name;

    const delBtn = document.createElement("button");
    delBtn.className = "project-delete";
    delBtn.title = "Remove";
    delBtn.textContent = "×";
    delBtn.onclick = (e) => {
      e.stopPropagation();
      deleteProject(index);
    };

    item.appendChild(iconWrap);
    item.appendChild(nameEl);
    item.appendChild(delBtn);
    frag.appendChild(item);
  });

  projectList.innerHTML = "";
  projectList.appendChild(frag);
}

function saveProject() {
  const name = projectNameInput.value.trim();
  let url = projectUrlInput.value.trim();
  if (!name || !url) return;
  if (!url.startsWith("http://") && !url.startsWith("https://")) url = "https://" + url;
  projects.push({ name, url });
  saveData("projects", projects);
  renderProjects();
  closeProjectModal();
}

function deleteProject(index) {
  projects.splice(index, 1);
  saveData("projects", projects);
  renderProjects();
}

function openProjectModal() {
  projectNameInput.value = "";
  projectUrlInput.value = "";
  projectModal.classList.remove("hidden");
  projectNameInput.focus();
}

function closeProjectModal() {
  projectModal.classList.add("hidden");
}

if (projectToggleBtn) {
  projectToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    projectContainer.classList.toggle("hidden");
    if (!projectContainer.classList.contains("hidden")) {
      notesContainer.classList.add("hidden");
      const todoContainer = document.getElementById("todoContainer");
      if (todoContainer) todoContainer.classList.add("hidden");
    }
  });
  projectContainer.addEventListener("click", (e) => e.stopPropagation());
}

window.addEventListener("click", (e) => {
  if (
    projectContainer &&
    !projectContainer.classList.contains("hidden") &&
    !projectContainer.contains(e.target) &&
    e.target !== projectToggleBtn
  ) {
    projectContainer.classList.add("hidden");
  }
});

if (addProjectBtnMain) {
  addProjectBtnMain.addEventListener("click", (e) => {
    e.stopPropagation();
    openProjectModal();
  });
}

if (saveProjectBtn) saveProjectBtn.addEventListener("click", saveProject);
if (cancelProjectBtn) cancelProjectBtn.addEventListener("click", closeProjectModal);
if (projectModal) {
  projectModal.addEventListener("click", (e) => {
    if (e.target === projectModal) closeProjectModal();
  });
}

// --- Todo Logic ---
const todoToggleBtn = document.getElementById("todoToggleBtn");
const todoContainer = document.getElementById("todoContainer");
const todoInput = document.getElementById("todoInput");
const addTodoBtn = document.getElementById("addTodoBtn");
const todoList = document.getElementById("todoList");

const onProgressList = document.getElementById("onProgressList");
const onProgressSection = document.getElementById("onProgressSection");
const onProgressCount = document.getElementById("onProgressCount");
const onProgressChevron = document.getElementById("onProgressChevron");
const onProgressToggleBtn = document.getElementById("onProgressToggleBtn");

const completedList = document.getElementById("completedList");
const completedSection = document.getElementById("completedSection");
const completedCount = document.getElementById("completedCount");
const completedChevron = document.getElementById("completedChevron");
const completedToggleBtn = document.getElementById("completedToggleBtn");

// Track collapse state (default: expanded)
let completedCollapsed = false;
let onProgressCollapsed = false;

if (onProgressToggleBtn) {
  onProgressToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    onProgressCollapsed = !onProgressCollapsed;
    if (onProgressCollapsed) {
      onProgressList.classList.add("hidden");
      onProgressChevron.textContent = "▸";
    } else {
      onProgressList.classList.remove("hidden");
      onProgressChevron.textContent = "▾";
    }
  });
}

// Setup completed section toggle
if (completedToggleBtn) {
  completedToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    completedCollapsed = !completedCollapsed;
    if (completedCollapsed) {
      completedList.classList.add("hidden");
      completedChevron.textContent = "▸";
      completedChevron.style.transform = "";
    } else {
      completedList.classList.remove("hidden");
      completedChevron.textContent = "▾";
      completedChevron.style.transform = "";
    }
  });
}

function buildTodoItem(todo, index) {
  const item = document.createElement("div");
  item.className = "todo-item";
  item.style.position = "relative";

  const status = todo.status || (todo.completed ? "completed" : "pending");

  if (status === "completed") item.classList.add("completed");

  if (status === "pending") {
    item.draggable = true;
    item.dataset.index = index;

    item.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/plain", index);
      setTimeout(() => item.classList.add("dragging"), 0);
    });

    item.addEventListener("dragend", () => {
      item.classList.remove("dragging");

      todoList.querySelectorAll(".todo-item").forEach((el) => {
        el.style.borderTop = "";
        el.style.borderBottom = "";
      });
    });

    item.addEventListener("dragover", (e) => {
      e.preventDefault();

      const rect = item.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;

      if (e.clientY < mid) {
        item.style.borderTop = "2px solid rgba(255,255,255,0.3)";
        item.style.borderBottom = "";
      } else {
        item.style.borderBottom = "2px solid rgba(255,255,255,0.3)";
        item.style.borderTop = "";
      }
    });

    item.addEventListener("dragleave", () => {
      item.style.borderTop = "";
      item.style.borderBottom = "";
    });

    item.addEventListener("drop", (e) => {
      e.preventDefault();

      item.style.borderTop = "";
      item.style.borderBottom = "";

      const draggedIdx = parseInt(e.dataTransfer.getData("text/plain"), 10);
      let targetIdx = index;

      const rect = item.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;

      if (e.clientY >= mid) targetIdx++;
      if (draggedIdx < targetIdx) targetIdx--;

      if (draggedIdx !== targetIdx && !isNaN(draggedIdx)) {
        const [movedTodo] = todos.splice(draggedIdx, 1);
        todos.splice(targetIdx, 0, movedTodo);
        saveData("todos", todos);
        renderTodos();
      }
    });
  }

  const statusBtn = document.createElement("button");
  statusBtn.className = "todo-status-btn";
  statusBtn.dataset.status = status;

  const dropdown = document.createElement("div");
  dropdown.className = "status-dropdown hidden";

  const setStatus = (newStatus) => {
    todos[index].status = newStatus;
    todos[index].completed = newStatus === "completed";
    todos[index].updatedAt = Date.now();

    const [movedItem] = todos.splice(index, 1);

    if (newStatus === "completed") {
      const firstCompletedIdx = todos.findIndex(
        (t) => (t.status || (t.completed ? "completed" : "pending")) === "completed"
      );

      if (firstCompletedIdx === -1) todos.push(movedItem);
      else todos.splice(firstCompletedIdx, 0, movedItem);
    } else if (newStatus === "progress") {
      const firstProgressIdx = todos.findIndex(
        (t) => (t.status || (t.completed ? "completed" : "pending")) === "progress"
      );

      if (firstProgressIdx === -1) {
        const firstCompletedIdx = todos.findIndex(
          (t) => (t.status || (t.completed ? "completed" : "pending")) === "completed"
        );

        if (firstCompletedIdx === -1) todos.push(movedItem);
        else todos.splice(firstCompletedIdx, 0, movedItem);
      } else {
        todos.splice(firstProgressIdx, 0, movedItem);
      }
    } else {
      const firstNonPendingIdx = todos.findIndex(
        (t) => (t.status || (t.completed ? "completed" : "pending")) !== "pending"
      );

      if (firstNonPendingIdx === -1) todos.push(movedItem);
      else todos.splice(firstNonPendingIdx, 0, movedItem);
    }

    saveData("todos", todos);
    renderTodos();
  };

  const optPending = document.createElement("button");
  optPending.textContent = "Pending";
  optPending.onclick = (e) => {
    e.stopPropagation();
    setStatus("pending");
  };

  const optProgress = document.createElement("button");
  optProgress.textContent = "On Progress";
  optProgress.onclick = (e) => {
    e.stopPropagation();
    setStatus("progress");
  };

  const optCompleted = document.createElement("button");
  optCompleted.textContent = "Done";
  optCompleted.onclick = (e) => {
    e.stopPropagation();
    setStatus("completed");
  };

  dropdown.appendChild(optPending);
  dropdown.appendChild(optProgress);
  dropdown.appendChild(optCompleted);

  statusBtn.onclick = (e) => {
    e.stopPropagation();

    document.querySelectorAll(".status-dropdown").forEach((d) => {
      if (d !== dropdown) d.classList.add("hidden");
    });

    dropdown.classList.toggle("hidden");
  };

  const text = document.createElement("span");
  text.className = "todo-text";
  text.textContent = todo.text;

  const delBtn = document.createElement("button");
  delBtn.className = "todo-delete";
  delBtn.title = "Remove";
  delBtn.innerHTML = "×";

  delBtn.onclick = () => {
    todos.splice(index, 1);
    saveData("todos", todos);
    renderTodos();
  };

  // Move this task over to the Pomodoro list.
  const moveBtn = document.createElement("button");
  moveBtn.className = "todo-move";
  moveBtn.title = "Move to Pomodoro";
  moveBtn.textContent = "+";
  moveBtn.style.color = "rgba(234, 225, 225, 0.7)";

  moveBtn.onclick = (e) => {
    e.stopPropagation();

    if (!window.Pomodoro) return;

    // Pastikan Todo memiliki ID permanen untuk sinkronisasi.
    if (!todo.id) {
      todo.id = `todo_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    }

    // Simpan ID permanen lebih dulu, supaya sinkronisasi Done selalu menemukan Todo ini.
    todo.status = "pomodoro";
    todo.completed = false;
    saveData("todos", todos);

    window.Pomodoro.addTask(todo.text, null, todo.id).then(() => {
      renderTodos();
    });
  };

  item.appendChild(statusBtn);
  item.appendChild(dropdown);
  item.appendChild(text);

  if (status !== "completed") item.appendChild(moveBtn);

  item.appendChild(delBtn);

  return item;
}


function renderTodos() {
  if (!todoList) return;

  const activeFrag = document.createDocumentFragment();
  const progressFrag = document.createDocumentFragment();
  const completedFrag = document.createDocumentFragment();

  let progressItemCount = 0;
  let completedItemCount = 0;
  let lastPendingIndex = -1;

  todos.forEach((todo, index) => {
    if (todo.status === "pomodoro") return;
    const status = todo.status || (todo.completed ? "completed" : "pending");

    // Task yang sedang dikerjakan di Pomodoro tetap tersimpan,
    // tetapi tidak ditampilkan pada daftar Todo.
    if (status === "pomodoro") return;

    const item = buildTodoItem(todo, index);

    if (status === "completed") {
      completedFrag.appendChild(item);
      completedItemCount++;
    } else if (status === "progress") {
      progressFrag.appendChild(item);
      progressItemCount++;
    } else {
      activeFrag.appendChild(createInsertGap(index, insertTodoOpts));
      activeFrag.appendChild(item);
      lastPendingIndex = index;
    }
  });

  if (lastPendingIndex >= 0) {
    activeFrag.appendChild(createInsertGap(lastPendingIndex + 1, insertTodoOpts));
  }

  todoList.innerHTML = "";
  todoList.appendChild(activeFrag);

  if (onProgressList) {
    onProgressList.innerHTML = "";
    onProgressList.appendChild(progressFrag);
  }

  if (completedList) {
    completedList.innerHTML = "";
    completedList.appendChild(completedFrag);
  }

  if (onProgressSection) {
    if (progressItemCount > 0) {
      onProgressSection.classList.remove("hidden");

      if (onProgressCount) onProgressCount.textContent = progressItemCount;

      if (onProgressCollapsed) {
        onProgressList.classList.add("hidden");
        if (onProgressChevron) onProgressChevron.textContent = "▸";
      } else {
        onProgressList.classList.remove("hidden");
        if (onProgressChevron) onProgressChevron.textContent = "▾";
      }
    } else {
      onProgressSection.classList.add("hidden");
    }
  }

  if (completedSection) {
    if (completedItemCount > 0) {
      completedSection.classList.remove("hidden");

      if (completedCount) completedCount.textContent = completedItemCount;

      if (completedCollapsed) {
        completedList.classList.add("hidden");
        if (completedChevron) completedChevron.textContent = "▸";
      } else {
        completedList.classList.remove("hidden");
        if (completedChevron) completedChevron.textContent = "▾";
      }
    } else {
      completedSection.classList.add("hidden");
    }
  }
}
// Sinkronisasi tampilan Todo ketika Pomodoro memperbarui storage.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.todos) return;

  const updatedTodos = changes.todos.newValue;

  todos = Array.isArray(updatedTodos) ? updatedTodos : [];

  renderTodos();
});
function addTodo() {
  const text = todoInput.value.trim();
  if (!text) return;
  todos.push({ text, status: 'pending', completed: false, completedAt: null });
  saveData("todos", todos);
  todoInput.value = "";
  renderTodos();
}

if (addTodoBtn) {
  addTodoBtn.addEventListener("click", addTodo);
}
if (todoInput) {
  todoInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      addTodo();
    }
  });
}

if (todoToggleBtn) {
  todoToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    todoContainer.classList.toggle("hidden");
    if (!todoContainer.classList.contains("hidden")) {
      todoInput.focus();
      if (notesContainer) notesContainer.classList.add("hidden");
      if (projectContainer) projectContainer.classList.add("hidden");
    }
  });
  todoContainer.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!e.target.closest('.todo-status-btn') && !e.target.closest('.status-dropdown')) {
      document.querySelectorAll(".status-dropdown").forEach(d => d.classList.add("hidden"));
    }
  });
}

window.addEventListener("click", (e) => {
  if (todoContainer && !todoContainer.classList.contains("hidden") && !todoContainer.contains(e.target) && e.target !== todoToggleBtn) {
    todoContainer.classList.add("hidden");
  }

  if (!e.target.closest('.todo-status-btn') && !e.target.closest('.status-dropdown')) {
    document.querySelectorAll(".status-dropdown").forEach(d => d.classList.add("hidden"));
  }
});

// --- "+" between tasks: insert a new task at a given position ---
// opts: { withMinutes, placeholder, onSubmit(text, minutes, index) }
// Used by both the To-Do list and the Pomodoro list.
const insertTodoOpts = {
  placeholder: "New task here...",
  onSubmit(text, _minutes, index) {
    todos.splice(index, 0, { text, status: 'pending', completed: false, completedAt: null });
    saveData("todos", todos);
    renderTodos();
  },
};

function createInsertGap(index, opts) {
  const gap = document.createElement("div");
  gap.className = "insert-gap";

  const hit = document.createElement("button");
  hit.type = "button";
  hit.className = "insert-hit";
  hit.title = "Insert task here";
  hit.innerHTML = '<span class="insert-line"></span><span class="insert-plus">+</span>';
  gap.appendChild(hit);

  const close = () => {
    gap.classList.remove("open");
    gap.textContent = "";
    gap.appendChild(hit);
  };

  hit.addEventListener("click", (e) => {
    e.stopPropagation();
    gap.classList.add("open");
    gap.textContent = "";

    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = opts.placeholder || "New task...";
    input.autocomplete = "off";

    let mins = null;
    if (opts.withMinutes) {
      mins = document.createElement("input");
      mins.type = "number";
      mins.min = "1";
      mins.max = "600";
      mins.placeholder = "min";
      mins.className = "insert-min";
      mins.title = "Duration in minutes (optional)";
    }

    const submit = () => {
      const text = input.value.trim();
      if (!text) { close(); return; }
      const m = mins ? parseInt(mins.value, 10) : NaN;
      opts.onSubmit(text, m > 0 ? m : null, index);
    };
    const onKey = (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); submit(); }
      else if (ev.key === "Escape") { ev.stopPropagation(); close(); }
    };
    input.addEventListener("keydown", onKey);
    if (mins) mins.addEventListener("keydown", onKey);

    // Closing when focus leaves with nothing typed
    gap.addEventListener("focusout", () => {
      setTimeout(() => {
        if (gap.classList.contains("open") && !gap.contains(document.activeElement) && !input.value.trim()) close();
      }, 0);
    });

    gap.appendChild(input);
    if (mins) gap.appendChild(mins);
    input.focus();
  });

  return gap;
}