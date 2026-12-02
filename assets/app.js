// ============================================================================
// Web Ôn tập Pháp luật và Sở hữu trí tuệ - Main App Script (Offline-first)
// ============================================================================

const STORAGE_KEYS = {
  THEME: "plshtt_theme",
  WRONG_QUESTIONS: "plshtt_wrong_questions",
  ACTIVE_TAB: "plshtt_active_tab",
};

const CHAPTER_TITLES = {
  1: "Lý luận chung về Nhà nước",
  2: "Lý luận chung về Pháp luật",
  3: "Quy phạm pháp luật, Quan hệ pháp luật & Thực hiện pháp luật",
  4: "Vi phạm pháp luật, Trách nhiệm pháp lý & Pháp chế XHCN",
  5: "Luật Hiến pháp & Bộ máy Nhà nước CHXHCN Việt Nam",
  6: "Luật Hành chính & Phòng, chống tham nhũng",
  7: "Luật Dân sự & Thừa kế",
  8: "Luật Hình sự",
  9: "Luật Lao động & Luật Sở hữu trí tuệ",
};

const THEORY_GROUP_META = {
  slide: {
    label: "Lý thuyết tổng hợp",
    badgeClass: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  },
  outline: {
    label: "Đề cương trọng tâm",
    badgeClass: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  },
  cases: {
    label: "Bài tập tình huống",
    badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  },
};

const OPTION_KEYS = ["A", "B", "C", "D"];

const state = {
  theory: typeof THEORY_DATA !== "undefined" ? THEORY_DATA : [],
  questions:
    typeof QUESTION_BANK !== "undefined"
      ? QUESTION_BANK
      : typeof QUESTIONS_DATA !== "undefined"
      ? QUESTIONS_DATA
      : [],
  searchQuery: "",
  theoryGroup: "all", // "all" | "slide" | "outline" | "cases"

  // Tab 2: Trắc nghiệm theo chương
  chapterQuiz: {
    view: "lobby", // "lobby" | "active" | "result"
    chapter: null,
    mode: "practice", // "practice" | "test"
    shuffleQuestions: true,
    shuffleOptions: true,
    items: [], // prepared question items with possibly shuffled options
    currentIndex: 0,
    answers: {}, // { [itemIndex]: "A"|"B"|"C"|"D" }
    startedAt: 0,
    finishedAt: 0,
    resultFilter: "all", // "all" | "wrong" | "correct"
  },

  // Tab 3: Thi thử cả môn
  mockExam: {
    view: "config", // "config" | "active" | "result"
    questionCount: 40,
    durationMinutes: 30,
    shuffleOptions: true,
    items: [],
    currentIndex: 0,
    answers: {},
    flags: new Set(),
    remainingSeconds: 0,
    timerId: null,
    startedAt: 0,
    finishedAt: 0,
    resultFilter: "all", // "all" | "wrong" | "correct" | "flagged"
  },

  // Tab 4: Ôn câu hay sai
  wrongReview: {
    shuffleOptions: false,
    items: [], // prepared items for wrong questions
    answers: {}, // { [questionId]: "A"|"B"|"C"|"D" }
  },
};

// ----------------------------------------------------------------------------
// Utilities
// ----------------------------------------------------------------------------

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightText(htmlSafeText, query) {
  if (!query) return htmlSafeText;
  const regex = new RegExp(`(${escapeRegExp(query)})`, "gi");
  return htmlSafeText.replace(regex, '<mark class="search-highlight">$1</mark>');
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatTimeMMSS(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatDurationVietnamese(ms) {
  const totalSecs = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  if (mins === 0) return `${secs} giây`;
  return `${mins} phút ${secs} giây`;
}

function getChapterTitle(chapterNumber) {
  const num = Number(chapterNumber);
  if (CHAPTER_TITLES[num]) return CHAPTER_TITLES[num];
  const found = state.theory.find((ch) => Number(ch.number) === num);
  return found ? found.title : `Nội dung Chương ${chapterNumber}`;
}

/**
 * Chuẩn bị 1 câu hỏi cho bài làm (tùy chọn trộn thứ tự A/B/C/D).
 * Luôn chuẩn hóa lại nhãn hiển thị A, B, C, D và cập nhật đáp án đúng tương ứng.
 */
function prepareQuestionItem(q, shouldShuffleOptions) {
  const entries = OPTION_KEYS.filter((k) => q.options && q.options[k] !== undefined).map(
    (origKey) => ({
      origKey,
      text: q.options[origKey],
      isCorrect: origKey === q.answer,
    })
  );

  const ordered = shouldShuffleOptions ? shuffleArray(entries) : entries;
  const options = {};
  let correctKey = q.answer;

  ordered.forEach((entry, idx) => {
    const displayKey = OPTION_KEYS[idx];
    options[displayKey] = entry.text;
    if (entry.isCorrect) {
      correctKey = displayKey;
    }
  });

  return {
    id: q.id,
    chapter: q.chapter,
    question: q.question,
    options,
    answer: correctKey,
    explanation: q.explanation || "",
  };
}

/**
 * Bốc ngẫu nhiên `count` câu hỏi phân bổ đều từ tất cả các chương hiện có.
 */
function pickBalancedQuestions(allQuestions, count) {
  if (!allQuestions.length || count <= 0) return [];
  const target = Math.min(count, allQuestions.length);

  // Gom nhóm theo chương & trộn ngẫu nhiên từng chương
  const poolsByChapter = new Map();
  for (const q of allQuestions) {
    const ch = Number(q.chapter);
    if (!poolsByChapter.has(ch)) poolsByChapter.set(ch, []);
    poolsByChapter.get(ch).push(q);
  }

  const chapterKeys = Array.from(poolsByChapter.keys()).sort((a, b) => a - b);
  for (const ch of chapterKeys) {
    poolsByChapter.set(ch, shuffleArray(poolsByChapter.get(ch)));
  }

  // Rút xoay vòng từng chương để đảm bảo phân bổ đều tối đa
  const picked = [];
  let activeChapters = [...chapterKeys];
  while (picked.length < target && activeChapters.length > 0) {
    const nextActive = [];
    for (const ch of activeChapters) {
      if (picked.length >= target) break;
      const pool = poolsByChapter.get(ch);
      if (pool.length > 0) {
        picked.push(pool.pop());
        if (pool.length > 0) nextActive.push(ch);
      }
    }
    activeChapters = nextActive;
  }

  return shuffleArray(picked);
}

// ----------------------------------------------------------------------------
// LocalStorage: Quản lý danh sách câu hay sai
// ----------------------------------------------------------------------------

function getWrongQuestionIds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.WRONG_QUESTIONS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveWrongQuestionIds(ids) {
  const unique = Array.from(new Set(ids));
  localStorage.setItem(STORAGE_KEYS.WRONG_QUESTIONS, JSON.stringify(unique));
  updateWrongBadge();
}

function addWrongQuestionIds(idsToAdd) {
  if (!idsToAdd || !idsToAdd.length) return;
  const current = getWrongQuestionIds();
  saveWrongQuestionIds([...current, ...idsToAdd]);
}

function removeWrongQuestionId(idToRemove) {
  const current = getWrongQuestionIds().filter((id) => id !== idToRemove);
  saveWrongQuestionIds(current);
}

function updateWrongBadge() {
  const badge = document.getElementById("wrong-count-badge");
  if (!badge) return;
  const count = getWrongQuestionIds().length;
  badge.textContent = String(count);
  badge.classList.toggle("has-items", count > 0);
}

function updateHeaderStats() {
  const pill = document.getElementById("header-stats-pill");
  if (!pill) return;
  pill.textContent = `${state.theory.length} chuyên đề • ${state.questions.length} câu TN`;
}

// ----------------------------------------------------------------------------
// Markdown Renderer (cho Tab 1)
// ----------------------------------------------------------------------------

function renderMarkdownToHtml(md, query = "") {
  if (!md) return "";
  const blocks = md.split(/\n{2,}/);
  const htmlParts = [];

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) continue;

    const isBulletList = lines.every((l) => /^-\s+/.test(l));
    if (isBulletList) {
      const items = lines
        .map((l) => formatInlineMarkdown(l.replace(/^-\s+/, ""), query))
        .map((content) => `<li>${content}</li>`)
        .join("");
      htmlParts.push(`<ul>${items}</ul>`);
      continue;
    }

    const hasMixedBullets = lines.some((l) => /^-\s+/.test(l));
    if (hasMixedBullets) {
      let ulBuffer = [];
      const flushUl = () => {
        if (ulBuffer.length) {
          htmlParts.push(`<ul>${ulBuffer.join("")}</ul>`);
          ulBuffer = [];
        }
      };
      for (const line of lines) {
        if (/^-\s+/.test(line)) {
          ulBuffer.push(`<li>${formatInlineMarkdown(line.replace(/^-\s+/, ""), query)}</li>`);
        } else {
          flushUl();
          htmlParts.push(`<p>${formatInlineMarkdown(line, query)}</p>`);
        }
      }
      flushUl();
      continue;
    }

    htmlParts.push(`<p>${formatInlineMarkdown(lines.join(" "), query)}</p>`);
  }

  return htmlParts.join("");
}

