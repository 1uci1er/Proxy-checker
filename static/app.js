(() => {
    "use strict";

    const $ = (id) => document.getElementById(id);

    // ---------- DOM ----------
    const proxyInput   = $("proxy-input");
    const protocolSel  = $("protocol");
    const concurrency  = $("concurrency");
    const concurrencyV = $("concurrency-val");
    const timeout      = $("timeout");
    const timeoutV     = $("timeout-val");
    const checkBtn     = $("check-btn");
    const sampleBtn    = $("sample-btn");
    const errorBox     = $("error-box");
    const resultsSec   = $("results-section");
    const resultsGrid  = $("results-grid");
    const statChecked  = $("stat-checked");
    const statWorking  = $("stat-working");
    const statDead     = $("stat-dead");
    const progressBar  = $("progress-bar");
    const exportTxtBtn = $("export-txt");
    const exportCsvBtn = $("export-csv");
    const copyBtn      = $("copy-working");
    const themeToggle  = $("theme-toggle");

    // ---------- State ----------
    let ws = null;
    let results = [];
    let totalExpected = 0;
    let running = false;

    // ---------- Helpers ----------
    function flagEmoji(cc) {
        if (!cc || cc.length !== 2) return "";
        cc = cc.toUpperCase();
        return String.fromCodePoint(
            0x1f1e6 + cc.charCodeAt(0) - 65,
                                    0x1f1e6 + cc.charCodeAt(1) - 65
        );
    }

    function parseProxies() {
        return proxyInput.value
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
    }

    function showError(msg) {
        errorBox.textContent = msg;
        errorBox.hidden = false;
    }

    function clearError() {
        errorBox.hidden = true;
    }

    function setLoading(on) {
        running = on;
        checkBtn.disabled = on;
        checkBtn.classList.toggle("loading", on);
        checkBtn.querySelector(".btn-label").textContent = on ? "Checking…" : "Check proxies";
    }

    function updateStats() {
        const checked = results.length;
        const working = results.filter((r) => r.is_alive).length;
        statChecked.textContent = checked;
        statWorking.textContent = working;
        statDead.textContent = checked - working;
        if (totalExpected > 0) {
            progressBar.style.width = `${Math.min(100, (checked / totalExpected) * 100)}%`;
        }
    }

    function updateExportButtons() {
        const hasWorking = results.some((r) => r.is_alive);
        exportTxtBtn.disabled = !hasWorking;
        exportCsvBtn.disabled = !hasWorking;
        copyBtn.disabled = !hasWorking;
    }

    // ---------- Render ----------
    function createCard(result, index) {
        const card = document.createElement("div");
        card.className = `result-card ${result.is_alive ? "alive" : "dead"}`;
        card.style.animationDelay = `${Math.min(index * 35, 600)}ms`;

        const flag = flagEmoji(result.country_code);
        const latency =
        result.latency_ms != null ? `${Math.round(result.latency_ms)} ms` : "—";
        const country =
        result.country || (result.country_code ? result.country_code : "Unknown");
        const anonymity = result.anonymity || "—";

        card.innerHTML = `
        <div class="card-top">
        <span class="proxy-addr">${escapeHtml(result.address || "—")}</span>
        <span class="badge ${result.is_alive ? "working" : "dead"}">
        ${result.is_alive ? "WORKING" : "DEAD"}
        </span>
        </div>
        <div class="card-meta">
        <span class="meta-item">
        <span class="flag">${flag}</span> ${escapeHtml(country)}
        </span>
        <span class="meta-item">${latency}</span>
        <span class="meta-item">${escapeHtml(anonymity)}</span>
        <span class="meta-item">${escapeHtml(result.protocol || "")}</span>
        </div>
        `;

        return card;
    }

    function escapeHtml(str) {
        return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    // ---------- Export ----------
    function download(filename, content, mime = "text/plain") {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    function exportTxt() {
        const working = results.filter((r) => r.is_alive).map((r) => r.address);
        download("working-proxies.txt", working.join("\n") + "\n");
    }

    function exportCsv() {
        const header = "address,protocol,latency_ms,country,country_code,anonymity\n";
        const rows = results
        .filter((r) => r.is_alive)
        .map((r) =>
        [
            r.address,
             r.protocol,
             r.latency_ms ?? "",
             `"${(r.country || "").replace(/"/g, '""')}"`,
             r.country_code || "",
             r.anonymity || "",
        ].join(",")
        );
        download("working-proxies.csv", header + rows.join("\n") + "\n", "text/csv");
    }

    async function copyWorking() {
        const working = results.filter((r) => r.is_alive).map((r) => r.address);
        await navigator.clipboard.writeText(working.join("\n"));
        copyBtn.textContent = "Copied!";
        setTimeout(() => (copyBtn.textContent = "Copy working"), 1600);
    }

    // ---------- WebSocket ----------
    function connectAndCheck(proxies) {
        clearError();
        results = [];
        resultsGrid.innerHTML = "";
        resultsSec.hidden = false;
        totalExpected = proxies.length;
        statChecked.textContent = "0";
        statWorking.textContent = "0";
        statDead.textContent = "0";
        progressBar.style.width = "0%";
        updateExportButtons();

        const proto = location.protocol === "https:" ? "wss" : "ws";
        ws = new WebSocket(`${proto}://${location.host}/ws/check`);

        ws.onopen = () => {
            ws.send(
                JSON.stringify({
                    proxies,
                    protocol: protocolSel.value,
                    concurrency: Number(concurrency.value),
                               timeout: Number(timeout.value),
                })
            );
        };

        ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);

            if (msg.type === "started") {
                totalExpected = msg.total;
                return;
            }

            if (msg.type === "result") {
                results.push(msg);
                const card = createCard(msg, results.length - 1);
                resultsGrid.appendChild(card);
                updateStats();
                updateExportButtons();
                return;
            }

            if (msg.type === "done") {
                setLoading(false);
                updateStats();
                updateExportButtons();
                progressBar.style.width = "100%";
                if (results.length === 0) {
                    showError("No results were returned. The proxy list may be invalid.");
                }
                return;
            }

            if (msg.type === "error") {
                setLoading(false);
                showError(msg.message || "An error occurred during checking.");
            }
        };

        ws.onerror = () => {
            setLoading(false);
            showError("WebSocket connection failed. Is the backend running?");
        };

        ws.onclose = () => {
            setLoading(false);
        };
    }

    // ---------- Event listeners ----------
    checkBtn.addEventListener("click", () => {
        const proxies = parseProxies();
        if (proxies.length === 0) {
            showError("Paste at least one proxy address.");
            return;
        }
        setLoading(true);
        connectAndCheck(proxies);
    });

    sampleBtn.addEventListener("click", () => {
        proxyInput.value = [
            "1.2.3.4:8080",
            "socks5://5.6.7.8:1080",
            "http://9.10.11.12:3128",
            "user:pass@13.14.15.16:8000",
        ].join("\n");
    });

    concurrency.addEventListener("input", () => {
        concurrencyV.textContent = concurrency.value;
    });

    timeout.addEventListener("input", () => {
        timeoutV.textContent = `${timeout.value}s`;
    });

    exportTxtBtn.addEventListener("click", exportTxt);
    exportCsvBtn.addEventListener("click", exportCsv);
    copyBtn.addEventListener("click", copyWorking);

    themeToggle.addEventListener("click", () => {
        document.body.classList.toggle("light");
    });

    // Respect system preference on first load
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
        document.body.classList.add("light");
    }
})();
