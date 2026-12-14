/* ==========================================================================
   s3dock.3am.engineer — Cinematic Motion Engine & 3am_S3Dock v0.9.0
   ========================================================================== */

(() => {
  const options = document.querySelector(".release-options");
  if (options) {
    const platforms = options.querySelectorAll("[data-platform]");
    const packages = document.querySelectorAll("[data-package]");
    function selectPlatform(os) {
      for (const button of platforms) {
        button.setAttribute("aria-pressed", String(button.dataset.platform === os));
      }
      for (const panel of packages) panel.hidden = panel.dataset.package !== os;
      for (const details of document.querySelectorAll("[data-build-os]")) {
        details.open = details.dataset.buildOs === os;
      }
    }
    for (const button of platforms) {
      button.addEventListener("click", () => selectPlatform(button.dataset.platform));
    }
    const detected = document.querySelector("[data-build-os][open]")?.dataset.buildOs;
    if (detected) selectPlatform(detected);
    if (detected === "linux" || detected === "windows") {
      const warnIfUnsupported = (arch, bits) => {
        if (!/arm|aarch|riscv|i[3-6]86|ppc/i.test(arch) && bits !== "32") return;
        const current = document.querySelector(`[data-package="${detected}"]`);
        current.querySelector("h3").textContent = "Build for your processor";
        current.querySelector("p").textContent = "The downloadable installer is for x86-64. Use the source instructions for your device.";
        for (const link of current.querySelectorAll(".btn")) link.remove();
      };
      warnIfUnsupported(navigator.userAgent, "");
      navigator.userAgentData?.getHighEntropyValues?.(["architecture", "bitness"])
        .then(({architecture, bitness}) => warnIfUnsupported(architecture, bitness))
        .catch(() => {});
    }
    options.hidden = false;
  }

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------------
     1. Pointer-Reactive Sky Parallax + 3D Hardware Emblem Tilt
     ------------------------------------------------------------------------ */
  const parallaxLayers = document.querySelectorAll("[data-parallax]");
  const floatChips = document.querySelectorAll("[data-float-depth]");
  const emblemStage = document.getElementById("hero-emblem-stage");
  const emblemCard = document.getElementById("emblem-float-card");

  let targetPx = 0;
  let targetPy = 0;
  let curPx = 0;
  let curPy = 0;

  if (!prefersReducedMotion) {
    window.addEventListener(
      "pointermove",
      (e) => {
        targetPx = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
        targetPy = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
      },
      { passive: true },
    );

    if (emblemStage && emblemCard) {
      emblemStage.addEventListener("pointermove", (e) => {
        const rect = emblemStage.getBoundingClientRect();
        const rx = ((e.clientY - rect.top) / rect.height - 0.5) * -14;
        const ry = ((e.clientX - rect.left) / rect.width - 0.5) * 16;
        emblemCard.style.animation = "none";
        emblemCard.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-4px)`;
      });
      emblemStage.addEventListener("pointerleave", () => {
        emblemCard.style.transform = "";
        emblemCard.style.animation = "";
      });
    }

    function motionLoop(ts) {
      curPx += (targetPx - curPx) * 0.06;
      curPy += (targetPy - curPy) * 0.06;

      // Gentle ambient orbit when pointer is idle
      const idleX = Math.sin(ts * 0.00055) * 0.22;
      const idleY = Math.cos(ts * 0.00045) * 0.16;
      const px = curPx + idleX;
      const py = curPy + idleY;

      parallaxLayers.forEach((el) => {
        const depth = parseFloat(el.dataset.parallax || "0.2");
        const tx = px * -28 * depth;
        const ty = py * -20 * depth;
        el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
      });

      floatChips.forEach((chip) => {
        const d = parseFloat(chip.dataset.floatDepth || "1");
        chip.style.marginLeft = `${(px * 9 * d).toFixed(1)}px`;
        chip.style.marginTop = `${(py * 7 * d).toFixed(1)}px`;
      });

      requestAnimationFrame(motionLoop);
    }
    requestAnimationFrame(motionLoop);
  }

  /* ------------------------------------------------------------------------
     2. Scroll-Scrubbed App Unfold, Floating Capsule Nav & Manifesto Lit Words
     ------------------------------------------------------------------------ */
  const siteNav = document.getElementById("site-nav");
  const navProgress = document.getElementById("nav-progress");
  const appScrollStage = document.getElementById("app-scroll-stage");
  const realDockApp = document.getElementById("real-dock-app");
  const manifestoText = document.getElementById("manifesto-text");
  const manifestoSpans = manifestoText ? Array.from(manifestoText.querySelectorAll("span")) : [];

  function onScrollFrame() {
    const sy = window.scrollY;
    const docMax = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
    const pct = Math.min(100, Math.max(0, (sy / docMax) * 100));

    if (siteNav) siteNav.classList.toggle("scrolled", sy > 36);
    if (navProgress) navProgress.style.width = `${pct.toFixed(2)}%`;

    // Smoothly unfold the real 3am_S3Dock window from 6.5deg -> 0deg as it enters center viewport
    if (!prefersReducedMotion && appScrollStage && realDockApp) {
      const rect = appScrollStage.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const t = Math.min(1, Math.max(0, (vh * 0.92 - rect.top) / (vh * 0.65)));
      const eased = 1 - Math.pow(1 - t, 3);
      const rotX = (1 - eased) * 6.5;
      const scale = 0.96 + eased * 0.04;
      realDockApp.style.transform = `rotateX(${rotX.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
    }

    // Light up manifesto phrases progressively with scroll
    if (manifestoText && manifestoSpans.length) {
      const rect = manifestoText.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const progress = Math.min(1.15, Math.max(0, (vh * 0.82 - rect.top) / (rect.height + vh * 0.25)));
      manifestoSpans.forEach((span, idx) => {
        const threshold = (idx + 0.15) / manifestoSpans.length;
        span.classList.toggle("lit", prefersReducedMotion || progress >= threshold);
      });
    }
  }

  let scrollScheduled = false;
  window.addEventListener(
    "scroll",
    () => {
      if (!scrollScheduled) {
        scrollScheduled = true;
        requestAnimationFrame(() => {
          onScrollFrame();
          scrollScheduled = false;
        });
      }
    },
    { passive: true },
  );
  onScrollFrame();

  // Standard intersection reveals
  const revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !prefersReducedMotion) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -30px 0px" },
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }

  /* ------------------------------------------------------------------------
     3. 3am_S3Dock FileIcon SVG Renderer (from src/FileIcon.tsx)
     ------------------------------------------------------------------------ */
  const DEFAULT_FILE_COLORS = {
    folder: "#f7b955",
    image: "#a06be0",
    video: "#637ae5",
    audio: "#d764ad",
    pdf: "#e55b52",
    archive: "#bb8c4d",
    code: "#547bbc",
    data: "#348e92",
    spreadsheet: "#20b877",
    presentation: "#ef9249",
    document: "#26a6c5",
    font: "#9678c4",
    executable: "#596c86",
    file: "#8597a6",
  };
  const fileColors = { ...DEFAULT_FILE_COLORS };

  const ICON_LABELS = {
    folder: "",
    image: "IMG",
    video: "VID",
    audio: "♫",
    pdf: "PDF",
    archive: "ZIP",
    code: "</>",
    data: "{ }",
    spreadsheet: "XLS",
    presentation: "PPT",
    document: "DOC",
    font: "Aa",
    executable: "APP",
    file: "FILE",
  };

  function iconInk(hexColor) {
    const rgb = [1, 3, 5]
      .map((i) => parseInt(hexColor.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.4 ? "#17313d" : "#ffffff";
  }

  function renderFileIconSvg(kind, size = 34) {
    const color = fileColors[kind] || fileColors.file;
    const ink = iconInk(color);
    const label = ICON_LABELS[kind] || "FILE";
    if (kind === "folder") {
      return `<svg width="${size}" height="${Math.round(size * 1.1)}" viewBox="0 0 40 44" aria-hidden="true" style="color:${color};flex-shrink:0">
        <path d="M3 10a3 3 0 0 1 3-3h9l5 5h14a3 3 0 0 1 3 3v20H3Z" fill="currentColor"/>
        <path d="M4 16h33v3H4z" fill="${ink}" opacity=".6"/>
        <path d="M2 20h37l-3 17H5z" fill="currentColor"/>
      </svg>`;
    }
    const inner =
      size >= 30
        ? `<text x="20" y="29" text-anchor="middle" fill="${ink}" font-size="${label.length > 3 ? 8 : 10}" font-weight="750" font-family="-apple-system, sans-serif">${label}</text>`
        : kind === "video"
          ? `<path d="m16 19 10 6-10 6z" fill="${ink}"/>`
          : kind === "image"
            ? `<circle cx="15" cy="20" r="3" fill="${ink}"/><path d="m10 33 8-8 5 4 4-5 4 9z" fill="${ink}"/>`
            : `<path d="M12 22h15M12 27h15M12 32h10" stroke="${ink}" stroke-width="2" opacity=".9"/>`;

    return `<svg width="${size}" height="${Math.round(size * 1.1)}" viewBox="0 0 40 44" aria-hidden="true" style="color:${color};flex-shrink:0">
      <path d="M8 2h17l10 10v27a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z" fill="currentColor"/>
      <path d="M25 2v8a2 2 0 0 0 2 2h8Z" fill="#102630" opacity=".28"/>
      ${inner}
    </svg>`;
  }

  /* ------------------------------------------------------------------------
     4. Faithful Interactive 3am_S3Dock v0.9.0 Desktop App
     ------------------------------------------------------------------------ */
  const PANE_PRESETS = {
    "local-bucket": {
      left: {
        kindLabel: "Local files",
        subLabel: "Your computer",
        title: "Launch assets",
        path: "/Users/studio/Launch assets",
        pill: "LOCAL",
        pillConnected: false,
        crumb: "Launch assets",
        view: "grid",
        items: [
          { id: "l1", name: "Campaign assets", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "l2", name: "Product footage", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "l3", name: "Gameplay preview.mp4", kind: "video", size: "120.81 MB", bytes: 120.81, selected: true, mime: "video/mp4", etag: '"9f8c2a1b7d-16"' },
          { id: "l4", name: "Brand guidelines.pdf", kind: "pdf", size: "1.34 MB", bytes: 1.34, selected: false, mime: "application/pdf", etag: '"4b71e90c33-1"' },
          { id: "l5", name: "ambient-track.mp3", kind: "audio", size: "4.82 MB", bytes: 4.82, selected: false, mime: "audio/mpeg", etag: '"2c6e180f91-1"' },
          { id: "l6", name: "config.json", kind: "data", size: "14.2 KB", bytes: 0.01, selected: false, mime: "application/json", etag: '"8a3b4211fe-1"' },
          { id: "l7", name: "Product catalogue.xlsx", kind: "spreadsheet", size: "122.07 KB", bytes: 0.12, selected: false, mime: "application/vnd.openxmlformats", etag: '"1a9d63f108-1"' },
          { id: "l8", name: "Website source.zip", kind: "archive", size: "38.60 MB", bytes: 38.6, selected: false, mime: "application/zip", etag: '"7d10e4402b-5"' },
        ],
      },
      right: {
        kindLabel: "explorer-qa",
        subLabel: "S3 COMPATIBLE",
        title: "explorer-qa",
        path: "AWS S3 · eu-central-1 · S3-compatible API",
        uriBase: "s3://explorer-qa/2026-launch",
        pill: "● Connected",
        pillConnected: true,
        crumb: "explorer-qa / 2026-launch",
        view: "list",
        items: [
          { id: "r1", name: "Documents", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "r2", name: "Gameplay", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "r3", name: "Brand guidelines.pdf", kind: "pdf", size: "1.34 MB", bytes: 1.34, selected: true, mime: "application/pdf", etag: '"4b71e90c33-1"' },
          { id: "r4", name: "campaign-data.csv", kind: "spreadsheet", size: "122.07 KB", bytes: 0.12, selected: false, mime: "text/csv", etag: '"1a9d63f108-1"' },
          { id: "r5", name: "Keynote_Demo_4K.mp4", kind: "video", size: "186.40 MB", bytes: 186.4, selected: false, mime: "video/mp4", etag: '"e730ab211c-24"' },
          { id: "r6", name: "hero-banner.webp", kind: "image", size: "642.4 KB", bytes: 0.64, selected: false, mime: "image/webp", etag: '"5e21a884bc-1"' },
          { id: "r7", name: "metadata.json", kind: "data", size: "18.4 KB", bytes: 0.02, selected: false, mime: "application/json", etag: '"c0219e84da-1"' },
          { id: "r8", name: "release-notes.md", kind: "document", size: "24.8 KB", bytes: 0.02, selected: false, mime: "text/markdown", etag: '"3f9910e5a2-1"' },
        ],
      },
    },
    "bucket-bucket": {
      left: {
        kindLabel: "team-assets",
        subLabel: "AWS S3 · EU-CENTRAL-1",
        title: "team-assets",
        path: "AWS S3 · eu-central-1 · S3-compatible API",
        uriBase: "s3://team-assets/masters",
        pill: "● Connected",
        pillConnected: true,
        crumb: "team-assets / masters",
        view: "grid",
        items: [
          { id: "bb1", name: "4K_Keynote_Master.mp4", kind: "video", size: "642.4 MB", bytes: 642.4, selected: true, mime: "video/mp4", etag: '"a410f92b31-81"' },
          { id: "bb2", name: "Q4_Press_Kit.pdf", kind: "pdf", size: "18.6 MB", bytes: 18.6, selected: true, mime: "application/pdf", etag: '"8b22e0a771-3"' },
          { id: "bb3", name: "press-stills", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "bb4", name: "product-hero.webp", kind: "image", size: "1.92 MB", bytes: 1.92, selected: false, mime: "image/webp", etag: '"5f2c09bb12-1"' },
          { id: "bb5", name: "manifest.json", kind: "data", size: "9.4 KB", bytes: 0.01, selected: false, mime: "application/json", etag: '"9e0144bc22-1"' },
          { id: "bb6", name: "storage.rs", kind: "code", size: "41.2 KB", bytes: 0.04, selected: false, mime: "text/x-rust", etag: '"d092b411c2-1"' },
        ],
      },
      right: {
        kindLabel: "media-cdn",
        subLabel: "CLOUDFLARE R2 · AUTO",
        title: "media-cdn",
        path: "Cloudflare R2 · auto · Zero-egress edge",
        uriBase: "r2://media-cdn/public/v0.8",
        pill: "● Connected",
        pillConnected: true,
        crumb: "media-cdn / public / v0.8",
        view: "list",
        items: [
          { id: "r21", name: "thumbnails", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "r22", name: "edge-config.yaml", kind: "data", size: "6.1 KB", bytes: 0.01, selected: false, mime: "application/yaml", etag: '"d102a7e449-1"' },
          { id: "r23", name: "poster-light.png", kind: "image", size: "820 KB", bytes: 0.82, selected: false, mime: "image/png", etag: '"6c91be218a-1"' },
          { id: "r24", name: "3am_S3Dock-0.9.0.dmg", kind: "executable", size: "14.4 MB", bytes: 14.4, selected: false, mime: "application/octet-stream", etag: '"7f5052dc95-2"' },
        ],
      },
    },
    "local-local": {
      left: {
        kindLabel: "Local files",
        subLabel: "SSD Scratch",
        title: "SSD_Exports",
        path: "/Volumes/SSD_Scratch/Exports",
        pill: "LOCAL A",
        pillConnected: false,
        crumb: "SSD_Scratch / Exports",
        view: "grid",
        items: [
          { id: "ll1", name: "Final_Cut_Export.mp4", kind: "video", size: "412.0 MB", bytes: 412.0, selected: true, mime: "video/mp4", etag: "local-inode" },
          { id: "ll2", name: "Deck_v4_Print.pdf", kind: "pdf", size: "9.8 MB", bytes: 9.8, selected: false, mime: "application/pdf", etag: "local-inode" },
          { id: "ll3", name: "icons-export", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "ll4", name: "tokens.ts", kind: "code", size: "12.2 KB", bytes: 0.01, selected: false, mime: "text/typescript", etag: "local-inode" },
        ],
      },
      right: {
        kindLabel: "Local files",
        subLabel: "Studio Archive",
        title: "Archive_2026",
        path: "/Users/studio/Archive/2026-11",
        pill: "LOCAL B",
        pillConnected: false,
        crumb: "Archive / 2026-11",
        view: "list",
        items: [
          { id: "lr1", name: "Backups", kind: "folder", size: "—", bytes: 0, selected: false },
          { id: "lr2", name: "SHA256SUMS.txt", kind: "document", size: "2.1 KB", bytes: 0.0, selected: false, mime: "text/plain", etag: "local-inode" },
          { id: "lr3", name: "Geist-Medium.woff2", kind: "font", size: "184 KB", bytes: 0.18, selected: false, mime: "font/woff2", etag: "local-inode" },
        ],
      },
    },
  };

  let paneMode = "local-bucket";
  let appState = clone(PANE_PRESETS[paneMode]);
  let inspectorItem = null; // Starts closed so both dual panes shine cleanly at first glance!
  let inspectorTab = "preview";
  let videoPlaying = true;
  let videoPct = 38;
  let copyInProgress = false;
  let transfersLog = [];
  let transfersOpen = false;
  let draggedPayload = null;

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function renderAppPane(side) {
    const pane = appState[side];
    const searchEl = document.getElementById(`rd-${side}-search`);
    const q = (searchEl?.value || "").trim().toLowerCase();

    document.getElementById(`rd-${side}-kind`).textContent = pane.kindLabel;
    document.getElementById(`rd-${side}-sub`).textContent = pane.subLabel;
    document.getElementById(`rd-${side}-title`).textContent = pane.title;
    document.getElementById(`rd-${side}-path`).textContent = pane.path;
    document.getElementById(`rd-${side}-crumb`).textContent = pane.crumb;

    const pillEl = document.getElementById(`rd-${side}-pill`);
    pillEl.textContent = pane.pill;
    pillEl.className = `rd-pill-tag mono${pane.pillConnected ? " rd-pill-connected" : ""}`;

    // Update view toggle active state
    document.querySelectorAll(`[data-view-side="${side}"]`).forEach((b) => {
      b.classList.toggle("active", b.dataset.view === pane.view);
    });

    const filtered = pane.items.filter((i) => i.name.toLowerCase().includes(q));
    document.getElementById(`rd-${side}-count`).textContent = `${filtered.length} items`;

    const sel = pane.items.filter((i) => i.selected);
    const totalMb = sel.reduce((sum, i) => sum + (i.bytes || 0), 0);
    document.getElementById(`rd-${side}-sel`).textContent =
      sel.length > 0 ? `${sel.length} selected · ${totalMb.toFixed(2)} MB` : "Drag or select items";

    const host = document.getElementById(`rd-${side}-entries`);
    host.className = `rd-pane-entries view-${pane.view}`;
    host.innerHTML = "";

    filtered.forEach((item) => {
      const el = document.createElement("div");
      el.draggable = true;
      el.addEventListener("dragstart", (e) => {
        draggedPayload = { fromSide: side, itemId: item.id };
        e.dataTransfer?.setData("text/plain", item.name);
      });

      if (pane.view === "grid") {
        el.className = `rd-grid-card${item.selected ? " selected" : ""}`;
        el.innerHTML = `
          <input type="checkbox" ${item.selected ? "checked" : ""} aria-label="Select ${item.name}" />
          ${renderFileIconSvg(item.kind, 38)}
          <strong>${item.name}</strong>
          <small>${item.size}</small>
        `;
      } else {
        el.className = `rd-list-row${item.selected ? " selected" : ""}`;
        el.innerHTML = `
          <input type="checkbox" ${item.selected ? "checked" : ""} aria-label="Select ${item.name}" />
          ${renderFileIconSvg(item.kind, 20)}
          <span class="rd-list-name">${item.name}</span>
          <span class="rd-list-size">${item.size}</span>
        `;
      }

      const cb = el.querySelector("input");
      cb.addEventListener("click", (e) => {
        e.stopPropagation();
        item.selected = cb.checked;
        renderAppPane(side);
      });

      el.addEventListener("click", () => {
        if (item.kind !== "folder") {
          const base = (pane.uriBase || pane.path).replace(/\/+$/, "");
          inspectorItem = { ...item, fullUri: `${base}/${item.name}` };
          openInspector();
        }
      });

      host.appendChild(el);
    });
  }

  function openInspector() {
    const drawer = document.getElementById("rd-inspector");
    if (!drawer || !inspectorItem) return;
    drawer.classList.remove("closed");
    renderInspectorBody();
  }

  function closeInspector() {
    document.getElementById("rd-inspector")?.classList.add("closed");
  }

  function renderInspectorBody() {
    const body = document.getElementById("rd-insp-body");
    if (!body || !inspectorItem) return;
    const item = inspectorItem;

    if (inspectorTab === "details") {
      body.innerHTML = `
        <div class="rd-insp-name">${item.name}</div>
        <div class="rd-insp-uri mono">${item.fullUri}</div>
        <div class="rd-kv-list">
          <div class="rd-kv"><span>Content-Type</span><strong class="mono">${item.mime || "application/octet-stream"}</strong></div>
          <div class="rd-kv"><span>Size</span><strong class="mono">${item.size}</strong></div>
          <div class="rd-kv"><span>ETag</span><strong class="mono">${item.etag || '"8f12c9a1-1"'}</strong></div>
          <div class="rd-kv"><span>Encryption</span><strong class="mono">AES256 / TLS 1.3</strong></div>
          <div class="rd-kv"><span>Storage</span><strong class="mono">STANDARD</strong></div>
        </div>
        <div class="rd-share-box">
          <button class="rd-share-btn" id="rd-share-url" type="button">Generate 1h presigned URL</button>
        </div>
      `;
    } else if (inspectorTab === "versions") {
      body.innerHTML = `
        <div class="rd-insp-name">${item.name}</div>
        <div class="rd-insp-uri mono">Object versions &amp; delete markers</div>
        <div class="rd-kv-list">
          <div class="rd-kv"><span>v3 (Current)</span><strong class="mono" style="color:var(--accent)">${item.size}</strong></div>
          <div class="rd-kv"><span>v2 · Nov 24</span><strong class="mono">ETag match</strong></div>
          <div class="rd-kv"><span>v1 · Nov 18</span><strong class="mono">Initial upload</strong></div>
          <div class="rd-kv"><span>Delete markers</span><strong class="mono">0</strong></div>
        </div>
        <div class="rd-share-box">
          <button class="rd-share-btn" id="rd-share-url" type="button">Generate 1h presigned URL</button>
        </div>
      `;
    } else {
      let media = "";
      if (item.kind === "video") {
        media = `
          <div class="rd-media-player">
            <div class="rd-video-canvas">
              <div style="display:flex;justify-content:space-between;font-size:0.65rem" class="mono">
                <span>STREAMED SIGNED URL</span>
                <span>00:14 / 00:34</span>
              </div>
              <div class="rd-video-bar">
                <button class="rd-play-btn" id="rd-vid-play" type="button">${videoPlaying ? "❚❚" : "▶"}</button>
                <div class="rd-scrub"><i id="rd-vid-fill" style="width:${videoPct}%"></i></div>
              </div>
            </div>
          </div>
        `;
      } else if (item.kind === "pdf") {
        media = `
          <div class="rd-media-player">
            <div class="rd-pdf-box">
              <div class="rd-pdf-lines"><span></span><span></span><span></span><span></span></div>
              <div style="display:flex;justify-content:space-between;font-size:0.65rem;color:#596d7d" class="mono">
                <span>Bundled PDF.js Local</span>
                <span>Page 1 / 18 · 100%</span>
              </div>
            </div>
          </div>
        `;
      } else {
        const col = fileColors[item.kind] || fileColors.file;
        media = `
          <div class="rd-media-player">
            <div class="rd-video-canvas" style="background:radial-gradient(circle at 28% 30%, ${col}88, #14202b 76%)">
              <div style="display:flex;justify-content:space-between;font-size:0.65rem" class="mono">
                <span>INLINE PREVIEW</span>
                <span>${item.kind.toUpperCase()}</span>
              </div>
              <div style="font-weight:700;font-size:0.95rem">${item.name}</div>
            </div>
          </div>
        `;
      }

      body.innerHTML = `
        ${media}
        <div class="rd-insp-name">${item.name}</div>
        <div class="rd-insp-uri mono">${item.fullUri}</div>
        <div class="rd-kv-list">
          <div class="rd-kv"><span>Size</span><strong class="mono">${item.size}</strong></div>
          <div class="rd-kv"><span>Mode</span><strong class="mono">${item.kind === "video" ? "HTTP 206 stream" : "Local sandbox"}</strong></div>
        </div>
        <div class="rd-share-box">
          <button class="rd-share-btn" id="rd-share-url" type="button">Generate 1h presigned URL</button>
        </div>
      `;

      document.getElementById("rd-vid-play")?.addEventListener("click", () => {
        videoPlaying = !videoPlaying;
        document.getElementById("rd-vid-play").textContent = videoPlaying ? "❚❚" : "▶";
      });
    }

    document.getElementById("rd-share-url")?.addEventListener("click", (e) => {
      const btn = e.currentTarget;
      const url = `https://s3.eu-central-1.amazonaws.com/explorer-qa/${encodeURIComponent(item.name)}?X-Amz-Expires=3600`;
      navigator.clipboard?.writeText(url).catch(() => {});
      btn.textContent = "✓ Copied presigned URL to clipboard";
      setTimeout(() => {
        btn.textContent = "Generate 1h presigned URL";
      }, 1800);
    });
  }

  setInterval(() => {
    if (!videoPlaying || prefersReducedMotion) return;
    const fill = document.getElementById("rd-vid-fill");
    if (fill) {
      videoPct = (videoPct + 2.5) % 100;
      fill.style.width = `${videoPct}%`;
    }
  }, 450);

  function renderTransfersShelf() {
    const doneCount = transfersLog.filter((t) => t.status === "Completed").length;
    const skipCount = transfersLog.filter((t) => t.status === "Skipped").length;
    document.getElementById("rd-tr-count").textContent = String(transfersLog.length);
    document.getElementById("rd-tr-all").textContent = String(transfersLog.length);
    document.getElementById("rd-tr-done").textContent = String(doneCount);
    document.getElementById("rd-tr-skip").textContent = String(skipCount);

    const listEl = document.getElementById("rd-transfers-list");
    listEl.hidden = !transfersOpen;
    document.getElementById("rd-tr-chev").textContent = transfersOpen ? "▾" : "▴";
    document.getElementById("rd-transfers-toggle").setAttribute("aria-expanded", String(transfersOpen));

    if (!transfersLog.length) {
      listEl.innerHTML = `<div class="mono" style="font-size:0.7rem;color:var(--app-muted);padding:6px">No transfers yet. Drag a file between panes or click Copy selected.</div>`;
      return;
    }

    listEl.innerHTML = transfersLog
      .map(
        (t) => `
      <div class="rd-tr-row">
        <span style="display:inline-flex;align-items:center;gap:8px;min-width:0">
          ${renderFileIconSvg(t.kind, 18)}
          <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${t.name}</strong>
          <small class="mono" style="color:var(--app-muted)">→ ${t.dest}</small>
        </span>
        <span class="rd-tr-pill mono">${t.status} · ${t.size}</span>
      </div>`,
      )
      .join("");
  }

  function triggerCopy(fromSide, toSide, explicitItemId = null) {
    if (copyInProgress) return;
    let items = [];
    if (explicitItemId) {
      const found = appState[fromSide].items.find((i) => i.id === explicitItemId);
      if (found) items = [found];
    } else {
      items = appState[fromSide].items.filter((i) => i.selected);
      if (!items.length) {
        const first = appState[fromSide].items.find((i) => i.kind !== "folder") || appState[fromSide].items[0];
        if (first) items = [first];
      }
    }
    if (!items.length) return;

    copyInProgress = true;
    const panel = document.getElementById("rd-copy-progress");
    const titleEl = document.getElementById("rd-cp-title");
    const pctEl = document.getElementById("rd-cp-pct");
    const fillEl = document.getElementById("rd-cp-fill");
    const subEl = document.getElementById("rd-cp-sub");

    panel.hidden = false;
    titleEl.textContent = `Copying ${items.length} item${items.length > 1 ? "s" : ""} → ${appState[toSide].title}`;
    let pct = 0;

    const timer = setInterval(() => {
      pct = Math.min(100, pct + 16);
      pctEl.textContent = `${pct}%`;
      fillEl.style.width = `${pct}%`;
      const cur = items[Math.min(items.length - 1, Math.floor((pct / 100) * items.length))];
      subEl.textContent =
        pct < 100
          ? `Streaming ${cur.name} · 8 MiB multipart · no-clobber`
          : `Finished copy to ${appState[toSide].title}`;

      if (pct >= 100) {
        clearInterval(timer);
        let copied = 0;
        let skipped = 0;
        items.forEach((src) => {
          const exists = appState[toSide].items.some((t) => t.name === src.name);
          if (exists) {
            skipped += 1;
            transfersLog.unshift({ name: src.name, kind: src.kind, size: src.size, dest: appState[toSide].title, status: "Skipped" });
          } else {
            copied += 1;
            appState[toSide].items.unshift({
              ...src,
              id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              selected: false,
            });
            transfersLog.unshift({ name: src.name, kind: src.kind, size: src.size, dest: appState[toSide].title, status: "Completed" });
          }
        });
        subEl.textContent = `Complete: ${copied} copied, ${skipped} skipped (existing)`;
        transfersOpen = true;
        renderAppPane(toSide);
        renderTransfersShelf();
        setTimeout(() => {
          panel.hidden = true;
          fillEl.style.width = "0%";
          copyInProgress = false;
        }, 2100);
      }
    }, 105);
  }

  // Drag-and-drop listeners on both panes
  document.querySelectorAll("[data-drop-side]").forEach((paneEl) => {
    const targetSide = paneEl.dataset.dropSide;
    paneEl.addEventListener("dragover", (e) => {
      if (draggedPayload && draggedPayload.fromSide !== targetSide) {
        e.preventDefault();
        paneEl.classList.add("drop-over");
      }
    });
    paneEl.addEventListener("dragleave", () => paneEl.classList.remove("drop-over"));
    paneEl.addEventListener("drop", (e) => {
      e.preventDefault();
      paneEl.classList.remove("drop-over");
      if (draggedPayload && draggedPayload.fromSide !== targetSide) {
        triggerCopy(draggedPayload.fromSide, targetSide, draggedPayload.itemId);
      }
      draggedPayload = null;
    });
  });

  // Wire up app controls
  function setAppTheme(theme) {
    realDockApp.setAttribute("data-theme", theme);
    document.querySelectorAll("[data-app-theme]").forEach((b) => {
      b.classList.toggle("active", b.dataset.appTheme === theme);
    });
  }

  document.querySelectorAll("[data-app-theme]").forEach((b) => {
    b.addEventListener("click", () => setAppTheme(b.dataset.appTheme));
  });

  document.getElementById("rd-theme-cycle")?.addEventListener("click", () => {
    const next = realDockApp.getAttribute("data-theme") === "dark" ? "light" : "dark";
    setAppTheme(next);
  });

  document.getElementById("rd-sidebar-toggle")?.addEventListener("click", () => {
    document.getElementById("rd-shell")?.classList.toggle("sidebar-collapsed");
  });

  document.querySelectorAll("[data-pane-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-pane-mode]").forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      paneMode = btn.dataset.paneMode;
      appState = clone(PANE_PRESETS[paneMode]);
      closeInspector();
      renderAppPane("left");
      renderAppPane("right");
    });
  });

  document.querySelectorAll("[data-view-side]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState[btn.dataset.viewSide].view = btn.dataset.view;
      renderAppPane(btn.dataset.viewSide);
    });
  });

  document.querySelectorAll("[data-insp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-insp]").forEach((t) => t.classList.remove("active"));
      btn.classList.add("active");
      inspectorTab = btn.dataset.insp;
      renderInspectorBody();
    });
  });

  document.getElementById("rd-insp-close")?.addEventListener("click", closeInspector);
  document.getElementById("rd-copy-lr")?.addEventListener("click", () => triggerCopy("left", "right"));
  document.getElementById("rd-copy-rl")?.addEventListener("click", () => triggerCopy("right", "left"));
  document.getElementById("rd-left-search")?.addEventListener("input", () => renderAppPane("left"));
  document.getElementById("rd-right-search")?.addEventListener("input", () => renderAppPane("right"));

  document.getElementById("rd-transfers-toggle")?.addEventListener("click", () => {
    transfersOpen = !transfersOpen;
    renderTransfersShelf();
  });

  document.getElementById("rd-tr-clear")?.addEventListener("click", () => {
    transfersLog = [];
    renderTransfersShelf();
  });

  document.getElementById("rd-import-btn")?.addEventListener("click", () => {
    document.getElementById("workspaces")?.scrollIntoView({ behavior: "smooth" });
  });

  document.getElementById("rd-connect-btn")?.addEventListener("click", () => {
    document.getElementById("providers")?.scrollIntoView({ behavior: "smooth" });
  });

  // Bucket sidebar quick switches
  document.querySelectorAll("[data-bucket-switch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.bucketSwitch;
      document.querySelectorAll("[data-bucket-switch]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (target === "media-cdn") {
        document.querySelector('[data-pane-mode="bucket-bucket"]')?.click();
      } else {
        document.querySelector('[data-pane-mode="local-bucket"]')?.click();
        appState.right.title = target;
        appState.right.kindLabel = target;
        appState.right.crumb = `${target} / 2026-launch`;
        renderAppPane("right");
      }
    });
  });

  // Start with inspector cleanly closed so both panes shine, ready to open on first file click
  closeInspector();
  renderAppPane("left");
  renderAppPane("right");
  renderTransfersShelf();

  /* ------------------------------------------------------------------------
     5. Auto-Advancing 5-Step Cinematic App Tour
     ------------------------------------------------------------------------ */
  const tourGrid = document.getElementById("tour-grid");
  const tourSteps = Array.from(document.querySelectorAll(".tour-step"));
  const tourStage = document.getElementById("tour-stage");
  let activeTour = 0;
  let tourPaused = false;
  let tourTimer = null;

  const TOUR_VIEWS = [
    {
      badge: "v0.9.0 · SYMMETRIC ARCHITECTURE",
      title: "Local ↔ Bucket · Bucket ↔ Bucket · Local ↔ Local",
      footLeft: "Independent breadcrumbs, history, filters, and List/Grid view per pane",
      footRight: "Up to 10,000 entries per copy plan",
      body: `
        <div class="ts-flow-row">
          <div class="ts-box">
            <div class="mono" style="font-size:0.68rem;color:var(--text-3);margin-bottom:6px">LEFT PANE</div>
            <strong style="display:block;margin-bottom:8px">/Users/studio/Launch assets</strong>
            <div style="display:flex;gap:8px;align-items:center">${renderFileIconSvg("folder", 26)}${renderFileIconSvg("video", 26)}${renderFileIconSvg("pdf", 26)}</div>
          </div>
          <div class="ts-beam mono">
            <span>DRAG &amp; DROP</span>
            <div class="ts-beam-line"></div>
            <span>BIDIRECTIONAL</span>
          </div>
          <div class="ts-box ts-box-dest">
            <div class="mono" style="font-size:0.68rem;color:var(--accent-deep);margin-bottom:6px">RIGHT PANE</div>
            <strong style="display:block;margin-bottom:8px">s3://explorer-qa/2026/</strong>
            <div class="mono" style="font-size:0.72rem;color:var(--text-2)">Preserves empty &amp; nested folders · No-clobber writes</div>
          </div>
        </div>`,
    },
    {
      badge: "HTTP 206 RANGE + BUNDLED PDF.JS",
      title: "Instant Previews — Zero External Viewers",
      footLeft: "MP4, M4V, MOV, WebM, PDF (32 MiB), PNG/WebP/GIF (8 MiB), MP3/WAV",
      footRight: "HTML & SVG scripts never executed",
      body: `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
          <div class="ts-box" style="background:#131c25;color:#eef4f0;border-color:#263746">
            <div class="mono" style="font-size:0.66rem;color:#6df94d;margin-bottom:8px">● STREAMING SIGNED URL</div>
            <strong style="display:block;color:#fff;margin-bottom:6px">Gameplay preview.mp4</strong>
            <div style="height:6px;border-radius:99px;background:rgba(255,255,255,0.16);overflow:hidden;margin:10px 0">
              <div style="width:58%;height:100%;background:linear-gradient(90deg,#39d614,#28c8d3)"></div>
            </div>
            <span class="mono" style="font-size:0.68rem;color:#9eb3c4">Seek immediately · 4.2 MB buffered of 120.8 MB</span>
          </div>
          <div class="ts-box">
            <div class="mono" style="font-size:0.66rem;color:#e55b52;margin-bottom:8px">LOCAL PDF.JS ENGINE</div>
            <strong style="display:block;margin-bottom:6px">Brand guidelines.pdf</strong>
            <p style="margin:0;font-size:0.8rem;color:var(--text-2)">Page controls &amp; zoom built straight into the desktop app. Private documents never touch third-party servers.</p>
          </div>
        </div>`,
    },
    {
      badge: "CROSS-PROVIDER MULTIPART ENGINE",
      title: "Stream AWS S3 Straight into Cloudflare R2",
      footLeft: "Preserves Content-Type & custom metadata",
      footRight: "Conditional writes · Auto-aborted on failure",
      body: `
        <div class="ts-flow-row">
          <div class="ts-box">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              <img src="./assets/providers/aws.svg" alt="" width="20" height="20"/>
              <strong class="mono" style="font-size:0.8rem">s3://prod-masters</strong>
            </div>
            <span class="mono" style="font-size:0.72rem;color:var(--text-2)">4K_Keynote_Master.mp4 · 642 MB</span>
          </div>
          <div class="ts-beam mono">
            <span>8 MiB CHUNKS</span>
            <div class="ts-beam-line"></div>
            <span>RUST STREAM</span>
          </div>
          <div class="ts-box ts-box-dest">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              <img src="./assets/providers/cloudflare.svg" alt="" width="20" height="20"/>
              <strong class="mono" style="font-size:0.8rem">r2://edge-cdn</strong>
            </div>
            <span class="mono" style="font-size:0.72rem;color:var(--accent-deep)">✓ Existing keys skipped safely</span>
          </div>
        </div>`,
    },
    {
      badge: "14 CATEGORIES + EXTENSION OVERRIDES",
      title: "Scan Thousand-Object Buckets at a Glance",
      footLeft: "Saved locally on device · Applied in both Light & Dark themes",
      footRight: "Example: give .mp4 and .mov distinct colors",
      body: `
        <div style="display:flex;flex-wrap:wrap;gap:14px;justify-content:center;padding:8px 0">
          ${["folder", "pdf", "video", "image", "audio", "spreadsheet", "code", "data", "archive", "document"]
            .map((k) => `<div style="display:flex;flex-direction:column;align-items:center;gap:5px">${renderFileIconSvg(k, 40)}<span class="mono" style="font-size:0.66rem;color:var(--text-2)">${k}</span></div>`)
            .join("")}
        </div>`,
    },
    {
      badge: "PRODUCTION SAFETY RAILS",
      title: "Reviewed Folder Deletion, Versions & Presigned URLs",
      footLeft: "Snapshot review expires in 5 minutes · Bucket root locked",
      footRight: "One-click expiring share link → system clipboard",
      body: `
        <div style="display:grid;gap:9px">
          <div class="ts-box" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px">
            <span><strong>v3 (Latest)</strong> · <code class="mono" style="font-size:0.74rem">ETag "5e21a884bc-1"</code></span>
            <span class="ts-badge mono">Active · 642 KB</span>
          </div>
          <div class="ts-box" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px">
            <span><strong>Reviewed Delete Plan</strong> · 42 deduplicated keys</span>
            <span class="mono" style="font-size:0.72rem;color:#c53e46">Expires in 04:58</span>
          </div>
        </div>`,
    },
  ];

  function renderTourStep(idx) {
    activeTour = idx;
    tourSteps.forEach((btn, i) => {
      const isAct = i === idx;
      btn.classList.toggle("active", isAct);
      btn.setAttribute("aria-selected", String(isAct));
      // Restart progress animation cleanly
      const fill = btn.querySelector(".tour-bar-fill");
      if (fill) {
        fill.style.animation = "none";
        void fill.offsetWidth;
        fill.style.animation = "";
      }
    });

    const v = TOUR_VIEWS[idx];
    if (tourStage) {
      tourStage.innerHTML = `
        <div class="ts-enter" style="display:flex;flex-direction:column;gap:18px;flex:1;justify-content:space-between">
          <div class="ts-head">
            <strong style="font-size:1.14rem">${v.title}</strong>
            <span class="ts-badge mono">${v.badge}</span>
          </div>
          <div class="ts-canvas">${v.body}</div>
          <div class="ts-foot mono">
            <span>${v.footLeft}</span>
            <span>${v.footRight}</span>
          </div>
        </div>
      `;
    }
  }

  function scheduleTour() {
    clearInterval(tourTimer);
    if (prefersReducedMotion) return;
    tourTimer = setInterval(() => {
      if (!tourPaused) {
        renderTourStep((activeTour + 1) % TOUR_VIEWS.length);
      }
    }, 6200);
  }

  tourSteps.forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      renderTourStep(idx);
      scheduleTour();
    });
  });

  if (tourGrid) {
    tourGrid.addEventListener("mouseenter", () => {
      tourPaused = true;
      tourGrid.classList.add("paused");
    });
    tourGrid.addEventListener("mouseleave", () => {
      tourPaused = false;
      tourGrid.classList.remove("paused");
    });
  }

  renderTourStep(0);
  scheduleTour();

  /* ------------------------------------------------------------------------
     6. .3am Workspaces & CLI Snippets Workbench
     ------------------------------------------------------------------------ */
  const SNIPPETS = {
    workspace: {
      foot: "Schema v1 · .3am workspace imports · 1–20 connections · 100 buckets max",
      code: `{
  "kind": "3am.dock.workspace",
  "version": 1,
  "name": "Team storage",
  "connections": [
    {
      "id": "aws-production",
      "name": "Production",
      "provider": "AWS S3",
      "endpoint": "https://s3.eu-central-1.amazonaws.com",
      "region": "eu-central-1",
      "buckets": ["team-assets", "team-backups"],
      "credentials": {
        "accessKey": "ASIA_TEMP_ACCESS_KEY",
        "secretKey": "TEMP_SECRET_KEY",
        "sessionToken": "OPTIONAL_STS_TOKEN",
        "expiresAt": "2026-11-26T18:00:00Z"
      },
      "pathStyle": true
    },
    {
      "id": "r2-media",
      "name": "Edge Media",
      "provider": "Cloudflare R2",
      "endpoint": "https://<account-id>.r2.cloudflarestorage.com",
      "region": "auto",
      "buckets": ["media-cdn"],
      "credentials": {
        "accessKey": "R2_ACCESS_KEY",
        "secretKey": "R2_SECRET_KEY"
      }
    }
  ]
}`,
    },
    cli: {
      foot: "AWS CLI v2 · Exports SSO or profile credentials directly into validated 3am_S3Dock JSON",
      code: `# Export active AWS CLI v2 profile (including SSO temporary creds)
PROFILE="production"
REGION="eu-central-1"

aws configure export-credentials \\
  --profile "$PROFILE" \\
  --format process | python3 -c '
import json, sys
c = json.load(sys.stdin)
print(json.dumps({
  "provider": "AWS S3",
  "endpoint": "https://s3.eu-central-1.amazonaws.com",
  "region": "eu-central-1",
  "credentials": {
    "accessKey": c["AccessKeyId"],
    "secretKey": c["SecretAccessKey"],
    "sessionToken": c.get("SessionToken", ""),
    "expiresAt": c.get("Expiration", "")
  }
}, indent=2))
' | pbcopy

# Paste into 3am_S3Dock → Connect storage → Connection JSON`,
    },
    python: {
      foot: "Python / boto3 · Resolves active credentials into a portable .3am workspace document",
      code: `import json, boto3

session = boto3.Session(profile_name="production")
creds = session.get_credentials().get_frozen_credentials()

workspace = {
    "kind": "3am.dock.workspace",
    "version": 1,
    "name": "Production AWS",
    "connections": [{
        "id": "aws-prod",
        "name": "Production",
        "provider": "AWS S3",
        "endpoint": "https://s3.eu-central-1.amazonaws.com",
        "region": "eu-central-1",
        "buckets": ["team-assets"],
        "credentials": {
            "accessKey": creds.access_key,
            "secretKey": creds.secret_key,
            "sessionToken": creds.token or ""
        }
    }]
}
print(json.dumps(workspace, indent=2))`,
    },
  };

  let curSnippet = "workspace";
  const wbPre = document.getElementById("wb-pre");
  const wbFoot = document.getElementById("wb-foot");

  function renderWorkbench(key) {
    curSnippet = key;
    if (wbPre) wbPre.textContent = SNIPPETS[key].code;
    if (wbFoot) wbFoot.textContent = SNIPPETS[key].foot;
  }

  document.querySelectorAll("[data-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-code]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderWorkbench(btn.dataset.code);
    });
  });

  document.getElementById("wb-copy-btn")?.addEventListener("click", (e) => {
    const btn = e.currentTarget;
    navigator.clipboard?.writeText(SNIPPETS[curSnippet].code).catch(() => {});
    btn.textContent = "✓ Copied";
    setTimeout(() => {
      btn.textContent = "Copy";
    }, 1600);
  });

  renderWorkbench("workspace");

  /* ------------------------------------------------------------------------
     7. Live 14 File-Type Color Studio (Updates Explorer Panes in Real Time!)
     ------------------------------------------------------------------------ */
  const COLOR_ITEMS = [
    { kind: "folder", label: "Folders", sample: "Campaign assets/", exts: "All folders" },
    { kind: "pdf", label: "PDF", sample: "Brand guidelines.pdf", exts: "PDF" },
    { kind: "document", label: "Docs", sample: "release-notes.md", exts: "DOC, DOCX, TXT, MD" },
    { kind: "spreadsheet", label: "Sheets", sample: "campaign-data.csv", exts: "XLS, XLSX, CSV" },
    { kind: "presentation", label: "Slides", sample: "Keynote_2026.key", exts: "PPT, PPTX, KEY" },
    { kind: "image", label: "Images", sample: "hero-banner.webp", exts: "JPG, PNG, SVG, WEBP" },
    { kind: "video", label: "Videos", sample: "Gameplay preview.mp4", exts: "MP4, MOV, WEBM" },
    { kind: "audio", label: "Audio", sample: "ambient-track.mp3", exts: "MP3, WAV, FLAC" },
    { kind: "archive", label: "Archives", sample: "Website source.zip", exts: "ZIP, RAR, TAR" },
    { kind: "code", label: "Code", sample: "storage.rs", exts: "JS, TS, PY, RS" },
    { kind: "data", label: "Data", sample: "multi-storage.3am", exts: "JSON, YAML, XML" },
    { kind: "font", label: "Fonts", sample: "Geist-Medium.woff2", exts: "TTF, OTF, WOFF" },
    { kind: "executable", label: "Apps", sample: "3am_S3Dock-0.9.0.dmg", exts: "DMG, EXE, APP" },
    { kind: "file", label: "Other", sample: "snapshot.bin", exts: "Unrecognized types" },
  ];

  let activeSwatch = 6;
  const swatchGrid = document.getElementById("swatch-grid");
  const swatchDetail = document.getElementById("swatch-detail");

  function renderColorStudio() {
    if (!swatchGrid || !swatchDetail) return;
    swatchGrid.innerHTML = "";
    COLOR_ITEMS.forEach((item, idx) => {
      const col = fileColors[item.kind];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `swatch-item${idx === activeSwatch ? " active" : ""}`;
      btn.style.setProperty("--sw", col);
      btn.innerHTML = `
        ${renderFileIconSvg(item.kind, 34)}
        <span>${item.label}</span>
      `;
      btn.addEventListener("click", () => {
        activeSwatch = idx;
        renderColorStudio();
      });
      swatchGrid.appendChild(btn);
    });

    const cur = COLOR_ITEMS[activeSwatch];
    const col = fileColors[cur.kind];
    swatchDetail.innerHTML = `
      <div class="sd-left">
        ${renderFileIconSvg(cur.kind, 42)}
        <div>
          <strong style="display:block;font-size:0.94rem">${cur.sample}</strong>
          <span class="mono" style="font-size:0.74rem;color:var(--text-3)">${cur.label} · ${cur.exts} · ${col.toUpperCase()}</span>
        </div>
      </div>
      <div class="sd-right">
        <label for="studio-color-pick">Live swatch override:</label>
        <input type="color" id="studio-color-pick" value="${col}" />
        <button class="sd-reset mono" id="studio-color-reset" type="button">Reset default</button>
      </div>
    `;

    document.getElementById("studio-color-pick")?.addEventListener("input", (e) => {
      fileColors[cur.kind] = e.target.value;
      renderColorStudio();
      renderAppPane("left");
      renderAppPane("right");
      renderTourStep(activeTour);
    });

    document.getElementById("studio-color-reset")?.addEventListener("click", () => {
      fileColors[cur.kind] = DEFAULT_FILE_COLORS[cur.kind];
      renderColorStudio();
      renderAppPane("left");
      renderAppPane("right");
      renderTourStep(activeTour);
    });
  }

  renderColorStudio();

  for (const button of document.querySelectorAll('.copy-prompt')) {
    button.hidden = false;
    button.addEventListener('click', async () => {
      const panel = button.closest('.prompt-panel');
      const text = panel.querySelector('.prompt-text');
      const status = panel.querySelector('.copy-status');
      try {
        await navigator.clipboard.writeText(text.textContent);
        status.textContent = 'Copied.';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(text);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = 'Prompt selected. Use your system copy command.';
      }
    });
  }
})();
