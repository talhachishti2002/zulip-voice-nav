(function (global) {
    "use strict";

    const VOICE_COMMAND_HELP = [
        {
            category: "Views",
            examples: [
                "open inbox",
                "recent conversations",
                "combined feed",
                "direct messages",
                "mentions",
                "reactions",
                "starred messages",
                "drafts",
                "scheduled messages",
                "open settings",
                "keyboard shortcuts",
            ],
        },
        {
            category: "Channels & Topics",
            examples: [
                "go to sandbox",
                "go to general",
                "go to project updates",
                "open sandbox topic experiments",
                "open general topic greetings",
                "next channel",
                "previous channel",
                "next unread topic",
                "next unread DM",
            ],
        },
        {
            category: "People & DMs",
            examples: [
                "open DM with Welcome Bot",
                "message Alice saying running late",
            ],
        },
        {
            category: "Feed & Compose",
            examples: [
                "scroll down",
                "scroll up",
                "next message",
                "previous message",
                "go to top",
                "go to bottom",
                "new message",
                "reply",
                "type hello everyone",
                "send message (asks confirm)",
                "cancel compose",
                "star message",
            ],
        },
        {
            category: "Search & UI",
            examples: [
                "search for greetings",
                "open search",
                "clear search",
                "toggle left sidebar",
                "hide right sidebar",
                "dark mode",
                "light mode",
                "automatic theme",
                "close",
                "help",
                "stop listening",
            ],
        },
    ];

    const SETTINGS_SECTION_MAP = {
        profile: "profile",
        account: "account-and-privacy",
        privacy: "account-and-privacy",
        security: "account-and-privacy",
        display: "display-settings",
        theme: "display-settings",
        appearance: "display-settings",
        preferences: "display-settings",
        notification: "notifications",
        notifications: "notifications",
        alert: "alert-words",
        alerts: "alert-words",
        "alert words": "alert-words",
        muted: "muted-users",
        "muted users": "muted-users",
        "muted topics": "topics",
        topics: "topics",
        bots: "your-bots",
        bot: "your-bots",
        organization: "organization-settings",
        admin: "organization-settings",
        channels: "streams/subscribed",
        streams: "streams/subscribed",
    };

    const LEADING_FILLERS = [
        /^(?:hey|hi|ok|okay)\s+zulip[\s,]+/,
        /^zulip[\s,]+/,
        /^(?:please|kindly)\s+/,
        /^(?:can|could|would)\s+you\s+(?:please\s+)?/,
    ];

    function normalizeTranscript(raw) {
        let text = String(raw || "")
            .trim()
            .toLowerCase()
            .replace(/[.!?,;:]+$/g, "")
            .replace(/\s+/g, " ");

        let changed = true;
        while (changed) {
            changed = false;
            for (const pattern of LEADING_FILLERS) {
                const stripped = text.replace(pattern, "").trim();
                if (stripped !== text) {
                    text = stripped;
                    changed = true;
                }
            }
        }
        return text;
    }

    function requiresConfirmation(command) {
        return (
            command.type === "send_message" ||
            command.type === "mark_all_read" ||
            command.type === "mark_narrow_read"
        );
    }

    function stripQuotesAndArticles(value) {
        return String(value || "")
            .trim()
            .replace(/^["'#]+|["']+$/g, "")
            .replace(/^(?:the\s+|channel\s+|stream\s+)/, "")
            .trim();
    }

    function extractOriginalTail(raw, normalizedTail) {
        const trimmed = String(raw || "").trim().replace(/[.!?,;:]+$/g, "");
        const lower = trimmed.toLowerCase();
        const index = lower.lastIndexOf(normalizedTail.toLowerCase());
        if (index === -1) {
            return normalizedTail;
        }
        return trimmed.slice(index, index + normalizedTail.length).trim();
    }

    function parseVoiceCommand(raw) {
        const text = normalizeTranscript(raw);
        if (!text) {
            return {type: "unknown", raw};
        }

        // Highest priority: confirmation & voice control.
        if (/^(?:confirm|yes|yes confirm|go ahead|do it|proceed)$/.test(text)) {
            return {type: "confirm"};
        }
        if (/^(?:cancel|no|never ?mind|abort|forget it)$/.test(text)) {
            return {type: "cancel"};
        }
        if (/^(?:stop listening|stop voice|pause listening|voice off|mute mic|turn off mic)$/.test(text)) {
            return {type: "stop_listening"};
        }
        if (/^(?:help|voice help|show commands|what can i say|list commands)$/.test(text)) {
            return {type: "help"};
        }
        if (/^(?:close|close overlay|close modal|dismiss|escape|go back)$/.test(text)) {
            return {type: "close_overlay"};
        }

        // Dictation.
        const dictateMatch = /^(?:type|dictate|write|insert)\s+(.+)$/.exec(text);
        if (dictateMatch && dictateMatch[1]) {
            return {type: "dictate", text: extractOriginalTail(raw, dictateMatch[1])};
        }

        // Send / discard compose.
        if (/^(?:send|send message|send it|send this message|submit message)$/.test(text)) {
            return {type: "send_message"};
        }
        if (/^(?:cancel compose|close compose|discard draft|discard message|cancel message)$/.test(text)) {
            return {type: "cancel_compose"};
        }

        // Draft DM with inline text.
        const messageUserMatch =
            /^(?:message|dm|send a? ?(?:dm|message) to)\s+(.+?)\s+(?:saying|that says|with message|message)\s+(.+)$/.exec(
                text,
            );
        if (messageUserMatch && messageUserMatch[1] && messageUserMatch[2]) {
            return {
                type: "message_user",
                user_query: stripQuotesAndArticles(messageUserMatch[1]),
                text: extractOriginalTail(raw, messageUserMatch[2]),
            };
        }

        // Search.
        const searchMatch =
            /^(?:search(?: for)?|find(?: messages?(?: about| for)?)?|look up)\s+(.+)$/.exec(text);
        if (searchMatch && searchMatch[1]) {
            return {type: "search", query: extractOriginalTail(raw, searchMatch[1])};
        }
        if (/^(?:open search|focus search|start search|search)$/.test(text)) {
            return {type: "open_search"};
        }
        if (/^(?:clear search|exit search|close search|reset search)$/.test(text)) {
            return {type: "clear_search"};
        }

        // Primary views.
        if (/^(?:(?:open|go to|show|view)\s+)?(?:the\s+)?inbox(?:\s+view)?$/.test(text)) {
            return {type: "open_inbox"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:the\s+)?recent(?:\s+conversations?|\s+topics?|\s+view)?$/.test(text)) {
            return {type: "open_recent"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:the\s+)?(?:combined\s+feed|all\s+messages|home(?:\s+view)?|feed)$/.test(text)) {
            return {type: "open_feed"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:all\s+)?(?:direct\s+messages?|dms?|private\s+messages?)$/.test(text)) {
            return {type: "open_dms"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:my\s+)?mentions?(?:\s+view)?$/.test(text)) {
            return {type: "open_mentions"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:my\s+)?reactions?(?:\s+view)?$/.test(text)) {
            return {type: "open_reactions"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:my\s+)?starred(?:\s+messages?|\s+view)?$/.test(text)) {
            return {type: "open_starred"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:my\s+)?drafts?(?:\s+view)?$/.test(text)) {
            return {type: "open_drafts"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:my\s+)?scheduled(?:\s+messages?|\s+view)?$/.test(text)) {
            return {type: "open_scheduled"};
        }
        if (/^(?:(?:open|go to|show|view)\s+)?(?:keyboard\s+)?shortcuts?(?:\s+help)?$/.test(text)) {
            return {type: "open_shortcuts"};
        }

        // Settings.
        const settingsMatch =
            /^(?:(?:open|go to|show|view)\s+)?(?:(.+?)\s+)?settings(?:\s+(.+))?$/.exec(text);
        if (settingsMatch) {
            const candidateSection = (settingsMatch[1] || settingsMatch[2] || "").trim();
            const mapped = candidateSection ? SETTINGS_SECTION_MAP[candidateSection] : undefined;
            return mapped ? {type: "open_settings", section: mapped} : {type: "open_settings"};
        }

        // Cycling & unread jumps.
        if (/^(?:next|skip to next)\s+(?:channel|stream)$/.test(text)) {
            return {type: "next_channel"};
        }
        if (/^(?:previous|prev|last)\s+(?:channel|stream)$/.test(text)) {
            return {type: "prev_channel"};
        }
        if (/^(?:next\s+)?unread\s+followed\s+topic$|^next\s+followed\s+topic$/.test(text)) {
            return {type: "next_unread_followed_topic"};
        }
        if (/^(?:next\s+)?unread\s+topic$|^next\s+topic$/.test(text)) {
            return {type: "next_unread_topic"};
        }
        if (/^(?:next\s+)?unread\s+(?:dm|direct\s+message|private\s+message)$|^next\s+(?:dm|direct\s+message)$/.test(text)) {
            return {type: "next_unread_dm"};
        }

        // Open channel + topic.
        const channelTopicMatch =
            /^(?:open|go to|switch to|show|jump to)\s+(?:the\s+)?(?:channel\s+|stream\s+)?(.+?)\s+topic\s+(.+)$/.exec(
                text,
            );
        if (channelTopicMatch && channelTopicMatch[1] && channelTopicMatch[2]) {
            return {
                type: "open_channel_topic",
                channel_query: stripQuotesAndArticles(channelTopicMatch[1]),
                topic_query: stripQuotesAndArticles(channelTopicMatch[2]),
            };
        }

        // Open DM with a person.
        const dmMatch =
            /^(?:open\s+(?:a\s+)?(?:dm|direct\s+message|chat)\s+(?:with|to)\s+|(?:dm|message)\s+)(.+)$/.exec(
                text,
            );
        if (dmMatch && dmMatch[1]) {
            return {
                type: "open_dm",
                user_query: stripQuotesAndArticles(dmMatch[1]),
            };
        }

        // Feed navigation & scrolling.
        if (/^(?:scroll\s+to\s+top|go\s+to\s+top|jump\s+to\s+top|top\s+of\s+(?:feed|page)|oldest\s+messages?)$/.test(text)) {
            return {type: "scroll_top"};
        }
        if (/^(?:scroll\s+to\s+bottom|go\s+to\s+bottom|jump\s+to\s+bottom|bottom\s+of\s+(?:feed|page)|latest\s+messages?|newest\s+messages?)$/.test(text)) {
            return {type: "scroll_bottom"};
        }
        if (/^(?:page\s+down|scroll\s+down|down)$/.test(text)) {
            return text === "page down" ? {type: "page_down"} : {type: "scroll_down"};
        }
        if (/^(?:page\s+up|scroll\s+up|up)$/.test(text)) {
            return text === "page up" ? {type: "page_up"} : {type: "scroll_up"};
        }
        if (/^(?:next\s+message|move\s+down|select\s+next)$/.test(text)) {
            return {type: "next_message"};
        }
        if (/^(?:previous\s+message|prev\s+message|move\s+up|select\s+previous)$/.test(text)) {
            return {type: "prev_message"};
        }

        // Message actions.
        if (/^(?:new\s+message|compose(?:\s+message|\s+new)?|start\s+compose|open\s+compose|new\s+conversation)$/.test(text)) {
            return {type: "compose_new"};
        }
        if (/^(?:new\s+(?:dm|direct\s+message)|compose\s+(?:dm|direct\s+message))$/.test(text)) {
            return {type: "compose_dm"};
        }
        if (/^(?:reply\s+privately|private\s+reply|dm\s+sender|reply\s+in\s+dm)$/.test(text)) {
            return {type: "reply_private"};
        }
        if (/^(?:reply|respond|reply\s+to\s+(?:this|message))$/.test(text)) {
            return {type: "reply"};
        }
        if (/^(?:star|unstar|toggle\s+star|star\s+(?:this|message)|bookmark(?:\s+message)?)$/.test(text)) {
            return {type: "star_message"};
        }
        if (/^mark\s+all\s+(?:messages?\s+)?(?:as\s+)?read$/.test(text)) {
            return {type: "mark_all_read"};
        }
        if (/^mark\s+(?:this\s+|current\s+|narrow\s+|view\s+)?(?:messages?\s+)?(?:as\s+)?read$/.test(text)) {
            return {type: "mark_narrow_read"};
        }

        // Sidebars.
        const leftSidebarMatch =
            /^(toggle|show|open|hide|close)\s+(?:the\s+)?left\s+sidebar$/.exec(text);
        if (leftSidebarMatch && leftSidebarMatch[1]) {
            const verb = leftSidebarMatch[1];
            if (verb === "show" || verb === "open") {
                return {type: "toggle_left_sidebar", state: "show"};
            }
            if (verb === "hide" || verb === "close") {
                return {type: "toggle_left_sidebar", state: "hide"};
            }
            return {type: "toggle_left_sidebar"};
        }
        const rightSidebarMatch =
            /^(toggle|show|open|hide|close)\s+(?:the\s+)?(?:right\s+sidebar|user\s+list)$/.exec(text);
        if (rightSidebarMatch && rightSidebarMatch[1]) {
            const verb = rightSidebarMatch[1];
            if (verb === "show" || verb === "open") {
                return {type: "toggle_right_sidebar", state: "show"};
            }
            if (verb === "hide" || verb === "close") {
                return {type: "toggle_right_sidebar", state: "hide"};
            }
            return {type: "toggle_right_sidebar"};
        }

        // Theme switching.
        if (/^(?:(?:set|switch\s+to|enable)\s+)?dark\s+(?:mode|theme)$/.test(text)) {
            return {type: "set_theme", mode: "dark"};
        }
        if (/^(?:(?:set|switch\s+to|enable)\s+)?light\s+(?:mode|theme)$/.test(text)) {
            return {type: "set_theme", mode: "light"};
        }
        if (/^(?:(?:set|switch\s+to|enable)\s+)?(?:auto|automatic|system)\s+(?:mode|theme)$/.test(text)) {
            return {type: "set_theme", mode: "automatic"};
        }

        // Channel/stream fallback — last so explicit commands always win.
        const channelMatch =
            /^(?:open|go to|switch to|show|jump to)\s+(?:the\s+)?(?:channel\s+|stream\s+)?(.+)$/.exec(
                text,
            );
        if (channelMatch && channelMatch[1]) {
            const cleanedChannel = stripQuotesAndArticles(channelMatch[1])
                .replace(/\s+(?:channel|stream)$/, "")
                .trim();
            if (cleanedChannel) {
                return {type: "open_channel", channel_query: cleanedChannel};
            }
        }

        return {type: "unknown", raw};
    }

    function levenshteinDistance(a, b) {
        const m = a.length;
        const n = b.length;
        if (m === 0) return n;
        if (n === 0) return m;

        const prev = Array.from({length: n + 1}, (_v, i) => i);
        const curr = new Array(n + 1).fill(0);

        for (let i = 1; i <= m; i += 1) {
            curr[0] = i;
            for (let j = 1; j <= n; j += 1) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
            }
            for (let j = 0; j <= n; j += 1) {
                prev[j] = curr[j];
            }
        }
        return prev[n];
    }

    const SOUNDEX_MAP = {
        b: "1", f: "1", p: "1", v: "1",
        c: "2", g: "2", j: "2", k: "2", q: "2", s: "2", x: "2", z: "2",
        d: "3", t: "3",
        l: "4",
        m: "5", n: "5",
        r: "6",
    };

    function soundex(value) {
        const cleaned = String(value || "").toLowerCase().replace(/[^a-z]/g, "");
        if (!cleaned) return "";
        const first = cleaned[0];
        let result = first.toUpperCase();
        let prevCode = SOUNDEX_MAP[first] || "";
        for (let i = 1; i < cleaned.length && result.length < 4; i += 1) {
            const ch = cleaned[i];
            const code = SOUNDEX_MAP[ch] || "";
            if (code && code !== prevCode) {
                result += code;
            }
            prevCode = code;
        }
        return result.padEnd(4, "0");
    }

    function tokenSetOverlap(query, candidate) {
        const qt = query.split(/[\s\-_]+/).filter(Boolean);
        const ct = candidate.split(/[\s\-_]+/).filter(Boolean);
        if (!qt.length || !ct.length) return 0;
        const set = new Set(ct);
        let matches = 0;
        for (const t of qt) {
            if (set.has(t)) matches += 1;
        }
        return matches / Math.max(qt.length, ct.length);
    }

    function scoreFuzzyMatch(queryRaw, candidateRaw) {
        const query = String(queryRaw || "").trim().toLowerCase().replace(/[-_]+/g, " ");
        const candidate = String(candidateRaw || "").trim().toLowerCase().replace(/[-_]+/g, " ");
        if (!query || !candidate) return 0;
        if (query === candidate) return 1;
        if (candidate.startsWith(query)) {
            return Math.min(0.96, 0.8 + 0.16 * (query.length / candidate.length));
        }
        if (candidate.includes(query)) {
            return Math.min(0.88, 0.68 + 0.2 * (query.length / candidate.length));
        }

        const maxLen = Math.max(query.length, candidate.length);
        const levSim = 1 - levenshteinDistance(query, candidate) / maxLen;
        const overlap = tokenSetOverlap(query, candidate);
        const soundexBonus = soundex(query) && soundex(query) === soundex(candidate) ? 0.15 : 0;
        const wholeScore = Math.min(0.9, 0.65 * levSim + 0.35 * overlap + soundexBonus);

        const qTokens = query.split(/\s+/).filter(Boolean);
        const cTokens = candidate.split(/\s+/).filter(Boolean);
        let tokenScore = 0;
        if (qTokens.length && cTokens.length) {
            let sum = 0;
            for (const qt of qTokens) {
                let bestQt = 0;
                const qSdx = soundex(qt);
                for (const ct of cTokens) {
                    if (qt === ct) {
                        bestQt = 1;
                        break;
                    }
                    const tMax = Math.max(qt.length, ct.length);
                    const tLev = 1 - levenshteinDistance(qt, ct) / tMax;
                    const tSdx = qSdx && qSdx === soundex(ct) ? 0.15 : 0;
                    const score = Math.min(0.92, tLev + tSdx);
                    if (score > bestQt) bestQt = score;
                }
                sum += bestQt;
            }
            tokenScore = (sum / qTokens.length) * 0.85;
        }
        return Math.max(wholeScore, tokenScore);
    }

    function findBestMatch(query, candidates, minScore = 0.45) {
        let best;
        for (const item of candidates) {
            const score = scoreFuzzyMatch(query, item.name);
            if (score >= minScore && (!best || score > best.score)) {
                best = {item, score};
            }
        }
        return best;
    }

    const api = {
        VOICE_COMMAND_HELP,
        normalizeTranscript,
        requiresConfirmation,
        parseVoiceCommand,
        levenshteinDistance,
        soundex,
        scoreFuzzyMatch,
        findBestMatch,
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    global.ZulipVoiceParser = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
