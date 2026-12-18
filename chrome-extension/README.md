# Zulip VoiceNav — Chrome Extension (MV3)

Hands-free voice navigation for **live Zulip Cloud** (`https://*.zulipchat.com/*`, including `https://voicenav-pk.zulipchat.com`) and local Zulip dev servers (`http://localhost:9991/*`).

No backend changes, API keys, or Vercel deployment required.

## Install in Chrome (1 minute)

1. Open **`chrome://extensions`** in Chrome (or Edge).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder:
   `C:\Users\Dell\.gemini\antigravity\scratch\zulip-voice-extension`
4. Open (or **refresh**) `https://voicenav-pk.zulipchat.com/#inbox`.
5. Click the floating blue **🎤 microphone button** in the bottom-right corner — or press **`Alt+V`**.
6. Allow Microphone permission when prompted, then speak a command.

## Try These Commands on Zulip Cloud

- **Views:** `open inbox`, `recent conversations`, `combined feed`, `direct messages`, `mentions`, `reactions`, `starred messages`, `drafts`, `open settings`
- **Channels & Topics:** `go to sandbox`, `go to general`, `go to project updates`, `open sandbox topic experiments`, `open general topic greetings`, `next channel`, `previous channel`, `next unread topic`
- **People & DMs:** `open DM with Welcome Bot`, `message Alice saying running late`
- **Compose & Feed:** `new message`, `reply`, `type hello everyone`, `send message` *(asks confirmation)*, `scroll down`, `scroll up`, `next message`, `previous message`, `go to top`, `go to bottom`, `star message`
- **Search & UI:** `search for greetings`, `open search`, `clear search`, `toggle left sidebar`, `hide right sidebar`, `dark mode`, `light mode`, `automatic theme`, `help`, `stop listening`

## Safety Features

- **Two-step confirmation** for `send message`, `mark read`, and `mark all as read` (15-second expiry).
- **Draft-first DMs:** `message Alice saying ...` opens and fills the compose box without sending.
- **Echo-loop guard:** Speech recognition ignores captures while `speechSynthesis` is speaking.
- **Built-in text command box:** Test any command by typing inside the HUD too.

## Run Unit Tests

```bash
node --test tests/extension.test.js
```
