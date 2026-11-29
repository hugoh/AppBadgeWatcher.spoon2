# AppBadgeWatcher

A [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon. Dock badge counts of chosen apps in the menu bar.

## Install

Download `AppBadgeWatcher.spoon2.zip` from the
[latest release](https://github.com/hugoh/AppBadgeWatcher.spoon2/releases/latest), unzip it, and double-click
`AppBadgeWatcher.spoon2`.

## Configure

```js
hs.spoons
  .load("AppBadgeWatcher")
  .configure({ appsToWatch: ["com.microsoft.teams2", "com.microsoft.Outlook"] })
  .start();
```

Each badged app gets its own menu bar item: its icon and the count, with a plus sign over
`infiniteThreshold`. Clicking an item snoozes that count, shown as a subscript; set `snoozeOnClick: false` to
turn that off. With no badge, `nothingIndicator` is shown. See the
[API reference](https://appbadgewatcher-spoon2.larve.net/) for every setting.

Reading badges needs Accessibility permission. Menu bar positions are not remembered across reloads.

## Develop

`mise run test` type-checks and tests against [hs2-mock](https://github.com/hugoh/hs2-mock). To run the
working copy: `hs.spoons.load("AppBadgeWatcher", { path: "~/Code/hugoh/AppBadgeWatcher.spoon2" })`.
