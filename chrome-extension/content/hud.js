(function () {
    "use strict";

    if (document.getElementById("zvn-hud")) {
        return;
    }

    const SpeechRecognitionCtor =
        window.SpeechRecognition || window.webkitSpeechRecognition;

    const parser = window.ZulipVoiceParser;
    const {VoiceNavController} = window.ZulipVoiceController;
    const {createDomAdapter} = window.ZulipVoiceAdapter;

    let recognition = null;
    let isListening = false;
    let shouldKeepListening = false;
    let isSpeaking = false;
    let ttsEnabled = true;
    let continuousMode = false;

    const fab = document.createElement("button");
    fab.id = "zvn-fab";
    fab.type = "button";
    fab.className = "zvn-fab";
    fab.title = "Zulip VoiceNav (Alt+V)";
    fab.setAttribute("aria-label", "Toggle Zulip Voice Navigation");
    fab.textContent = "🎤";

    const hud = document.createElement("div");
    hud.id = "zvn-hud";
    hud.className = "zvn-hud zvn-hidden";
    hud.setAttribute("role", "region");
    hud.setAttribute("aria-label", "Zulip Voice Navigation");
    hud.innerHTML = `
        <div class="zvn-header">
            <div class="zvn-title-group">
                <span class="zvn-dot"></span>
                <span>Zulip VoiceNav</span>
            </div>
            <div class="zvn-actions">
                <button type="button" class="zvn-icon-btn" id="zvn-tts-btn" aria-pressed="true" title="Toggle spoken feedback">🔊</button>
                <button type="button" class="zvn-icon-btn" id="zvn-cont-btn" aria-pressed="false" title="Continuous listening">↻</button>
                <button type="button" class="zvn-icon-btn" id="zvn-help-btn" aria-expanded="false" title="Commands list">?</button>
                <button type="button" class="zvn-icon-btn" id="zvn-close-btn" title="Close (Alt+V)">✕</button>
            </div>
        </div>
        <div class="zvn-body">
            <button type="button" class="zvn-mic-btn" id="zvn-mic-btn">Start Listening</button>
            <form class="zvn-text-form" id="zvn-text-form">
                <input type="text" class="zvn-text-input" id="zvn-text-input" placeholder='Try: "go to sandbox"' autocomplete="off" />
                <button type="submit" class="zvn-run-btn">Run</button>
            </form>
            <div class="zvn-status-box" aria-live="polite" aria-atomic="true">
                <div class="zvn-transcript" id="zvn-transcript"></div>
                <div class="zvn-status" id="zvn-status">Click Start Listening or press Alt+V.</div>
            </div>
            <div class="zvn-confirm zvn-hidden" id="zvn-confirm" role="alertdialog">
                <div id="zvn-confirm-text"></div>
                <div class="zvn-confirm-btns">
                    <button type="button" class="zvn-btn-confirm" id="zvn-confirm-yes">Confirm</button>
                    <button type="button" class="zvn-btn-cancel" id="zvn-confirm-no">Cancel</button>
                </div>
            </div>
            <div class="zvn-help zvn-hidden" id="zvn-help"></div>
        </div>
    `;

    document.body.appendChild(fab);
    document.body.appendChild(hud);

    const helpContainer = document.getElementById("zvn-help");
    for (const group of parser.VOICE_COMMAND_HELP) {
        const cat = document.createElement("div");
        cat.className = "zvn-help-cat";
        cat.textContent = group.category;
        const ul = document.createElement("ul");
        ul.className = "zvn-help-list";
        for (const example of group.examples) {
            const li = document.createElement("li");
            li.textContent = example;
            ul.appendChild(li);
        }
        helpContainer.appendChild(cat);
        helpContainer.appendChild(ul);
    }

    const micBtn = document.getElementById("zvn-mic-btn");
    const statusEl = document.getElementById("zvn-status");
    const transcriptEl = document.getElementById("zvn-transcript");
    const confirmBox = document.getElementById("zvn-confirm");
    const confirmText = document.getElementById("zvn-confirm-text");
    const ttsBtn = document.getElementById("zvn-tts-btn");
    const contBtn = document.getElementById("zvn-cont-btn");
    const helpBtn = document.getElementById("zvn-help-btn");
    const textInput = document.getElementById("zvn-text-input");

    function loadPrefs() {
        if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
            chrome.storage.local.get(["zvn_tts", "zvn_continuous"], (res) => {
                if (typeof res.zvn_tts === "boolean") ttsEnabled = res.zvn_tts;
                if (typeof res.zvn_continuous === "boolean") continuousMode = res.zvn_continuous;
                updatePrefButtons();
            });
        }
    }

    function savePrefs() {
        if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
            chrome.storage.local.set({zvn_tts: ttsEnabled, zvn_continuous: continuousMode});
        }
    }

    function updatePrefButtons() {
        ttsBtn.setAttribute("aria-pressed", String(ttsEnabled));
        contBtn.setAttribute("aria-pressed", String(continuousMode));
    }

    function setStatus(message, isError = false) {
        statusEl.textContent = message;
        statusEl.classList.toggle("is-error", isError);
    }

    function speak(text) {
        if (!ttsEnabled || !("speechSynthesis" in window)) {
            return;
        }
        try {
            window.speechSynthesis.cancel();
            const utt = new SpeechSynthesisUtterance(text);
            utt.rate = 1.05;
            utt.onstart = () => {
                isSpeaking = true;
            };
            utt.onend = () => {
                isSpeaking = false;
            };
            utt.onerror = () => {
                isSpeaking = false;
            };
            window.speechSynthesis.speak(utt);
        } catch {
            isSpeaking = false;
        }
    }

    function updateListeningUI() {
        hud.classList.toggle("is-listening", isListening);
        fab.classList.toggle("is-listening", isListening);
        micBtn.textContent = isListening ? "Stop Listening" : "Start Listening";
    }

    function updateConfirmUI() {
        const pending = controller.getPendingConfirmation();
        if (!pending) {
            confirmBox.classList.add("zvn-hidden");
            return;
        }
        confirmText.textContent = pending.prompt;
        confirmBox.classList.remove("zvn-hidden");
    }

    function toggleHelp(forceOpen) {
        const isHidden = helpContainer.classList.contains("zvn-hidden");
        const nextOpen = typeof forceOpen === "boolean" ? forceOpen : isHidden;
        helpContainer.classList.toggle("zvn-hidden", !nextOpen);
        helpBtn.setAttribute("aria-expanded", String(nextOpen));
    }

    const controller = new VoiceNavController(
        createDomAdapter({
            showHelp: () => toggleHelp(true),
            stopListening: () => stopListening(),
        }),
    );

    function runTranscript(text) {
        const trimmed = String(text || "").trim();
        if (!trimmed) return;
        const result = controller.handleTranscript(trimmed);
        transcriptEl.textContent = `“${trimmed}”`;
        setStatus(result.message, !result.ok);
        updateConfirmUI();
        speak(result.spoken);
    }

    function ensureRecognition() {
        if (recognition) return recognition;
        if (!SpeechRecognitionCtor) return null;

        const inst = new SpeechRecognitionCtor();
        inst.continuous = continuousMode;
        inst.interimResults = true;
        inst.lang = navigator.language || "en-US";

        inst.onstart = () => {
            isListening = true;
            updateListeningUI();
            setStatus("Listening… speak a Zulip command.");
        };

        inst.onend = () => {
            isListening = false;
            updateListeningUI();
            if (shouldKeepListening && continuousMode) {
                try {
                    inst.start();
                } catch {
                    shouldKeepListening = false;
                }
            }
        };

        inst.onresult = (event) => {
            if (isSpeaking) return;
            let interim = "";
            for (let i = event.resultIndex; i < event.results.length; i += 1) {
                const res = event.results[i];
                if (!res || !res[0]) continue;
                if (res.isFinal) {
                    runTranscript(res[0].transcript);
                } else {
                    interim += res[0].transcript;
                }
            }
            if (interim.trim()) {
                transcriptEl.textContent = interim.trim();
            }
        };

        inst.onerror = (event) => {
            if (event.error === "aborted") return;
            if (event.error === "no-speech") {
                setStatus("No speech detected. Speak clearly and try again.", false);
                return;
            }
            shouldKeepListening = false;
            isListening = false;
            updateListeningUI();
            if (event.error === "not-allowed" || event.error === "service-not-allowed") {
                setStatus(
                    "Microphone blocked. Click the lock/site icon in the address bar and allow Microphone.",
                    true,
                );
            } else if (event.error === "audio-capture") {
                setStatus("No microphone found. Check your Windows input device.", true);
            } else {
                setStatus(`Speech error: ${event.error}`, true);
            }
        };

        recognition = inst;
        return inst;
    }

    function startListening() {
        const inst = ensureRecognition();
        if (!inst) {
            setStatus(
                "Web Speech API unavailable. Please use Chrome or Edge.",
                true,
            );
            return;
        }
        inst.continuous = continuousMode;
        shouldKeepListening = continuousMode;
        try {
            inst.start();
        } catch {
            // Already running.
        }
    }

    function stopListening() {
        shouldKeepListening = false;
        if (recognition && isListening) {
            try {
                recognition.stop();
            } catch {
                // Ignore.
            }
        }
        isListening = false;
        updateListeningUI();
    }

    function toggleHud() {
        const hidden = hud.classList.contains("zvn-hidden");
        if (hidden) {
            hud.classList.remove("zvn-hidden");
            startListening();
        } else {
            stopListening();
            hud.classList.add("zvn-hidden");
        }
    }

    fab.addEventListener("click", toggleHud);
    micBtn.addEventListener("click", () => {
        if (isListening) {
            stopListening();
            setStatus("Voice navigation paused.");
        } else {
            startListening();
        }
    });
    document.getElementById("zvn-close-btn").addEventListener("click", () => {
        stopListening();
        hud.classList.add("zvn-hidden");
    });
    ttsBtn.addEventListener("click", () => {
        ttsEnabled = !ttsEnabled;
        updatePrefButtons();
        savePrefs();
    });
    contBtn.addEventListener("click", () => {
        continuousMode = !continuousMode;
        if (recognition) recognition.continuous = continuousMode;
        shouldKeepListening = continuousMode && isListening;
        updatePrefButtons();
        savePrefs();
    });
    helpBtn.addEventListener("click", () => toggleHelp());
    document.getElementById("zvn-confirm-yes").addEventListener("click", () => runTranscript("confirm"));
    document.getElementById("zvn-confirm-no").addEventListener("click", () => runTranscript("cancel"));
    document.getElementById("zvn-text-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const value = textInput.value.trim();
        if (!value) return;
        textInput.value = "";
        runTranscript(value);
    });

    window.addEventListener("keydown", (e) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "v") {
            e.preventDefault();
            toggleHud();
        }
    });

    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
            if (!msg || typeof msg !== "object") return;
            if (msg.type === "ZVN_TOGGLE") {
                toggleHud();
                sendResponse({ok: true, open: !hud.classList.contains("zvn-hidden")});
            } else if (msg.type === "ZVN_RUN" && msg.text) {
                hud.classList.remove("zvn-hidden");
                runTranscript(msg.text);
                sendResponse({ok: true});
            } else if (msg.type === "ZVN_PING") {
                sendResponse({ok: true, listening: isListening});
            }
        });
    }

    loadPrefs();
})();
