const assert = require("node:assert/strict");
const {describe, it} = require("node:test");

const parser = require("../content/parser.js");
const {VoiceNavController} = require("../content/controller.js");

function createMockAdapter(options = {}) {
    const calls = [];
    const rec = (method, ...args) => calls.push({method, args});

    const channels = [
        {name: "general", href: "#narrow/channel/1-general", streamSlug: "1-general"},
        {name: "project-updates", href: "#narrow/channel/2-project-updates", streamSlug: "2-project-updates"},
        {name: "sandbox", href: "#narrow/channel/3-sandbox", streamSlug: "3-sandbox"},
        {name: "Zulip", href: "#narrow/channel/4-Zulip", streamSlug: "4-Zulip"},
    ];
    const topicsByStream = {
        "1-general": [{name: "greetings", href: "#narrow/channel/1-general/topic/greetings"}],
        "3-sandbox": [
            {name: "start a conversation", href: "#narrow/channel/3-sandbox/topic/start.20a.20conversation"},
            {name: "experiments", href: "#narrow/channel/3-sandbox/topic/experiments"},
        ],
    };
    const users = [
        {name: "Welcome Bot", href: "#narrow/dm/10-Welcome-Bot"},
        {name: "Sara Ahmed", href: "#narrow/dm/11-Sara-Ahmed"},
    ];

    const adapter = {
        goToHash: (hash) => rec("goToHash", hash),
        openChannel: (item) => rec("openChannel", item.name, item.href),
        openTopic: (item) => rec("openTopic", item.name, item.href),
        openChannelTopicFallback: (ch, topic) => rec("openChannelTopicFallback", ch.name, topic),
        openDm: (item) => rec("openDm", item.name, item.href),
        getChannels: () => channels,
        getTopics: (ch) => topicsByStream[ch.streamSlug] || [],
        getUsers: () => users,
        nextChannel: () => rec("nextChannel"),
        prevChannel: () => rec("prevChannel"),
        nextUnreadTopic: (f) => rec("nextUnreadTopic", f),
        nextUnreadDm: () => rec("nextUnreadDm"),
        scrollDown: () => rec("scrollDown"),
        scrollUp: () => rec("scrollUp"),
        nextMessage: () => rec("nextMessage"),
        prevMessage: () => rec("prevMessage"),
        scrollTop: () => rec("scrollTop"),
        scrollBottom: () => rec("scrollBottom"),
        openCompose: (isDm) => rec("openCompose", isDm),
        reply: (isPrivate) => rec("reply", isPrivate),
        startDmCompose: (u, text) => rec("startDmCompose", u.name, text),
        dictate: (text) => rec("dictate", text),
        sendMessage: () => {
            rec("sendMessage");
            return options.sendResult ?? true;
        },
        cancelCompose: () => rec("cancelCompose"),
        starMessage: () => {
            rec("starMessage");
            return true;
        },
        markNarrowRead: () => {
            rec("markNarrowRead");
            return true;
        },
        markAllRead: () => {
            rec("markAllRead");
            return true;
        },
        search: (q) => rec("search", q),
        openSearch: () => rec("openSearch"),
        clearSearch: () => rec("clearSearch"),
        toggleLeftSidebar: (s) => rec("toggleLeftSidebar", s),
        toggleRightSidebar: (s) => rec("toggleRightSidebar", s),
        setTheme: (m) => rec("setTheme", m),
        closeOverlay: () => rec("closeOverlay"),
        showHelp: () => rec("showHelp"),
        stopListening: () => rec("stopListening"),
        ...(options.now ? {now: options.now} : {}),
    };

    return {adapter, calls};
}

describe("Zulip VoiceNav Extension parser & controller", () => {
    it("parses core Zulip Cloud commands including reactions and compose_dm", () => {
        assert.deepEqual(parser.parseVoiceCommand("open inbox"), {type: "open_inbox"});
        assert.deepEqual(parser.parseVoiceCommand("reactions"), {type: "open_reactions"});
        assert.deepEqual(parser.parseVoiceCommand("new direct message"), {type: "compose_dm"});
        assert.deepEqual(parser.parseVoiceCommand("go to project updates"), {
            type: "open_channel",
            channel_query: "project updates",
        });
        assert.deepEqual(parser.parseVoiceCommand("go to top"), {type: "scroll_top"});
        assert.deepEqual(parser.parseVoiceCommand("open compose"), {type: "compose_new"});
        assert.deepEqual(parser.parseVoiceCommand("show left sidebar"), {
            type: "toggle_left_sidebar",
            state: "show",
        });
    });

    it("matches channels, topics, and Welcome Bot from live sidebar structure", () => {
        const {adapter, calls} = createMockAdapter();
        const controller = new VoiceNavController(adapter);

        assert.equal(controller.handleTranscript("Hey Zulip, go to sandbox").ok, true);
        assert.equal(controller.handleTranscript("open project updates").ok, true);
        assert.equal(controller.handleTranscript("open general topic greetings").ok, true);
        assert.equal(controller.handleTranscript("open DM with Welcome Bot").ok, true);
        assert.equal(controller.handleTranscript("open DM with Sarah").ok, true);
        assert.equal(controller.handleTranscript("search for experiments").ok, true);
        assert.equal(controller.handleTranscript("dark mode").ok, true);

        assert.deepEqual(calls, [
            {method: "openChannel", args: ["sandbox", "#narrow/channel/3-sandbox"]},
            {method: "openChannel", args: ["project-updates", "#narrow/channel/2-project-updates"]},
            {method: "openTopic", args: ["greetings", "#narrow/channel/1-general/topic/greetings"]},
            {method: "openDm", args: ["Welcome Bot", "#narrow/dm/10-Welcome-Bot"]},
            {method: "openDm", args: ["Sara Ahmed", "#narrow/dm/11-Sara-Ahmed"]},
            {method: "search", args: ["experiments"]},
            {method: "setTheme", args: ["dark"]},
        ]);
    });

    it("guards send_message and mark_all_read with confirmation + TTL", () => {
        let now = 1000;
        const {adapter, calls} = createMockAdapter({now: () => now});
        const controller = new VoiceNavController(adapter, 5000);

        const prompt = controller.handleTranscript("send message");
        assert.equal(prompt.needsConfirmation, true);
        assert.equal(calls.length, 0);

        now += 6000;
        assert.equal(controller.handleTranscript("confirm").ok, false);
        assert.equal(calls.length, 0);

        controller.handleTranscript("mark all as read");
        assert.equal(controller.handleTranscript("confirm").ok, true);
        assert.deepEqual(calls, [{method: "markAllRead", args: []}]);
    });
});
