# Troubleshooting

[Installation and controls](getting-started.md) · [Report a bug](https://github.com/eliottness/VacuumStream/issues/new/choose)

## Device sign-in fails

Check your connection and system clock. Keep the built-in public Client ID unless testing a
different registered application. If a device code expires, start sign-in again; do not reuse
an expired code. Never share device codes, access tokens, or Client Secrets in an issue.

## Logs mention an OAuth token file fallback

Unlock or configure your desktop's Secret Service/KWallet keyring to use encrypted storage.
Without one, VacuumStream keeps sign-in across restarts in an unencrypted `oauth-token.json` file
inside its per-user application-data directory. The file is restricted with mode `0600`, while
Flatpak installations add sandbox isolation around that directory. Other processes running as the
same user may still read it. Never copy or share it.

## Player is offline, shows ads, or reports an error

If the player could not be loaded, restore your connection and choose **Retry loading player**
next to **Back**. From Back, press Right then Enter (controller A). Focus returns to Back while
loading, and repeated activation cannot start overlapping attempts. A selected recording resume
position is kept; you do not need to restart the app or choose Resume again. If loading fails
again, Retry remains available, or use Back to leave.

An offline broadcast is different from a player startup failure: it does not offer this retry
or automatically reload the player. You can wait for the channel to return or use **Back** to
choose another broadcast. When Twitch reports that the live channel is online again, the offline
message clears and controls return if the player has initialized. The same player and any visible
chat stay in place. This reports channel availability, not moving video: playback is not restarted,
unmuted, or guaranteed to recover automatically. If video remains paused, use **Play**; Back remains
available if the broadcast does not return.

Try the channel on Twitch in a browser to distinguish channel availability from application
problems. If you connected Following by phone, open **Settings → Player and chat** and
choose **Sign in to player** on this device. If Twitch asks again, use **Sign out of player**
to clear a stale session and sign back in. This leaves Following connected.

**Check Turbo subscription** opens Twitch in the player’s session. Confirm the account and
subscription there. A saved sign-in alone cannot establish which account Twitch accepted for
playback or whether it applied a subscription benefit. Keep codes and account details private.
Include the visible player error and a public channel URL when reporting a bug, not account data.

## Search or Following looks empty

Guests must search an exact channel login, not a display name or game. Sign in for catalog
discovery. Following lists only followed channels that are currently live.

## AppImage does not launch

Check the executable bit and FUSE instructions in the [user guide](getting-started.md).
If Chromium's sandbox is blocked, use Flatpak rather than disabling the sandbox. For compositor
problems, try `--ozone-platform=x11` and report whether it changes the result.

## Flatpak or controller problems

Check `flatpak --version` (1.16+ required), update the runtime with `flatpak update --user`,
and verify the controller is recognized by the operating system. Flatpak releases up to 0.2.1 could
not see native controllers at all; update the app, or on one of those builds grant the read-only
udev database it needs:

```sh
flatpak override --user --filesystem=/run/udev:ro io.github.eliottness.VacuumStream
```

Steam Input's keyboard mapping can avoid differences in native gamepad visibility. Do not grant
broad filesystem permissions or disable sandboxing to fix input problems.

When reporting a bug, include the release/commit, install method, distribution, display server,
hardware, input method, and exact steps. Sanitize any logs first.
