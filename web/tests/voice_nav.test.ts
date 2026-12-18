import assert from "node:assert/strict";
import {describe, it} from "node:test";

import {VoiceNavController} from "../src/voice_nav_controller.ts";
import type {VoiceNavAdapter} from "../src/voice_nav_controller.ts";
import {
    find_best_match,
    find_best_string_match,
    levenshtein_distance,
    normalize_transcript,
    parse_voice_command,
    requires_confirmation,
    score_fuzzy_match,
    soundex,
} from "../src/voice_nav_parser.ts";
import type {ThemeMode} from "../src/voice_nav_parser.ts";

function create_mock_adapter(options?: {
    now?: () => number;
    send_result?: boolean;
    star_result?: boolean;
    mark_narrow_result?: boolean;
}): {adapter: VoiceNavAdapter; calls: Array<{method: string; args: unknown[]}>} {
    const calls: Array<{method: string; args: unknown[]}> = [];
    const record = (method: string, ...args: unknown[]): void => {
        calls.push({method, args});
    };

    const channels = [
        {id: 1, name: "general"},
        {id: 2, name: "engineering"},
        {id: 3, name: "design-team"},
        {id: 4, name: "announcements"},
    ];
    const users = [
        {id: 10, name: "Alice Johnson"},
        {id: 11, name: "Bob Smith"},
        {id: 12, name: "Sara Ahmed"},
    ];
    const topics_by_channel: Record<number, string[]> = {
        1: ["welcome", "weekly standup"],
        2: ["deployment pipeline", "bug triage", "release checklist"],
        3: ["color tokens", "accessibility audit"],
    };

    const adapter: VoiceNavAdapter = {
        go_to_location: (hash: string) => record("go_to_location", hash),
        show_channel: (stream_id: number) => record("show_channel", stream_id),
        show_channel_topic: (stream_id: number, topic: string) =>
            record("show_channel_topic", stream_id, topic),
        show_dm: (user_id: number) => record("show_dm", user_id),
        get_channels: () => channels,
        get_users: () => users,
        get_topics: (stream_id: number) => topics_by_channel[stream_id] ?? [],
        stream_cycle_forward: () => record("stream_cycle_forward"),
        stream_cycle_backward: () => record("stream_cycle_backward"),
        next_unread_topic: (only_followed_topics: boolean) =>
            record("next_unread_topic", only_followed_topics),
        next_unread_dm: () => record("next_unread_dm"),
        next_message: () => record("next_message"),
        prev_message: () => record("prev_message"),
        page_down: () => record("page_down"),
        page_up: () => record("page_up"),
        scroll_top: () => record("scroll_top"),
        scroll_bottom: () => record("scroll_bottom"),
        open_compose: () => record("open_compose"),
        reply: (private_reply: boolean) => record("reply", private_reply),
        start_dm_compose: (user_id: number, text: string) =>
            record("start_dm_compose", user_id, text),
        dictate: (text: string) => record("dictate", text),
        send_message: () => {
            record("send_message");
            return options?.send_result ?? true;
        },
        cancel_compose: () => record("cancel_compose"),
        star_selected_message: () => {
            record("star_selected_message");
            return options?.star_result ?? true;
        },
        mark_narrow_as_read: () => {
            record("mark_narrow_as_read");
            return options?.mark_narrow_result ?? true;
        },
        mark_all_as_read: () => record("mark_all_as_read"),
        search: (query: string) => record("search", query),
        open_search: () => record("open_search"),
        clear_search: () => record("clear_search"),
        toggle_left_sidebar: (state?: "show" | "hide") => record("toggle_left_sidebar", state),
        toggle_right_sidebar: (state?: "show" | "hide") => record("toggle_right_sidebar", state),
        set_theme: (mode: ThemeMode) => record("set_theme", mode),
        close_overlay: () => record("close_overlay"),
        show_help: () => record("show_help"),
        stop_listening: () => record("stop_listening"),
        ...(options?.now ? {now: options.now} : {}),
    };

    return {adapter, calls};
}

