(function (global) {
    "use strict";

    const parser =
        typeof module !== "undefined" && module.exports
            ? require("./parser.js")
            : global.ZulipVoiceParser;

    const DEFAULT_CONFIRM_TTL_MS = 15000;

    function confirmationPromptFor(command) {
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

    function ok(command, message, spoken) {
        return {ok: true, command, message, spoken: spoken || message};
    }

    function fail(command, message, spoken) {
        return {ok: false, command, message, spoken: spoken || message};
    }

    class VoiceNavController {
        constructor(adapter, confirmTtlMs = DEFAULT_CONFIRM_TTL_MS) {
            this.adapter = adapter;
            this.confirmTtlMs = confirmTtlMs;
            this.pending = undefined;
        }

        getNow() {
            return typeof this.adapter.now === "function" ? this.adapter.now() : Date.now();
        }

        getPendingConfirmation() {
            if (!this.pending) {
                return undefined;
            }
            if (this.getNow() > this.pending.expiresAt) {
                this.pending = undefined;
                return undefined;
            }
            return {command: this.pending.command, prompt: this.pending.prompt};
        }

        clearPendingConfirmation() {
            this.pending = undefined;
        }

        handleTranscript(rawTranscript) {
            const command = parser.parseVoiceCommand(rawTranscript);
            return this.execute(command);
        }

        execute(command) {
            this.getPendingConfirmation();

            if (command.type === "confirm") {
                if (!this.pending) {
                    return fail(command, "Nothing waiting for confirmation.");
                }
                const confirmed = this.pending.command;
                this.pending = undefined;
                return this.executeConfirmed(confirmed);
            }

            if (command.type === "cancel") {
                if (this.pending) {
                    this.pending = undefined;
                    return ok(command, "Action cancelled.", "Cancelled.");
                }
                this.adapter.cancelCompose();
                return ok(command, "Cancelled.");
            }

            if (command.type === "stop_listening") {
                this.pending = undefined;
                this.adapter.stopListening();
                return ok(command, "Voice navigation paused.");
            }

            if (parser.requiresConfirmation(command)) {
                const prompt = confirmationPromptFor(command);
                this.pending = {
                    command,
                    prompt,
                    expiresAt: this.getNow() + this.confirmTtlMs,
                };
                return {
                    ok: true,
                    command,
                    message: prompt,
                    spoken: prompt,
                    needsConfirmation: true,
                };
            }

            return this.executeConfirmed(command);
        }

        executeConfirmed(command) {
            switch (command.type) {
                case "open_inbox":
                    this.adapter.goToHash("#inbox");
                    return ok(command, "Opened Inbox.");
                case "open_recent":
                    this.adapter.goToHash("#recent");
                    return ok(command, "Opened recent conversations.");
                case "open_feed":
                    this.adapter.goToHash("#feed");
                    return ok(command, "Opened combined feed.");
                case "open_dms":
                    this.adapter.goToHash("#narrow/is/dm");
                    return ok(command, "Opened direct messages.");
                case "open_mentions":
                    this.adapter.goToHash("#narrow/is/mentioned");
                    return ok(command, "Opened mentions.");
                case "open_reactions":
                    this.adapter.goToHash("#narrow/has/reaction/sender/me");
                    return ok(command, "Opened reactions.");
                case "open_starred":
                    this.adapter.goToHash("#narrow/is/starred");
                    return ok(command, "Opened starred messages.");
                case "open_drafts":
                    this.adapter.goToHash("#drafts");
                    return ok(command, "Opened drafts.");
                case "open_scheduled":
                    this.adapter.goToHash("#scheduled");
                    return ok(command, "Opened scheduled messages.");
                case "open_shortcuts":
                    this.adapter.goToHash("#keyboard-shortcuts");
                    return ok(command, "Opened keyboard shortcuts.");
                case "open_settings": {
                    const hash = command.section ? `#settings/${command.section}` : "#settings";
                    this.adapter.goToHash(hash);
                    return ok(
                        command,
                        command.section
                            ? `Opened settings (${command.section}).`
                            : "Opened settings.",
                    );
                }
                case "open_channel": {
                    const match = parser.findBestMatch(
                        command.channel_query,
                        this.adapter.getChannels(),
                    );
                    if (!match) {
                        return fail(command, `No channel matched "${command.channel_query}".`);
                    }
                    this.adapter.openChannel(match.item);
                    return ok(
                        command,
                        `Opened #${match.item.name}.`,
                        `Opened ${match.item.name}.`,
                    );
                }
                case "open_channel_topic": {
                    const channelMatch = parser.findBestMatch(
                        command.channel_query,
                        this.adapter.getChannels(),
                    );
                    if (!channelMatch) {
                        return fail(command, `No channel matched "${command.channel_query}".`);
                    }
                    const topics = this.adapter.getTopics(channelMatch.item);
                    const topicMatch = parser.findBestMatch(command.topic_query, topics);
                    if (topicMatch) {
                        this.adapter.openTopic(topicMatch.item);
                        return ok(
                            command,
                            `Opened #${channelMatch.item.name} > ${topicMatch.item.name}.`,
                            `Opened ${channelMatch.item.name}, topic ${topicMatch.item.name}.`,
                        );
                    }
                    this.adapter.openChannelTopicFallback(channelMatch.item, command.topic_query);
                    return ok(
                        command,
                        `Opened #${channelMatch.item.name} > ${command.topic_query}.`,
                        `Opened ${channelMatch.item.name}, topic ${command.topic_query}.`,
                    );
                }
                case "next_channel":
                    this.adapter.nextChannel();
                    return ok(command, "Moved to next channel.");
                case "prev_channel":
                    this.adapter.prevChannel();
                    return ok(command, "Moved to previous channel.");
                case "next_unread_topic":
                    this.adapter.nextUnreadTopic(false);
                    return ok(command, "Jumped to next unread topic.");
                case "next_unread_followed_topic":
                    this.adapter.nextUnreadTopic(true);
                    return ok(command, "Jumped to next unread followed topic.");
                case "next_unread_dm":
                    this.adapter.nextUnreadDm();
                    return ok(command, "Jumped to next unread direct message.");
                case "open_dm": {
                    const match = parser.findBestMatch(
                        command.user_query,
                        this.adapter.getUsers(),
                    );
                    if (!match) {
                        return fail(command, `No user matched "${command.user_query}".`);
                    }
                    this.adapter.openDm(match.item);
                    return ok(command, `Opened DM with ${match.item.name}.`);
                }
                case "message_user": {
                    const match = parser.findBestMatch(
                        command.user_query,
                        this.adapter.getUsers(),
                    );
                    if (!match) {
                        return fail(command, `No user matched "${command.user_query}".`);
                    }
                    this.adapter.startDmCompose(match.item, command.text);
                    return ok(
                        command,
                        `Drafted message to ${match.item.name}. Say "send message" to send.`,
                        `Drafted message to ${match.item.name}. Say send message to send.`,
                    );
                }
                case "scroll_down":
                    this.adapter.scrollDown();
                    return ok(command, "Scrolled down.");
                case "scroll_up":
                    this.adapter.scrollUp();
                    return ok(command, "Scrolled up.");
                case "page_down":
                    this.adapter.scrollDown();
                    return ok(command, "Paged down.");
                case "page_up":
                    this.adapter.scrollUp();
                    return ok(command, "Paged up.");
                case "next_message":
                    this.adapter.nextMessage();
                    return ok(command, "Selected next message.");
                case "prev_message":
                    this.adapter.prevMessage();
                    return ok(command, "Selected previous message.");
                case "scroll_top":
                    this.adapter.scrollTop();
                    return ok(command, "Jumped to top.");
                case "scroll_bottom":
                    this.adapter.scrollBottom();
                    return ok(command, "Jumped to bottom.");
                case "compose_new":
                    this.adapter.openCompose(false);
                    return ok(command, "Opened compose box.");
                case "compose_dm":
                    this.adapter.openCompose(true);
                    return ok(command, "Opened direct message compose box.");
                case "reply":
                    this.adapter.reply(false);
                    return ok(command, "Replying to message.");
                case "reply_private":
                    this.adapter.reply(true);
                    return ok(command, "Replying privately.");
                case "dictate":
                    this.adapter.dictate(command.text);
                    return ok(command, `Typed "${command.text}".`, "Typed.");
                case "send_message":
                    return this.adapter.sendMessage()
                        ? ok(command, "Message sent.")
                        : fail(command, "No active message ready to send.");
                case "cancel_compose":
                    this.adapter.cancelCompose();
                    return ok(command, "Closed compose box.");
                case "star_message":
                    return this.adapter.starMessage()
                        ? ok(command, "Toggled star on selected message.")
                        : fail(command, "Could not star a message here.");
                case "mark_narrow_read":
                    return this.adapter.markNarrowRead()
                        ? ok(command, "Triggered mark as read.")
                        : fail(command, "Could not find a mark-as-read action here.");
                case "mark_all_read":
                    return this.adapter.markAllRead()
                        ? ok(command, "Marked all messages as read.")
                        : fail(command, "Open Inbox or the left sidebar menu to mark all read.");
                case "search":
                    this.adapter.search(command.query);
                    return ok(command, `Searching for "${command.query}".`);
                case "open_search":
                    this.adapter.openSearch();
                    return ok(command, "Opened search.");
                case "clear_search":
                    this.adapter.clearSearch();
                    return ok(command, "Cleared search.");
                case "toggle_left_sidebar":
                    this.adapter.toggleLeftSidebar(command.state);
                    return ok(command, "Updated left sidebar.");
                case "toggle_right_sidebar":
                    this.adapter.toggleRightSidebar(command.state);
                    return ok(command, "Updated right sidebar.");
                case "set_theme":
                    this.adapter.setTheme(command.mode);
                    return ok(command, `Switched theme to ${command.mode}.`);
                case "close_overlay":
                    this.adapter.closeOverlay();
                    return ok(command, "Closed active overlay.");
                case "help":
                    this.adapter.showHelp();
                    return ok(command, "Showing voice commands.");
                default:
                    return fail(
                        command,
                        `Didn't recognize "${command.raw}". Say "help" for commands.`,
                        "Sorry, I didn't recognize that command. Say help for options.",
                    );
            }
        }
    }

    const api = {VoiceNavController};
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    global.ZulipVoiceController = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
