import {
    find_best_match,
    find_best_string_match,
    parse_voice_command,
    requires_confirmation,
} from "./voice_nav_parser.ts";
import type {FuzzyCandidate, ThemeMode, VoiceCommand} from "./voice_nav_parser.ts";

export type VoiceNavAdapter = {
    go_to_location: (hash: string) => void;
    show_channel: (stream_id: number) => void;
    show_channel_topic: (stream_id: number, topic: string) => void;
    show_dm: (user_id: number) => void;
    get_channels: () => FuzzyCandidate[];
    get_users: () => FuzzyCandidate[];
    get_topics: (stream_id: number) => string[];
    stream_cycle_forward: () => void;
    stream_cycle_backward: () => void;
    next_unread_topic: (only_followed_topics: boolean) => void;
    next_unread_dm: () => void;
    next_message: () => void;
    prev_message: () => void;
    page_down: () => void;
    page_up: () => void;
    scroll_top: () => void;
    scroll_bottom: () => void;
    open_compose: () => void;
    reply: (private_reply: boolean) => void;
    start_dm_compose: (user_id: number, text: string) => void;
    dictate: (text: string) => void;
    send_message: () => boolean;
    cancel_compose: () => void;
    star_selected_message: () => boolean;
    mark_narrow_as_read: () => boolean;
    mark_all_as_read: () => void;
    search: (query: string) => void;
    open_search: () => void;
    clear_search: () => void;
    toggle_left_sidebar: (state?: "show" | "hide") => void;
    toggle_right_sidebar: (state?: "show" | "hide") => void;
    set_theme: (mode: ThemeMode) => void;
    close_overlay: () => void;
    show_help: () => void;
    stop_listening: () => void;
    now?: () => number;
};

export type VoiceExecutionResult = {
    ok: boolean;
    command: VoiceCommand;
    message: string;
    spoken: string;
    needs_confirmation?: boolean;
};

type PendingConfirmation = {
    command: VoiceCommand;
    prompt: string;
    expires_at: number;
};

const DEFAULT_CONFIRM_TTL_MS = 15_000;

export class VoiceNavController {
    private readonly adapter: VoiceNavAdapter;
    private readonly confirm_ttl_ms: number;
    private pending: PendingConfirmation | undefined;

    public constructor(adapter: VoiceNavAdapter, confirm_ttl_ms = DEFAULT_CONFIRM_TTL_MS) {
        this.adapter = adapter;
        this.confirm_ttl_ms = confirm_ttl_ms;
    }

    private get_now(): number {
        return this.adapter.now ? this.adapter.now() : Date.now();
    }

    public get_pending_confirmation(): {command: VoiceCommand; prompt: string} | undefined {
        if (this.pending === undefined) {
            return undefined;
        }
        if (this.get_now() > this.pending.expires_at) {
            this.pending = undefined;
            return undefined;
        }
        return {
            command: this.pending.command,
            prompt: this.pending.prompt,
        };
    }

    public clear_pending_confirmation(): void {
        this.pending = undefined;
    }

    public handle_transcript(raw_transcript: string): VoiceExecutionResult {
        const command = parse_voice_command(raw_transcript);
        return this.execute(command);
    }

    public execute(command: VoiceCommand): VoiceExecutionResult {
        // Expire stale pending confirmations before evaluating the new command.
        this.get_pending_confirmation();

        if (command.type === "confirm") {
            if (this.pending === undefined) {
                return {
                    ok: false,
                    command,
                    message: "Nothing waiting for confirmation.",
                    spoken: "Nothing is waiting for confirmation.",
                };
            }
            const confirmed = this.pending.command;
            this.pending = undefined;
            return this.execute_confirmed(confirmed);
        }

        if (command.type === "cancel") {
            if (this.pending !== undefined) {
                this.pending = undefined;
                return {
                    ok: true,
                    command,
                    message: "Action cancelled.",
                    spoken: "Cancelled.",
                };
            }
            this.adapter.cancel_compose();
            return {
                ok: true,
                command,
                message: "Cancelled.",
                spoken: "Cancelled.",
            };
        }

        if (command.type === "stop_listening") {
            this.pending = undefined;
            this.adapter.stop_listening();
            return {
                ok: true,
                command,
                message: "Voice navigation paused.",
                spoken: "Voice navigation paused.",
            };
        }

        if (requires_confirmation(command)) {
            const prompt = confirmation_prompt_for(command);
            this.pending = {
                command,
                prompt,
                expires_at: this.get_now() + this.confirm_ttl_ms,
            };
            return {
                ok: true,
                command,
                message: prompt,
                spoken: prompt,
                needs_confirmation: true,
            };
        }

        return this.execute_confirmed(command);
    }

