<div align="center">

# discord.js-selfbot-v13

An open-source continuation of the original discord.js-selfbot-v13 library for Node.js, with restored authentication, an updated HTTP transport and modern voice protocol support.

[![Version 3.8.0](https://img.shields.io/badge/version-3.8.0-5865F2)](package.json)
[![Node.js 20.18.0+](https://img.shields.io/badge/node.js-20.18.0%2B-339933?logo=node.js&logoColor=white)](package.json)
[![License GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-64748b)](LICENSE)
[![Local tests passed](https://img.shields.io/badge/local_tests-19_passed-2ea44f)](#verification-status)

[Installation](#installation) · [What's new](#whats-new-in-380) · [Documentation](docs/) · [Examples](examples/) · [Discussions](https://github.com/monster-temp/discord.js-selfbot-v13/discussions)

</div>

> [!IMPORTANT]
> **Discord authentication is working.** Version 3.8.0 was verified against the live Discord gateway and an authenticated REST endpoint on December 23, 2026. See [verification status](#verification-status) for the current voice and protocol coverage.

This project continues [aiko-chan-ai's original library](https://github.com/aiko-chan-ai/discord.js-selfbot-v13), which was archived in October 2025. It retains the familiar discord.js v13 API, including the original v14 backports, while updating the client for current Discord protocol changes.

> [!CAUTION]
> Discord prohibits automated user accounts under its [Terms of Service](https://discord.com/terms). Using a selfbot can result in account restrictions. Keep your account token private.

## Installation

Requires Node.js **20.18.0 or newer**.

Install or update directly from this GitHub repository.

```bash
npm install github:monster-temp/discord.js-selfbot-v13
```

The package name and existing `require('discord.js-selfbot-v13')` imports continue to work.

### Quick start

Create an `index.js` file in your project.

```js
const { Client } = require('discord.js-selfbot-v13');

const client = new Client();

client.once('ready', () => {
  console.log(`${client.user.username} is ready!`);
});

client.login(process.env.DISCORD_TOKEN).catch(error => {
  console.error('Login failed:', error.code ?? error.name, error.message);
  client.destroy();
  process.exitCode = 1;
});
```

Set `DISCORD_TOKEN` in a local `.env` file, and add `.env` to your application's `.gitignore`.

```dotenv
DISCORD_TOKEN=your_token_here
```

Start your script.

```bash
node --env-file=.env index.js
```

## What's new in 3.8.0

| Area | Improvements |
| --- | --- |
| Authentication | Updated client properties for Chrome 160 and Discord build 700444, consistent user-agent configuration, credential validation and rejected-session handling |
| HTTP | Replaced the original Undici transport with [Impit](https://github.com/apify/impit), with per-client cookies, proxy options and repeatable multipart uploads |
| Encrypted voice | Added [DAVE](https://docs.discord.com/developers/topics/voice-connections#end-to-end-encryption-dave-protocol) audio encryption and support for outgoing encrypted video using [Davey](https://github.com/Snazzah/davey) |
| Voice gateway | Version 9 for calls and compatible streams, path-aware endpoints, encryption privacy codes and clear handling of close code 4017 |
| Protocol | Gateway opcodes 38–43 and additional voice opcodes, with corresponding TypeScript declarations |
| Account privacy | Removed credential fragments from debug logs, prevented transport nonce reuse across audio and video, and reported required account actions for the account owner |

Both Impit and Davey are pinned to exact package versions. The fork's [commit history](https://github.com/monster-temp/discord.js-selfbot-v13/commits/main/) contains the complete source changes.

## Features

| Feature | Examples and documentation |
| --- | --- |
| Messages, replies, embeds, polls and voice messages | [Basic](examples/Basic.js), [embeds](examples/Embed.js), [polls](examples/CreateAndVotePoll.js), [voice messages](examples/VoiceMessage.js) |
| User status, Rich Presence and activities | [Rich Presence](examples/RichPresence.js), [activities](examples/ActivityMessage.js), [Samsung activity](examples/SamsungRPC.js) |
| Account sessions, QR login and TOTP | [API declarations](typings/index.d.ts) |
| Guild interactions and member management | [Join a guild](examples/JoinGuild.js) |
| Slash commands, buttons, menus and modals | [Interactions](examples/SlashCommand.md) |
| Application installation and authorization | [Authorize user apps](examples/AuthorizeUserApps.js), [add a bot](examples/AddBot.js) |
| Voice connections, playback and recording | [Voice examples](examples/VoiceChannel/) |
| Gateway and API proxies | [Proxy configuration](examples/Proxy.js) |

### Voice and video

Voice connections support the DAVE protocol, which Discord uses for end-to-end encrypted calls. Audio frames are encrypted before RTP packetization. The new `connection.voicePrivacyCode` property exposes the call's privacy code once an encrypted group is established.

Install FFmpeg and an Opus library such as `@discordjs/opus` or `opusscript` for audio encoding and playback. The existing `client.voice.joinChannel()` and `connection.playAudio()` interfaces are available.

Receiving encrypted video is currently unsupported. Outgoing video and encrypted audio are implemented, although live voice-call verification remains pending.

## Verification status

| Check | Status |
| --- | --- |
| Live Discord gateway login and ready event | Passed on December 23, 2026 |
| Authenticated REST request | Passed on December 23, 2026 |
| Authentication and protocol regression tests | 19 passed |
| JavaScript lint, documentation and TypeScript checks | Passed |
| DAVE key package generation, transition handling and frame processing | Local tests passed |
| Live encrypted voice calls | Pending |

The tests use dummy credentials. Live authentication was verified separately with a real account through a read-only request. To run the repository's local checks:

```bash
npm install
npm test
```

## Documentation and support

- [Documentation index](docs/) and [TypeScript declarations](typings/index.d.ts)
- [Example scripts](examples/)
- [Report a bug](https://github.com/monster-temp/discord.js-selfbot-v13/issues/new/choose)
- [Ask a question](https://github.com/monster-temp/discord.js-selfbot-v13/discussions)
- [Contribute a change](https://github.com/monster-temp/discord.js-selfbot-v13/pulls)
- [Repository checks](https://github.com/monster-temp/discord.js-selfbot-v13/actions)

When reporting an issue, include the package version, Node.js version, operating system, reproduction steps and any relevant error details with credentials removed.

## Credits and license

- [aiko-chan-ai](https://github.com/aiko-chan-ai), the original discord.js-selfbot-v13 author.
- [discord.js](https://github.com/discordjs/discord.js), which provides the foundation of the library.
- [Apify Impit](https://github.com/apify/impit) and [Snazzah Davey](https://github.com/Snazzah/davey), which provide the updated HTTP and DAVE implementations.
- [dank074 and the Discord-video-stream contributors](https://github.com/Discord-RE/Discord-video-stream) for the earlier video and stream work.

The original project and its history are preserved under the [GNU General Public License v3.0](LICENSE). Historical support threads remain available in the [archived upstream discussions](https://github.com/aiko-chan-ai/discord.js-selfbot-v13/discussions).
