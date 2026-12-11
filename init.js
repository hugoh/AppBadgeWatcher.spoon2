// @ts-check
const { name } = require("./spoon.json");
const {
  applySettings,
  createLog,
  createMenuBarItem,
  guard,
} = require("./lib/vendor/hs2-kit.js");

const DOCK = "com.apple.dock";
const ICON_SIZE = 19;
const SUPERSCRIPT = { digits: "⁰¹²³⁴⁵⁶⁷⁸⁹", plus: "⁺" };
const SETTINGS = [
  "appsToWatch",
  "refreshInterval",
  "nothingIndicator",
  "infiniteThreshold",
];

/** @type {Map<string, ReturnType<typeof createMenuBarItem>>} the menu bar slot of each badged app, by bundle ID */
const items = new Map();
/** @type {Map<string, HSImage>} */
const icons = new Map();
const indicator = createMenuBarItem();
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

function createItems() {
  const wanted = new Set(AppBadgeWatcher.appsToWatch);
  for (const [bundleID, slot] of items) {
    if (wanted.has(bundleID)) continue;
    slot.destroy();
    items.delete(bundleID);
  }
  for (const bundleID of [...wanted].reverse()) {
    if (!items.has(bundleID)) {
      const slot = createMenuBarItem();
      slot.item();
      items.set(bundleID, slot);
    }
  }
  indicator.item();
}

function destroyItems() {
  for (const slot of items.values()) slot.destroy();
  items.clear();
  indicator.destroy();
}

function showIndicator() {
  for (const slot of items.values()) slot.hide();
  indicator.item().title = AppBadgeWatcher.nothingIndicator;
  indicator.show();
}

/** @param {Map<string, number>} badges */
function render(badges) {
  let anyShown = false;
  for (const [bundleID, slot] of items) {
    const count = badges.get(bundleID);
    const icon = count ? iconFor(bundleID) : null;
    if (!count || !icon) {
      slot.hide();
      continue;
    }
    const item = slot.item();
    item.setIcon(icon);
    item.setTooltip(appNamed(bundleID)?.name ?? bundleID);
    item.title = script(count);
    slot.show();
    anyShown = true;
  }
  if (!anyShown) return showIndicator();
  indicator.hide();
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
   * @param {{ appsToWatch?: unknown, refreshInterval?: unknown }} options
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
    if (running) createItems();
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
    createItems();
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
    destroyItems();
    icons.clear();
    rendered = null;
    return AppBadgeWatcher;
  },
};

module.exports = AppBadgeWatcher;
