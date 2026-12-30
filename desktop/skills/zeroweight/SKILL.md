---
name: zeroweight
description: How the ZeroWeight AI desktop app works. Setup, AI and voice services, API keys, costs, settings, shortcuts, characters, memory, hearts, privacy and troubleshooting.
---

# ZeroWeight AI desktop app

A free, open source (MIT) desktop app for talking with animated AI companions by text or voice. There is no ZeroWeight AI account or subscription. People connect their own AI provider, and that provider may charge them.

- Source and downloads: https://github.com/zeroweight-ai/open-desktop-companion (releases at /releases/latest)
- Bugs and ideas: https://github.com/zeroweight-ai/open-desktop-companion/issues
- Website: https://zeroweight.ai

## Connect an AI service (required)

Settings → AI service. Choose one:

- OpenAI: sign in with a ChatGPT plan, or paste an API key.
- Claude: Anthropic API key only. A Claude subscription can't be used.
- DeepSeek: API key.

"Get a key" beside the field opens the provider's key page. Paste the key and choose Save settings. Keys stay in the computer's own credential store. Settings → Saved keys lists them. Clear one and save to delete it. Never paste a key into the chat.

## Voice (optional)

- Settings → Voice is how companions speak: Gemini, Cartesia or ElevenLabs. "Play a sample" tests it.
- Settings → Listening is how they hear: Deepgram, ElevenLabs or Gemini.
- One Gemini or ElevenLabs key covers both. Deepgram only listens, and Cartesia only speaks.
- If ElevenLabs voices don't load, the key needs the Voices (read) and Text to Speech permissions in the ElevenLabs account.
- To change one character's voice: Settings → Characters → pick the character → Voice → Change. Some services can clone a voice you have permission to use.
- Tap the microphone in the message field to talk hands-free, and tap again to stop and go back to typing. Under it, choose the spoken language. Auto-detect is the default and goes by the language of the chat. Picking one overrides it and is remembered for that chat.
- Companions speak only while visible. Headphones prevent echo.

## Characters

- New chat (Cmd/Ctrl + Shift + O) asks who to talk to. A chat keeps its character.
- Settings → Characters edits name, personality, knowledge, idle style, voice and avatar. "Add character" imports an .oac avatar up to 100 MB.
- Settings → General → Default character sets the first choice.

## Memory and hearts

- Every character has their own memory of the user and their own relationship. Nothing is shared between them, but one can ask another a question when the user wants that.
- Memories carry over to new chats with the same character. Old chat messages do not.
- The hearts beside the character's name show the relationship from 0 to 100: Just met, Getting to know you (20), Friend (40), Close friend (60), Best friend (80). It grows by talking, sharing and kindness, a limited amount each day. Time away never lowers it. Being hurtful can.
- Click the hearts, then Memories, to search what that character remembers, delete single memories or start over.
- Characters know the user's local date and time from their messages, so they can greet them by the hour or notice a late night.
- Feelings show on the face and fade: surprise in a moment, joy in about a minute, sadness and anger in a few. Real hurt lasts until the user makes up with them, or a day. The relationship card shows what happened. Settings → General → Expressions sets how strong faces are.
- Companions can write first: a hello, a thought or a follow-up on something the user mentioned. One manager chooses at most one of them at a time, and nobody writes during quiet hours, while the user is away or busy, or after a few unanswered messages. Settings → General → "Companions write first" sets Never, up to 2 or up to 4 a day, and quiet hours. Settings → Characters → a character → "Writes to you first" sets how often that one does. Planned follow-ups are listed under Memories and can be removed.
- Private sessions neither use nor change memories and hearts.

## Tasks on this computer

Settings → General → "Do tasks on this computer" lets companions use files, apps and the web through Hermes Agent. Most actions run without asking. Turn it off for chat only.

## Everyday use

- Cmd/Ctrl + Shift + Space, or a click on the companion, opens the chat. Drag the companion to move it. Right-click it, or use the tray icon, for the menu and Quit.
- The screen icon at the top right switches between full window, small window, message bar only and hidden chat.
- "+" adds pictures, files, the camera or the screen, up to five attachments. Pictures from the camera or screen are sent only when the message asks about them. Start with /look to force it.
- Settings → General also has theme, expressions, "Wait longer when I pause", Private session, updates and the quick tour.

## Privacy

Chats, settings and memories are stored unencrypted on this computer. Messages, persona and memories go to the chosen AI provider. Audio goes to the listening service and reply text to the voice service. A private session isn't saved.

## Fixing problems

- "Needs to be connected again" or a rejected key: use the Reconnect button, or paste the key again in Settings → AI service.
- Usage limit: check the plan or billing at the provider.
- No reply: check the internet connection, then Try again.
- No voice: show the companion (screen icon → Show companion), check Settings → Voice and play a sample.
- It can't hear: allow the microphone for ZeroWeight AI in the system's privacy settings, then check Settings → Listening and the spoken language. Camera and screen sharing also need system permission.
- Slow or costly replies: turn off tasks, start a new chat for a new topic, and send fewer pictures.
- Still stuck: open an issue on GitHub with the steps, never with keys or private chats.
