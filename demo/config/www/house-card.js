// The doll's house of the demo: stacks the rendered layers by the states of the invented house.

const ROOMS = ["living_room", "kitchen", "hall", "bedroom", "kids_room", "bathroom", "garden"];
/** What comes and goes in the picture, and when it is there. */
const PARTS = {
  car: ["person.emma", "home"],
  bicycle: ["person.noah", "home"],
  emma: ["person.emma", "home"],
  noah: ["person.noah", "home"],
  "blind living room": ["cover.living_room", "closed"],
  "blind bedroom": ["cover.bedroom", "closed"],
};
const PICTURES = "/local/house";

const mix = (from, to, share) => from.map((part, index) => Math.round(part + (to[index] - part) * share));
const SKY = [
  // height of the sun, top of the sky, bottom of the sky
  [-14, [8, 12, 34], [22, 30, 66]],
  [-5, [30, 34, 86], [140, 82, 110]],
  [-0.5, [74, 96, 160], [250, 158, 102]],
  [5, [104, 164, 220], [250, 214, 170]],
  [14, [112, 184, 236], [206, 232, 244]],
];

function skyAt(height) {
  const above = SKY.findIndex(([edge]) => edge > height);
  if (above === 0) return SKY[0].slice(1);
  if (above === -1) return SKY.at(-1).slice(1);
  const [low, high] = [SKY[above - 1], SKY[above]];
  const share = (height - low[0]) / (high[0] - low[0]);
  return [mix(low[1], high[1], share), mix(low[2], high[2], share)];
}

const STYLE = `
  :host { display: block; }
  ha-card { position: relative; overflow: hidden; aspect-ratio: 1920 / 1010; border: 0; }
  .sky, .stars, .layer, .full { position: absolute; inset: 0; }
  .stars { background-image: radial-gradient(1.4px 1.4px at 12% 18%, #fff, transparent), radial-gradient(1.2px 1.2px at 28% 8%, #fff, transparent), radial-gradient(1.6px 1.6px at 44% 5%, #fff, transparent), radial-gradient(1.2px 1.2px at 71% 6%, #fff, transparent), radial-gradient(1.5px 1.5px at 84% 15%, #fff, transparent), radial-gradient(1.2px 1.2px at 93% 27%, #fff, transparent), radial-gradient(1.2px 1.2px at 5% 40%, #fff, transparent), radial-gradient(1.3px 1.3px at 17% 32%, #fff, transparent), radial-gradient(1.2px 1.2px at 89% 41%, #fff, transparent); }
  .disc { position: absolute; width: 5.2%; aspect-ratio: 1; border-radius: 50%; transform: translate(-50%, -50%); }
  .sun { background: #fff3c4; box-shadow: 0 0 60px 26px rgb(255 226 140 / 55%); }
  .moon { background: radial-gradient(circle at 36% 40%, #fffdf2 0 55%, #d9d8d0); box-shadow: 0 0 40px 10px rgb(210 220 255 / 26%); width: 3.8%; }
  .layer, .full { background-size: 100% auto; background-position: center 42%; transition: opacity .35s linear; }
  .lit { mix-blend-mode: screen; isolation: isolate; }
  .robot { position: absolute; background-size: 100% 100%; transition: left 1s ease-in-out, top 1s ease-in-out, opacity .4s; }
  .robot.busy { animation: clean 4.2s ease-in-out infinite; }
  @keyframes clean { 0%, 100% { translate: 0 0; } 22% { translate: 330% 25%; } 45% { translate: 60% 60%; } 68% { translate: 250% 70%; } 84% { translate: -110% 40%; } }
  .chips { position: absolute; left: 18px; top: 16px; display: flex; gap: 8px; }
  .chip { font: 600 14px/1 var(--ha-font-family-body, sans-serif); color: #fff; padding: 9px 13px; border-radius: 99px; background: rgb(10 14 32 / 42%); backdrop-filter: blur(10px); font-variant-numeric: tabular-nums; }
`;

class DemoHouseCard extends HTMLElement {
  #layers = {};
  #places = null;

  setConfig() {
    if (this.shadowRoot) return;
    this.attachShadow({ mode: "open" }).innerHTML = `<style>${STYLE}</style><ha-card><div class="sky"></div><div class="stars"></div><div class="disc sun"></div><div class="disc moon"></div></ha-card>`;
    this.#build();
  }

