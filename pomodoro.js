// ============================================================
// pomodoro.js — Pomodoro list, clock/timer card, GMT selector,
// and long-press drag reordering of the widget buttons.
// Loaded after newtab.js (uses saveData / createInsertGap from it).
// ============================================================
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const DEFAULT_TITLE = document.title;

  const store = (key, val) => {
    if (typeof saveData === "function") saveData(key, val);
    else chrome.storage.local.set({ [key]: val });
  };

  let tasks = [];
  let active = null;
  let gmtHours = 7;
  let notice = null;

  const KEYS = ["pomodoro", "pomo_state", "gmt_offset", "widget_order"];
  const readBackup = (k) => {
    try {
      const v = localStorage.getItem(k + "_backup");
      return v == null ? undefined : JSON.parse(v);
    } catch (_) {
      return undefined;
    }
  };

  const loaded = new Promise((resolve) => {
    chrome.storage.local.get(KEYS, (r) => {
      r = r || {};
      KEYS.forEach((k) => {
        if (r[k] === undefined) {
          const b = readBackup(k);
          if (b !== undefined) r[k] = b;
        }
      });
      resolve(r);
    });
  });

  const row = $("widgetRow");

  function applyOrder(order) {
    if (!Array.isArray(order)) return;
    const map = {};
    [...row.children].forEach((w) => {
      map[w.dataset.widget] = w;
    });
    order.forEach((id) => {
      if (map[id]) {
        row.appendChild(map[id]);
        delete map[id];
      }
    });
    Object.values(map).forEach((w) => row.appendChild(w));
  }

  function closeAllPanels() {
    ["pomodoroContainer", "projectContainer", "todoContainer", "notesContainer"].forEach((id) => {
      const el = $(id);
      if (el) el.classList.add("hidden");
    });
  }

  (function initReorder() {
    const LONG_PRESS = 350;
    let press = null;
    let timer = null;
    let drag = null;
    let suppressClick = false;

    row.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const btn = e.target.closest(".widget-wrapper > .text-btn");
      if (!btn) return;

      press = {
        x: e.clientX,
        y: e.clientY,
        btn,
        wrap: btn.parentElement,
        id: e.pointerId,
      };

      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!press) return;
        drag = { wrap: press.wrap };
        drag.wrap.classList.add("reordering");
        row.classList.add("is-reordering");
        try {
          press.btn.setPointerCapture(press.id);
        } catch (_) { }
        closeAllPanels();
      }, LONG_PRESS);
    });

    row.addEventListener("pointermove", (e) => {
      if (drag) {
        const others = [...row.children].filter((w) => w !== drag.wrap);
        let n = 0;

        others.forEach((w) => {
          const r = w.getBoundingClientRect();
          if (e.clientX > r.left + r.width / 2) n++;
        });

        const ref = others[n] || null;
        if (ref !== drag.wrap.nextSibling) row.insertBefore(drag.wrap, ref);
      } else if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
        clearTimeout(timer);
        press = null;
      }
    });

    const end = () => {
      clearTimeout(timer);

      if (drag) {
        drag.wrap.classList.remove("reordering");
        row.classList.remove("is-reordering");
        store("widget_order", [...row.children].map((w) => w.dataset.widget));
        drag = null;
        suppressClick = true;
        setTimeout(() => {
          suppressClick = false;
        }, 120);
      }

      press = null;
    };

    row.addEventListener("pointerup", end);
    row.addEventListener("pointercancel", end);

    row.addEventListener("click", (e) => {
      if (suppressClick) {
        e.stopPropagation();
        e.preventDefault();
        suppressClick = false;
      }
    }, true);
  })();

  const ZONES = [-12, -11, -10, -9.5, -9, -8, -7, -6, -5, -4, -3.5, -3, -2, -1, 0, 1, 2, 3, 3.5, 4, 4.5, 5, 5.5, 5.75, 6, 6.5, 7, 8, 8.75, 9, 9.5, 10, 10.5, 11, 12, 12.75, 13, 14];
  const ZONE_NAMES = { 0: "UTC", 7: "WIB", 8: "WITA", 9: "WIT" };

  function gmtText(h) {
    const sign = h < 0 ? "-" : "+";
    const a = Math.abs(h);
    const hh = Math.floor(a);
    const mm = Math.round((a - hh) * 60);
    return "GMT" + sign + hh + (mm ? ":" + pad(mm) : "");
  }

  const gmtSelect = $("gmtSelect");

  ZONES.forEach((h) => {
    const o = document.createElement("option");
    o.value = String(h);
    o.textContent = gmtText(h) + (ZONE_NAMES[h] ? " · " + ZONE_NAMES[h] : "");
    gmtSelect.appendChild(o);
  });

  gmtSelect.addEventListener("change", () => {
    gmtHours = parseFloat(gmtSelect.value);
    store("gmt_offset", gmtHours);
    updateClock();
  });

  function fmtDuration(ms, up) {
    const s = Math.max(0, up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)} ` : `${pad(m)}:${pad(sec)} `;
  }

  const elapsedMs = () => (
    active
      ? active.acc + (active.runStart ? Date.now() - active.runStart : 0)
      : 0
  );

  function updateClock() {
    const now = Date.now();
    const shifted = new Date(now + gmtHours * 3600000);
    const hm = `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
    const hms = `${hm}:${pad(shifted.getUTCSeconds())} `;
    const zoneLabel = (ZONE_NAMES[gmtHours] ? ZONE_NAMES[gmtHours] + " · " : "") + gmtText(gmtHours);
    const card = $("clockCard");
    const bar = $("timerBar");
    const controls = $("timerControls");

    if (notice && now > notice.until) {
      notice = null;
      card.classList.remove("alert");
    }

    if (active) {
      const task = tasks.find((t) => t.id === active.taskId);
      const el = elapsedMs();
      const paused = !active.runStart;
      let text;

      if (active.total != null) {
        const remaining = active.total - el;
        if (remaining <= 0) {
          finishTimer();
          return;
        }

        text = fmtDuration(remaining, false);
        bar.classList.remove("hidden");
        $("timerBarFill").style.width = Math.min(100, (el / active.total) * 100) + "%";
      } else {
        text = fmtDuration(el, true);
        bar.classList.add("hidden");
      }

      card.classList.add("timing");
      controls.classList.remove("hidden");
      $("timerPause").textContent = paused ? "Resume" : "Pause";
      $("clockLabel").textContent = "" + (task ? task.text : "Pomodoro");
      $("clockTime").textContent = text;
      $("clockSub").textContent = `${paused ? "Paused" : active.total != null ? "Focus" : "Stopwatch"} · now ${hm} ${gmtText(gmtHours)} `;
      document.title = `${text} · ${task ? task.text : "Pomodoro"} `;
      return;
    }

    card.classList.remove("timing");
    controls.classList.add("hidden");
    bar.classList.add("hidden");
    document.title = DEFAULT_TITLE;

    if (notice) {
      $("clockLabel").textContent = notice.label;
      $("clockTime").textContent = hms;
      $("clockSub").textContent = notice.sub;
    } else {
      $("clockLabel").textContent = zoneLabel;
      $("clockTime").textContent = hms;
      $("clockSub").textContent = shifted.toLocaleDateString("en-GB", {
        timeZone: "UTC",
        weekday: "long",
        day: "numeric",
        month: "long",
      });
    }
  }

  const saveTasks = () => store("pomodoro", tasks);
  const saveState = () => store("pomo_state", active);

  function addTaskAt(index, text, minutes, todoId = null) {
    tasks.splice(index, 0, {
      id: uid(),
      text,
      minutes: minutes || null,
      status: "pending",
      completedAt: null,
      todoId: todoId || null,
    });

    saveTasks();
    renderPomodoro();
  }

  function addTaskToEnd(text, minutes, todoId = null) {
    addTaskAt(tasks.length, text, minutes, todoId);
  }

  // Sinkronisasi status task Pomodoro dengan Todo asal.
  // - Cari Todo lewat id; kalau id hilang/tidak ada, cari lewat teks (status "pomodoro").
  // - Baca dari chrome.storage, lalu localStorage backup, lalu memori halaman.
  // - Task yang dibuat langsung di Pomodoro (tanpa Todo asal) otomatis dibuatkan
  //   entri baru di Completed saat di-Done, supaya tidak hilang.
  function syncLinkedTodo(task, status, completedAt = null) {
    if (!task) return;

    chrome.storage.local.get("todos", (result) => {
      let list = result && Array.isArray(result.todos) ? result.todos : null;

      if (!list) {
        const b = readBackup("todos");
        if (Array.isArray(b)) list = b;
      }
      if (!list && typeof todos !== "undefined" && Array.isArray(todos)) {
        list = todos.slice();
      }
      if (!list) list = [];

      const statusOf = (t) => t.status || (t.completed ? "completed" : "pending");

      let index = -1;
      if (task.todoId) index = list.findIndex((t) => t && t.id === task.todoId);
      if (index === -1) {
        index = list.findIndex((t) => t && t.status === "pomodoro" && t.text === task.text);
      }

      let linked;

      if (index === -1) {
        // Todo asalnya sudah dihapus user -> jangan dibuat ulang.
        if (task.todoId || status !== "completed") return;

        linked = {
          id: "todo_" + uid(),
          text: task.text,
          status: "pending",
          completed: false,
          completedAt: null,
        };
      } else {
        [linked] = list.splice(index, 1);
      }

      if (!linked.id) linked.id = task.todoId || "todo_" + uid();

      linked.status = status;
      linked.completed = status === "completed";
      linked.completedAt = status === "completed" ? (completedAt || Date.now()) : null;
      linked.updatedAt = Date.now();

      if (status === "completed") {
        // Paling atas kelompok Completed (sama seperti Done langsung dari To-Do).
        const fc = list.findIndex((t) => t && statusOf(t) === "completed");
        if (fc === -1) list.push(linked);
        else list.splice(fc, 0, linked);
      } else {
        // Kembali ke kelompok pending (sebelum item non-pending pertama).
        const fn = list.findIndex((t) => t && statusOf(t) !== "pending");
        if (fn === -1) list.push(linked);
        else list.splice(fn, 0, linked);
      }

      store("todos", list);
    });
  }

  function startTask(id) {
    if (window.primeAudio) window.primeAudio();

    const t = tasks.find((x) => x.id === id);
    if (!t || t.status === "completed") return;

    active = {
      taskId: id,
      total: t.minutes ? t.minutes * 60000 : null,
      acc: 0,
      runStart: Date.now(),
    };

    notice = null;
    $("clockCard").classList.remove("alert");
    saveState();
    renderPomodoro();
    updateClock();
  }

  function togglePause() {
    if (!active) return;

    if (active.runStart) {
      active.acc += Date.now() - active.runStart;
      active.runStart = null;
    } else {
      active.runStart = Date.now();
    }

    saveState();
    renderPomodoro();
    updateClock();
  }

  function stopTimer() {
    if (!active) return;

    active = null;
    saveState();
    renderPomodoro();
    updateClock();
  }

  function completeTask(id) {
    const i = tasks.findIndex((t) => t.id === id);
    if (i < 0) return;

    // Task selesai: dihapus dari Pomodoro dan dipindah ke Completed di To-Do.
    const [t] = tasks.splice(i, 1);
    const doneAt = Date.now();

    if (active && active.taskId === id) {
      active = null;
      saveState();
    }

    saveTasks();
    syncLinkedTodo(t, "completed", doneAt);
    renderPomodoro();
    updateClock();
  }

  function deleteTask(id) {
    const i = tasks.findIndex((t) => t.id === id);
    if (i < 0) return;

    const [removedTask] = tasks.splice(i, 1);

    if (active && active.taskId === id) {
      active = null;
      saveState();
    }

    saveTasks();
    syncLinkedTodo(removedTask, "pending");
    renderPomodoro();
    updateClock();
  }

  function setMinutes(id, minutes) {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;

    t.minutes = minutes > 0 ? Math.round(minutes) : null;

    if (active && active.taskId === id) {
      active.total = t.minutes ? t.minutes * 60000 : null;
      saveState();
    }

    saveTasks();
    renderPomodoro();
    updateClock();
  }

  function finishTimer() {
    const a = active;
    if (!a) return;

    active = null;

    chrome.storage.local.get("pomo_state", (r) => {
      const s = r && r.pomo_state;
      const mine = s
        && s.taskId === a.taskId
        && s.runStart === a.runStart
        && s.total === a.total;

      if (!mine) {
        active = s || null;
        renderPomodoro();
        updateClock();
        return;
      }

      const i = tasks.findIndex((t) => t.id === a.taskId);

      if (i >= 0) {
        const [t] = tasks.splice(i, 1);
        syncLinkedTodo(t, "completed", Date.now());
      }

      saveTasks();
      store("pomo_state", null);

      const next = tasks[0];

      notice = {
        until: Date.now() + 12000,
        label: "⏰ Time's up!",
        sub: next ? "Next: " + next.text : "All done — nice work 🎉",
      };

      $("clockCard").classList.add("alert");
      if (window.playBeep) window.playBeep();

      renderPomodoro();
      updateClock();
    });
  }

  const listEl = $("pomoList");

  const insertOpts = {
    withMinutes: true,
    placeholder: "New task here...",
    onSubmit: (text, minutes, index) => addTaskAt(index, text, minutes),
  };

  function buildItem(task, index) {
    const running = !!active && active.taskId === task.id;
    const paused = running && !active.runStart;

    const item = document.createElement("div");
    item.className = "todo-item pomo-item"
      + (running ? " running" : "");

    const btn = document.createElement("button");
    btn.className = "pomo-play";
    btn.type = "button";

    if (running) {
      btn.textContent = paused ? "▶" : "❚❚";
      btn.title = paused ? "Resume" : "Pause";
      btn.onclick = (e) => {
        e.stopPropagation();
        togglePause();
      };
    } else {
      btn.textContent = "▶";
      btn.title = "Start";
      btn.onclick = (e) => {
        e.stopPropagation();
        startTask(task.id);
      };
    }

    const text = document.createElement("span");
    text.className = "todo-text";
    text.textContent = task.text;

    item.appendChild(btn);
    item.appendChild(text);

    {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "pomo-chip" + (task.minutes ? "" : " empty");
      chip.textContent = task.minutes ? task.minutes + "m" : "+ time";
      chip.title = "Set duration in minutes (optional)";

      chip.onclick = (e) => {
        e.stopPropagation();

        const inp = document.createElement("input");
        inp.type = "number";
        inp.min = "1";
        inp.max = "600";
        inp.className = "pomo-chip-input";
        inp.placeholder = "min";
        inp.value = task.minutes || "";

        item.draggable = false;

        let finished = false;

        const commit = (save) => {
          if (finished) return;
          finished = true;

          if (save) setMinutes(task.id, parseInt(inp.value, 10));
          else renderPomodoro();
        };

        inp.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            commit(true);
          } else if (ev.key === "Escape") {
            ev.stopPropagation();
            commit(false);
          }
        });

        inp.addEventListener("blur", () => commit(true));

        chip.replaceWith(inp);
        inp.focus();
        inp.select();
      };

      item.appendChild(chip);
    }

    const del = document.createElement("button");
    del.className = "todo-delete";
    del.title = "Remove";
    del.textContent = "×";
    del.onclick = (e) => {
      e.stopPropagation();
      deleteTask(task.id);
    };
    item.appendChild(del);

    {
      item.draggable = true;

      item.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("application/x-pomo", String(index));
        e.dataTransfer.effectAllowed = "move";
        setTimeout(() => item.classList.add("dragging"), 0);
      });

      item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        listEl.querySelectorAll(".todo-item").forEach((el) => {
          el.style.borderTop = "";
          el.style.borderBottom = "";
        });
      });

      item.addEventListener("dragover", (e) => {
        if (!e.dataTransfer.types.includes("application/x-pomo")) return;

        e.preventDefault();
        const r = item.getBoundingClientRect();
        const before = e.clientY < r.top + r.height / 2;

        item.style.borderTop = before ? "2px solid rgba(255,255,255,0.3)" : "";
        item.style.borderBottom = before ? "" : "2px solid rgba(255,255,255,0.3)";
      });

      item.addEventListener("dragleave", () => {
        item.style.borderTop = "";
        item.style.borderBottom = "";
      });

      item.addEventListener("drop", (e) => {
        const raw = e.dataTransfer.getData("application/x-pomo");
        if (raw === "") return;

        e.preventDefault();
        item.style.borderTop = "";
        item.style.borderBottom = "";

        const from = parseInt(raw, 10);
        let to = index;
        const r = item.getBoundingClientRect();

        if (e.clientY >= r.top + r.height / 2) to++;
        if (from < to) to--;

        if (!isNaN(from) && from !== to) {
          const [moved] = tasks.splice(from, 1);
          tasks.splice(to, 0, moved);
          saveTasks();
          renderPomodoro();
        }
      });
    }

    return item;
  }

  function renderPomodoro() {
    const frag = document.createDocumentFragment();

    tasks.forEach((task, i) => {
      frag.appendChild(createInsertGap(i, insertOpts));
      frag.appendChild(buildItem(task, i));
    });

    if (tasks.length) {
      frag.appendChild(createInsertGap(tasks.length, insertOpts));
    }

    listEl.innerHTML = "";
    listEl.appendChild(frag);
  }

  const toggleBtn = $("pomodoroToggleBtn");
  const container = $("pomodoroContainer");

  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    container.classList.toggle("hidden");

    if (!container.classList.contains("hidden")) {
      ["notesContainer", "projectContainer", "todoContainer"].forEach((id) => {
        const el = $(id);
        if (el) el.classList.add("hidden");
      });

      $("pomoInput").focus();
    }
  });

  container.addEventListener("click", (e) => e.stopPropagation());

  window.addEventListener("click", (e) => {
    if (!container.classList.contains("hidden")
      && !container.contains(e.target)
      && e.target !== toggleBtn) {
      container.classList.add("hidden");
    }
  });

  ["notesToggleBtn", "projectToggleBtn", "todoToggleBtn"].forEach((id) => {
    const b = $(id);
    if (b) b.addEventListener("click", () => container.classList.add("hidden"));
  });

  const pomoInput = $("pomoInput");
  const pomoMinutes = $("pomoMinutes");

  function submitNew() {
    const text = pomoInput.value.trim();
    if (!text) return;

    const m = parseInt(pomoMinutes.value, 10);
    addTaskToEnd(text, m > 0 ? m : null);

    pomoInput.value = "";
    pomoMinutes.value = "";
    pomoInput.focus();
  }

  $("addPomoBtn").addEventListener("click", submitNew);

  [pomoInput, pomoMinutes].forEach((el) => {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitNew();
    });
  });

  $("timerPause").addEventListener("click", togglePause);
  $("timerStop").addEventListener("click", stopTimer);
  $("timerDone").addEventListener("click", () => {
    if (active) completeTask(active.taskId);
  });

  window.Pomodoro = {
    addTask: (text, minutes, todoId = null) =>
      loaded.then(() => {
        addTaskToEnd(text, minutes || null, todoId);
      }),
  };

  loaded.then((r) => {
    tasks = Array.isArray(r.pomodoro)
      ? r.pomodoro.filter((t) => t && t.id && t.text)
      : [];

    // Task lama berstatus completed: pindahkan ke Completed To-Do lalu buang dari Pomodoro.
    const legacyDone = tasks.filter((t) => t.status === "completed");
    if (legacyDone.length) {
      tasks = tasks.filter((t) => t.status !== "completed");
      saveTasks();
      legacyDone.reverse().forEach((t) => syncLinkedTodo(t, "completed", t.completedAt));
    }

    active = r.pomo_state && r.pomo_state.taskId ? r.pomo_state : null;

    if (typeof r.gmt_offset === "number") gmtHours = r.gmt_offset;
    if (!ZONES.includes(gmtHours)) gmtHours = 7;

    gmtSelect.value = String(gmtHours);
    applyOrder(r.widget_order);
    renderPomodoro();
    updateClock();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;

    let dirty = false;

    if (changes.pomodoro && !sameJSON(changes.pomodoro.newValue, tasks)) {
      tasks = Array.isArray(changes.pomodoro.newValue)
        ? changes.pomodoro.newValue
        : [];
      dirty = true;
    }

    if (changes.pomo_state
      && !sameJSON(changes.pomo_state.newValue || null, active)) {
      active = changes.pomo_state.newValue || null;
      dirty = true;
    }

    if (changes.gmt_offset
      && typeof changes.gmt_offset.newValue === "number"
      && changes.gmt_offset.newValue !== gmtHours) {
      gmtHours = changes.gmt_offset.newValue;
      gmtSelect.value = String(gmtHours);
      dirty = true;
    }

    if (dirty) {
      renderPomodoro();
      updateClock();
    }
  });

  setInterval(updateClock, 1000);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) updateClock();
  });

  updateClock();
})();