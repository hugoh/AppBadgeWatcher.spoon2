const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createHs, loadSpoon } = require("hs2-mock");

const MAIL = "com.example.mail";
const SLACK = "com.example.slack";
const NOTES = "com.example.notes";
const NAMES = { [MAIL]: "Mail", [SLACK]: "Slack", [NOTES]: "Notes" };

function setup(t, { running = [MAIL, SLACK], watch = [MAIL, SLACK] } = {}) {
  const { hs, ctl } = createHs();
  const items = [];
  const tree = ctl.element({
    role: "AXApplication",
    children: [ctl.element({ role: "AXList", children: items })],
  });
  ctl.addApp({ bundleID: "com.apple.dock", name: "Dock", axElement: tree });
  for (const id of running) ctl.addApp({ bundleID: id, name: NAMES[id] });

  /** Sets what the Dock shows, as { "App name": badge text }. */
  const dock = (badges) => {
    items.length = 0;
    for (const [title, badge] of Object.entries(badges)) {
      items.push(
        ctl.element({
          role: "AXDockItem",
          title,
          attributes: badge === null ? {} : { AXStatusLabel: badge },
        }),
      );
    }
  };
  dock({ Mail: "5", Slack: "3" });

  const spoon = loadSpoon(path.join(__dirname, ".."), hs);
  spoon.appsToWatch = watch;
  t.after(() => spoon.stop());

  /** The shown menu bar items left to right, as [icon's app or null, title]. */
  const shown = () =>
    ctl.menubarItems
      .filter((r) => !r.destroyed && r.visible)
      .map((r) => [r.icon?.name ?? null, r.item.title])
      .reverse();
  const itemFor = (id) =>
    ctl.menubarItems.find((r) => !r.destroyed && r.icon?.name === id);
  const click = async (id) => {
    itemFor(id).click();
    await ctl.advance(0);
  };
  const next = () => ctl.advance(spoon.refreshInterval);
  return { hs, ctl, spoon, dock, shown, itemFor, click, next };
}

const NOTHING = [[null, "・"]];

test("shows one item per badged app, with its icon and count", (t) => {
  const { spoon, shown, itemFor } = setup(t);
  assert.equal(spoon.start(), spoon);
  assert.deepEqual(shown(), [
    [MAIL, "⁵"],
    [SLACK, "³"],
  ]);
  assert.equal(itemFor(MAIL).icon.size.w, 19);
  assert.equal(itemFor(MAIL).tooltip, "Mail");
});

test("shows the nothing indicator when no watched app has a badge", (t) => {
  const { spoon, dock, shown } = setup(t);
  dock({ Mail: null, Slack: "0", Other: "4" });
  spoon.start();
  assert.deepEqual(shown(), NOTHING);
});

test("ignores badges that are not numbers", (t) => {
  const { spoon, dock, shown } = setup(t);
  dock({ Mail: "•", Slack: "2" });
  spoon.start();
  assert.deepEqual(shown(), [[SLACK, "²"]]);
});

test("reads the older badge attribute too", (t) => {
  const { hs, spoon, ctl, shown } = setup(t);
  const list = ctl.element({
    role: "AXList",
    children: [
      ctl.element({
        role: "AXDockItem",
        title: "Mail",
        attributes: { AXBadgeValue: "7" },
      }),
    ],
  });
  const dockApp = hs.application.matchingBundleID("com.apple.dock");
  dockApp.axElement = () =>
    ctl.element({ role: "AXApplication", children: [list] });
  spoon.start();
  assert.deepEqual(shown(), [[MAIL, "⁷"]]);
});

test("counts over infiniteThreshold show as a plus", (t) => {
  const { spoon, dock, shown, next } = setup(t);
  dock({ Mail: "12" });
  spoon.start();
  assert.deepEqual(shown(), [[MAIL, "⁺"]]);
  spoon.configure({ infiniteThreshold: 20 });
  return next().then(() => assert.deepEqual(shown(), [[MAIL, "¹²"]]));
});

test("follows badges as they change, item by item", async (t) => {
  const { spoon, ctl, dock, shown, itemFor, next } = setup(t);
  spoon.start();
  const mail = itemFor(MAIL);
  dock({ Mail: "6" });
  await next();
  assert.deepEqual(shown(), [[MAIL, "⁶"]]);
  assert.equal(itemFor(MAIL), mail);
  dock({});
  await next();
  assert.deepEqual(shown(), NOTHING);
  assert.equal(mail.visible, false);
  const count = ctl.menubarItems.length;
  await next();
  assert.equal(ctl.menubarItems.length, count);
});

