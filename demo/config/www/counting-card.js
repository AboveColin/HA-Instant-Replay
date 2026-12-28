// Goes over all states, like many popular cards do. Keeps what it showed, for the tests.

class DemoCountingCard extends HTMLElement {
  shown = [];
  setConfig() {}
  set hass({ states }) {
    const unavailable = Object.values(states).filter(({ state }) => state === "unavailable").length;
    this.shown.push(unavailable);
    this.innerHTML = `<ha-card style="padding: 16px">${unavailable} entities are unavailable</ha-card>`;
  }
  getCardSize = () => 1;
}

// Home Assistant 2026.6 does not know a card that registers before this.
await customElements.whenDefined("ha-panel-lovelace");
customElements.define("demo-counting-card", DemoCountingCard);
