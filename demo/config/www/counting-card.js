// Goes over all states a while after they arrive, like cards that limit how often they draw.
// Keeps what it showed, for the tests.

const DRAWS_AFTER = 700;

class DemoCountingCard extends HTMLElement {
  shown = [];
  #timer = 0;
  setConfig() {}
  set hass(hass) {
    this._hass = hass;
    this.#timer ||= setTimeout(() => {
      this.#timer = 0;
      const unavailable = Object.values(this._hass.states).filter(({ state }) => state === "unavailable").length;
      this.shown.push(unavailable);
      this.innerHTML = `<ha-card style="padding: 16px">${unavailable} entities are unavailable</ha-card>`;
    }, DRAWS_AFTER);
  }
  getCardSize = () => 1;
}

// Home Assistant 2026.6 does not know a card that registers before this.
await customElements.whenDefined("ha-panel-lovelace");
customElements.define("demo-counting-card", DemoCountingCard);
