// @ts-check
const { name } = require("./spoon.json");
const { applySettings, createLog, guard } = require("./lib/vendor/hs2-kit.js");

const DOCK = "com.apple.dock";
const ICON_SIZE = 19;
const SUPERSCRIPT = { digits: "⁰¹²³⁴⁵⁶⁷⁸⁹", plus: "⁺" };
const SETTINGS = [
  "appsToWatch",
  "refreshInterval",
  "nothingIndicator",
  "infiniteThreshold",
];

/**
 * @typedef {object} Options
 * @property {unknown} [appsToWatch]
 * @property {unknown} [refreshInterval]
 */

/** @type {Map<string, HSMenuBarItem>} the item of each badged app, by bundle ID */
const items = new Map();
/** @type {Map<string, HSImage>} */
const icons = new Map();
/** @type {HSMenuBarItem | null} */
let indicator = null;
/** @type {HSTimer | null} */
let timer = null;
/** @type {string | null} what is on screen, to leave it alone while unchanged */
let rendered = null;
let running = false;

const log = createLog(name);

/** @param {string} bundleID */
const appNamed = (bundleID) => hs.application.matchingBundleID(bundleID);

/** @param {string} [excluding] an app that is quitting */
const watchedRunning = (excluding) =>
  AppBadgeWatcher.appsToWatch.some((id) => id !== excluding && appNamed(id));

/**
 * The badge counts of the watched apps, or null when the Dock cannot be read.
 * Dock items are matched on the app's name, which is all they carry.
 * @returns {Map<string, number> | null}
 */
function readBadges() {
  const watched = new Map();
  for (const bundleID of AppBadgeWatcher.appsToWatch) {
    const appName = appNamed(bundleID)?.name;
    if (!appName) continue;
    if (watched.has(appName)) {
      log.debug(`${bundleID} has the same name as ${watched.get(appName)}`);
      continue;
    }
    watched.set(appName, bundleID);
  }
  const found = new Map();
  try {
    const dock = appNamed(DOCK);
    const root = dock && hs.ax.applicationElement(dock);
    if (!root) throw new Error("no accessibility element");
    for (const list of root.children()) {
      if (list.role !== "AXList") continue;
      for (const item of list.children()) {
        const bundleID = watched.get(item.title);
        if (!bundleID) continue;
        const badge =
          item.attributeValue("AXBadgeValue") ??
          item.attributeValue("AXStatusLabel");
        const count = /^\d+$/.test(badge ?? "") ? Number(badge) : 0;
        if (count > 0) found.set(bundleID, count);
      }
    }
  } catch (error) {
    log.warn(`cannot read the Dock: ${error}`);
    return null;
  }
  return found;
}

/** @param {number} count */
function script(count) {
  if (count <= 0) return "";
  if (count > AppBadgeWatcher.infiniteThreshold) return SUPERSCRIPT.plus;
  return String(count).replace(
    /\d/g,
    (digit) => SUPERSCRIPT.digits[Number(digit)],
  );
}

// shortcut: icons are cached until stop(), so an app's new icon needs a reload.
/** @param {string} bundleID */
function iconFor(bundleID) {
  let icon = icons.get(bundleID) ?? null;
  if (!icon) {
    icon = HSImage.fromAppBundle(bundleID);
    if (!icon) return null;
    icon.size = new HSSize(ICON_SIZE, ICON_SIZE);
    icons.set(bundleID, icon);
  }
  return icon;
}

/** @param {string} bundleID */
function removeItem(bundleID) {
  items.get(bundleID)?.destroy();
  items.delete(bundleID);
}

function hideIndicator() {
  indicator?.destroy();
  indicator = null;
}

function showIndicator() {
  for (const bundleID of [...items.keys()]) removeItem(bundleID);
  indicator ??= hs.menubar.create();
  indicator.title = AppBadgeWatcher.nothingIndicator;
}

