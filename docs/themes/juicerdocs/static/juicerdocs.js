/*
 * juicerdocs — small client-side helpers.
 *
 *   - Mobile sidebar toggle (body[data-sidebar-open="true"]).
 *   - "Copy" buttons + language badges on every <pre> code block; a
 *     `console` block copies its commands without prompts or output.
 *   - Permalinks on h2-h4 that copy the section's URL.
 *   - A sideways scroller around tables too wide for the page.
 *   - Unfold <details> while the page is printed.
 *   - Tabs widget (synthesizes button bar from panels).
 *   - Client-side search via /search.json.
 *   - "On this page" right-rail active-heading highlight via
 *     IntersectionObserver.
 *
 * State is conveyed exclusively via the `is-*` modifier classes
 * (.is-active, .is-copied) and named component classes — no Tailwind
 * utility strings live in this file.
 *
 * The sidebar's current-page mark and folding sections are set up by the
 * `sidebar-init` partial instead, which has to run before the first paint.
 *
 * Self-contained — no external dependencies.
 */

(function () {
  "use strict";

  // Words shown by this script, translated by baseof.html and handed over as
  // data attributes on the <script> tag. The English here covers a site with
  // its own baseof.html that does not pass them.
  const words = Object.assign({
    copy: "Copy",
    copied: "Copied!",
    copyError: "Error",
    copyCode: "Copy code",
    copyCommands: "Copy commands",
    headingLink: "Copy link to section:",
    table: "Table, scrolls sideways",
  }, document.currentScript ? document.currentScript.dataset : {});

  // ===== Mobile sidebar overlay =====
  // Toggles `body[data-sidebar-open="true"]`, which the CSS uses to slide
  // the sidebar in from the left as a fixed overlay. Uses event delegation
  // so a missing element on this page doesn't matter; clicks elsewhere
  // (backdrop, nav links, Esc key) all close the sidebar.
  //
  // The toggle's aria-expanded follows the state. While the overlay is open
  // the page behind it is inert, so Tab stays within the sidebar and topbar;
  // closing gives focus back to the toggle.
  const aside = document.querySelector(".juicerdocs-sidebar-aside");
  const sidebarToggle = document.getElementById("juicerdocs-sidebar-toggle");
  // A splash page has no sidebar, so the button would do nothing.
  if (sidebarToggle && !aside) sidebarToggle.hidden = true;

  function sidebarOpen() {
    return document.body.getAttribute("data-sidebar-open") === "true";
  }
  function setSidebar(open) {
    if (!aside || open === sidebarOpen()) return;
    if (open) document.body.setAttribute("data-sidebar-open", "true");
    else      document.body.removeAttribute("data-sidebar-open");
    if (sidebarToggle) sidebarToggle.setAttribute("aria-expanded", String(open));
    document.querySelectorAll(".juicerdocs-main, .juicerdocs-footer").forEach((el) => { el.inert = open; });
    if (open) {
      const first = aside.querySelector("[aria-current]") || aside.querySelector("a, button");
      if (first) first.focus();
    } else if (sidebarToggle && aside.contains(document.activeElement)) {
      sidebarToggle.focus();
    }
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("#juicerdocs-sidebar-toggle")) {
      e.preventDefault();
      e.stopPropagation();
      setSidebar(!sidebarOpen());
      return;
    }
    if (e.target.closest(".juicerdocs-sidebar-backdrop")) {
      setSidebar(false);
      return;
    }
    // Close when a sidebar nav link is tapped (mobile UX).
    const link = e.target.closest(".juicerdocs-sidebar-aside a");
    if (link) setSidebar(false);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setSidebar(false); });
  // Growing past the breakpoint shows the sidebar in place; drop the overlay
  // state with it, or the page would stay inert.
  window.matchMedia("(min-width: 1024px)").addEventListener("change", (e) => { if (e.matches) setSidebar(false); });

  // ===== Sidebar scroll position persistence =====
  // Without this, every page navigation resets the sidebar's scroll to
  // 0, which makes browsing a long doc tree painful — the user clicks
  // an item near the bottom of the sidebar, the new page loads, and
  // they have to scroll back down to find the next neighbour. Starlight,
  // Docusaurus, etc. all preserve the scroll position; we want the same.
  //
  // Strategy: save `.juicerdocs-sidebar-aside`'s scrollTop to
  // sessionStorage on every scroll (debounced), and restore it as the
  // very first thing this script does (the script tag at the end of
  // <body> runs after the aside is parsed, so the DOM is ready). One
  // sessionStorage namespace means the value clears when the tab
  // closes — a fresh session starts at the top, matching user
  // expectations.
  const STORAGE_KEY = "juicerdocs-sidebar-scroll";
  if (aside) {
    try {
      const stored = sessionStorage.getItem(STORAGE_KEY);
      if (stored !== null) aside.scrollTop = parseInt(stored, 10) || 0;
    } catch (e) { /* private mode / storage disabled — accept the reset */ }

    let saveTimer = null;
    aside.addEventListener("scroll", () => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try { sessionStorage.setItem(STORAGE_KEY, String(aside.scrollTop)); }
        catch (e) { /* ignore */ }
      }, 80);
    }, { passive: true });
  }

  // ===== Code block copy buttons + language badge =====
  //
  // A ```console block holds a terminal session: lines starting with "$ " are
  // commands and the rest is output. Copying takes only the commands, without
  // the prompt. A command continues on the next line after a trailing
  // backslash, or on lines starting with the shell's "> " prompt. A block
  // with no "$ " line is copied whole.
  function sessionCommands(text) {
    const out = [];
    let continues = false;
    let inCommand = false;
    text.split("\n").forEach((line) => {
      let command = null;
      if (continues) command = line.replace(/^> /, "");
      else if (/^\$ /.test(line)) command = line.slice(2);
      else if (inCommand && /^> /.test(line)) command = line.slice(2);
      inCommand = command !== null;
      continues = inCommand && /(^|[^\\])(\\\\)*\\$/.test(command);
      if (inCommand) out.push(command);
    });
    return out.length ? out.join("\n") : text;
  }

  document.querySelectorAll("pre > code").forEach((code) => {
    const pre = code.parentElement;
    if (!pre || pre.dataset.juicerdocsCopyDone) return;
    pre.dataset.juicerdocsCopyDone = "1";

    // Tag <pre> with data-language so the CSS ::before can show it.
    const cls   = code.className || "";
    const match = cls.match(/language-(\S+)/);
    if (match) pre.dataset.language = match[1];
    const session = !!match && match[1] === "console";

    const btn = document.createElement("button");
    btn.className = "juicerdocs-copy";
    btn.type = "button";
    btn.setAttribute("aria-label", session ? words.copyCommands : words.copyCode);
    btn.textContent = words.copy;
    let timer = null;
    btn.addEventListener("click", async () => {
      let done = true;
      try {
        await navigator.clipboard.writeText(session ? sessionCommands(code.textContent) : code.innerText);
      } catch (e) {
        done = false;
      }
      btn.textContent = done ? words.copied : words.copyError;
      btn.classList.toggle("is-copied", done);
      clearTimeout(timer);
      timer = setTimeout(() => {
        btn.textContent = words.copy;
        btn.classList.remove("is-copied");
      }, 1500);
    });
    pre.appendChild(btn);
  });

  // ===== Long inline code =====
  // Inline code does not wrap; a span too long for a phone's line may.
  document.querySelectorAll(".juicerdocs-content :not(pre) > code").forEach((code) => {
    if (code.textContent.length > 32) code.classList.add("juicerdocs-code-long");
  });

  // ===== Heading permalinks =====
  // The link sits inside the heading, so rules such as `h3 + pre` keep
  // matching. The heading is given its own text as its name first; otherwise a
  // screen reader would read the link's label as part of every heading.
  // Following the link sets the address bar, and the click also copies it.
  document.querySelectorAll("article h2[id], article h3[id], article h4[id]").forEach((h) => {
    const text = h.textContent.trim();
    if (!text) return;
    h.setAttribute("aria-label", text);
    const a = document.createElement("a");
    a.className = "juicerdocs-heading-link";
    a.href = "#" + h.id;
    a.setAttribute("aria-label", words.headingLink + " " + text);
    a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
      '<path class="juicerdocs-heading-link-mark" stroke-linecap="round" stroke-linejoin="round" d="M10 13.5a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10.5a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>' +
      '<path class="juicerdocs-heading-link-done" stroke-linecap="round" stroke-linejoin="round" d="m5 13 4 4L19 7"/></svg>';
    let timer = null;
    a.addEventListener("click", async (e) => {
      // Leave "open in a new tab" and friends to the browser.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      try {
        await navigator.clipboard.writeText(a.href);
        a.classList.add("is-copied");
        clearTimeout(timer);
        timer = setTimeout(() => a.classList.remove("is-copied"), 1500);
      } catch (err) { /* no clipboard: the address bar has the URL */ }
    });
    h.appendChild(a);
  });

  // ===== Wide tables =====
  // A <table> cannot scroll by itself. Each one gets a wrapper that does, and
  // the wrapper takes keyboard focus only while there is something to scroll.
  // Without JavaScript the stylesheet makes the table its own scroller.
  const scrollers = [];
  document.querySelectorAll(".juicerdocs-content table").forEach((table) => {
    if (table.closest(".juicerdocs-table-scroll")) return;
    const box = document.createElement("div");
    box.className = "juicerdocs-table-scroll";
    table.parentNode.insertBefore(box, table);
    box.appendChild(table);
    scrollers.push(box);
  });
  function markScrollers() {
    scrollers.forEach((box) => {
      if (box.scrollWidth > box.clientWidth + 1) {
        box.tabIndex = 0;
        box.setAttribute("role", "region");
        box.setAttribute("aria-label", words.table);
      } else {
        box.removeAttribute("tabindex");
        box.removeAttribute("role");
        box.removeAttribute("aria-label");
      }
    });
  }
  if (scrollers.length) {
    markScrollers();
    if ("ResizeObserver" in window) {
      const sizes = new ResizeObserver(markScrollers);
      scrollers.forEach((box) => sizes.observe(box));
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(markScrollers);
  }

  // ===== Printing =====
  // Paper cannot be clicked: unfold every <details> in the page for the print
  // and fold the same ones again afterwards.
  let unfolded = [];
  window.addEventListener("beforeprint", () => {
    unfolded = Array.from(document.querySelectorAll(".juicerdocs-content details:not([open])"));
    unfolded.forEach((d) => { d.open = true; });
    // The print stylesheet writes a link's address after it; mark the links
    // that already read as their address.
    document.querySelectorAll('.juicerdocs-content a[href^="http"]').forEach((link) => {
      const bare = (u) => u.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
      if (bare(link.textContent) === bare(link.href)) link.setAttribute("data-bare-url", "");
    });
  });
  window.addEventListener("afterprint", () => {
    unfolded.forEach((d) => { d.open = false; });
    unfolded = [];
  });

  // ===== Tabs widget — see {= tabs / tab =} shortcodes =====
  // Builds a button bar from the .juicer-tab-panel children of a
  // .juicer-tabs container; uses .is-active on both the button and
  // the panel to express which one is current.
  // Left / Right / Home / End move between tabs, as in any tab list.
  document.querySelectorAll(".juicer-tabs[data-juicer-tabs]").forEach((root, n) => {
    const panels = Array.from(root.querySelectorAll(":scope > .juicer-tab-panel"));
    if (panels.length === 0) return;
    const bar = document.createElement("div");
    bar.className = "juicer-tabs-bar";
    bar.setAttribute("role", "tablist");
    const buttons = panels.map((panel, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "juicer-tabs-button";
      btn.textContent = panel.dataset.tabLabel || `Tab ${i + 1}`;
      btn.id = `juicer-tab-${n + 1}-${i + 1}`;
      btn.setAttribute("role", "tab");
      panel.id = panel.id || `juicer-tab-panel-${n + 1}-${i + 1}`;
      btn.setAttribute("aria-controls", panel.id);
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", btn.id);
      btn.addEventListener("click", () => select(i));
      bar.appendChild(btn);
      return btn;
    });
    function select(i) {
      buttons.forEach((b, k) => {
        b.classList.toggle("is-active", k === i);
        b.setAttribute("aria-selected", String(k === i));
        b.tabIndex = k === i ? 0 : -1;
        panels[k].classList.toggle("is-active", k === i);
      });
    }
    bar.addEventListener("keydown", (e) => {
      const at = buttons.indexOf(document.activeElement);
      const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: buttons.length - 1 }[e.key];
      if (at < 0 || to === undefined) return;
      e.preventDefault();
      const next = (to + buttons.length) % buttons.length;
      select(next);
      buttons[next].focus();
    });
    select(0);
    root.insertBefore(bar, root.firstChild);
    // The stylesheet hides inactive panels only once this mark is gone, so
    // without the script every panel is shown.
    root.removeAttribute("data-juicer-tabs");
  });

  // ===== "On this page" — active-heading highlight =====
  //
  // We use IntersectionObserver to track which heading is currently
  // closest to the top of the viewport. Whichever heading just crossed
  // a 0–25% horizontal band gets the "active" style on its TOC link.
  // Falls back to highlighting nothing when no headings exist or
  // IntersectionObserver isn't available.
  (function highlightActiveHeading() {
    const tocLinks = document.querySelectorAll("[data-juicerdocs-toc-link]");
    if (tocLinks.length === 0 || !("IntersectionObserver" in window)) return;

    const linkById = new Map();
    tocLinks.forEach((a) => linkById.set(a.dataset.jdTocId, a));

    const headings = Array.from(document.querySelectorAll("article h2[id], article h3[id], article h4[id]"))
      .filter((h) => linkById.has(h.id));

    let active = null;
    function setActive(id) {
      if (active === id) return;
      if (active) {
        const prev = linkById.get(active);
        if (prev) prev.classList.remove("is-active");
      }
      active = id;
      if (id) {
        const next = linkById.get(id);
        if (next) next.classList.add("is-active");
      }
    }

    // Observe each heading. The `rootMargin` shrinks the viewport from
    // the top and bottom so we get a stable "above the fold" band that
    // tracks reading position rather than the whole page.
    const visible = new Set();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        });
        // Pick whichever visible heading appears earliest in document order.
        if (visible.size > 0) {
          const earliest = headings.find((h) => visible.has(h.id));
          if (earliest) setActive(earliest.id);
        }
      },
      { rootMargin: "-80px 0px -75% 0px", threshold: 0 },
    );
    headings.forEach((h) => observer.observe(h));

    // Initial state — whatever heading is highest above the fold.
    const initial = headings.find((h) => h.getBoundingClientRect().top >= 80) || headings[0];
    if (initial) setActive(initial.id);
  })();

  // ===== Search — Cmd-K modal =====
  //
  // The trigger button in the topbar plus the Cmd-K (Ctrl-K on non-Mac)
  // global shortcut both open a native <dialog> via showModal(), which
  // gives us the backdrop, focus trap, and Escape handling for free.
  // Arrow keys move selection, Enter opens.
  const trigger = document.getElementById("juicerdocs-search-trigger");
  const modal = document.getElementById("juicerdocs-search-modal");
  const input = document.getElementById("juicerdocs-search-input");
  const results = document.getElementById("juicerdocs-search-modal-results");

  // Platform key — Mac shows ⌘, everything else Ctrl. Patch the kbd
  // label in the trigger button once on load.
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const triggerKey = trigger && trigger.querySelector(".juicerdocs-search-trigger-key");
  if (triggerKey && !isMac) {
    triggerKey.textContent = "Ctrl K";
    triggerKey.setAttribute("data-modkey", "Ctrl");
  }

  if (trigger && modal && input && results) {
    let index = null;
    let activeIndex = -1;

    async function ensureIndex() {
      if (index) return index;
      try {
        const res = await fetch("/search.json");
        index = await res.json();
      } catch (e) {
        index = [];
      }
      return index;
    }

    function snippet(content, q) {
      const lc = content.toLowerCase();
      const idx = lc.indexOf(q.toLowerCase());
      if (idx < 0) return content.slice(0, 120) + (content.length > 120 ? "…" : "");
      const start = Math.max(0, idx - 40);
      const end = Math.min(content.length, idx + q.length + 80);
      return (start > 0 ? "…" : "") + content.slice(start, end) + (end < content.length ? "…" : "");
    }

    function renderResults(matches, q) {
      results.innerHTML = "";
      if (!q) {
        results.classList.remove("is-populated");
        return;
      }
      results.classList.add("is-populated");
      if (matches.length === 0) {
        const empty = document.createElement("div");
        empty.className = "juicerdocs-search-modal-empty";
        empty.textContent = "No matches.";
        results.appendChild(empty);
      } else {
        for (let i = 0; i < matches.length; i++) {
          const r = matches[i];
          const a = document.createElement("a");
          a.className = "juicerdocs-search-modal-result";
          a.href = r.url;
          a.dataset.idx = i;
          a.setAttribute("role", "option");
          const title = document.createElement("span");
          title.className = "juicerdocs-search-modal-result-title";
          title.textContent = r.title || r.url;
          const snip = document.createElement("span");
          snip.className = "juicerdocs-search-modal-result-snippet";
          snip.textContent = snippet(r.content || r.summary || "", q);
          a.appendChild(title);
          a.appendChild(snip);
          results.appendChild(a);
        }
      }
      activeIndex = -1;
    }

    async function doSearch(q) {
      const data = await ensureIndex();
      if (!q) {
        renderResults([], "");
        return;
      }
      const lc = q.toLowerCase();
      const matches = data
        .filter((r) =>
          (r.title && r.title.toLowerCase().includes(lc)) ||
          (r.summary && r.summary.toLowerCase().includes(lc)) ||
          (r.content && r.content.toLowerCase().includes(lc))
        )
        .slice(0, 20);
      renderResults(matches, q);
    }

    function open() {
      if (typeof modal.showModal === "function") modal.showModal();
      else modal.setAttribute("open", "");
      // Defer focus until the dialog has actually painted; otherwise
      // some browsers swallow the cursor when the input is freshly
      // attached to a popped-up element.
      requestAnimationFrame(() => input.focus());
    }
    function close() {
      if (typeof modal.close === "function") modal.close();
      else modal.removeAttribute("open");
      input.value = "";
      renderResults([], "");
    }

    trigger.addEventListener("click", open);

    // Global Cmd-K / Ctrl-K.
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (modal.open) close();
        else open();
      }
    });

    // Backdrop click closes (clicks on the modal inner do not bubble
    // to the dialog element itself, so this is a clean check).
    modal.addEventListener("click", (e) => {
      if (e.target === modal) close();
    });

    input.addEventListener("input", (e) => doSearch(e.target.value.trim()));

    input.addEventListener("keydown", (e) => {
      const items = results.querySelectorAll(".juicerdocs-search-modal-result");
      if (e.key === "ArrowDown") {
        e.preventDefault();
        activeIndex = Math.min(items.length - 1, activeIndex + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        activeIndex = Math.max(0, activeIndex - 1);
      } else if (e.key === "Enter" && activeIndex >= 0) {
        e.preventDefault();
        items[activeIndex].click();
      }
      items.forEach((it, i) => {
        if (i === activeIndex) {
          it.classList.add("is-active");
          it.scrollIntoView({ block: "nearest" });
        } else {
          it.classList.remove("is-active");
        }
      });
    });
  }
})();
