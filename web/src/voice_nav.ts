import {$} from "jquery";

import render_voice_nav_hud from "../templates/voice_nav_hud.hbs";

import * as browser_history from "./browser_history.ts";
import * as compose from "./compose.ts";
import * as compose_actions from "./compose_actions.ts";
import * as compose_reply from "./compose_reply.ts";
import * as compose_state from "./compose_state.ts";
import * as compose_ui from "./compose_ui.ts";
import {$t} from "./i18n.ts";
import {localstorage} from "./localstorage.ts";
import * as message_lists from "./message_lists.ts";
import * as message_view from "./message_view.ts";
import * as narrow_state from "./narrow_state.ts";
import * as navigate from "./navigate.ts";
import * as overlays from "./overlays.ts";
import * as people from "./people.ts";
import * as search from "./search.ts";
import * as settings_config from "./settings_config.ts";
import * as sidebar_ui from "./sidebar_ui.ts";
import * as starred_messages_ui from "./starred_messages_ui.ts";
import * as stream_data from "./stream_data.ts";
import * as stream_topic_history from "./stream_topic_history.ts";
import * as theme from "./theme.ts";
import * as unread_ops from "./unread_ops.ts";
import {VoiceNavController} from "./voice_nav_controller.ts";
import type {VoiceNavAdapter} from "./voice_nav_controller.ts";
import {VOICE_COMMAND_HELP} from "./voice_nav_parser.ts";
import type {ThemeMode} from "./voice_nav_parser.ts";

type SpeechRecognitionAlternativeLike = {
    transcript: string;
};

type SpeechRecognitionResultLike = {
    isFinal: boolean;
    length: number;
    [index: number]: SpeechRecognitionAlternativeLike | undefined;
};