test("never creates items after start, so positions hold", async (t) => {
  const { spoon, ctl, dock, shown, next } = setup(t);
  dock({});
  spoon.start();
  const created = [...ctl.menubarItems];
  dock({ Slack: "1" });
  await next();
  dock({ Slack: "1", Mail: "2" });
  await next();
  dock({ Mail: "2" });
  await next();
  dock({});
  await next();
  assert.deepEqual(ctl.menubarItems, created);
  assert.ok(created.every((r) => !r.destroyed));
  assert.deepEqual(shown(), NOTHING);
});

test("creates items last-to-first, as macOS adds new ones on the left", (t) => {
  const { spoon, ctl } = setup(t);
  spoon.start();
  const icons = ctl.menubarItems.flatMap((r) => (r.icon ? [r.icon.name] : []));
  assert.deepEqual(icons, [SLACK, MAIL]);
});

test("items do nothing when clicked", (t) => {
  const { spoon, itemFor } = setup(t);
  spoon.start();
  assert.throws(() => itemFor(MAIL).click(), /no click callback/);
});

test("configure() no longer knows snoozeOnClick", (t) => {
  const { spoon } = setup(t);
  assert.throws(
    () => spoon.configure({ snoozeOnClick: true }),
    /unknown setting 'snoozeOnClick'/,
  );
});

test("an app without an icon is left out", (t) => {
  const { spoon, ctl, shown } = setup(t, { watch: [MAIL] });
  ctl.missingIcons.add(MAIL);
  spoon.start();
  assert.deepEqual(shown(), NOTHING);
});

test("keeps what is shown when the Dock cannot be read", async (t) => {
  const { spoon, hs, shown, next } = setup(t);
  spoon.start();
  const before = shown();
  const warn = t.mock.method(console, "warn", () => {});
  hs.ax.applicationElement = () => {
    throw new Error("AX timeout");
  };
  await next();
  assert.deepEqual(shown(), before);
  assert.match(String(warn.mock.calls[0].arguments[0]), /AX timeout/);
  hs.ax.applicationElement = () => null;
  await next();
  assert.deepEqual(shown(), before);
});

test("polls only while a watched app runs", async (t) => {
  const { spoon, ctl, shown, next } = setup(t, { running: [NOTES] });
  spoon.start();
  assert.deepEqual(shown(), NOTHING);
  await next();
  assert.deepEqual(shown(), NOTHING);
  ctl.launch({ bundleID: MAIL, name: "Mail" });
  assert.deepEqual(shown(), [[MAIL, "⁵"]]);
});

test("a shorter refreshInterval takes effect while running", async (t) => {
  const { spoon, dock, shown, ctl } = setup(t);
  spoon.start();
  spoon.configure({ refreshInterval: 1 });
  dock({ Mail: "6" });
  await ctl.advance(2);
  assert.deepEqual(shown(), [[MAIL, "⁶"]]);
});

test("a longer refreshInterval takes effect while running", async (t) => {
  const { spoon, dock, shown, ctl } = setup(t);
  spoon.start();
  spoon.configure({ refreshInterval: 60 });
  const before = shown();
  dock({ Mail: "6", Slack: "3" });
  await ctl.advance(30);
  assert.deepEqual(shown(), before);
  await ctl.advance(30);
  assert.deepEqual(shown(), [
    [MAIL, "⁶"],
    [SLACK, "³"],
  ]);
});

test("watching an app that is already running starts polling at once", (t) => {
  const { spoon, shown } = setup(t, { running: [MAIL], watch: [NOTES] });
  spoon.start();
  assert.deepEqual(shown(), NOTHING);
  spoon.configure({ appsToWatch: [MAIL] });
  assert.deepEqual(shown(), [[MAIL, "⁵"]]);
});

test("no longer watching any running app stops polling and clears the items", async (t) => {
  const { spoon, ctl, dock, shown } = setup(t, {
    running: [MAIL],
    watch: [MAIL],
  });
  spoon.start();
  assert.deepEqual(shown(), [[MAIL, "⁵"]]);
  spoon.configure({ appsToWatch: [NOTES] });
  assert.deepEqual(shown(), NOTHING);
  dock({ Mail: "9" });
  await ctl.advance(60);
  assert.deepEqual(shown(), NOTHING);
});

test("changing the watched apps keeps polling while one still runs", async (t) => {
  const { spoon, ctl, dock, shown } = setup(t);
  spoon.start();
  spoon.configure({ appsToWatch: [SLACK] });
  assert.deepEqual(shown(), [[SLACK, "³"]]);
  dock({ Slack: "4" });
  await ctl.advance(spoon.refreshInterval);
  assert.deepEqual(shown(), [[SLACK, "⁴"]]);
});

