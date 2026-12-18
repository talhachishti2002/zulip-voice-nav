(function (global) {
    "use strict";

    function normalizeName(text) {
        return String(text || "")
            .replace(/\s+/g, " ")
            .replace(/\d+$/, "")
            .trim();
    }

    function blurActiveOutsideCompose() {
        const active = document.activeElement;
        if (
            active &&
            active !== document.body &&
            (active.tagName === "INPUT" ||
                active.tagName === "TEXTAREA" ||
                active.tagName === "SELECT" ||
                active.isContentEditable)
        ) {
            active.blur();
        }
    }

    function dispatchHotkey(key, opts = {}) {
        blurActiveOutsideCompose();
        const event = new KeyboardEvent("keydown", {
            key,
            code: opts.code || (key.length === 1 ? `Key${key.toUpperCase()}` : key),
            shiftKey: Boolean(opts.shiftKey),
            ctrlKey: Boolean(opts.ctrlKey),
            altKey: Boolean(opts.altKey),
            metaKey: Boolean(opts.metaKey),
            bubbles: true,
            cancelable: true,
        });
        document.body.dispatchEvent(event);

        // Some single-character Zulip hotkeys listen to keypress as well.
        if (key.length === 1 && !opts.ctrlKey && !opts.altKey && !opts.metaKey) {
            const press = new KeyboardEvent("keypress", {
                key,
                shiftKey: Boolean(opts.shiftKey),
                bubbles: true,
                cancelable: true,
            });
            document.body.dispatchEvent(press);
        }
    }

    function clickFirstVisible(selectors) {
        for (const selector of selectors) {
            const el = document.querySelector(selector);
            if (el && el.offsetParent !== null) {
                el.click();
                return true;
            }
        }
        return false;
    }

    function dedupeByName(items) {
        const map = new Map();
        for (const item of items) {
            const key = item.name.toLowerCase();
            if (!key) continue;
            if (!map.has(key) || (item.href && !map.get(key).href)) {
                map.set(key, item);
            }
        }
        return Array.from(map.values());
    }

    function parseStreamSlugFromHref(href) {
        const match = /#narrow\/(?:channel|stream)\/([^/]+)/.exec(href || "");
        return match ? match[1] : "";
    }

    function getChannels() {
        const items = [];

        // Left sidebar channel rows (modern Zulip Cloud).
        const anchors = document.querySelectorAll(
            'a[href^="#narrow/channel/"], a[href^="#narrow/stream/"]',
        );
        for (const a of anchors) {
            const href = a.getAttribute("href") || "";
            if (href.includes("/topic/")) {
                continue;
            }
            const nameEl = a.querySelector(".stream-name, .inbox-stream-name") || a;
            const name = normalizeName(nameEl.textContent);
            const streamSlug = parseStreamSlugFromHref(href);
            if (name && streamSlug) {
                items.push({name, href, streamSlug, el: a});
            }
        }

        // Inbox headers fallback.
        const inboxHeaders = document.querySelectorAll(".inbox-header[data-stream-id]");
        for (const header of inboxHeaders) {
            const streamId = header.getAttribute("data-stream-id");
            const nameEl = header.querySelector(".stream-name, .inbox-stream-name, a");
            const name = normalizeName(nameEl ? nameEl.textContent : header.textContent);
            if (name && streamId) {
                items.push({
                    name,
                    href: `#narrow/channel/${streamId}-${encodeURIComponent(name)}`,
                    streamSlug: streamId,
                    el: header,
                });
            }
        }

        return dedupeByName(items);
    }

    function getTopics(channelItem) {
        const items = [];
        const targetPrefix = channelItem && channelItem.streamSlug
            ? channelItem.streamSlug.split("-")[0]
            : "";

        const topicAnchors = document.querySelectorAll(
            'a[href*="/topic/"]',
        );
        for (const a of topicAnchors) {
            const href = a.getAttribute("href") || "";
            if (targetPrefix) {
                const match = /#narrow\/(?:channel|stream)\/(\d+)/.exec(href);
                if (match && match[1] !== targetPrefix) {
                    continue;
                }
            }
            const nameEl =
                a.querySelector(".topic-name, .inbox-topic-name, .sidebar-topic-name") || a;
            const name = normalizeName(nameEl.textContent);
            if (name) {
                items.push({name, href, el: a});
            }
        }
        return dedupeByName(items);
    }

    function getUsers() {
        const items = [];

        // Direct message links in left sidebar.
        const dmAnchors = document.querySelectorAll('a[href^="#narrow/dm/"]');
        for (const a of dmAnchors) {
            const href = a.getAttribute("href") || "";
            const nameEl =
                a.querySelector(".dm-name, .user-name, .selectable_sidebar_block") || a;
            const name = normalizeName(nameEl.textContent);
            if (name) {
                items.push({name, href, el: a});
            }
        }

        // Right sidebar user list entries.
        const userRows = document.querySelectorAll(
            "#user_presences li[data-user-id], .user-list-sidebar-menu-icon, .user_sidebar_entry",
        );
        for (const row of userRows) {
            const userId = row.getAttribute("data-user-id");
            const nameEl = row.querySelector(".user-name, a.selectable_sidebar_block");
            const rawName = normalizeName(nameEl ? nameEl.textContent : "");
            const cleanName = rawName.replace(/\s*\(you\)\s*$/i, "").trim();
            if (cleanName && userId) {
                items.push({
                    name: cleanName,
                    href: `#narrow/dm/${userId}-${encodeURIComponent(cleanName.replace(/\s+/g, "-"))}`,
                    userId,
                    el: row,
                });
            }
        }

        return dedupeByName(items);
    }

    function openCompose(isDm) {
        if (isDm) {
            if (
                clickFirstVisible([
                    "#new_direct_message_button",
                    "#left_bar_compose_dm_button_big",
                    ".compose_private_button",
                    'button[aria-label*="direct message" i]',
                ])
            ) {
                return;
            }
            dispatchHotkey("x");
            return;
        }
        if (
            clickFirstVisible([
                "#new_conversation_button",
                "#left_bar_compose_stream_button_big",
                ".compose_stream_button",
                'button[aria-label*="conversation" i]',
                'button[aria-label*="compose" i]',
            ])
        ) {
            return;
        }
        dispatchHotkey("c");
    }

    function setTextareaValueAndNotify(textarea, textToInsert) {
        textarea.focus();
        const existing = textarea.value;
        const nextValue = existing
            ? existing.endsWith(" ")
                ? `${existing}${textToInsert}`
                : `${existing} ${textToInsert}`
            : textToInsert;

        const descriptor = Object.getOwnPropertyDescriptor(
            HTMLTextAreaElement.prototype,
            "value",
        );
        if (descriptor && descriptor.set) {
            descriptor.set.call(textarea, nextValue);
        } else {
            textarea.value = nextValue;
        }
        textarea.dispatchEvent(new Event("input", {bubbles: true}));
        textarea.dispatchEvent(new Event("change", {bubbles: true}));
    }

    function getMessageScroller() {
        return (
            document.querySelector(".message-feed") ||
            document.querySelector("#message_feed_container") ||
            document.scrollingElement ||
            document.documentElement
        );
    }

    function createDomAdapter(hooks) {
        return {
            goToHash(hash) {
                window.location.hash = hash;
            },
            openChannel(item) {
                if (item.href) {
                    window.location.hash = item.href;
                } else if (item.el) {
                    item.el.click();
                }
            },
            openTopic(item) {
                if (item.href) {
                    window.location.hash = item.href;
                } else if (item.el) {
                    item.el.click();
                }
            },
            openChannelTopicFallback(channelItem, topicQuery) {
                const base = channelItem.href || `#narrow/channel/${channelItem.streamSlug}`;
                const encodedTopic = encodeURIComponent(topicQuery).replace(/%/g, ".");
                window.location.hash = `${base}/topic/${encodedTopic}`;
            },
            openDm(item) {
                if (item.href) {
                    window.location.hash = item.href;
                } else if (item.el) {
                    item.el.click();
                }
            },
            getChannels,
            getTopics,
            getUsers,
            nextChannel() {
                dispatchHotkey("D", {shiftKey: true});
            },
            prevChannel() {
                dispatchHotkey("A", {shiftKey: true});
            },
            nextUnreadTopic(onlyFollowed) {
                if (onlyFollowed) {
                    dispatchHotkey("N", {shiftKey: true});
                } else {
                    dispatchHotkey("n");
                }
            },
            nextUnreadDm() {
                dispatchHotkey("p");
            },
            scrollDown() {
                const scroller = getMessageScroller();
                scroller.scrollBy({top: Math.max(360, window.innerHeight * 0.7), behavior: "smooth"});
            },
            scrollUp() {
                const scroller = getMessageScroller();
                scroller.scrollBy({top: -Math.max(360, window.innerHeight * 0.7), behavior: "smooth"});
            },
            nextMessage() {
                dispatchHotkey("j");
            },
            prevMessage() {
                dispatchHotkey("k");
            },
            scrollTop() {
                const scroller = getMessageScroller();
                scroller.scrollTo({top: 0, behavior: "smooth"});
            },
            scrollBottom() {
                const scroller = getMessageScroller();
                scroller.scrollTo({top: scroller.scrollHeight, behavior: "smooth"});
            },
            openCompose(isDm) {
                openCompose(isDm);
            },
            reply(privateReply) {
                if (privateReply) {
                    dispatchHotkey("R", {shiftKey: true});
                } else {
                    dispatchHotkey("r");
                }
            },
            startDmCompose(userItem, text) {
                if (userItem.href) {
                    window.location.hash = userItem.href;
                }
                setTimeout(() => {
                    openCompose(true);
                    setTimeout(() => {
                        const textarea = document.querySelector("textarea#compose-textarea");
                        if (textarea) {
                            setTextareaValueAndNotify(textarea, text);
                        }
                    }, 220);
                }, 250);
            },
            dictate(text) {
                let textarea = document.querySelector("textarea#compose-textarea");
                if (!textarea || textarea.offsetParent === null) {
                    openCompose(false);
                    setTimeout(() => {
                        const opened = document.querySelector("textarea#compose-textarea");
                        if (opened) {
                            setTextareaValueAndNotify(opened, text);
                        }
                    }, 200);
                    return;
                }
                setTextareaValueAndNotify(textarea, text);
            },
            sendMessage() {
                const sendBtn = document.querySelector("#compose-send-button");
                const textarea = document.querySelector("textarea#compose-textarea");
                if (!sendBtn || !textarea || !textarea.value.trim() || sendBtn.disabled) {
                    return false;
                }
                sendBtn.click();
                return true;
            },
            cancelCompose() {
                if (!clickFirstVisible(["#compose_close", ".compose_close"])) {
                    dispatchHotkey("Escape", {code: "Escape"});
                }
            },
            starMessage() {
                dispatchHotkey("s", {ctrlKey: true});
                return true;
            },
            markNarrowRead() {
                return clickFirstVisible([
                    ".mark_as_read",
                    'button[aria-label*="mark as read" i]',
                ]);
            },
            markAllRead() {
                return clickFirstVisible([
                    ".mark-all-as-read",
                    'button[aria-label*="mark all" i]',
                ]);
            },
            search(query) {
                const encoded = encodeURIComponent(query).replace(/%/g, ".");
                window.location.hash = `#narrow/search/${encoded}`;
            },
            openSearch() {
                dispatchHotkey("k", {ctrlKey: true});
            },
            clearSearch() {
                if (!clickFirstVisible(["#search_exit"])) {
                    window.location.hash = "#inbox";
                }
            },
            toggleLeftSidebar(state) {
                const hidden = document.body.classList.contains("hide-left-sidebar");
                const shouldClick =
                    state === undefined ||
                    (state === "show" && hidden) ||
                    (state === "hide" && !hidden);
                if (shouldClick) {
                    clickFirstVisible([".left-sidebar-toggle-button"]);
                }
            },
            toggleRightSidebar(state) {
                const hidden = document.body.classList.contains("hide-right-sidebar");
                const shouldClick =
                    state === undefined ||
                    (state === "show" && hidden) ||
                    (state === "hide" && !hidden);
                if (shouldClick) {
                    clickFirstVisible(["#userlist-toggle-button"]);
                }
            },
            setTheme(mode) {
                const root = document.documentElement;
                root.classList.remove("dark-theme", "color-scheme-automatic");
                if (mode === "dark") {
                    root.classList.add("dark-theme");
                } else if (mode === "automatic") {
                    root.classList.add("color-scheme-automatic");
                }
            },
            closeOverlay() {
                dispatchHotkey("Escape", {code: "Escape"});
            },
            showHelp() {
                hooks.showHelp();
            },
            stopListening() {
                hooks.stopListening();
            },
        };
    }

    const api = {createDomAdapter, getChannels, getTopics, getUsers};
    global.ZulipVoiceAdapter = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