describe("voice_nav_parser", () => {
    it("normalizes wake words, polite fillers, and trailing punctuation", () => {
        assert.equal(normalize_transcript("  Hey Zulip, could you please open inbox? "), "open inbox");
        assert.equal(normalize_transcript("OK Zulip, kindly search for bugs!"), "search for bugs");
        assert.equal(normalize_transcript("Zulip dark mode."), "dark mode");
    });

    it("parses primary Zulip view commands", () => {
        assert.deepEqual(parse_voice_command("open inbox"), {type: "open_inbox"});
        assert.deepEqual(parse_voice_command("recent conversations"), {type: "open_recent"});
        assert.deepEqual(parse_voice_command("go to combined feed"), {type: "open_feed"});
        assert.deepEqual(parse_voice_command("show direct messages"), {type: "open_dms"});
        assert.deepEqual(parse_voice_command("my mentions"), {type: "open_mentions"});
        assert.deepEqual(parse_voice_command("starred messages"), {type: "open_starred"});
        assert.deepEqual(parse_voice_command("drafts"), {type: "open_drafts"});
        assert.deepEqual(parse_voice_command("scheduled messages"), {type: "open_scheduled"});
        assert.deepEqual(parse_voice_command("keyboard shortcuts"), {type: "open_shortcuts"});
    });

    it("parses settings commands with optional sections", () => {
        assert.deepEqual(parse_voice_command("open settings"), {type: "open_settings"});
        assert.deepEqual(parse_voice_command("notification settings"), {
            type: "open_settings",
            section: "notifications",
        });
        assert.deepEqual(parse_voice_command("go to dark theme settings"), {
            type: "open_settings",
        });
        assert.deepEqual(parse_voice_command("settings privacy"), {
            type: "open_settings",
            section: "account-and-privacy",
        });
    });

    it("parses channel, topic, DM, dictation, and search intents with preserved casing", () => {
        assert.deepEqual(parse_voice_command("go to the engineering channel"), {
            type: "open_channel",
            channel_query: "engineering",
        });
        assert.deepEqual(parse_voice_command("open engineering topic deployment pipeline"), {
            type: "open_channel_topic",
            channel_query: "engineering",
            topic_query: "deployment pipeline",
        });
        assert.deepEqual(parse_voice_command("open DM with Alice"), {
            type: "open_dm",
            user_query: "alice",
        });
        assert.deepEqual(parse_voice_command("message Bob saying Running 10 min late!"), {
            type: "message_user",
            user_query: "bob",
            text: "Running 10 min late",
        });
        assert.deepEqual(parse_voice_command("type Hello Team, PR is ready."), {
            type: "dictate",
            text: "Hello Team, PR is ready",
        });
        assert.deepEqual(parse_voice_command("search for OAuth2 Callback"), {
            type: "search",
            query: "OAuth2 Callback",
        });
    });

    it("parses scrolling, compose, sidebar, theme, and safety commands", () => {
        assert.deepEqual(parse_voice_command("page down"), {type: "page_down"});
        assert.deepEqual(parse_voice_command("scroll down"), {type: "scroll_down"});
        assert.deepEqual(parse_voice_command("go to top"), {type: "scroll_top"});
        assert.deepEqual(parse_voice_command("go to bottom"), {type: "scroll_bottom"});
        assert.deepEqual(parse_voice_command("next message"), {type: "next_message"});
        assert.deepEqual(parse_voice_command("previous message"), {type: "prev_message"});
        assert.deepEqual(parse_voice_command("new message"), {type: "compose_new"});
        assert.deepEqual(parse_voice_command("open compose"), {type: "compose_new"});
        assert.deepEqual(parse_voice_command("reply privately"), {type: "reply_private"});
        assert.deepEqual(parse_voice_command("hide right sidebar"), {
            type: "toggle_right_sidebar",
            state: "hide",
        });
        assert.deepEqual(parse_voice_command("show left sidebar"), {
            type: "toggle_left_sidebar",
            state: "show",
        });
        assert.deepEqual(parse_voice_command("toggle left sidebar"), {
            type: "toggle_left_sidebar",
        });
        assert.deepEqual(parse_voice_command("dark mode"), {type: "set_theme", mode: "dark"});
        assert.deepEqual(parse_voice_command("switch to dark mode"), {
            type: "set_theme",
            mode: "dark",
        });
        assert.deepEqual(parse_voice_command("light theme"), {type: "set_theme", mode: "light"});
        assert.deepEqual(parse_voice_command("automatic mode"), {
            type: "set_theme",
            mode: "automatic",
        });
        assert.deepEqual(parse_voice_command("stop listening"), {type: "stop_listening"});
        assert.deepEqual(parse_voice_command("confirm"), {type: "confirm"});
        assert.deepEqual(parse_voice_command("cancel"), {type: "cancel"});
        assert.equal(requires_confirmation({type: "send_message"}), true);
        assert.equal(requires_confirmation({type: "mark_all_read"}), true);
        assert.equal(requires_confirmation({type: "mark_narrow_read"}), true);
        assert.equal(requires_confirmation({type: "open_inbox"}), false);
    });

    it("returns unknown for empty or unrecognized input", () => {
        assert.deepEqual(parse_voice_command("   "), {type: "unknown", raw: "   "});
        assert.deepEqual(parse_voice_command("make me a sandwich"), {
            type: "unknown",
            raw: "make me a sandwich",
        });
    });

    it("computes Levenshtein, Soundex, and fuzzy channel/topic matches", () => {
        assert.equal(levenshtein_distance("general", "genral"), 1);
        assert.equal(soundex("Sara"), soundex("Sarah"));
        assert.ok(score_fuzzy_match("enginerng", "engineering") > 0.65);

        const best_channel = find_best_match("enginerng", [
            {id: 1, name: "general"},
            {id: 2, name: "engineering"},
        ]);
        assert.equal(best_channel?.item.name, "engineering");

        const best_topic = find_best_string_match("deploy pipeline", [
            "bug triage",
            "deployment pipeline",
        ]);
        assert.equal(best_topic?.value, "deployment pipeline");
    });
});