test("configure() does not start polling while nothing is running", async (t) => {
  const { spoon, ctl, shown } = setup(t, { running: [NOTES] });
  spoon.configure({ refreshInterval: 1 });
  spoon.start();
  spoon.configure({ refreshInterval: 2 });
  await ctl.advance(10);
  assert.deepEqual(shown(), NOTHING);
  ctl.launch({ bundleID: MAIL, name: "Mail" });
  assert.deepEqual(shown(), [[MAIL, "⁵"]]);
});

test("ignores apps that are not watched", (t) => {
  const { spoon, ctl, shown } = setup(t, { running: [] });
  spoon.start();
  ctl.launch({ bundleID: NOTES, name: "Notes" });
  assert.deepEqual(shown(), NOTHING);
});

test("stops polling and clears badges when the last watched app quits", async (t) => {
  const { spoon, ctl, dock, shown, next } = setup(t);
  spoon.start();
  ctl.quit(SLACK);
  dock({ Mail: "6" });
  await next();
  assert.deepEqual(shown(), [[MAIL, "⁶"]]);
  ctl.quit(MAIL);
  assert.deepEqual(shown(), NOTHING);
  dock({ Mail: "9" });
  await next();
  assert.deepEqual(shown(), NOTHING);
});

test("keeps polling after a refresh fails", async (t) => {
  const { spoon, hs, dock, shown, next } = setup(t, { watch: [MAIL] });
  spoon.start();
  const error = t.mock.method(console, "error", () => {});
  const { matchingBundleID } = hs.application;
  hs.application.matchingBundleID = () => {
    throw new Error("boom");
  };
  await next();
  assert.match(String(error.mock.calls[0].arguments[0]), /boom/);
  hs.application.matchingBundleID = matchingBundleID;
  dock({ Mail: "6" });
  await next();
  assert.deepEqual(shown(), [[MAIL, "⁶"]]);
});

test("stop() removes everything, and starting twice leaks nothing", (t) => {
  const { spoon, shown } = setup(t);
  spoon.start();
  spoon.start();
  assert.equal(shown().length, 2);
  assert.equal(spoon.stop(), spoon);
  assert.deepEqual(shown(), []);
});

test("warns when Accessibility is not granted", (t) => {
  const { spoon, ctl } = setup(t);
  const warn = t.mock.method(console, "warn", () => {});
  ctl.accessibility = false;
  spoon.start();
  assert.match(String(warn.mock.calls[0].arguments[0]), /Accessibility/);
});

test("configure() rejects settings that do not exist", (t) => {
  const { spoon } = setup(t);
  assert.throws(
    () => spoon.configure({ grayscaleIcon: true }),
    /unknown setting 'grayscaleIcon'/,
  );
});

test("a quit app's item goes at once while another watched app runs", (t) => {
  const { spoon, ctl, dock, shown } = setup(t);
  spoon.start();
  dock({ Mail: "5" });
  ctl.quit(SLACK);
  assert.deepEqual(shown(), [[MAIL, "⁵"]]);
});

test("configure() rejects values that would break polling", (t) => {
  const { spoon } = setup(t);
  spoon.start();
  assert.throws(
    () => spoon.configure({ appsToWatch: MAIL }),
    /appsToWatch must be an array/,
  );
  assert.throws(
    () => spoon.configure({ refreshInterval: 0 }),
    /refreshInterval must be above 0/,
  );
  assert.deepEqual(spoon.appsToWatch, [MAIL, SLACK]);
  assert.equal(spoon.refreshInterval, 15);
});

test("a failure when an app launches is logged, not thrown", (t) => {
  const { spoon, hs, ctl } = setup(t, { running: [NOTES] });
  spoon.start();
  const error = t.mock.method(console, "error", () => {});
  hs.timer.doEvery = () => {
    throw new Error("no timer");
  };
  ctl.launch({ bundleID: MAIL, name: "Mail" });
  assert.match(String(error.mock.calls[0].arguments[0]), /no timer/);
});

test("two watched apps with one name: the first is shown, a debug line says so", (t) => {
  const { spoon, ctl, shown } = setup(t, { running: [MAIL] });
  ctl.addApp({ bundleID: "com.example.mail2", name: "Mail" });
  spoon.appsToWatch = [MAIL, "com.example.mail2"];
  const debug = t.mock.method(console, "debug", () => {});
  spoon.start();
  assert.deepEqual(shown(), [[MAIL, "⁵"]]);
  assert.match(String(debug.mock.calls[0].arguments[0]), /same name/);
});
