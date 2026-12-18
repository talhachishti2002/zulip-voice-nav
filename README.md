# Zulip Voice Navigation

Native voice-driven web navigation built directly inside Zulip's web client (`web/src/`). It uses the browser's Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) and optional `speechSynthesis` feedback with zero external API keys or backend changes required.

## Files Added

| File | Responsibility |
| :--- | :--- |
| [web/src/voice_nav_parser.ts](web/src/voice_nav_parser.ts) | Transcript normalization, wake-word/filler stripping, 40+ Zulip voice intent rules, Levenshtein + Soundex + token-overlap fuzzy matching, and help metadata. |
| [web/src/voice_nav_controller.ts](web/src/voice_nav_controller.ts) | Framework-agnostic command execution engine using an injected `VoiceNavAdapter`, fuzzy channel/topic/user resolution, and TTL-expiring confirmation guard for sensitive actions. |
| [web/src/voice_nav.ts](web/src/voice_nav.ts) | Browser integration layer wiring Web Speech API, echo-loop suppression during TTS, `localStorage` preferences, DOM HUD events, and Zulip's native modules (`message_view`, `navigate`, `compose_actions`, `search`, `sidebar_ui`, `theme`, `unread_ops`). |
| [web/templates/voice_nav_hud.hbs](web/templates/voice_nav_hud.hbs) | Accessible floating HUD with live ARIA announcements, mic toggle, TTS toggle, continuous-listening toggle, confirmation bar, and collapsible command guide. |
| [web/styles/voice_nav.css](web/styles/voice_nav.css) | Theme-aware styles matching Zulip CSS custom properties, with reduced-motion support. |
| [web/tests/voice_nav.test.ts](web/tests/voice_nav.test.ts) | Unit tests for transcript normalization, command parsing, fuzzy/phonetic matching, confirmation guards, and controller routing. |

## Files Modified

- [web/templates/navbar.hbs](web/templates/navbar.hbs) — Adds the microphone toggle button (`#voice-nav-toggle-button`).
- [web/src/bundles/app.ts](web/src/bundles/app.ts) — Imports `web/styles/voice_nav.css`.
- [web/src/ui_init.js](web/src/ui_init.js) — Calls `voice_nav.initialize()`.
- [web/src/hotkey.ts](web/src/hotkey.ts) — Binds `Alt+V` to `voice_nav.toggle_voice_navigation()`.

## Usage

1. Click the **microphone icon** in the top navbar or press **`Alt+V`**.
2. Grant microphone permission when prompted by your browser (best supported in Chrome/Edge).
3. Speak any command below. Optionally prefix commands with *"Hey Zulip"* or *"please"*.
4. Toggle **continuous listening** or **spoken feedback (TTS)** inside the HUD header. Both preferences persist in `localStorage`.

## Supported Voice Commands

| Category | Example Phrases |
| :--- | :--- |
| **Views** | `open inbox`, `recent conversations`, `combined feed`, `direct messages`, `mentions`, `starred messages`, `drafts`, `scheduled messages`, `open settings`, `notification settings`, `keyboard shortcuts` |
| **Channels & Topics** | `go to engineering`, `open engineering topic deployment pipeline`, `next channel`, `previous channel`, `next unread topic`, `next followed topic`, `next unread DM` |
| **People & DMs** | `open DM with Alice`, `message Bob saying running 10 minutes late` *(drafts only; never auto-sends)* |
| **Feed & Scrolling** | `scroll down`, `scroll up`, `page down`, `page up`, `next message`, `previous message`, `go to top`, `go to bottom` |
| **Compose & Actions** | `new message`, `reply`, `reply privately`, `type hello everyone`, `send message` *(confirmation required)*, `cancel compose`, `star message`, `mark read` *(confirmation required)*, `mark all as read` *(confirmation required)* |
| **Search & UI** | `search for release checklist`, `open search`, `clear search`, `toggle left sidebar`, `hide right sidebar`, `dark mode`, `light mode`, `automatic theme`, `close`, `help`, `stop listening` |

## Safety Guards

- **Two-step confirmation:** `send message`, `mark read`, and `mark all as read` pause for spoken or clicked **Confirm / Cancel** (auto-expires after 15 seconds).
- **Draft-first DMs:** Saying *"message Bob saying ..."* opens a pre-filled DM compose box without sending.
- **Echo-loop prevention:** Speech recognition ignores captures while `speechSynthesis` is actively speaking.

## Running Unit Tests

Requires Node.js with native TypeScript execution (tested on Node v26):

```bash
node --test web/tests/voice_nav.test.ts
```

## Notes for Pushing to a Second GitHub Account

If you also want to mirror this repository to a second GitHub account (e.g., personal vs. student):

```bash
# Authenticate the second account in GitHub CLI (or use a second remote with SSH)
gh auth login

# Add a second remote and push
git remote add student https://github.com/<second-username>/zulip-voice-nav.git
git push student voice-navigation:main
```
