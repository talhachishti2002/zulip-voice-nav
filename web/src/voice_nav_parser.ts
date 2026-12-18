export type ThemeMode = "dark" | "light" | "automatic";

export type VoiceCommand =
    | {type: "open_inbox"}
    | {type: "open_recent"}
    | {type: "open_feed"}
    | {type: "open_dms"}
    | {type: "open_mentions"}
    | {type: "open_starred"}
    | {type: "open_drafts"}
    | {type: "open_scheduled"}
    | {type: "open_shortcuts"}
    | {type: "open_settings"; section?: string}
    | {type: "open_channel"; channel_query: string}
    | {type: "open_channel_topic"; channel_query: string; topic_query: string}
    | {type: "next_channel"}
    | {type: "prev_channel"}
    | {type: "next_unread_topic"}
    | {type: "next_unread_followed_topic"}
    | {type: "next_unread_dm"}
    | {type: "open_dm"; user_query: string}
    | {type: "message_user"; user_query: string; text: string}
    | {type: "scroll_down"}
    | {type: "scroll_up"}
    | {type: "page_down"}
    | {type: "page_up"}
    | {type: "next_message"}
    | {type: "prev_message"}
    | {type: "scroll_top"}
    | {type: "scroll_bottom"}
    | {type: "compose_new"}
    | {type: "reply"}
    | {type: "reply_private"}
    | {type: "dictate"; text: string}
    | {type: "send_message"}
    | {type: "cancel_compose"}
    | {type: "star_message"}
    | {type: "mark_narrow_read"}
    | {type: "mark_all_read"}
    | {type: "search"; query: string}
    | {type: "open_search"}
    | {type: "clear_search"}
    | {type: "toggle_left_sidebar"; state?: "show" | "hide"}
    | {type: "toggle_right_sidebar"; state?: "show" | "hide"}
    | {type: "set_theme"; mode: ThemeMode}
    | {type: "close_overlay"}
    | {type: "help"}
    | {type: "stop_listening"}
    | {type: "confirm"}
    | {type: "cancel"}
    | {type: "unknown"; raw: string};

export type FuzzyCandidate = {
    name: string;
    id: number;
};

export type FuzzyMatch<T extends FuzzyCandidate> = {
    item: T;
    score: number;
};

export type VoiceCommandHelpGroup = {
    category: string;
    examples: string[];
};