function formatInlineMarkdown(text, query = "") {
  let safe = escapeHtml(text);
  const tokens = [];
  if (query) {
    const regex = new RegExp(`(${escapeRegExp(escapeHtml(query))})`, "gi");
    safe = safe.replace(regex, (match) => {
      const idx = tokens.push(match) - 1;
      return `@@HL_${idx}@@`;
    });
  }

  safe = safe.replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>");
  safe = safe.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  safe = safe.replace(/(^|[\s(])_([^_]+)_(?=$|[\s.,;:!?)])/g, "$1<em>$2</em>");

  if (tokens.length) {
    safe = safe.replace(/@@HL_(\d+)@@/g, (_, idx) => {
      return `<mark class="search-highlight">${tokens[Number(idx)]}</mark>`;
    });
  }

  return safe;
}

// ----------------------------------------------------------------------------
// Theme & Navigation Tabs
// ----------------------------------------------------------------------------

function initThemeToggle() {
  const btn = document.getElementById("theme-toggle");
  const label = document.getElementById("theme-toggle-label");

  const syncLabel = () => {
    const isDark = document.documentElement.classList.contains("dark");
    if (label) label.textContent = isDark ? "Sáng" : "Tối";
  };

  syncLabel();

  if (btn) {
    btn.addEventListener("click", () => {
      const isDark = document.documentElement.classList.toggle("dark");
      localStorage.setItem(STORAGE_KEYS.THEME, isDark ? "dark" : "light");
      syncLabel();
    });
  }
}

function initTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");

  const activateTab = (tabName) => {
    buttons.forEach((btn) => {
      const isMatch = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });

    panels.forEach((panel) => {
      const isMatch = panel.id === `panel-${tabName}`;
      panel.classList.toggle("hidden", !isMatch);
    });

    localStorage.setItem(STORAGE_KEYS.ACTIVE_TAB, tabName);

    // Đồng bộ lại Tab Ôn câu hay sai mỗi khi chuyển sang tab này
    if (tabName === "wrong-review") {
      syncWrongReviewItems();
      renderWrongReview();
    }
  };

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });

  const savedTab = localStorage.getItem(STORAGE_KEYS.ACTIVE_TAB);
  const validTabs = ["theory", "chapter-quiz", "mock-exam", "wrong-review"];
  activateTab(validTabs.includes(savedTab) ? savedTab : "theory");
}

// ----------------------------------------------------------------------------
// TAB 1: Tổng ôn kiến thức (Accordion + Real-time Search & Highlight)
// ----------------------------------------------------------------------------

function renderTheoryAccordion(query = "") {
  const container = document.getElementById("theory-accordion");
  const metaEl = document.getElementById("theory-search-meta");
  if (!container) return;

  const trimmed = query.trim();
  const qLower = trimmed.toLowerCase();

  if (!state.theory.length) {
    container.innerHTML = `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        Chưa có dữ liệu lý thuyết. Hãy kiểm tra file <code>data/theory.js</code>.
      </div>
    `;
    return;
  }

  let matchedChapters = 0;
  let matchedSections = 0;
  let totalOccurrences = 0;
  const searchRegex = trimmed ? new RegExp(escapeRegExp(trimmed), "gi") : null;

  const chapterCards = [];

  for (const chapter of state.theory) {
    const chGroup = chapter.group || "slide";
    if (state.theoryGroup !== "all" && chGroup !== state.theoryGroup) continue;

    const groupMeta = THEORY_GROUP_META[chGroup] || THEORY_GROUP_META.slide;
    const chapterFullTitle = `${chapter.chapterLabel}: ${chapter.title}`;
    const chapterTitleMatches = trimmed && chapterFullTitle.toLowerCase().includes(qLower);

    const visibleSections = [];
    for (const sec of chapter.sections || []) {
      const searchableContent = sec.solution
        ? `${sec.content || ""}\n${sec.solution || ""}`
        : sec.content || "";
      const secTitleMatches = trimmed && sec.title.toLowerCase().includes(qLower);
      const secContentMatches = trimmed && searchableContent.toLowerCase().includes(qLower);

      if (!trimmed || chapterTitleMatches || secTitleMatches || secContentMatches) {
        if (searchRegex) {
          totalOccurrences +=
            (sec.title.match(searchRegex) || []).length +
            (searchableContent.match(searchRegex) || []).length;
        }
        visibleSections.push(sec);
      }
    }

    if (trimmed && !visibleSections.length && !chapterTitleMatches) continue;
    if (searchRegex && chapterTitleMatches) {
      totalOccurrences += (chapterFullTitle.match(searchRegex) || []).length;
    }

    matchedChapters += 1;
    matchedSections += visibleSections.length;

    const autoOpen = Boolean(trimmed);
    const chapterTitleHtml = highlightText(escapeHtml(chapter.title), trimmed);

    const sectionsHtml = visibleSections
      .map((sec) => {
        const secTitleHtml = highlightText(escapeHtml(sec.title), trimmed);
        const secBodyHtml = renderMarkdownToHtml(sec.content, trimmed);
        const hasSolution = Boolean(sec.solution && sec.solution.trim());
        const solBodyHtml = hasSolution ? renderMarkdownToHtml(sec.solution, trimmed) : "";
        const autoOpenSol = Boolean(
          trimmed && hasSolution && sec.solution.toLowerCase().includes(qLower)
        );
        const solutionBlockHtml = hasSolution
          ? `
            <div class="mt-4 pt-3 border-t border-dashed border-slate-200 dark:border-slate-700">
              <button
                type="button"
                class="case-solution-toggle inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:text-amber-300 dark:border-amber-500/30 transition cursor-pointer"
                aria-expanded="${autoOpenSol}"
              >
                <span>${autoOpenSol ? "Ẩn hướng dẫn giải" : "Xem hướng dẫn giải"}</span>
              </button>
              <div class="case-solution-body mt-3 p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/25 ${autoOpenSol ? "" : "hidden"}">
                <div class="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 mb-2">
                  Hướng dẫn giải
                </div>
                <div class="theory-prose">${solBodyHtml}</div>
              </div>
            </div>
          `
          : "";

        return `
          <div class="section-accordion border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden ${autoOpen ? "accordion-open" : ""}">
            <button
              type="button"
              class="accordion-header section-toggle w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition cursor-pointer"
              aria-expanded="${autoOpen}"
            >
              <div class="flex items-start gap-2.5 min-w-0">
                <span class="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-bold shrink-0 mt-0.5">
                  ${sec.number}
                </span>
                <span class="text-sm sm:text-[15px] font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                  ${secTitleHtml}
                </span>
              </div>
              <svg class="accordion-chevron w-4 h-4 text-slate-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            <div class="accordion-body px-4 sm:px-5 pb-4 pt-2 border-t border-slate-200/70 dark:border-slate-800/80 bg-white dark:bg-slate-900 ${autoOpen ? "" : "hidden"}">
              <div class="theory-prose">${secBodyHtml}</div>
              ${solutionBlockHtml}
            </div>
          </div>
        `;
      })
      .join("");

    chapterCards.push(`
      <article class="chapter-accordion bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden transition ${autoOpen ? "accordion-open" : ""}">
        <button
          type="button"
          class="accordion-header chapter-toggle w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer"
          aria-expanded="${autoOpen}"
        >
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2 mb-1">
              <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-600 text-white">
                ${escapeHtml(chapter.chapterLabel)}
              </span>
              <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${groupMeta.badgeClass}">
                ${escapeHtml(groupMeta.label)}
              </span>
              <span class="text-xs text-slate-500 dark:text-slate-400">
                ${visibleSections.length} mục
              </span>
            </div>
            <h3 class="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50 leading-snug">
              ${chapterTitleHtml}
            </h3>
          </div>
          <svg class="accordion-chevron w-5 h-5 text-slate-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        <div class="accordion-body px-4 sm:px-5 pb-4 pt-1 space-y-2.5 border-t border-slate-100 dark:border-slate-800 ${autoOpen ? "" : "hidden"}">
          ${sectionsHtml}
        </div>
      </article>
    `);
  }

  container.innerHTML = chapterCards.length
    ? chapterCards.join("")
    : `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
        <p class="text-base font-semibold text-slate-700 dark:text-slate-200">
          Không tìm thấy kết quả cho "${escapeHtml(trimmed)}"
        </p>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Hãy thử từ khóa ngắn hơn hoặc kiểm tra lại dấu tiếng Việt.
        </p>
      </div>
    `;

  if (metaEl) {
    if (trimmed) {
      metaEl.classList.remove("hidden");
      metaEl.innerHTML = `Tìm thấy <strong class="text-indigo-600 dark:text-indigo-400">${totalOccurrences}</strong> vị trí khớp trong <strong>${matchedSections}</strong> mục thuộc <strong>${matchedChapters}</strong> chương.`;
    } else {
      metaEl.classList.add("hidden");
      metaEl.textContent = "";
    }
  }
}

