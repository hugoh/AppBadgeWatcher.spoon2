# AppBadgeWatcher

A [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon. Dock badge counts of chosen apps in the menu bar.

## Install

Add this to your Hammerspoon 2 config:

```js
hs.spoons.use("AppBadgeWatcher", {
  source:
    "https://github.com/hugoh/AppBadgeWatcher.spoon2/releases/latest/download/AppBadgeWatcher.spoon2.zip",
  start: true,
});
```

The first time it runs, it downloads and installs the Spoon in the background, with a notification when it is ready.
After that it loads the installed copy.

- **Update**: run `hs.spoons.update("AppBadgeWatcher")` in the console, then reload your config.
- **Pin a version**: use a [release](https://github.com/hugoh/AppBadgeWatcher.spoon2/releases)'s own zip URL as `source`, and
  its SHA-256, shown on the release page, as `sha256`.
- **Install by hand**: download `AppBadgeWatcher.spoon2.zip` from the
  [latest release](https://github.com/hugoh/AppBadgeWatcher.spoon2/releases/latest), unzip it, and double-click
  `AppBadgeWatcher.spoon2`. `source` is then not needed, but `hs.spoons.update()` can't update it.

Use the release zip, not `source: "hugoh/AppBadgeWatcher.spoon2"`: the repository is not a ready-to-run Spoon.

## Configure

The examples below leave out `source`: add their options to the `hs.spoons.use()` call above rather than calling it twice.

```js
hs.spoons.use("AppBadgeWatcher", {
  config: { appsToWatch: ["com.microsoft.teams2", "com.microsoft.Outlook"] },
  start: true,
});
```

Settings are read when `start()` runs: after changing one, call `start()` again to apply it.

Each badged app gets its own menu bar item: its icon and the count, with a plus sign over
`infiniteThreshold`. With no badge, `nothingIndicator` is shown. See the
[API reference](https://appbadgewatcher-spoon2.larve.net/api/) for every setting.

Reading badges needs Accessibility permission. Each menu bar item stays where you ⌘-drag it, across reloads and restarts.
AppBadgeWatcher needs Hammerspoon 2 2.0.0 or later.

## Develop

`mise run test` type-checks and tests against [hs2-mock](https://github.com/hugoh/hs2-mock). To run the
working copy: `hs.spoons.load("AppBadgeWatcher", { path: "~/Code/hugoh/AppBadgeWatcher.spoon2" })`.
