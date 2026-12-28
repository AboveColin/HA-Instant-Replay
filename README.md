# Instant Replay for Home Assistant

Press one button and watch your house play back the last 24 hours, on the dashboards you already have.

![An invented house plays back a day: lights go on and off, the sun rises, the car leaves and comes back](docs/replay.webp)

You do not have to change your dashboards. Every card shows the house as it was at that moment, and so does the clock.

## What you can do

- **Play a day.** The cards that change light up, and the bar tells what happened and why: "Living room: On, 16:10 by Lights at dusk".
- **Drag to a moment.** Was the back door open last night? Drag to 02:00 and look.
- **Watch what happened while you were away.** One button plays from the moment you left until you came home.
- **Skip quiet hours.** The replay takes its time when a lot happens and hurries through the rest.
- **Go back further**, a day at a time, for as long as Home Assistant keeps its history. That is 10 days, unless you changed it.
- **Save a day as a video.** The browser records the page. The video stays on your computer.

While you look at the past, the buttons on your dashboard do nothing. A card cannot switch a light or open a lock by accident.

## Install

You need Home Assistant 2026.6 or newer and [HACS](https://hacs.xyz).

1. In HACS, add `https://github.com/AboveColin/HA-Instant-Replay` as a custom repository of the type Integration, and download Instant Replay.
2. Restart Home Assistant.
3. Go to **Settings > Devices & services > Add integration** and choose **Instant Replay**.
4. Refresh the page. Every dashboard now has a rewind button at the top.

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| Left, Right | Five minutes back or forward |
| Escape | Back to now |

## Play the day on a tablet

The action `instant_replay.play` starts a replay in every browser that shows a certain dashboard. This one plays the day on the wall every evening:

```yaml
automation:
  - alias: Our day
    triggers:
      - trigger: time
        at: "21:30:00"
    actions:
      - action: instant_replay.play
        data:
          dashboard: /wall-tablet/home
          seconds: 60
```

A dashboard with `?replay` at the end of its address also starts to play, for example `/lovelace/home?replay`. You can hide the rewind button in the options of the integration.

## What does not go back

- **Cameras** and other live pictures show now.
- **Weather forecasts** are those of today.
- **Entities that Home Assistant does not record** become unavailable in the past. The bar names them.
- **Attributes of sensors** are those of the start of the day. Attributes of lights, thermostats, media players, blinds, people and the weather do follow.
- **Cards that draw their own graph** follow when you pause or let go of the timeline. The history graph of Home Assistant also follows while it plays. A custom card with a graph can stay behind. Please [report](https://github.com/AboveColin/HA-Instant-Replay/issues) which one.

## How it works

Your browser asks Home Assistant for its recorded history, and then gives the cards on the page the states of an earlier moment. Templates are rendered by Home Assistant with those same states and that time. Nothing is stored twice and nothing leaves your house.

Home Assistant has no official way to do this, so the replay replaces one internal function of the page (`_updateHass`) while you look at the past. If an update of Home Assistant removes it, the replay says so and leaves your dashboard alone. The tests run every week against the newest version of Home Assistant to find that out early.

## Development

The demo house in the film is part of this repository, with three days of simulated history:

```sh
python -m venv .venv && .venv/bin/pip install homeassistant home-assistant-frontend sqlalchemy
npm ci
demo/restart.sh          # http://127.0.0.1:8199, user demo, password demo
npm test                 # the parts without a browser
npm run test:browser     # real pages against the demo house, BROWSER=firefox or webkit also work
```

The Python tests run with `pytest` after `pip install -r requirements-test.txt`. `demo/picture` holds the Blender script that draws the house.