function initTheoryInteractions() {
  const container = document.getElementById("theory-accordion");
  const searchInput = document.getElementById("theory-search");
  const clearBtn = document.getElementById("theory-search-clear");
  const expandAllBtn = document.getElementById("btn-expand-all");
  const collapseAllBtn = document.getElementById("btn-collapse-all");

  if (container) {
    container.addEventListener("click", (e) => {
      const solBtn = e.target.closest(".case-solution-toggle");
      if (solBtn) {
        const body = solBtn.parentElement.querySelector(".case-solution-body");
        if (body) {
          const isHidden = body.classList.toggle("hidden");
          solBtn.setAttribute("aria-expanded", String(!isHidden));
          const span = solBtn.querySelector("span");
          if (span) span.textContent = isHidden ? "Xem hướng dẫn giải" : "Ẩn hướng dẫn giải";
        }
        return;
      }

      const header = e.target.closest(".accordion-header");
      if (!header) return;
      const item = header.parentElement;
      const body = item.querySelector(":scope > .accordion-body");
      if (!body) return;

      const isOpen = item.classList.toggle("accordion-open");
      body.classList.toggle("hidden", !isOpen);
      header.setAttribute("aria-expanded", String(isOpen));
    });
  }

  const filterBar = document.getElementById("theory-group-filters");
  if (filterBar) {
    filterBar.addEventListener("click", (e) => {
      const btn = e.target.closest(".theory-filter-btn");
      if (!btn) return;
      const group = btn.dataset.group || "all";
      state.theoryGroup = group;

      filterBar.querySelectorAll(".theory-filter-btn").forEach((b) => {
        const isActive = b.dataset.group === group;
        b.className = isActive
          ? "theory-filter-btn active px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border border-indigo-600 bg-indigo-600 text-white transition cursor-pointer"
          : "theory-filter-btn px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer";
      });

      renderTheoryAccordion(state.searchQuery);
    });
  }

  let debounceTimer = null;
  const handleSearch = () => {
    const val = searchInput ? searchInput.value : "";
    state.searchQuery = val;
    if (clearBtn) clearBtn.classList.toggle("hidden", !val.trim());
    renderTheoryAccordion(val);
  };

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(handleSearch, 120);
    });
  }

  if (clearBtn && searchInput) {
    clearBtn.addEventListener("click", () => {
      searchInput.value = "";
      handleSearch();
      searchInput.focus();
    });
  }

  const setAllAccordions = (open) => {
    if (!container) return;
    container.querySelectorAll(".chapter-accordion, .section-accordion").forEach((item) => {
      const header = item.querySelector(":scope > .accordion-header");
      const body = item.querySelector(":scope > .accordion-body");
      item.classList.toggle("accordion-open", open);
      if (body) body.classList.toggle("hidden", !open);
      if (header) header.setAttribute("aria-expanded", String(open));
    });
  };

  if (expandAllBtn) expandAllBtn.addEventListener("click", () => setAllAccordions(true));
  if (collapseAllBtn) collapseAllBtn.addEventListener("click", () => setAllAccordions(false));
}

// ----------------------------------------------------------------------------
// Shared Review Renderer (dùng cho trang kết quả Tab 2 & Tab 3)
// ----------------------------------------------------------------------------

