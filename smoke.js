// Run in the Hammerspoon 2 console:
//   require("~/Code/hugoh/AppBadgeWatcher.spoon2/smoke.js")
// Put an app with a Dock badge in `appsToWatch` first.
const spoon = hs.spoons.load("AppBadgeWatcher", { path: __dirname });
spoon
  .configure({
    appsToWatch: [
      "com.apple.mail",
      "com.apple.MobileSMS",
      "com.tinyspeck.slackmacgap",
      "com.microsoft.teams2",
    ],
    refreshInterval: 5,
  })
  .start();
console.log("AppBadgeWatcher started; hs.reload() removes it");
