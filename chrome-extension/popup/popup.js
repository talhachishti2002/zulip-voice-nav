(function () {
    "use strict";

    const statusEl = document.getElementById("status");
    const toggleBtn = document.getElementById("toggle-btn");

    async function getActiveTab() {
        const tabs = await chrome.tabs.query({active: true, currentWindow: true});
        return tabs[0];
    }

    async function init() {
        const tab = await getActiveTab();
        const url = (tab && tab.url) || "";
        const isZulip =
            /^https:\/\/[^/]+\.zulipchat\.com\//.test(url) ||
            /^http:\/\/(?:localhost|127\.0\.0\.1):9991\//.test(url);

        if (!isZulip || !tab || !tab.id) {
            statusEl.textContent = "Open your *.zulipchat.com tab first.";
            statusEl.className = "status warn";
            toggleBtn.disabled = true;
            return;
        }

        chrome.tabs.sendMessage(tab.id, {type: "ZVN_PING"}, (response) => {
            if (chrome.runtime.lastError || !response) {
                statusEl.textContent = "Refresh the Zulip tab once to activate.";
                statusEl.className = "status warn";
                return;
            }
            statusEl.textContent = response.listening
                ? "Active — listening on this tab"
                : "Ready on this Zulip tab";
            statusEl.className = "status ok";
        });

        toggleBtn.addEventListener("click", () => {
            chrome.tabs.sendMessage(tab.id, {type: "ZVN_TOGGLE"}, () => {
                window.close();
            });
        });

        for (const btn of document.querySelectorAll("[data-cmd]")) {
            btn.addEventListener("click", () => {
                const text = btn.getAttribute("data-cmd");
                chrome.tabs.sendMessage(tab.id, {type: "ZVN_RUN", text}, () => {
                    window.close();
                });
            });
        }
    }

    init();
})();
