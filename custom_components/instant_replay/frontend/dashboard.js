// Finds cards and entities on the dashboard that is on screen.

const app = () => document.querySelector("home-assistant");

/** The page part that shows a dashboard, or null on pages such as the settings. */
export function dashboardOnScreen() {
  const main = app()?.shadowRoot?.querySelector("home-assistant-main")?.shadowRoot;
  const panel = main?.querySelector("partial-panel-resolver")?.firstElementChild;
  return panel?.shadowRoot?.querySelector("hui-root") ?? null;
}

export const isBeingEdited = () => new URLSearchParams(location.search).get("edit") === "1";

/** Also looks inside the parts that cards keep to themselves. */
export function findAll(root, tagNames) {
  const found = [];
  const visit = (parent) => {
    for (const element of parent.children) {
      if (tagNames.includes(element.localName)) found.push(element);
      if (element.shadowRoot) visit(element.shadowRoot);
      visit(element);
    }
  };
  visit(root.shadowRoot ?? root);
  return found;
}

export const cardsOnScreen = () => {
  const dashboard = dashboardOnScreen();
  return dashboard ? findAll(dashboard, ["hui-card"]) : [];
};

const LOOKS_LIKE_AN_ENTITY = /\b[a-z_]+\.[a-z0-9_]+\b/g;
const namesByConfig = new WeakMap();

/** Every entity that the configuration of a card names, also inside templates. */
export function entitiesIn(config, states) {
  if (!config) return [];
  if (!namesByConfig.has(config)) {
    namesByConfig.set(config, [...new Set(JSON.stringify(config).match(LOOKS_LIKE_AN_ENTITY) ?? [])]);
  }
  return namesByConfig.get(config).filter((name) => name in states);
}

export function entitiesOnScreen(states) {
  const dashboard = dashboardOnScreen();
  if (!dashboard) return [];
  const parts = findAll(dashboard, ["hui-card", "hui-badge", "hui-heading-badge", "hui-section"]);
  return [...new Set(parts.flatMap((part) => entitiesIn(part.config, states)))];
}

const LOADS_ITS_OWN_HISTORY = /graph|chart|statistic|logbook|history|plotly|calendar|"type":"map"|custom:map/i;

/** Makes cards that load their own history start again, so they load it for the moment on screen. */
export function restartCardsWithHistory() {
  const holdsOtherCards = (card) => findAll(card, ["hui-card"]).length > 0;
  for (const card of cardsOnScreen()) {
    if (LOADS_ITS_OWN_HISTORY.test(JSON.stringify(card.config ?? null)) && !holdsOtherCards(card)) {
      card.firstElementChild?.dispatchEvent(new Event("ll-rebuild"));
    }
  }
}

/** A card about more entities than this would light up all the time. */
const MOST_ENTITIES_TO_LIGHT_UP = 3;

export function lightUpCardsOf(entityIds, states) {
  if (!entityIds.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const card of cardsOnScreen()) {
    const shown = entitiesIn(card.config, states);
    if (shown.length > MOST_ENTITIES_TO_LIGHT_UP || !shown.some((entityId) => entityIds.includes(entityId))) continue;
    const [surface] = card.firstElementChild ? findAll(card.firstElementChild, ["ha-card"]) : [];
    surface?.animate(
      [{ boxShadow: "0 0 0 2px #ff5a36, 0 0 26px 3px rgb(255 90 54 / 60%)" }, { boxShadow: "0 0 0 2px transparent, 0 0 26px 3px transparent" }],
      { duration: 1100, easing: "ease-out" }
    );
  }
}
