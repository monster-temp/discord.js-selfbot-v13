> [!IMPORTANT]
> **This is a public continuation of the original [aiko-chan-ai repository](https://github.com/aiko-chan-ai/discord.js-selfbot-v13).** The upstream project was archived in October 2025. This fork focuses on authentication and compatibility fixes.

<div align="center">
  <br />
  <p>
    <a href="https://discord.js.org"><img src="https://discord.js.org/static/logo.svg" width="546" alt="discord.js" /></a>
  </p>
</div>

> [!CAUTION]
> **Install this fork from this repository. Keep your Discord token private.**

## About

<strong>Welcome to `discord.js-selfbot-v13@v3.8`, based on `discord.js@13.17` and backport `discord.js@14.21.0`</strong>

- discord.js-selfbot-v13 is a [Node.js](https://nodejs.org) module that allows user accounts to interact with the Discord API v9.


<div align="center">
  <p>
    <a href="https://github.com/monster-temp/discord.js-selfbot-v13/actions"><img src="https://github.com/monster-temp/discord.js-selfbot-v13/actions/workflows/lint.yml/badge.svg" alt="Tests status" /></a>
  </p>
</div>

> [!WARNING]
> **I don't take any responsibility for blocked Discord accounts that used this module.**

> [!CAUTION]
> **Using this on a user account is prohibited by the [Discord TOS](https://discord.com/terms) and can lead to the account block.**

### <strong>[Document Website](https://discordjs-self-v13.netlify.app/)</strong>

### <strong>[Example Code](https://github.com/aiko-chan-ai/discord.js-selfbot-v13/tree/main/examples)</strong>

## Features (User)
- [x] Message
- [x] ClientUser: Status, Activity, RemoteAuth, etc.
- [X] Guild: Fetch Members, Join / Leave, Top emojis, etc.
- [X] Interactions: Slash Commands, Buttons, Menu, Modal.
- [X] Captcha & TOTP Handler
- [X] Documentation
- [x] Voice & Video
- [ ] Everything

## Installation

> [!NOTE]
> **Node.js 20.18.0 or newer is required**

```sh-session
npm install github:monster-temp/discord.js-selfbot-v13
```

## Example

```js
const { Client } = require('discord.js-selfbot-v13');
const client = new Client();

client.on('ready', async () => {
  console.log(`${client.user.username} is ready!`);
})

client.login(process.env.DISCORD_TOKEN).catch(error => {
  console.error(error.code, error.message);
});
```

## Authentication changes

- Refreshed the default client version information using [Discord's public web build](https://discord.com/app) and [Chrome's release metadata](https://versionhistory.googleapis.com/v1/chrome/platforms/win/channels/stable/versions?pageSize=1) on December 23, 2026.
- Keep the user agent consistent between HTTP requests and the gateway when configured through either existing option.
- Validate empty credentials before connecting, avoid logging token fragments, and stop reconnecting after the gateway rejects authentication.

The fork uses [Impit](https://github.com/apify/impit) for HTTP and [tough-cookie](https://github.com/salesforce/tough-cookie) for each client's cookie jar. Authentication was verified against Discord on December 23, 2026 using the gateway and a read-only authenticated REST request.

## Voice and protocol updates

- Voice calls now negotiate DAVE end-to-end encryption using [Davey](https://github.com/Snazzah/davey) and the [Discord voice protocol](https://docs.discord.com/developers/topics/voice-connections). Audio frames are encrypted before RTP packetization and decrypted after transport decryption. Outgoing supported video codecs also use DAVE frame encryption.
- Voice gateway v9 is used for calls and for stream connections that supply an RTC channel ID. Endpoints containing paths and explicit ports are preserved. Close code 4017 reports the encryption requirement without reconnecting repeatedly.
- The public `voicePrivacyCode` property reports the privacy code when an encrypted group has been established. Receiving encrypted video is unsupported.
- Gateway opcodes 38–43 and the updated voice opcodes are exposed in JavaScript and TypeScript.
- Voice transport encryption shares one nonce counter across audio and video, and no voice tokens or encryption keys are written to debug output.
- Required account actions, including new agreements, are reported for the account owner to handle.

Run `npm test` for the authentication and protocol regression tests, lint, documentation and TypeScript checks. The DAVE implementation has local coverage for key package generation, message handling and frame processing. Live voice-call operation has yet to be verified.

## Get Token ?

- Based: [findByProps](https://discord.com/channels/603970300668805120/1085682686607249478/1085682686607249478)

<strong>Run code (Discord Console - [Ctrl + Shift + I])</strong>

```js
window.webpackChunkdiscord_app.push([
	[Symbol()],
	{},
	req => {
		if (!req.c) return;
		for (let m of Object.values(req.c)) {
			try {
				if (!m.exports || m.exports === window) continue;
				if (m.exports?.getToken) return copy(m.exports.getToken());
				for (let ex in m.exports) {
					if (m.exports?.[ex]?.getToken && m.exports[ex][Symbol.toStringTag] !== 'IntlMessagesProxy') return copy(m.exports[ex].getToken());
				}
			} catch {}
		}
	},
]);

window.webpackChunkdiscord_app.pop();
console.log('%cWorked!', 'font-size: 50px');
console.log(`%cYou now have your token in the clipboard!`, 'font-size: 16px');
```

## Contributing

- Before creating an issue, please ensure that it hasn't already been reported/suggested, and double-check the
[documentation](https://discordjs-self-v13.netlify.app/).  
- See [the contribution guide](https://github.com/discordjs/discord.js/blob/main/.github/CONTRIBUTING.md) if you'd like to submit a PR.

## Need help?
Github Discussion: [Here](https://github.com/aiko-chan-ai/discord.js-selfbot-v13/discussions)

## Credits
- [Discord.js](https://github.com/discordjs/discord.js)

## <strong>Other project(s)

- 📘 [***aiko-chan-ai/DiscordBotClient***](https://github.com/aiko-chan-ai/DiscordBotClient) <br/>
  A patched version of discord, with bot login support

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=aiko-chan-ai/discord.js-selfbot-v13&type=Date)](https://star-history.com/#aiko-chan-ai/discord.js-selfbot-v13&Date)