function renderDetailedReviewList(items, answers, filter, flagsSet = null) {
  const filtered = items
    .map((item, idx) => ({ item, idx, userAns: answers[idx] || null }))
    .filter(({ item, idx, userAns }) => {
      if (filter === "wrong") return userAns !== item.answer;
      if (filter === "correct") return userAns === item.answer;
      if (filter === "flagged") return flagsSet ? flagsSet.has(idx) : false;
      return true;
    });

  if (!filtered.length) {
    return `
      <div class="text-center py-8 text-sm text-slate-500 dark:text-slate-400">
        Không có câu hỏi nào trong bộ lọc này.
      </div>
    `;
  }

  return filtered
    .map(({ item, idx, userAns }) => {
      const isCorrect = userAns === item.answer;
      const isFlagged = flagsSet && flagsSet.has(idx);
      const statusBadge = isCorrect
        ? `<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">Đúng</span>`
        : userAns
        ? `<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">Sai</span>`
        : `<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300">Chưa làm</span>`;

      const optionsHtml = OPTION_KEYS.map((key) => {
        if (item.options[key] === undefined) return "";
        let cls = "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40";
        if (key === item.answer) {
          cls = "is-correct";
        } else if (key === userAns && userAns !== item.answer) {
          cls = "is-wrong";
        }
        return `
          <div class="quiz-option px-3.5 py-2.5 rounded-xl text-sm flex items-start gap-2.5 ${cls}">
            <span class="font-bold shrink-0">${key}.</span>
            <span class="leading-relaxed">${escapeHtml(item.options[key])}</span>
          </div>
        `;
      }).join("");

      return `
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div class="flex items-center gap-2">
              <span class="text-xs font-bold text-indigo-600 dark:text-indigo-400">Câu ${idx + 1}</span>
              <span class="text-xs text-slate-400">&bull;</span>
              <span class="text-xs text-slate-500 dark:text-slate-400">Chương ${item.chapter}</span>
              ${isFlagged ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">Đã gắn cờ</span>` : ""}
            </div>
            ${statusBadge}
          </div>
          <p class="text-sm sm:text-base font-semibold leading-relaxed mb-3.5">${escapeHtml(item.question)}</p>
          <div class="space-y-2 mb-3.5">${optionsHtml}</div>
          ${
            item.explanation
              ? `<div class="rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/20 px-4 py-3 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                   <strong class="text-indigo-700 dark:text-indigo-300">Giải thích:</strong> ${escapeHtml(item.explanation)}
                 </div>`
              : ""
          }
        </div>
      `;
    })
    .join("");
}

// ----------------------------------------------------------------------------
// TAB 2: Trắc nghiệm theo chương
// ----------------------------------------------------------------------------

function getAvailableChaptersFromBank() {
  const map = new Map();
  for (const q of state.questions) {
    const ch = Number(q.chapter);
    if (!map.has(ch)) map.set(ch, []);
    map.get(ch).push(q);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([chapter, questions]) => ({
      chapter,
      title: getChapterTitle(chapter),
      count: questions.length,
    }));
}

function startChapterQuiz(chapterNumber) {
  const cq = state.chapterQuiz;
  const rawQuestions = state.questions.filter((q) => Number(q.chapter) === Number(chapterNumber));
  if (!rawQuestions.length) return;

  const ordered = cq.shuffleQuestions ? shuffleArray(rawQuestions) : [...rawQuestions];
  cq.chapter = Number(chapterNumber);
  cq.items = ordered.map((q) => prepareQuestionItem(q, cq.shuffleOptions));
  cq.currentIndex = 0;
  cq.answers = {};
  cq.startedAt = Date.now();
  cq.finishedAt = 0;
  cq.resultFilter = "all";
  cq.view = "active";

  renderChapterQuiz();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function submitChapterQuiz() {
  const cq = state.chapterQuiz;
  cq.finishedAt = Date.now();

  // Lưu tất cả câu sai vào localStorage
  const wrongIds = [];
  cq.items.forEach((item, idx) => {
    const userAns = cq.answers[idx];
    if (userAns !== item.answer) {
      wrongIds.push(item.id);
    }
  });
  addWrongQuestionIds(wrongIds);

  cq.view = "result";
  renderChapterQuiz();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderChapterQuiz() {
  const root = document.getElementById("chapter-quiz-root");
  if (!root) return;
  const cq = state.chapterQuiz;

  if (cq.view === "lobby") {
    const chapters = getAvailableChaptersFromBank();
    const cardsHtml = chapters.length
      ? chapters
          .map(
            (ch) => `
            <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4 hover:border-indigo-400 dark:hover:border-indigo-500 transition">
              <div>
                <div class="flex items-center justify-between gap-2 mb-2">
                  <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-600 text-white">
                    Chương ${ch.chapter}
                  </span>
                  <span class="px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                    ${ch.count} câu hỏi
                  </span>
                </div>
                <h3 class="text-base font-bold leading-snug text-slate-900 dark:text-slate-50">
                  ${escapeHtml(ch.title)}
                </h3>
              </div>
              <button
                type="button"
                data-action="cq-start"
                data-chapter="${ch.chapter}"
                class="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition cursor-pointer"
              >
                Bắt đầu (${cq.mode === "practice" ? "Luyện tập" : "Kiểm tra"})
              </button>
            </div>
          `
          )
          .join("")
      : `
        <div class="col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Chưa có câu hỏi nào trong <code>QUESTION_BANK</code> (<code>data/questions.js</code>).
        </div>
      `;

    root.innerHTML = `
      <div class="mb-6">
        <h2 class="text-xl sm:text-2xl font-bold tracking-tight">Trắc nghiệm theo chương</h2>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Tự động nhận diện các chương có trong ngân hàng câu hỏi. Chọn chế độ và tùy chọn trộn trước khi làm bài.
        </p>
      </div>

      <!-- Cấu hình chế độ & trộn -->
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm mb-6 space-y-5">
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
            Chế độ làm bài
          </label>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              data-action="cq-mode"
              data-mode="practice"
              class="text-left p-3.5 rounded-xl border-2 transition cursor-pointer ${
                cq.mode === "practice"
                  ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-500/15 dark:border-indigo-400"
                  : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
              }"
            >
              <div class="font-semibold text-sm flex items-center justify-between">
                <span>Luyện tập</span>
                ${cq.mode === "practice" ? '<span class="text-xs text-indigo-600 dark:text-indigo-400 font-bold">Đang chọn</span>' : ""}
              </div>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Chọn đáp án hiện ngay kết quả đúng/sai kèm giải thích chi tiết.
              </p>
            </button>

            <button
              type="button"
              data-action="cq-mode"
              data-mode="test"
              class="text-left p-3.5 rounded-xl border-2 transition cursor-pointer ${
                cq.mode === "test"
                  ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-500/15 dark:border-indigo-400"
                  : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
              }"
            >
              <div class="font-semibold text-sm flex items-center justify-between">
                <span>Kiểm tra</span>
                ${cq.mode === "test" ? '<span class="text-xs text-indigo-600 dark:text-indigo-400 font-bold">Đang chọn</span>' : ""}
              </div>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Làm hết bài rồi nhấn Nộp bài để chấm điểm và xem toàn bộ giải thích.
              </p>
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-x-8 gap-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <label class="inline-flex items-center gap-3 cursor-pointer select-none">
            <input type="checkbox" id="cq-shuffle-q" class="sr-only" ${cq.shuffleQuestions ? "checked" : ""} />
            <span class="toggle-pill"></span>
            <span class="text-sm font-medium">Trộn thứ tự câu hỏi</span>
          </label>

          <label class="inline-flex items-center gap-3 cursor-pointer select-none">
            <input type="checkbox" id="cq-shuffle-opt" class="sr-only" ${cq.shuffleOptions ? "checked" : ""} />
            <span class="toggle-pill"></span>
            <span class="text-sm font-medium">Trộn thứ tự đáp án A/B/C/D</span>
          </label>
        </div>
      </div>

      <!-- Danh sách chương hiện có -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        ${cardsHtml}
      </div>
    `;
    return;
  }

  if (cq.view === "active") {
    const item = cq.items[cq.currentIndex];
    const total = cq.items.length;
    const answeredCount = Object.keys(cq.answers).length;
    const userAns = cq.answers[cq.currentIndex] || null;
    const isPracticeRevealed = cq.mode === "practice" && userAns !== null;

    const optionsHtml = OPTION_KEYS.map((key) => {
      if (item.options[key] === undefined) return "";
      let stateCls = "";
      if (isPracticeRevealed) {
        if (key === item.answer) stateCls = "is-correct";
        else if (key === userAns) stateCls = "is-wrong";
      } else if (key === userAns) {
        stateCls = "is-selected";
      }
      return `
        <button
          type="button"
          data-action="cq-answer"
          data-option="${key}"
          ${isPracticeRevealed ? "disabled" : ""}
          class="quiz-option w-full text-left px-4 py-3.5 rounded-xl flex items-start gap-3 text-sm sm:text-base cursor-pointer disabled:cursor-default ${stateCls}"
        >
          <span class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-bold shrink-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
            ${key}
          </span>
          <span class="leading-relaxed pt-0.5">${escapeHtml(item.options[key])}</span>
        </button>
      `;
    }).join("");

    const navCellsHtml = cq.items
      .map((qItem, idx) => {
        const ans = cq.answers[idx];
        let cls = "";
        if (ans !== undefined) {
          if (cq.mode === "practice") {
            cls = ans === qItem.answer ? "is-correct-cell" : "is-wrong-cell";
          } else {
            cls = "is-answered";
          }
        }
        if (idx === cq.currentIndex) cls += " is-current";
        return `
          <button
            type="button"
            data-action="cq-jump"
            data-index="${idx}"
            class="nav-cell h-9 rounded-lg text-xs font-semibold cursor-pointer ${cls}"
          >
            ${idx + 1}
          </button>
        `;
      })
      .join("");

    root.innerHTML = `
      <!-- Top bar -->
      <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div class="flex items-center gap-3 min-w-0">
          <button
            type="button"
            data-action="cq-back"
            class="px-3 py-1.5 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
          >
            &larr; Chọn chương
          </button>
          <div class="min-w-0">
            <h2 class="text-base sm:text-lg font-bold truncate">
              Chương ${cq.chapter} &bull; ${cq.mode === "practice" ? "Chế độ Luyện tập" : "Chế độ Kiểm tra"}
            </h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Đã trả lời ${answeredCount}/${total} câu
            </p>
          </div>
        </div>

        <button
          type="button"
          data-action="cq-submit"
          class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
        >
          ${cq.mode === "practice" ? "Kết thúc & Xem tổng kết" : "Nộp bài"}
        </button>
      </div>

      <!-- Progress bar -->
      <div class="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mb-6">
        <div class="h-full bg-indigo-600 transition-all duration-300" style="width: ${Math.round((answeredCount / total) * 100)}%"></div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <!-- Question card -->
        <div class="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
          <div class="flex items-center justify-between gap-2 mb-3">
            <span class="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
              Câu ${cq.currentIndex + 1} / ${total}
            </span>
            <span class="text-xs text-slate-400 font-mono">${escapeHtml(item.id)}</span>
          </div>

          <h3 class="text-base sm:text-lg font-semibold leading-relaxed mb-5">
            ${escapeHtml(item.question)}
          </h3>

          <div class="space-y-3">
            ${optionsHtml}
          </div>

          ${
            isPracticeRevealed
              ? `
                <div class="mt-5 rounded-xl p-4 border ${
                  userAns === item.answer
                    ? "bg-emerald-50/80 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30"
                    : "bg-rose-50/80 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30"
                }">
                  <div class="text-sm font-bold mb-1 ${
                    userAns === item.answer
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-rose-700 dark:text-rose-300"
                  }">
                    ${
                      userAns === item.answer
                        ? "Chính xác!"
                        : `Chưa chính xác! Đáp án đúng là ${item.answer}. (Đã lưu vào Ôn câu hay sai)`
                    }
                  </div>
                  ${
                    item.explanation
                      ? `<p class="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">${escapeHtml(item.explanation)}</p>`
                      : ""
                  }
                </div>
              `
              : ""
          }

          <div class="flex items-center justify-between gap-3 mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              data-action="cq-prev"
              ${cq.currentIndex === 0 ? "disabled" : ""}
              class="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              &larr; Câu trước
            </button>
            <button
              type="button"
              data-action="cq-next"
              ${cq.currentIndex === total - 1 ? "disabled" : ""}
              class="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              Câu tiếp &rarr;
            </button>
          </div>
        </div>

        <!-- Navigator sidebar -->
        <aside class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
            Danh sách câu hỏi
          </h4>
          <div class="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-5 gap-2">
            ${navCellsHtml}
          </div>
        </aside>
      </div>
    `;
    return;
  }

  // Result view
  const total = cq.items.length;
  const correctCount = cq.items.reduce(
    (sum, item, idx) => sum + (cq.answers[idx] === item.answer ? 1 : 0),
    0
  );
  const wrongCount = total - correctCount;
  const score10 = ((correctCount / total) * 10).toFixed(2);

  root.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm mb-6">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div>
          <span class="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Kết quả Trắc nghiệm Chương ${cq.chapter}
          </span>
          <h2 class="text-2xl font-bold mt-1">
            ${correctCount} / ${total} câu đúng <span class="text-indigo-600 dark:text-indigo-400">(${score10} điểm)</span>
          </h2>
          <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Thời gian làm bài: ${formatDurationVietnamese(cq.finishedAt - cq.startedAt)}
            ${wrongCount > 0 ? ` &bull; Đã tự động lưu ${wrongCount} câu sai vào tab Ôn câu hay sai.` : " &bull; Tuyệt vời, bạn không sai câu nào!"}
          </p>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            data-action="cq-retry"
            class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition cursor-pointer"
          >
            Làm lại chương này
          </button>
          <button
            type="button"
            data-action="cq-back"
            class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-sm font-medium transition cursor-pointer"
          >
            Chọn chương khác
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-4">
        ${[
          { key: "all", label: `Tất cả (${total})` },
          { key: "wrong", label: `Câu sai / chưa làm (${wrongCount})` },
          { key: "correct", label: `Câu đúng (${correctCount})` },
        ]
          .map(
            (f) => `
            <button
              type="button"
              data-action="cq-filter"
              data-filter="${f.key}"
              class="px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                cq.resultFilter === f.key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }"
            >
              ${f.label}
            </button>
          `
          )
          .join("")}
      </div>
    </div>

    <div class="space-y-4">
      ${renderDetailedReviewList(cq.items, cq.answers, cq.resultFilter)}
    </div>
  `;
}