  async #build() {
    this.#places = await (await fetch(`${PICTURES}/places.json`)).json();
    const card = this.shadowRoot.querySelector("ha-card");
    for (const name of ["night", "day", ...ROOMS.map((room) => `light-${room}`), "light-television"]) {
      const layer = card.appendChild(document.createElement("div"));
      layer.className = name.startsWith("light-") ? "layer lit" : "layer";
      layer.style.backgroundImage = `url("${PICTURES}/${name}.webp")`;
      for (const part of Object.keys(PARTS)) {
        const full = layer.appendChild(document.createElement("div"));
        full.className = "full";
        full.dataset.part = part;
        full.style.backgroundImage = `url("${PICTURES}/${name}-full.webp")`;
      }
      this.#layers[name] = layer;
    }
    const robot = card.appendChild(Object.assign(document.createElement("div"), { className: "robot" }));
    robot.style.backgroundImage = `url("${PICTURES}/robot.webp")`;
    card.append(Object.assign(document.createElement("div"), { className: "chips" }));
    this.#cutParts(card);
    new ResizeObserver(() => this.#cutParts(card)).observe(card);
    this.#show();
  }

  /** The pictures are a little higher than the card, so shares of the picture become places on the card. */
  #cutParts(card) {
    const { width, height } = card.getBoundingClientRect();
    if (!width) return;
    const pictureHeight = (width * 9) / 16;
    const down = (share) => ((share * pictureHeight + (height - pictureHeight) * 0.42) / height) * 100;
    for (const full of this.shadowRoot.querySelectorAll(".full")) {
      const [left, top, right, bottom] = this.#places[full.dataset.part];
      full.style.clipPath = `inset(${down(top)}% ${(1 - right) * 100}% ${100 - down(bottom)}% ${left * 100}%)`;
    }
    const [left, top, right, bottom] = this.#places.robot;
    Object.assign(this.shadowRoot.querySelector(".robot").style, {
      left: `${left * 100}%`, width: `${(right - left) * 100}%`, top: `${down(top)}%`, height: `${down(bottom) - down(top)}%`,
    });
  }

  set hass(hass) {
    this._hass = hass;
    this.#show();
  }

  #show() {
    const states = this._hass?.states;
    if (!states || !this.#layers["light-television"]) return;
    const root = this.shadowRoot;
    const { elevation = 0, rising } = states["sun.sun"]?.attributes ?? {};
    const daylight = Math.min(1, Math.max(0, (elevation + 5) / 12));
    const [top, bottom] = skyAt(elevation);
    root.querySelector(".sky").style.background = `linear-gradient(rgb(${top}), rgb(${bottom}))`;
    root.querySelector(".stars").style.opacity = Math.max(0, 1 - daylight * 2.5);
    this.#placeDisc(".sun", elevation, rising, 17);
    this.#placeDisc(".moon", -elevation - 4, !rising, 60);
    this.#layers.day.style.opacity = daylight;
    for (const room of ROOMS) {
      const { state, attributes } = states[`light.${room}`];
      const strength = state === "on" ? 0.45 + 0.55 * ((attributes.brightness ?? 255) / 255) : 0;
      this.#layers[`light-${room}`].style.opacity = strength * (1 - 0.45 * daylight);
    }
    const television = states["media_player.television"].state;
    this.#layers["light-television"].style.opacity = { playing: 1, paused: 0.55 }[television] ?? 0;
    for (const full of root.querySelectorAll(".full")) {
      const [entityId, present] = PARTS[full.dataset.part];
      full.style.opacity = states[entityId]?.state === present ? 1 : 0;
    }
    const robot = root.querySelector(".robot");
    const vacuum = states["vacuum.robbie"]?.state;
    robot.classList.toggle("busy", vacuum === "cleaning");
    robot.style.opacity = vacuum === "docked" ? 0 : 1;
    robot.style.filter = `brightness(${0.35 + 0.65 * daylight})`;
    const chips = [`${states["sensor.outside_temperature"]?.state} °C outside`, `${states["sensor.inside_temperature"]?.state} °C inside`, `${states["sensor.power"]?.state} W`];
    root.querySelector(".chips").replaceChildren(...chips.map((textContent) => Object.assign(document.createElement("span"), { className: "chip", textContent })));
  }

  #placeDisc(name, height, rising, highest) {
    const disc = this.shadowRoot.querySelector(name);
    const climbed = Math.min(1, Math.max(0, height / highest));
    const across = Math.acos(climbed) / Math.PI;
    disc.style.left = `${100 * (rising ? 0.5 - across * 0.9 : 0.5 + across * 0.9)}%`;
    disc.style.top = `${30 - climbed * 24}%`;
    disc.style.opacity = height > -1 ? 1 : 0;
  }

  getCardSize = () => 10;
  getGridOptions = () => ({ columns: "full" });
}

// Home Assistant 2026.6 does not know a card that registers before this.
await customElements.whenDefined("ha-panel-lovelace");
customElements.define("demo-house-card", DemoHouseCard);