describe("VoiceNavController", () => {
    it("routes navigation, channel, topic, DM, and UI commands to adapter", () => {
        const {adapter, calls} = create_mock_adapter();
        const controller = new VoiceNavController(adapter);

        assert.equal(controller.handle_transcript("open inbox").ok, true);
        assert.equal(controller.handle_transcript("go to enginerng").ok, true);
        assert.equal(controller.handle_transcript("open engineering topic deploy pipeline").ok, true);
        assert.equal(controller.handle_transcript("open DM with Sarah").ok, true);
        assert.equal(controller.handle_transcript("next unread followed topic").ok, true);
        assert.equal(controller.handle_transcript("dark mode").ok, true);
        assert.equal(controller.handle_transcript("search for release notes").ok, true);

        assert.deepEqual(calls, [
            {method: "go_to_location", args: ["#inbox"]},
            {method: "show_channel", args: [2]},
            {method: "show_channel_topic", args: [2, "deployment pipeline"]},
            {method: "show_dm", args: [12]},
            {method: "next_unread_topic", args: [true]},
            {method: "set_theme", args: ["dark"]},
            {method: "search", args: ["release notes"]},
        ]);
    });

    it("drafts DM without sending automatically when using message user command", () => {
        const {adapter, calls} = create_mock_adapter();
        const controller = new VoiceNavController(adapter);

        const result = controller.handle_transcript("message Alice saying On my way");
        assert.equal(result.ok, true);
        assert.deepEqual(calls, [{method: "start_dm_compose", args: [10, "On my way"]}]);
    });

    it("guards send_message and mark_all_read behind confirmation", () => {
        const {adapter, calls} = create_mock_adapter();
        const controller = new VoiceNavController(adapter);

        const send_prompt = controller.handle_transcript("send message");
        assert.equal(send_prompt.ok, true);
        assert.equal(send_prompt.needs_confirmation, true);
        assert.equal(calls.length, 0);

        const cancelled = controller.handle_transcript("cancel");
        assert.equal(cancelled.ok, true);
        assert.equal(calls.length, 0);
        assert.equal(controller.get_pending_confirmation(), undefined);

        const mark_prompt = controller.handle_transcript("mark all as read");
        assert.equal(mark_prompt.needs_confirmation, true);
        const confirmed = controller.handle_transcript("confirm");
        assert.equal(confirmed.ok, true);
        assert.deepEqual(calls, [{method: "mark_all_as_read", args: []}]);
    });

    it("expires pending confirmation after TTL", () => {
        let fake_now = 1_000;
        const {adapter, calls} = create_mock_adapter({now: () => fake_now});
        const controller = new VoiceNavController(adapter, 5_000);

        controller.handle_transcript("send message");
        assert.ok(controller.get_pending_confirmation());

        fake_now += 6_000;
        assert.equal(controller.get_pending_confirmation(), undefined);

        const result = controller.handle_transcript("confirm");
        assert.equal(result.ok, false);
        assert.equal(calls.length, 0);
    });

    it("reports helpful failures when fuzzy target is missing or action fails", () => {
        const {adapter} = create_mock_adapter({send_result: false, star_result: false});
        const controller = new VoiceNavController(adapter);

        const missing_channel = controller.handle_transcript("go to zzzzzzzzz");
        assert.equal(missing_channel.ok, false);

        const missing_user = controller.handle_transcript("open DM with nobodyxyz");
        assert.equal(missing_user.ok, false);

        const no_star = controller.handle_transcript("star message");
        assert.equal(no_star.ok, false);

        controller.handle_transcript("send message");
        const failed_send = controller.handle_transcript("confirm");
        assert.equal(failed_send.ok, false);
    });

    it("handles stop listening by clearing pending confirmation and calling adapter", () => {
        const {adapter, calls} = create_mock_adapter();
        const controller = new VoiceNavController(adapter);

        controller.handle_transcript("mark all as read");
        const stop_result = controller.handle_transcript("stop listening");
        assert.equal(stop_result.ok, true);
        assert.equal(controller.get_pending_confirmation(), undefined);
        assert.deepEqual(calls, [{method: "stop_listening", args: []}]);
    });
});