function initChapterQuizEvents() {
  const root = document.getElementById("chapter-quiz-root");
  if (!root) return;

  root.addEventListener("change", (e) => {
    if (e.target.id === "cq-shuffle-q") {
      state.chapterQuiz.shuffleQuestions = e.target.checked;
    } else if (e.target.id === "cq-shuffle-opt") {
      state.chapterQuiz.shuffleOptions = e.target.checked;
    }
  });

  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const cq = state.chapterQuiz;

    if (action === "cq-mode") {
      cq.mode = btn.dataset.mode;
      renderChapterQuiz();
    } else if (action === "cq-start") {
      startChapterQuiz(Number(btn.dataset.chapter));
    } else if (action === "cq-back") {
      cq.view = "lobby";
      renderChapterQuiz();
    } else if (action === "cq-answer") {
      const opt = btn.dataset.option;
      const item = cq.items[cq.currentIndex];
      if (cq.mode === "practice" && cq.answers[cq.currentIndex] !== undefined) return;
      cq.answers[cq.currentIndex] = opt;

      if (cq.mode === "practice" && opt !== item.answer) {
        addWrongQuestionIds([item.id]);
      }
      renderChapterQuiz();
    } else if (action === "cq-prev") {
      if (cq.currentIndex > 0) {
        cq.currentIndex -= 1;
        renderChapterQuiz();
      }
    } else if (action === "cq-next") {
      if (cq.currentIndex < cq.items.length - 1) {
        cq.currentIndex += 1;
        renderChapterQuiz();
      }
    } else if (action === "cq-jump") {
      cq.currentIndex = Number(btn.dataset.index);
      renderChapterQuiz();
    } else if (action === "cq-submit") {
      const unanswered = cq.items.length - Object.keys(cq.answers).length;
      if (
        cq.mode === "test" &&
        unanswered > 0 &&
        !window.confirm(`Bạn còn ${unanswered} câu chưa trả lời. Bạn có chắc muốn nộp bài không?`)
      ) {
        return;
      }
      submitChapterQuiz();
    } else if (action === "cq-retry") {
      startChapterQuiz(cq.chapter);
    } else if (action === "cq-filter") {
      cq.resultFilter = btn.dataset.filter;
      renderChapterQuiz();
    }
  });
}

// ----------------------------------------------------------------------------
// TAB 3: Thi thử cả môn
// ----------------------------------------------------------------------------

