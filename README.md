# Twitch Emotes for Safari (7TV, BTTV, FFZ)

A free userscript that shows **7TV**, **BetterTTV** and **FrankerFaceZ** emotes in Twitch chat on **Safari for Mac**.

The official 7TV, BTTV and FFZ extensions don't support Safari. This script fills that gap. It runs inside the free, open-source [Userscripts](https://github.com/quoid/userscripts) extension for Safari, so you don't need to install anything else or pay for an app.

![Twitch chat in Safari with 7TV emotes and the hover tooltip](./screenshot.png)

> **Unofficial.** This project is not affiliated with or endorsed by 7TV, Twitch, BetterTTV or FrankerFaceZ.

## Features

- **7TV, BTTV and FFZ emotes**, both global and channel emotes
- **Zero-width emotes**: overlays like rain or hats are stacked on the emote before them
- **Hover tooltip**: shows a large preview, the emote name and where it comes from
- **Tab completion**: type the first letters of an emote and press `Tab`. Press `Tab` again to cycle, `Shift+Tab` to go back, or click an emote in the list
- **Live 7TV updates**: when a streamer adds or removes a 7TV emote, chat updates without reloading
- Works in live chat, popout chat and VOD chat, and follows you when you switch channels

## Installation

1. Install **Userscripts** (free, by Justin Wasack) from the Mac App Store and open it once. Choose a folder where your scripts will live.
2. In Safari, open **Settings → Extensions** and enable **Userscripts**.
3. Open **[this install link](https://raw.githubusercontent.com/Berksman4259/safari-twitch-emotes/main/twitch-emotes-safari.user.js)** in Safari, click the Userscripts icon in the toolbar and choose **Install**.
   Or download [`twitch-emotes-safari.user.js`](./twitch-emotes-safari.user.js) and put it into your Userscripts folder.
4. Open [twitch.tv](https://www.twitch.tv), click the Userscripts icon and allow it on twitch.tv. Reload the page.

That's it. Chat now shows 7TV, BTTV and FFZ emotes. Hover over one to see its name, or type a few letters and press `Tab`.

### If no emotes show up

- Allow Userscripts on **all websites**. The script loads emotes from 7tv.io and betterttv.net, and the extension needs permission for those requests.
- Open the Web Inspector console (enable **Settings → Advanced → Show features for web developers**, then press `⌥⌘C`) and look for messages starting with `[Safari-Emotes]`. Please include them when you open an issue.

## Updating

Userscripts can check for updates automatically (Userscripts popup → **Check for updates**). You can also replace the file in your Userscripts folder with the newest version and reload Twitch.

## Privacy

The script does **not** collect, store or send any personal data, and it has no server of its own. To load emotes, it contacts these services:

| Service | Why |
|---|---|
| `7tv.io`, `events.7tv.io`, `cdn.7tv.app` | 7TV emotes and live emote updates |
| `api.betterttv.net`, `cdn.betterttv.net` | BTTV emotes, and FFZ emotes through BTTV's cache |
| `cdn.frankerfacez.com` | FFZ emote images |
| `api.ivr.fi` | Looks up a channel's Twitch user ID from its name |
| `gql.twitch.tv` | Fallback for the ID lookup, and to find the channel of a VOD |

These requests contain the channel name or ID you are watching, just like the official extensions.

## Known limitations

- No 7TV badges or username paints yet
- No emote picker menu (use Tab completion instead)
- New BTTV/FFZ channel emotes appear after a page reload (7TV updates live)
- Twitch changes its website from time to time. If something breaks, please open an issue.

## Contributing

Bug reports and pull requests are welcome. Please describe what you did, what you expected and what happened, and include your Safari and macOS version.

## How this was made

This script was written with the help of an AI assistant (Claude by Anthropic) and tested in Safari on macOS.

## Disclaimer

7TV, Twitch, BetterTTV and FrankerFaceZ are names and trademarks of their respective owners. They are only used here to describe what the script works with. All emotes belong to their creators and are loaded directly from the providers. Nothing is copied into this repository.

## License

[MIT](./LICENSE). You can use, change and share this script freely. It comes without any warranty.