/** @param {Map<string, number>} badges */
function render(badges) {
  const shown = new Set();
  for (const bundleID of AppBadgeWatcher.appsToWatch) {
    const count = badges.get(bundleID);
    if (!count) continue;
    const icon = iconFor(bundleID);
    if (!icon) continue;
    let item = items.get(bundleID);
    if (!item) {
      item = hs.menubar.create();
      items.set(bundleID, item);
    }
    item.setIcon(icon);
    item.setTooltip(appNamed(bundleID)?.name ?? bundleID);
    item.title = script(count);
    shown.add(bundleID);
  }
  if (!shown.size) return showIndicator();
  for (const bundleID of [...items.keys()]) {
    if (!shown.has(bundleID)) removeItem(bundleID);
  }
  hideIndicator();
}

function update() {
  if (!running) return;
  const badges = readBadges();
  if (!badges) return;
  const state = JSON.stringify([...badges].sort());
  if (state === rendered) return;
  render(badges);
  rendered = state;
}

/** An hs.timer stops for good when its callback throws. */
const refresh = guard(update, (error) =>
  log.error(`badge refresh failed: ${error}`),
);

function startPolling() {
  if (timer) return;
  refresh();
  timer = hs.timer.doEvery(AppBadgeWatcher.refreshInterval, refresh);
}

function stopPolling() {
  timer?.stop();
  timer = null;
}

// The Dock posts no notification when a badge changes, so badges are polled,
// and only while a watched app runs.
/** @param {HSApplication | null} app */
function launched(app) {
  if (app?.bundleID && AppBadgeWatcher.appsToWatch.includes(app.bundleID)) {
    startPolling();
  }
}

/** @param {HSApplication | null} app */
function quit(app) {
  const bundleID = app?.bundleID;
  if (!bundleID || !AppBadgeWatcher.appsToWatch.includes(bundleID)) return;
  if (watchedRunning(bundleID)) {
    rendered = null;
    refresh();
    return;
  }
  stopPolling();
  rendered = null;
  showIndicator();
}

const onLaunch = guard(launched, (error) =>
  log.error(`cannot handle a launch: ${error}`),
);
const onQuit = guard(quit, (error) =>
  log.error(`cannot handle a quit: ${error}`),
);

/**
 * Dock badge counts of chosen apps in the menu bar.
 * @namespace AppBadgeWatcher
 */
const AppBadgeWatcher = {
  /** @type {string[]} bundle identifiers of the apps to watch */
  appsToWatch: [],
  /** Seconds between reads of the Dock while a watched app runs. */
  refreshInterval: 15,
  /** Menu bar text shown while no watched app has a badge. */
  nothingIndicator: "・",
  /** Counts above this show as a plus sign. */
  infiniteThreshold: 9,

  /**
   * Sets any of the properties above.
   * @param {Options} options
   */
  configure(options) {
    if ("appsToWatch" in options && !Array.isArray(options.appsToWatch)) {
      throw new Error(`${name}: appsToWatch must be an array`);
    }
    if (
      "refreshInterval" in options &&
      !(Number(options.refreshInterval) > 0)
    ) {
      throw new Error(`${name}: refreshInterval must be above 0`);
    }
    applySettings(AppBadgeWatcher, SETTINGS, options, name);
    rendered = null;
    // The timer keeps the interval it was made with, and the watched apps may
    // have changed whether anything needs polling.
    if (running) {
      stopPolling();
      if (watchedRunning()) startPolling();
      else showIndicator();
    }
    return AppBadgeWatcher;
  },

  /** Shows the menu bar item and watches the badges. */
  start() {
    if (running) AppBadgeWatcher.stop();
    if (!hs.permissions.checkAccessibility()) {
      log.warn("Accessibility is not granted, so badges cannot be read");
    }
    running = true;
    showIndicator();
    hs.application.on("didLaunch", onLaunch);
    hs.application.on("didTerminate", onQuit);
    if (watchedRunning()) startPolling();
    log.info("started");
    return AppBadgeWatcher;
  },

  /** Removes the menu bar items and stops watching. */
  stop() {
    if (running) {
      hs.application.off("didLaunch", onLaunch);
      hs.application.off("didTerminate", onQuit);
    }
    running = false;
    stopPolling();
    hideIndicator();
    for (const bundleID of [...items.keys()]) removeItem(bundleID);
    icons.clear();
    rendered = null;
    return AppBadgeWatcher;
  },
};

module.exports = AppBadgeWatcher;