function stopMockExamTimer() {
  if (state.mockExam.timerId !== null) {
    clearInterval(state.mockExam.timerId);
    state.mockExam.timerId = null;
  }
}

function startMockExam() {
  const me = state.mockExam;
  if (!state.questions.length) return;

  stopMockExamTimer();
  const picked = pickBalancedQuestions(state.questions, me.questionCount);
  me.items = picked.map((q) => prepareQuestionItem(q, me.shuffleOptions));
  me.currentIndex = 0;
  me.answers = {};
  me.flags = new Set();
  me.remainingSeconds = me.durationMinutes * 60;
  me.startedAt = Date.now();
  me.finishedAt = 0;
  me.resultFilter = "all";
  me.view = "active";

  me.timerId = setInterval(() => {
    me.remainingSeconds -= 1;
    const timerEl = document.getElementById("mock-timer-display");
    if (timerEl) {
      timerEl.textContent = formatTimeMMSS(me.remainingSeconds);
      timerEl.classList.toggle("text-rose-600", me.remainingSeconds <= 60);
      timerEl.classList.toggle("dark:text-rose-400", me.remainingSeconds <= 60);
      timerEl.classList.toggle("text-amber-600", me.remainingSeconds > 60 && me.remainingSeconds <= 300);
    }
    if (me.remainingSeconds <= 0) {
      submitMockExam(true);
    }
  }, 1000);

  renderMockExam();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function submitMockExam(isTimeout = false) {
  const me = state.mockExam;
  stopMockExamTimer();
  me.finishedAt = Date.now();

  const wrongIds = [];
  me.items.forEach((item, idx) => {
    if (me.answers[idx] !== item.answer) {
      wrongIds.push(item.id);
    }
  });
  addWrongQuestionIds(wrongIds);

  me.view = "result";
  renderMockExam(isTimeout);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderMockExam(isTimeout = false) {
  const root = document.getElementById("mock-exam-root");
  if (!root) return;
  const me = state.mockExam;
  const totalBank = state.questions.length;
  const chapters = getAvailableChaptersFromBank();

  if (me.view === "config") {
    const actualCount = Math.min(me.questionCount, totalBank);
    const countOptions = [20, 40, 60];
    const timeOptions = [15, 30, 45, 60];

    root.innerHTML = `
      <div class="mb-6">
        <h2 class="text-xl sm:text-2xl font-bold tracking-tight">Thi thử cả môn</h2>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Hệ thống tự động bốc ngẫu nhiên câu hỏi phân bổ đều từ ${chapters.length} chương hiện có (${totalBank} câu trong ngân hàng).
        </p>
      </div>

      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
        <!-- Số lượng câu -->
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
            Số lượng câu hỏi
          </label>
          <div class="grid grid-cols-3 gap-3">
            ${countOptions
              .map(
                (cnt) => `
                <button
                  type="button"
                  data-action="me-count"
                  data-count="${cnt}"
                  class="py-3 px-4 rounded-xl border-2 text-center font-bold text-sm sm:text-base transition cursor-pointer ${
                    me.questionCount === cnt
                      ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 dark:border-indigo-400"
                      : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  }"
                >
                  ${cnt} câu
                </button>
              `
              )
              .join("")}
          </div>
          ${
            me.questionCount > totalBank
              ? `<p class="text-xs text-amber-600 dark:text-amber-400 mt-2">
                   Lưu ý: Ngân hàng hiện có ${totalBank} câu, đề thi sẽ tự động lấy tối đa ${actualCount} câu.
                 </p>`
              : ""
          }
        </div>

        <!-- Thời gian làm bài -->
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
            Thời gian làm bài
          </label>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            ${timeOptions
              .map(
                (mins) => `
                <button
                  type="button"
                  data-action="me-time"
                  data-minutes="${mins}"
                  class="py-2.5 px-4 rounded-xl border-2 text-center font-semibold text-sm transition cursor-pointer ${
                    me.durationMinutes === mins
                      ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 dark:border-indigo-400"
                      : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  }"
                >
                  ${mins} phút
                </button>
              `
              )
              .join("")}
          </div>
        </div>

        <!-- Trộn đáp án -->
        <div class="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label class="inline-flex items-center gap-3 cursor-pointer select-none">
            <input type="checkbox" id="me-shuffle-opt" class="sr-only" ${me.shuffleOptions ? "checked" : ""} />
            <span class="toggle-pill"></span>
            <span class="text-sm font-medium">Trộn thứ tự đáp án A/B/C/D</span>
          </label>

          <button
            type="button"
            data-action="me-start"
            ${totalBank === 0 ? "disabled" : ""}
            class="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm sm:text-base font-semibold shadow-sm disabled:opacity-40 transition cursor-pointer"
          >
            Bắt đầu thi thử (${actualCount} câu &bull; ${me.durationMinutes} phút)
          </button>
        </div>
      </div>
    `;
    return;
  }

  if (me.view === "active") {
    const item = me.items[me.currentIndex];
    const total = me.items.length;
    const answeredCount = Object.keys(me.answers).length;
    const flaggedCount = me.flags.size;
    const unansweredCount = total - answeredCount;
    const userAns = me.answers[me.currentIndex] || null;
    const isFlagged = me.flags.has(me.currentIndex);

    const optionsHtml = OPTION_KEYS.map((key) => {
      if (item.options[key] === undefined) return "";
      const selectedCls = key === userAns ? "is-selected" : "";
      return `
        <button
          type="button"
          data-action="me-answer"
          data-option="${key}"
          class="quiz-option w-full text-left px-4 py-3.5 rounded-xl flex items-start gap-3 text-sm sm:text-base cursor-pointer ${selectedCls}"
        >
          <span class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-bold shrink-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
            ${key}
          </span>
          <span class="leading-relaxed pt-0.5">${escapeHtml(item.options[key])}</span>
        </button>
      `;
    }).join("");

    const navCellsHtml = me.items
      .map((_, idx) => {
        const isAns = me.answers[idx] !== undefined;
        const isFlg = me.flags.has(idx);
        const cls = [
          isAns ? "is-answered" : "",
          isFlg ? "is-flagged" : "",
          idx === me.currentIndex ? "is-current" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `
          <button
            type="button"
            data-action="me-jump"
            data-index="${idx}"
            class="nav-cell relative h-9 rounded-lg text-xs font-semibold cursor-pointer ${cls}"
          >
            ${idx + 1}
          </button>
        `;
      })
      .join("");

    root.innerHTML = `
      <!-- Exam top bar with live countdown -->
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 sm:px-5 py-3.5 shadow-sm mb-5 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-mono font-bold text-base sm:text-lg">
            <svg class="w-4 h-4 text-indigo-600 dark:text-indigo-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span id="mock-timer-display">${formatTimeMMSS(me.remainingSeconds)}</span>
          </div>
          <div class="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Đã làm <strong>${answeredCount}/${total}</strong>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            data-action="me-cancel"
            class="px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            Thoát
          </button>
          <button
            type="button"
            data-action="me-submit"
            class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            Nộp bài
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <!-- Active Question -->
        <div class="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div class="flex items-center gap-2">
              <span class="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                Câu ${me.currentIndex + 1} / ${total}
              </span>
              <span class="text-xs text-slate-500 dark:text-slate-400">Chương ${item.chapter}</span>
            </div>

            <button
              type="button"
              data-action="me-flag"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                isFlagged
                  ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }"
            >
              <svg class="w-3.5 h-3.5" fill="${isFlagged ? "currentColor" : "none"}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5 5v16M5 5h12l-2.5 4.5L17 14H5" />
              </svg>
              <span>${isFlagged ? "Đã gắn cờ xem lại" : "Gắn cờ xem lại"}</span>
            </button>
          </div>

          <h3 class="text-base sm:text-lg font-semibold leading-relaxed mb-5">
            ${escapeHtml(item.question)}
          </h3>

          <div class="space-y-3">
            ${optionsHtml}
          </div>

          <div class="flex items-center justify-between gap-3 mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              data-action="me-prev"
              ${me.currentIndex === 0 ? "disabled" : ""}
              class="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              &larr; Câu trước
            </button>
            <button
              type="button"
              data-action="me-next"
              ${me.currentIndex === total - 1 ? "disabled" : ""}
              class="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              Câu tiếp &rarr;
            </button>
          </div>
        </div>

        <!-- Question Navigator Palette -->
        <aside class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
            Bảng điều hướng câu hỏi
          </h4>

          <div class="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300 mb-3.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <span class="inline-flex items-center gap-1.5">
              <span class="w-3 h-3 rounded bg-indigo-600 inline-block"></span>
              Đã làm (${answeredCount})
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="w-3 h-3 rounded border border-slate-300 dark:border-slate-600 inline-block"></span>
              Chưa làm (${unansweredCount})
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="w-3 h-3 rounded bg-amber-300 border border-amber-500 inline-block"></span>
              Gắn cờ (${flaggedCount})
            </span>
          </div>

          <div class="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-5 gap-2">
            ${navCellsHtml}
          </div>
        </aside>
      </div>
    `;
    return;
  }

  // Result view
  const total = me.items.length;
  const correctCount = me.items.reduce(
    (sum, item, idx) => sum + (me.answers[idx] === item.answer ? 1 : 0),
    0
  );
  const wrongCount = total - correctCount;
  const score10 = ((correctCount / total) * 10).toFixed(2);
  const pct = Math.round((correctCount / total) * 100);

  // Thống kê theo từng chương trong đề
  const byChapter = new Map();
  me.items.forEach((item, idx) => {
    const ch = item.chapter;
    if (!byChapter.has(ch)) byChapter.set(ch, { total: 0, correct: 0 });
    const entry = byChapter.get(ch);
    entry.total += 1;
    if (me.answers[idx] === item.answer) entry.correct += 1;
  });

  const chapterSummaryHtml = Array.from(byChapter.entries())
    .sort((a, b) => a[0] - b[0])
    .map(
      ([ch, stats]) => `
        <div class="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between text-xs sm:text-sm">
          <span class="font-medium">Chương ${ch}</span>
          <span class="font-bold text-indigo-600 dark:text-indigo-400">${stats.correct}/${stats.total} đúng</span>
        </div>
      `
    )
    .join("");

  root.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm mb-6">
      ${
        isTimeout
          ? `<div class="mb-4 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-xs sm:text-sm text-amber-800 dark:text-amber-200 font-medium">
               Hết thời gian làm bài! Hệ thống đã tự động nộp bài của bạn.
             </div>`
          : ""
      }

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div>
          <span class="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Kết quả Thi thử cả môn
          </span>
          <h2 class="text-2xl sm:text-3xl font-bold mt-1">
            ${score10} / 10 điểm
            <span class="text-base font-semibold text-slate-500 dark:text-slate-400">(${correctCount}/${total} câu &bull; ${pct}%)</span>
          </h2>
          <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Thời gian hoàn thành: ${formatDurationVietnamese(me.finishedAt - me.startedAt)}
            ${wrongCount > 0 ? ` &bull; Đã lưu ${wrongCount} câu sai vào tab Ôn câu hay sai.` : ""}
          </p>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            data-action="me-start"
            class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition cursor-pointer"
          >
            Thi đề mới
          </button>
          <button
            type="button"
            data-action="me-back"
            class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-sm font-medium transition cursor-pointer"
          >
            Cấu hình lại
          </button>
        </div>
      </div>

      <!-- Thống kê theo chương -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 py-4 border-b border-slate-100 dark:border-slate-800">
        ${chapterSummaryHtml}
      </div>

      <!-- Bộ lọc xem chi tiết -->
      <div class="flex flex-wrap items-center gap-2 pt-4">
        ${[
          { key: "all", label: `Tất cả (${total})` },
          { key: "wrong", label: `Câu sai / chưa làm (${wrongCount})` },
          { key: "correct", label: `Câu đúng (${correctCount})` },
          { key: "flagged", label: `Đã gắn cờ (${me.flags.size})` },
        ]
          .map(
            (f) => `
            <button
              type="button"
              data-action="me-filter"
              data-filter="${f.key}"
              class="px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                me.resultFilter === f.key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }"
            >
              ${f.label}
            </button>
          `
          )
          .join("")}
      </div>
    </div>

    <div class="space-y-4">
      ${renderDetailedReviewList(me.items, me.answers, me.resultFilter, me.flags)}
    </div>
  `;
}

function initMockExamEvents() {
  const root = document.getElementById("mock-exam-root");
  if (!root) return;

  root.addEventListener("change", (e) => {
    if (e.target.id === "me-shuffle-opt") {
      state.mockExam.shuffleOptions = e.target.checked;
    }
  });

  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const me = state.mockExam;

    if (action === "me-count") {
      me.questionCount = Number(btn.dataset.count);
      // Gợi ý thời gian tương ứng
      if (me.questionCount === 20) me.durationMinutes = 15;
      else if (me.questionCount === 40) me.durationMinutes = 30;
      else if (me.questionCount === 60) me.durationMinutes = 45;
      renderMockExam();
    } else if (action === "me-time") {
      me.durationMinutes = Number(btn.dataset.minutes);
      renderMockExam();
    } else if (action === "me-start") {
      startMockExam();
    } else if (action === "me-back") {
      stopMockExamTimer();
      me.view = "config";
      renderMockExam();
    } else if (action === "me-cancel") {
      if (!window.confirm("Bạn có chắc muốn thoát khỏi bài thi thử hiện tại không?")) return;
      stopMockExamTimer();
      me.view = "config";
      renderMockExam();
    } else if (action === "me-answer") {
      me.answers[me.currentIndex] = btn.dataset.option;
      renderMockExam();
    } else if (action === "me-flag") {
      if (me.flags.has(me.currentIndex)) me.flags.delete(me.currentIndex);
      else me.flags.add(me.currentIndex);
      renderMockExam();
    } else if (action === "me-prev") {
      if (me.currentIndex > 0) {
        me.currentIndex -= 1;
        renderMockExam();
      }
    } else if (action === "me-next") {
      if (me.currentIndex < me.items.length - 1) {
        me.currentIndex += 1;
        renderMockExam();
      }
    } else if (action === "me-jump") {
      me.currentIndex = Number(btn.dataset.index);
      renderMockExam();
    } else if (action === "me-submit") {
      const unanswered = me.items.length - Object.keys(me.answers).length;
      if (
        unanswered > 0 &&
        !window.confirm(`Bạn còn ${unanswered} câu chưa trả lời. Bạn có chắc muốn nộp bài không?`)
      ) {
        return;
      }
      submitMockExam(false);
    } else if (action === "me-filter") {
      me.resultFilter = btn.dataset.filter;
      renderMockExam();
    }
  });
}

// ----------------------------------------------------------------------------
// TAB 4: Ôn câu hay sai (localStorage)
// ----------------------------------------------------------------------------

function syncWrongReviewItems(forceRebuild = false) {
  const wr = state.wrongReview;
  const wrongIds = getWrongQuestionIds();
  const wrongSet = new Set(wrongIds);

  if (forceRebuild) {
    wr.answers = {};
    wr.items = state.questions
      .filter((q) => wrongSet.has(q.id))
      .map((q) => prepareQuestionItem(q, wr.shuffleOptions));
    return;
  }

  // Giữ nguyên trạng thái đang làm của các câu vẫn còn trong danh sách, thêm câu mới nếu có
  const existingById = new Map(wr.items.map((item) => [item.id, item]));
  const nextItems = [];
  for (const q of state.questions) {
    if (!wrongSet.has(q.id)) continue;
    if (existingById.has(q.id)) {
      nextItems.push(existingById.get(q.id));
    } else {
      nextItems.push(prepareQuestionItem(q, wr.shuffleOptions));
    }
  }
  wr.items = nextItems;
}

function renderWrongReview() {
  const root = document.getElementById("wrong-review-root");
  if (!root) return;
  const wr = state.wrongReview;

  const solvedCorrectIds = wr.items
    .filter((item) => wr.answers[item.id] === item.answer)
    .map((item) => item.id);

  if (!wr.items.length) {
    root.innerHTML = `
      <div class="mb-6">
        <h2 class="text-xl sm:text-2xl font-bold tracking-tight">Ôn câu hay sai</h2>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Các câu trả lời sai trong quá trình luyện tập và thi thử sẽ tự động được lưu tại đây.
        </p>
      </div>

      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center shadow-sm">
        <div class="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
          <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h3 class="text-base font-bold text-slate-800 dark:text-slate-100">
          Danh sách câu hay sai đang trống!
        </h3>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
          Khi bạn làm sai bất kỳ câu nào ở tab <strong>Trắc nghiệm theo chương</strong> hoặc <strong>Thi thử cả môn</strong>, câu đó sẽ tự động xuất hiện ở đây để bạn ôn lại.
        </p>
      </div>
    `;
    return;
  }

  const cardsHtml = wr.items
    .map((item, idx) => {
      const userAns = wr.answers[item.id] || null;
      const isRevealed = userAns !== null;
      const isCorrect = isRevealed && userAns === item.answer;

      const optionsHtml = OPTION_KEYS.map((key) => {
        if (item.options[key] === undefined) return "";
        let cls = "";
        if (isRevealed) {
          if (key === item.answer) cls = "is-correct";
          else if (key === userAns) cls = "is-wrong";
        }
        return `
          <button
            type="button"
            data-action="wr-answer"
            data-id="${escapeHtml(item.id)}"
            data-option="${key}"
            ${isRevealed ? "disabled" : ""}
            class="quiz-option w-full text-left px-3.5 py-2.5 rounded-xl flex items-start gap-2.5 text-sm cursor-pointer disabled:cursor-default ${cls}"
          >
            <span class="font-bold shrink-0">${key}.</span>
            <span class="leading-relaxed">${escapeHtml(item.options[key])}</span>
          </button>
        `;
      }).join("");

      return `
        <article class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div class="flex items-center gap-2">
              <span class="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                Câu #${idx + 1}
              </span>
              <span class="text-xs text-slate-500 dark:text-slate-400">Chương ${item.chapter} &bull; ${escapeHtml(item.id)}</span>
            </div>

            ${
              isRevealed && !isCorrect
                ? `<button
                     type="button"
                     data-action="wr-reset-one"
                     data-id="${escapeHtml(item.id)}"
                     class="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                   >
                     Thử lại câu này
                   </button>`
                : ""
            }
          </div>

          <h3 class="text-sm sm:text-base font-semibold leading-relaxed mb-3.5">
            ${escapeHtml(item.question)}
          </h3>

          <div class="space-y-2">
            ${optionsHtml}
          </div>

          ${
            isRevealed
              ? `
                <div class="mt-4 rounded-xl p-4 border ${
                  isCorrect
                    ? "bg-emerald-50/80 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30"
                    : "bg-rose-50/80 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30"
                }">
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-1.5">
                    <span class="text-sm font-bold ${
                      isCorrect
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-rose-700 dark:text-rose-300"
                    }">
                      ${isCorrect ? "Bạn đã làm đúng câu này!" : `Vẫn chưa chính xác! Đáp án đúng là ${item.answer}.`}
                    </span>

                    ${
                      isCorrect
                        ? `<button
                             type="button"
                             data-action="wr-remove-one"
                             data-id="${escapeHtml(item.id)}"
                             class="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer shrink-0"
                           >
                             <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                               <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                             </svg>
                             <span>Xóa khỏi danh sách câu sai</span>
                           </button>`
                        : ""
                    }
                  </div>
                  ${
                    item.explanation
                      ? `<p class="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">${escapeHtml(item.explanation)}</p>`
                      : ""
                  }
                </div>
              `
              : ""
          }
        </article>
      `;
    })
    .join("");

  root.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
      <div>
        <h2 class="text-xl sm:text-2xl font-bold tracking-tight">
          Ôn câu hay sai (${wr.items.length} câu)
        </h2>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Làm lại từng câu bên dưới. Khi làm đúng, bạn có thể xóa câu đó khỏi danh sách cần ôn.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        ${
          solvedCorrectIds.length > 0
            ? `<button
                 type="button"
                 data-action="wr-remove-solved"
                 class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer"
               >
                 Xóa ${solvedCorrectIds.length} câu đã làm đúng
               </button>`
            : ""
        }
        <button
          type="button"
          data-action="wr-shuffle"
          class="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium transition cursor-pointer"
        >
          Làm lại &amp; Trộn đáp án
        </button>
        <button
          type="button"
          data-action="wr-clear-all"
          class="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-medium transition cursor-pointer"
        >
          Xóa toàn bộ
        </button>
      </div>
    </div>

    <div class="space-y-4">
      ${cardsHtml}
    </div>
  `;
}

function initWrongReviewEvents() {
  const root = document.getElementById("wrong-review-root");
  if (!root) return;

  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const wr = state.wrongReview;

    if (action === "wr-answer") {
      const qid = btn.dataset.id;
      if (wr.answers[qid] !== undefined) return;
      wr.answers[qid] = btn.dataset.option;
      renderWrongReview();
    } else if (action === "wr-reset-one") {
      delete wr.answers[btn.dataset.id];
      renderWrongReview();
    } else if (action === "wr-remove-one") {
      const qid = btn.dataset.id;
      removeWrongQuestionId(qid);
      delete wr.answers[qid];
      syncWrongReviewItems();
      renderWrongReview();
    } else if (action === "wr-remove-solved") {
      const solvedIds = new Set(
        wr.items.filter((item) => wr.answers[item.id] === item.answer).map((item) => item.id)
      );
      const remaining = getWrongQuestionIds().filter((id) => !solvedIds.has(id));
      saveWrongQuestionIds(remaining);
      solvedIds.forEach((id) => delete wr.answers[id]);
      syncWrongReviewItems();
      renderWrongReview();
    } else if (action === "wr-shuffle") {
      wr.shuffleOptions = true;
      syncWrongReviewItems(true);
      wr.items = shuffleArray(wr.items);
      renderWrongReview();
    } else if (action === "wr-clear-all") {
      if (!window.confirm("Bạn có chắc muốn xóa toàn bộ danh sách câu hay sai không?")) return;
      saveWrongQuestionIds([]);
      wr.answers = {};
      wr.items = [];
      renderWrongReview();
    }
  });
}

// ----------------------------------------------------------------------------
// Bootstrap
// ----------------------------------------------------------------------------

document.addEventListener("DOMContentLoaded", () => {
  initThemeToggle();
  updateHeaderStats();
  updateWrongBadge();

  // Tab 1: Tổng ôn kiến thức
  renderTheoryAccordion("");
  initTheoryInteractions();

  // Tab 2: Trắc nghiệm theo chương
  renderChapterQuiz();
  initChapterQuizEvents();

  // Tab 3: Thi thử cả môn
  renderMockExam();
  initMockExamEvents();

  // Tab 4: Ôn câu hay sai
  syncWrongReviewItems(true);
  renderWrongReview();
  initWrongReviewEvents();

  // Khởi tạo Tab điều hướng sau cùng
  initTabs();
});