    private execute_confirmed(command: VoiceCommand): VoiceExecutionResult {
        switch (command.type) {
            case "open_inbox":
                this.adapter.go_to_location("#inbox");
                return ok(command, "Opened Inbox.");
            case "open_recent":
                this.adapter.go_to_location("#recent");
                return ok(command, "Opened recent conversations.");
            case "open_feed":
                this.adapter.go_to_location("#feed");
                return ok(command, "Opened combined feed.");
            case "open_dms":
                this.adapter.go_to_location("#narrow/is/dm");
                return ok(command, "Opened direct messages.");
            case "open_mentions":
                this.adapter.go_to_location("#narrow/is/mentioned");
                return ok(command, "Opened mentions.");
            case "open_starred":
                this.adapter.go_to_location("#narrow/is/starred");
                return ok(command, "Opened starred messages.");
            case "open_drafts":
                this.adapter.go_to_location("#drafts");
                return ok(command, "Opened drafts.");
            case "open_scheduled":
                this.adapter.go_to_location("#scheduled");
                return ok(command, "Opened scheduled messages.");
            case "open_shortcuts":
                this.adapter.go_to_location("#keyboard-shortcuts");
                return ok(command, "Opened keyboard shortcuts.");
            case "open_settings": {
                const hash = command.section ? `#settings/${command.section}` : "#settings";
                this.adapter.go_to_location(hash);
                return ok(
                    command,
                    command.section ? `Opened settings (${command.section}).` : "Opened settings.",
                );
            }
            case "open_channel": {
                const match = find_best_match(command.channel_query, this.adapter.get_channels());
                if (!match) {
                    return fail(command, `No channel matched "${command.channel_query}".`);
                }
                this.adapter.show_channel(match.item.id);
                return ok(command, `Opened #${match.item.name}.`, `Opened ${match.item.name}.`);
            }
            case "open_channel_topic": {
                const channel_match = find_best_match(
                    command.channel_query,
                    this.adapter.get_channels(),
                );
                if (!channel_match) {
                    return fail(command, `No channel matched "${command.channel_query}".`);
                }
                const topics = this.adapter.get_topics(channel_match.item.id);
                const topic_match = find_best_string_match(command.topic_query, topics);
                const topic = topic_match?.value ?? command.topic_query;
                this.adapter.show_channel_topic(channel_match.item.id, topic);
                return ok(
                    command,
                    `Opened #${channel_match.item.name} > ${topic}.`,
                    `Opened ${channel_match.item.name}, topic ${topic}.`,
                );
            }
            case "next_channel":
                this.adapter.stream_cycle_forward();
                return ok(command, "Moved to next channel.");
            case "prev_channel":
                this.adapter.stream_cycle_backward();
                return ok(command, "Moved to previous channel.");
            case "next_unread_topic":
                this.adapter.next_unread_topic(false);
                return ok(command, "Jumped to next unread topic.");
            case "next_unread_followed_topic":
                this.adapter.next_unread_topic(true);
                return ok(command, "Jumped to next unread followed topic.");
            case "next_unread_dm":
                this.adapter.next_unread_dm();
                return ok(command, "Jumped to next unread direct message.");
            case "open_dm": {
                const user_match = find_best_match(command.user_query, this.adapter.get_users());
                if (!user_match) {
                    return fail(command, `No user matched "${command.user_query}".`);
                }
                this.adapter.show_dm(user_match.item.id);
                return ok(command, `Opened DM with ${user_match.item.name}.`);
            }
            case "message_user": {
                const user_match = find_best_match(command.user_query, this.adapter.get_users());
                if (!user_match) {
                    return fail(command, `No user matched "${command.user_query}".`);
                }
                this.adapter.start_dm_compose(user_match.item.id, command.text);
                return ok(
                    command,
                    `Drafted message to ${user_match.item.name}. Say "send message" to send.`,
                    `Drafted message to ${user_match.item.name}. Say send message to send.`,
                );
            }
            case "scroll_down":
                this.adapter.page_down();
                return ok(command, "Scrolled down.");
            case "scroll_up":
                this.adapter.page_up();
                return ok(command, "Scrolled up.");
            case "page_down":
                this.adapter.page_down();
                return ok(command, "Paged down.");
            case "page_up":
                this.adapter.page_up();
                return ok(command, "Paged up.");
            case "next_message":
                this.adapter.next_message();
                return ok(command, "Selected next message.");
            case "prev_message":
                this.adapter.prev_message();
                return ok(command, "Selected previous message.");
            case "scroll_top":
                this.adapter.scroll_top();
                return ok(command, "Jumped to top.");
            case "scroll_bottom":
                this.adapter.scroll_bottom();
                return ok(command, "Jumped to bottom.");
            case "compose_new":
                this.adapter.open_compose();
                return ok(command, "Opened compose box.");
            case "reply":
                this.adapter.reply(false);
                return ok(command, "Replying to message.");
            case "reply_private":
                this.adapter.reply(true);
                return ok(command, "Replying privately.");
            case "dictate":
                this.adapter.dictate(command.text);
                return ok(command, `Typed "${command.text}".`, "Typed.");
            case "send_message": {
                const sent = this.adapter.send_message();
                return sent
                    ? ok(command, "Message sent.")
                    : fail(command, "No active message ready to send.");
            }
            case "cancel_compose":
                this.adapter.cancel_compose();
                return ok(command, "Closed compose box.");
            case "star_message": {
                const starred = this.adapter.star_selected_message();
                return starred
                    ? ok(command, "Toggled star on selected message.")
                    : fail(command, "No message selected to star.");
            }
            case "mark_narrow_read": {
                const marked = this.adapter.mark_narrow_as_read();
                return marked
                    ? ok(command, "Marked current view as read.")
                    : fail(command, "No active message view to mark as read.");
            }
            case "mark_all_read":
                this.adapter.mark_all_as_read();
                return ok(command, "Marked all messages as read.");
            case "search":
                this.adapter.search(command.query);
                return ok(command, `Searching for "${command.query}".`);
            case "open_search":
                this.adapter.open_search();
                return ok(command, "Opened search.");
            case "clear_search":
                this.adapter.clear_search();
                return ok(command, "Cleared search.");
            case "toggle_left_sidebar":
                this.adapter.toggle_left_sidebar(command.state);
                return ok(command, "Updated left sidebar.");
            case "toggle_right_sidebar":
                this.adapter.toggle_right_sidebar(command.state);
                return ok(command, "Updated right sidebar.");
            case "set_theme":
                this.adapter.set_theme(command.mode);
                return ok(command, `Switched theme to ${command.mode}.`);
            case "close_overlay":
                this.adapter.close_overlay();
                return ok(command, "Closed active overlay.");
            case "help":
                this.adapter.show_help();
                return ok(command, "Showing voice commands.", "Showing voice commands.");
            case "unknown":
                return fail(
                    command,
                    `Didn't recognize "${command.raw}". Say "help" for commands.`,
                    "Sorry, I didn't recognize that command. Say help for options.",
                );
            case "confirm":
            case "cancel":
            case "stop_listening":
                return fail(command, "Unexpected control command.");
        }
    }
}

function confirmation_prompt_for(command: VoiceCommand): string {
    switch (command.type) {
        case "send_message":
            return "Send this message? Say confirm or cancel.";
        case "mark_all_read":
            return "Mark all messages as read? Say confirm or cancel.";
        case "mark_narrow_read":
            return "Mark current view as read? Say confirm or cancel.";
        default:
            return "Confirm this action? Say confirm or cancel.";
    }
}

function ok(command: VoiceCommand, message: string, spoken?: string): VoiceExecutionResult {
    return {
        ok: true,
        command,
        message,
        spoken: spoken ?? message,
    };
}

function fail(command: VoiceCommand, message: string, spoken?: string): VoiceExecutionResult {
    return {
        ok: false,
        command,
        message,
        spoken: spoken ?? message,
    };
}