export const VOICE_COMMAND_HELP: VoiceCommandHelpGroup[] = [
    {
        category: "Views",
        examples: [
            "open inbox",
            "recent conversations",
            "combined feed",
            "direct messages",
            "mentions",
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
            "go to engineering",
            "open general topic announcements",
            "next channel",
            "previous channel",
            "next unread topic",
            "next followed topic",
            "next unread direct message",
        ],
    },
    {
        category: "People & DMs",
        examples: ["open DM with Alice", "message Bob saying running late"],
    },
    {
        category: "Feed & Scrolling",
        examples: [
            "scroll down",
            "scroll up",
            "page down",
            "page up",
            "next message",
            "previous message",
            "go to top",
            "go to bottom",
        ],
    },
    {
        category: "Compose & Actions",
        examples: [
            "new message",
            "reply",
            "reply privately",
            "type hello everyone",
            "send message (asks confirm)",
            "cancel compose",
            "star message",
            "mark read (asks confirm)",
            "mark all as read (asks confirm)",
        ],
    },
    {
        category: "Search & UI",
        examples: [
            "search for release checklist",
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

const SETTINGS_SECTION_MAP = new Map<string, string>([
    ["profile", "profile"],
    ["account", "account-and-privacy"],
    ["privacy", "account-and-privacy"],
    ["security", "account-and-privacy"],
    ["display", "display-settings"],
    ["theme", "display-settings"],
    ["appearance", "display-settings"],
    ["preferences", "display-settings"],
    ["notification", "notifications"],
    ["notifications", "notifications"],
    ["alert", "alert-words"],
    ["alerts", "alert-words"],
    ["alert words", "alert-words"],
    ["muted", "muted-users"],
    ["muted users", "muted-users"],
    ["muted topics", "topics"],
    ["topics", "topics"],
    ["bots", "your-bots"],
    ["bot", "your-bots"],
    ["organization", "organization-settings"],
    ["admin", "organization-settings"],
    ["channels", "streams/subscribed"],
    ["streams", "streams/subscribed"],
]);

const LEADING_FILLERS = [
    /^(?:hey|hi|ok|okay)\s+zulip[\s,]+/,
    /^zulip[\s,]+/,
    /^(?:please|kindly)\s+/,
    /^(?:can|could|would)\s+you\s+(?:please\s+)?/,
];

export function normalize_transcript(raw: string): string {
    let text = raw
        .trim()
        .toLowerCase()
        .replace(/[.!?,;:]+$/g, "")
        .replace(/\s+/g, " ");

    // Repeatedly strip conversational wake words and polite prefixes so
    // utterances like "Hey Zulip, could you please open inbox?" normalize cleanly.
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

export function requires_confirmation(command: VoiceCommand): boolean {
    return (
        command.type === "send_message" ||
        command.type === "mark_all_read" ||
        command.type === "mark_narrow_read"
    );
}

function strip_quotes_and_articles(value: string): string {
    return value
        .trim()
        .replace(/^["'#]+|["']+$/g, "")
        .replace(/^(?:the\s+|channel\s+|stream\s+)/, "")
        .trim();
}

export function parse_voice_command(raw: string): VoiceCommand {
    const text = normalize_transcript(raw);
    if (!text) {
        return {type: "unknown", raw};
    }

    // Safety confirmation & control commands take highest priority.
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

    // Dictation into the compose box.
    const dictate_match = /^(?:type|dictate|write|insert)\s+(.+)$/.exec(text);
    if (dictate_match?.[1]) {
        const preserved = extract_original_tail(raw, dictate_match[1]);
        return {type: "dictate", text: preserved};
    }

    // Send message (guarded with confirmation in controller).
    if (/^(?:send|send message|send it|send this message|submit message)$/.test(text)) {
        return {type: "send_message"};
    }
    if (/^(?:cancel compose|close compose|discard draft|discard message|cancel message)$/.test(text)) {
        return {type: "cancel_compose"};
    }

    // Direct message with inline text: "message Alice saying hello team".
    const message_user_match = /^(?:message|dm|send a? ?(?:dm|message) to)\s+(.+?)\s+(?:saying|that says|with message|message)\s+(.+)$/.exec(
        text,
    );
    if (message_user_match?.[1] && message_user_match[2]) {
        return {
            type: "message_user",
            user_query: strip_quotes_and_articles(message_user_match[1]),
            text: extract_original_tail(raw, message_user_match[2]),
        };
    }

    // Search commands.
    const search_match = /^(?:search(?: for)?|find(?: messages?(?: about| for)?)?|look up)\s+(.+)$/.exec(
        text,
    );
    if (search_match?.[1]) {
        return {type: "search", query: extract_original_tail(raw, search_match[1])};
    }
    if (/^(?:open search|focus search|start search|search)$/.test(text)) {
        return {type: "open_search"};
    }
    if (/^(?:clear search|exit search|close search|reset search)$/.test(text)) {
        return {type: "clear_search"};
    }

    // Primary Zulip views.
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

    // Settings with optional section lookup.
    const settings_match = /^(?:(?:open|go to|show|view)\s+)?(?:(.+?)\s+)?settings(?:\s+(.+))?$/.exec(
        text,
    );
    if (settings_match) {
        const candidate_section = (settings_match[1] ?? settings_match[2] ?? "").trim();
        const mapped = candidate_section ? SETTINGS_SECTION_MAP.get(candidate_section) : undefined;
        return mapped ? {type: "open_settings", section: mapped} : {type: "open_settings"};
    }

    // Channel/stream & topic cycle / unread jumps.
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

    // Open channel + topic: "open engineering topic deployment".
    const channel_topic_match = /^(?:open|go to|switch to|show|jump to)\s+(?:the\s+)?(?:channel\s+|stream\s+)?(.+?)\s+topic\s+(.+)$/.exec(
        text,
    );
    if (channel_topic_match?.[1] && channel_topic_match[2]) {
        return {
            type: "open_channel_topic",
            channel_query: strip_quotes_and_articles(channel_topic_match[1]),
            topic_query: strip_quotes_and_articles(channel_topic_match[2]),
        };
    }

    // Open DM with a specific person.
    const dm_match = /^(?:open\s+(?:a\s+)?(?:dm|direct\s+message|chat)\s+(?:with|to)\s+|(?:dm|message)\s+)(.+)$/.exec(
        text,
    );
    if (dm_match?.[1]) {
        return {
            type: "open_dm",
            user_query: strip_quotes_and_articles(dm_match[1]),
        };
    }

    // Feed navigation & scrolling (check before generic channel fallback so
    // "go to top" / "go to bottom" do not parse as channel names).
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
    if (/^(?:new\s+message|compose(?:\s+message|\s+new)?|start\s+compose|open\s+compose)$/.test(text)) {
        return {type: "compose_new"};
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
    const left_sidebar_match = /^(toggle|show|open|hide|close)\s+(?:the\s+)?left\s+sidebar$/.exec(
        text,
    );
    if (left_sidebar_match?.[1]) {
        const verb = left_sidebar_match[1];
        if (verb === "show" || verb === "open") {
            return {type: "toggle_left_sidebar", state: "show"};
        }
        if (verb === "hide" || verb === "close") {
            return {type: "toggle_left_sidebar", state: "hide"};
        }
        return {type: "toggle_left_sidebar"};
    }
    const right_sidebar_match = /^(toggle|show|open|hide|close)\s+(?:the\s+)?(?:right\s+sidebar|user\s+list)$/.exec(
        text,
    );
    if (right_sidebar_match?.[1]) {
        const verb = right_sidebar_match[1];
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

    // Generic channel/stream fallback — kept last so explicit commands like
    // "go to top", "open compose", or "show left sidebar" always win.
    const channel_match = /^(?:open|go to|switch to|show|jump to)\s+(?:the\s+)?(?:channel\s+|stream\s+)?(.+)$/.exec(
        text,
    );
    if (channel_match?.[1]) {
        const cleaned_channel = strip_quotes_and_articles(channel_match[1])
            .replace(/\s+(?:channel|stream)$/, "")
            .trim();
        if (cleaned_channel) {
            return {
                type: "open_channel",
                channel_query: cleaned_channel,
            };
        }
    }

    return {type: "unknown", raw};
}

function extract_original_tail(raw: string, normalized_tail: string): string {
    const trimmed = raw.trim().replace(/[.!?,;:]+$/g, "");
    const lower = trimmed.toLowerCase();
    const index = lower.lastIndexOf(normalized_tail.toLowerCase());
    if (index === -1) {
        return normalized_tail;
    }
    return trimmed.slice(index, index + normalized_tail.length).trim();
}

export function levenshtein_distance(a: string, b: string): number {
    const m = a.length;
    const n = b.length;
    if (m === 0) {
        return n;
    }
    if (n === 0) {
        return m;
    }

    const prev: number[] = Array.from({length: n + 1}, (_v, i) => i);
    const curr: number[] = new Array<number>(n + 1).fill(0);

    for (let i = 1; i <= m; i += 1) {
        curr[0] = i;
        for (let j = 1; j <= n; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const deletion = (prev[j] ?? 0) + 1;
            const insertion = (curr[j - 1] ?? 0) + 1;
            const substitution = (prev[j - 1] ?? 0) + cost;
            curr[j] = Math.min(deletion, insertion, substitution);
        }
        for (let j = 0; j <= n; j += 1) {
            prev[j] = curr[j] ?? 0;
        }
    }

    return prev[n] ?? 0;
}

const SOUNDEX_MAP: Record<string, string> = {
    b: "1",
    f: "1",
    p: "1",
    v: "1",
    c: "2",
    g: "2",
    j: "2",
    k: "2",
    q: "2",
    s: "2",
    x: "2",
    z: "2",
    d: "3",
    t: "3",
    l: "4",
    m: "5",
    n: "5",
    r: "6",
};

export function soundex(value: string): string {
    const cleaned = value.toLowerCase().replace(/[^a-z]/g, "");
    if (!cleaned) {
        return "";
    }
    const first = cleaned[0]!;
    let result = first.toUpperCase();
    let prev_code = SOUNDEX_MAP[first] ?? "";

    for (let i = 1; i < cleaned.length && result.length < 4; i += 1) {
        const ch = cleaned[i]!;
        const code = SOUNDEX_MAP[ch] ?? "";
        if (code && code !== prev_code) {
            result += code;
        }
        prev_code = code;
    }

    return result.padEnd(4, "0");
}

function token_set_overlap(query: string, candidate: string): number {
    const query_tokens = query.split(/[\s\-_]+/).filter(Boolean);
    const candidate_tokens = candidate.split(/[\s\-_]+/).filter(Boolean);
    if (query_tokens.length === 0 || candidate_tokens.length === 0) {
        return 0;
    }
    const candidate_set = new Set(candidate_tokens);
    let matches = 0;
    for (const token of query_tokens) {
        if (candidate_set.has(token)) {
            matches += 1;
        }
    }
    return matches / Math.max(query_tokens.length, candidate_tokens.length);
}

export function score_fuzzy_match(query_raw: string, candidate_raw: string): number {
    const query = query_raw.trim().toLowerCase();
    const candidate = candidate_raw.trim().toLowerCase();
    if (!query || !candidate) {
        return 0;
    }
    if (query === candidate) {
        return 1;
    }
    if (candidate.startsWith(query)) {
        return Math.min(0.96, 0.8 + 0.16 * (query.length / candidate.length));
    }
    if (candidate.includes(query)) {
        return Math.min(0.88, 0.68 + 0.2 * (query.length / candidate.length));
    }

    const max_len = Math.max(query.length, candidate.length);
    const lev_sim = 1 - levenshtein_distance(query, candidate) / max_len;
    const overlap = token_set_overlap(query, candidate);
    const soundex_bonus = soundex(query) !== "" && soundex(query) === soundex(candidate) ? 0.15 : 0;
    const whole_score = Math.min(0.9, 0.65 * lev_sim + 0.35 * overlap + soundex_bonus);

    // Per-token fuzzy/phonetic matching handles first-name DM queries like
    // "Sarah" matching "Sara Ahmed".
    const query_tokens = query.split(/[\s\-_]+/).filter(Boolean);
    const candidate_tokens = candidate.split(/[\s\-_]+/).filter(Boolean);
    let token_score = 0;
    if (query_tokens.length > 0 && candidate_tokens.length > 0) {
        let sum = 0;
        for (const qt of query_tokens) {
            let best_qt = 0;
            const qt_soundex = soundex(qt);
            for (const ct of candidate_tokens) {
                if (qt === ct) {
                    best_qt = 1;
                    break;
                }
                const t_max = Math.max(qt.length, ct.length);
                const t_lev = 1 - levenshtein_distance(qt, ct) / t_max;
                const t_soundex = qt_soundex !== "" && qt_soundex === soundex(ct) ? 0.15 : 0;
                const candidate_score = Math.min(0.92, t_lev + t_soundex);
                if (candidate_score > best_qt) {
                    best_qt = candidate_score;
                }
            }
            sum += best_qt;
        }
        // Slightly discount multi-token partial matches so exact full-name matches win.
        token_score = (sum / query_tokens.length) * 0.85;
    }

    return Math.max(whole_score, token_score);
}

export function find_best_match<T extends FuzzyCandidate>(
    query: string,
    candidates: T[],
    min_score = 0.45,
): FuzzyMatch<T> | undefined {
    let best: FuzzyMatch<T> | undefined;
    for (const item of candidates) {
        const score = score_fuzzy_match(query, item.name);
        if (score >= min_score && (best === undefined || score > best.score)) {
            best = {item, score};
        }
    }
    return best;
}

export function find_best_string_match(
    query: string,
    candidates: string[],
    min_score = 0.45,
): {value: string; score: number} | undefined {
    let best: {value: string; score: number} | undefined;
    for (const value of candidates) {
        const score = score_fuzzy_match(query, value);
        if (score >= min_score && (best === undefined || score > best.score)) {
            best = {value, score};
        }
    }
    return best;
}