type SpeechRecognitionEventLike = {
    resultIndex: number;
    results: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionErrorEventLike = {
    error: string;
};

type SpeechRecognitionLike = {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onresult: ((event: SpeechRecognitionEventLike) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
    start: () => void;
    stop: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type WindowWithSpeech = Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

const ls = localstorage();
const PREF_TTS_KEY = "voice-nav-tts-enabled";
const PREF_CONTINUOUS_KEY = "voice-nav-continuous";

let recognition: SpeechRecognitionLike | undefined;
let controller: VoiceNavController | undefined;
let is_listening = false;
let should_keep_listening = false;
let is_speaking = false;
let tts_enabled = true;
let continuous_mode = false;
let is_initialized = false;

function get_recognition_constructor(): SpeechRecognitionConstructor | undefined {
    if (typeof window === "undefined") {
        return undefined;
    }
    const speech_window = window as WindowWithSpeech;
    return speech_window.SpeechRecognition ?? speech_window.webkitSpeechRecognition;
}

function load_preferences(): void {
    const saved_tts = ls.get(PREF_TTS_KEY);
    if (typeof saved_tts === "boolean") {
        tts_enabled = saved_tts;
    }
    const saved_continuous = ls.get(PREF_CONTINUOUS_KEY);
    if (typeof saved_continuous === "boolean") {
        continuous_mode = saved_continuous;
    }
}

function speak_feedback(text: string): void {
    if (!tts_enabled || typeof window === "undefined" || !("speechSynthesis" in window)) {
        return;
    }
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    utterance.onstart = () => {
        is_speaking = true;
    };
    utterance.onend = () => {
        is_speaking = false;
    };
    utterance.onerror = () => {
        is_speaking = false;
    };
    synthesis.speak(utterance);
}

function set_hud_status(message: string, is_error = false): void {
    const $status = $("#voice-nav-hud .voice-nav-status-message");
    if ($status.length === 0) {
        return;
    }
    $status.text(message);
    $status.toggleClass("is-error", is_error);
}

function set_hud_transcript(transcript: string): void {
    const $transcript = $("#voice-nav-hud .voice-nav-transcript");
    if ($transcript.length > 0) {
        $transcript.text(transcript);
    }
}

function update_confirmation_ui(): void {
    const $confirm_bar = $("#voice-nav-hud .voice-nav-confirm-bar");
    if ($confirm_bar.length === 0 || controller === undefined) {
        return;
    }
    const pending = controller.get_pending_confirmation();
    if (pending === undefined) {
        $confirm_bar.addClass("voice-nav-hidden");
        return;
    }
    $confirm_bar.find(".voice-nav-confirm-text").text(pending.prompt);
    $confirm_bar.removeClass("voice-nav-hidden");
}

function update_listening_ui(): void {
    const $hud = $("#voice-nav-hud");
    const $nav_btn = $("#voice-nav-toggle-button");
    $hud.toggleClass("is-listening", is_listening);
    $nav_btn.toggleClass("is-listening", is_listening);
    $nav_btn.attr("aria-pressed", String(is_listening));

    const $mic_btn = $hud.find(".voice-nav-mic-btn");
    $mic_btn.attr("aria-pressed", String(is_listening));
    $mic_btn
        .find(".voice-nav-mic-label")
        .text(
            is_listening
                ? $t({defaultMessage: "Stop listening"})
                : $t({defaultMessage: "Start listening"}),
        );
}

function toggle_help_panel(force_open?: boolean): void {
    const $hud = $("#voice-nav-hud");
    const $panel = $hud.find(".voice-nav-help-panel");
    const $toggle = $hud.find(".voice-nav-help-toggle");
    if ($panel.length === 0) {
        return;
    }
    const currently_hidden = $panel.hasClass("voice-nav-hidden");
    const next_open = force_open ?? currently_hidden;
    $panel.toggleClass("voice-nav-hidden", !next_open);
    $toggle.attr("aria-expanded", String(next_open));
}

function apply_theme_mode(mode: ThemeMode): void {
    if (mode === "dark") {
        theme.set_theme_and_update(settings_config.color_scheme_values.dark.code);
    } else if (mode === "light") {
        theme.set_theme_and_update(settings_config.color_scheme_values.light.code);
    } else {
        theme.set_theme_and_update(settings_config.color_scheme_values.automatic.code);
    }
}

function create_zulip_adapter(): VoiceNavAdapter {
    return {
        go_to_location(hash) {
            browser_history.go_to_location(hash);
        },
        show_channel(stream_id) {
            message_view.show(
                [{operator: "channel", operand: stream_id.toString()}],
                {trigger: "voice_nav"},
            );
        },
        show_channel_topic(stream_id, topic) {
            message_view.show(
                [
                    {operator: "channel", operand: stream_id.toString()},
                    {operator: "topic", operand: topic},
                ],
                {trigger: "voice_nav"},
            );
        },
        show_dm(user_id) {
            message_view.show(
                [{operator: "dm", operand: [user_id]}],
                {trigger: "voice_nav"},
            );
        },
        get_channels() {
            return stream_data.subscribed_subs().map((sub) => ({
                id: sub.stream_id,
                name: sub.name,
            }));
        },
        get_users() {
            const my_id = people.my_current_user_id();
            return people
                .get_realm_users()
                .filter((user) => user.user_id !== my_id)
                .map((user) => ({
                    id: user.user_id,
                    name: user.full_name,
                }));
        },
        get_topics(stream_id) {
            return stream_topic_history.get_recent_topic_names(stream_id);
        },
        stream_cycle_forward() {
            message_view.stream_cycle_forward();
        },
        stream_cycle_backward() {
            message_view.stream_cycle_backward();
        },
        next_unread_topic(only_followed_topics) {
            message_view.narrow_to_next_topic({
                trigger: "voice_nav",
                only_followed_topics,
            });
        },
        next_unread_dm() {
            message_view.narrow_to_next_pm_string({trigger: "voice_nav"});
        },
        next_message() {
            if (message_lists.current !== undefined) {
                navigate.down();
            }
        },
        prev_message() {
            if (message_lists.current !== undefined) {
                navigate.up();
            }
        },
        page_down() {
            if (message_lists.current !== undefined) {
                navigate.page_down();
            }
        },
        page_up() {
            if (message_lists.current !== undefined) {
                navigate.page_up();
            }
        },
        scroll_top() {
            if (message_lists.current !== undefined) {
                navigate.to_home();
            }
        },
        scroll_bottom() {
            if (message_lists.current !== undefined) {
                navigate.to_end();
            }
        },
        open_compose() {
            compose_actions.start({
                message_type: "stream",
                trigger: "voice_nav",
            });
        },
        reply(private_reply) {
            compose_reply.respond_to_message({
                trigger: "voice_nav",
                ...(private_reply ? {reply_type: "personal"} : {}),
            });
        },
        start_dm_compose(user_id, text) {
            compose_actions.start({
                message_type: "private",
                private_message_recipient_ids: [user_id],
                content: text,
                trigger: "voice_nav",
            });
        },
        dictate(text) {
            if (!compose_state.composing()) {
                compose_actions.start({
                    message_type: "stream",
                    trigger: "voice_nav_dictate",
                });
            }
            compose_ui.insert_syntax_and_focus(text);
        },
        send_message() {
            if (!compose_state.composing() || !compose_state.has_message_content()) {
                return false;
            }
            return compose.finish() === true;
        },
        cancel_compose() {
            if (compose_state.composing()) {
                compose_actions.cancel();
            }
        },
        star_selected_message() {
            const selected = message_lists.current?.selected_message();
            if (selected === undefined) {
                return false;
            }
            starred_messages_ui.toggle_starred_and_update_server(selected);
            return true;
        },
        mark_narrow_as_read() {
            const current_filter = narrow_state.filter();
            if (current_filter === undefined) {
                return false;
            }
            unread_ops.mark_narrow_as_read(current_filter);
            return true;
        },
        mark_all_as_read() {
            unread_ops.mark_all_as_read();
        },
        search(query) {
            message_view.show([{operator: "search", operand: query}], {trigger: "voice_nav"});
        },
        open_search() {
            search.initiate_search();
        },
        clear_search() {
            search.close_search();
        },
        toggle_left_sidebar(state) {
            const is_hidden = $("body").hasClass("hide-left-sidebar");
            if (state === "show" || (state === undefined && is_hidden)) {
                sidebar_ui.show_left_sidebar();
            } else {
                sidebar_ui.hide_streamlist_sidebar();
            }
        },
        toggle_right_sidebar(state) {
            const is_hidden = $("body").hasClass("hide-right-sidebar");
            if (state === "show" || (state === undefined && is_hidden)) {
                sidebar_ui.show_userlist_sidebar();
            } else {
                sidebar_ui.hide_userlist_sidebar();
            }
        },
        set_theme(mode) {
            apply_theme_mode(mode);
        },
        close_overlay() {
            overlays.close_active();
        },
        show_help() {
            toggle_help_panel(true);
        },
        stop_listening() {
            stop_listening();
        },
    };
}

function process_transcript(transcript: string): void {
    if (controller === undefined) {
        return;
    }
    const result = controller.handle_transcript(transcript);
    set_hud_transcript(`“${transcript}”`);
    set_hud_status(result.message, !result.ok);
    update_confirmation_ui();
    speak_feedback(result.spoken);
}

function ensure_recognition(): SpeechRecognitionLike | undefined {
    if (recognition !== undefined) {
        return recognition;
    }
    const RecognitionCtor = get_recognition_constructor();
    if (RecognitionCtor === undefined) {
        return undefined;
    }

    const instance = new RecognitionCtor();
    instance.continuous = continuous_mode;
    instance.interimResults = true;
    instance.lang = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";

    instance.onstart = () => {
        is_listening = true;
        update_listening_ui();
        set_hud_status($t({defaultMessage: "Listening… speak a Zulip command."}));
    };

    instance.onend = () => {
        is_listening = false;
        update_listening_ui();
        if (should_keep_listening && continuous_mode) {
            try {
                instance.start();
            } catch {
                should_keep_listening = false;
            }
        }
    };

    instance.onresult = (event) => {
        // Ignore recognizer captures while speechSynthesis is speaking to avoid echo loops.
        if (is_speaking) {
            return;
        }
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const result = event.results[i];
            const alternative = result?.[0];
            if (!result || !alternative) {
                continue;
            }
            if (result.isFinal) {
                const final_text = alternative.transcript.trim();
                if (final_text) {
                    process_transcript(final_text);
                }
            } else {
                interim += alternative.transcript;
            }
        }
        if (interim.trim()) {
            set_hud_transcript(interim.trim());
        }
    };

    instance.onerror = (event) => {
        if (event.error === "aborted" || event.error === "no-speech") {
            return;
        }
        should_keep_listening = false;
        is_listening = false;
        update_listening_ui();
        set_hud_status(`Voice recognition error: ${event.error}`, true);
    };

    recognition = instance;
    return recognition;
}

export function start_listening(): void {
    const instance = ensure_recognition();
    if (instance === undefined) {
        set_hud_status(
            $t({
                defaultMessage:
                    "Web Speech API is unavailable in this browser. Try Chrome or Edge.",
            }),
            true,
        );
        return;
    }
    instance.continuous = continuous_mode;
    should_keep_listening = continuous_mode;
    try {
        instance.start();
    } catch {
        // Ignore InvalidStateError if already started.
    }
}

export function stop_listening(): void {
    should_keep_listening = false;
    if (recognition !== undefined && is_listening) {
        recognition.stop();
    }
    is_listening = false;
    update_listening_ui();
}

export function show_hud(): void {
    const $hud = $("#voice-nav-hud");
    if ($hud.length > 0) {
        $hud.removeClass("hidden-by-default");
    }
}

export function hide_hud(): void {
    stop_listening();
    controller?.clear_pending_confirmation();
    update_confirmation_ui();
    const $hud = $("#voice-nav-hud");
    if ($hud.length > 0) {
        $hud.addClass("hidden-by-default");
    }
}

export function toggle_voice_navigation(): void {
    if (!is_initialized) {
        initialize();
    }
    const $hud = $("#voice-nav-hud");
    if ($hud.length === 0) {
        return;
    }
    if ($hud.hasClass("hidden-by-default")) {
        show_hud();
        start_listening();
    } else if (is_listening) {
        stop_listening();
        set_hud_status($t({defaultMessage: "Voice navigation paused."}));
    } else {
        start_listening();
    }
}

function update_preference_buttons(): void {
    const $hud = $("#voice-nav-hud");
    $hud.find(".voice-nav-tts-toggle").attr("aria-pressed", String(tts_enabled));
    $hud.find(".voice-nav-continuous-toggle").attr("aria-pressed", String(continuous_mode));
}

function bind_events(): void {
    $("body").on("click", "#voice-nav-toggle-button", (e) => {
        e.preventDefault();
        toggle_voice_navigation();
    });

    $("body").on("click", "#voice-nav-hud .voice-nav-mic-btn", () => {
        if (is_listening) {
            stop_listening();
            set_hud_status($t({defaultMessage: "Voice navigation paused."}));
        } else {
            start_listening();
        }
    });

    $("body").on("click", "#voice-nav-hud .voice-nav-close-btn", () => {
        hide_hud();
    });

    $("body").on("click", "#voice-nav-hud .voice-nav-help-toggle", () => {
        toggle_help_panel();
    });

    $("body").on("click", "#voice-nav-hud .voice-nav-tts-toggle", () => {
        tts_enabled = !tts_enabled;
        ls.set(PREF_TTS_KEY, tts_enabled);
        update_preference_buttons();
    });

    $("body").on("click", "#voice-nav-hud .voice-nav-continuous-toggle", () => {
        continuous_mode = !continuous_mode;
        ls.set(PREF_CONTINUOUS_KEY, continuous_mode);
        if (recognition !== undefined) {
            recognition.continuous = continuous_mode;
        }
        should_keep_listening = continuous_mode && is_listening;
        update_preference_buttons();
    });

    $("body").on("click", "#voice-nav-hud .voice-nav-confirm-btn", () => {
        process_transcript("confirm");
    });

    $("body").on("click", "#voice-nav-hud .voice-nav-cancel-btn", () => {
        process_transcript("cancel");
    });
}

export function initialize(): void {
    if (is_initialized) {
        return;
    }
    if (typeof document === "undefined" || $("body").length === 0) {
        return;
    }

    load_preferences();
    controller = new VoiceNavController(create_zulip_adapter());

    if ($("#voice-nav-hud").length === 0) {
        const html = render_voice_nav_hud({help_groups: VOICE_COMMAND_HELP});
        $("body").append($(html));
    }

    update_preference_buttons();
    update_listening_ui();
    bind_events();
    is_initialized = true;
}
