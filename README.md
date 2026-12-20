# APEX EVOLVE

APEX EVOLVE is a desktop-first tactical tank combat game built with React, TypeScript, Three.js,
and Vite. Play Evolution War against six genetically evolving specialists or enter a 1 × 1 duel
against a rival whose arsenal escalates every round.
Online 1 × 1 adds private two-human rooms with five lives each, equal weapons, invitation links,
server-controlled combat, reconnects, and rematches.

## Run locally

```bash
npm install
npm run dev
```

Open the URL printed by Vite. Operation Delhi supports keyboard and mouse or touch
in AI Duel, Evolve 1v8 and Online 1v1. Classic arenas on the main menu require a
keyboard and mouse. On a phone, use a WebGL 2 browser and turn it sideways for a wider view.

- Tap **Tap to play**, then drive with the left stick. Push it to the rim to sprint in Delhi.
- Swipe the scene to aim. Hold **Fire** to shoot; drag it to adjust aim while firing.
- Tap the weapon name to swap cannon and mortar. Smoke and Flash have separate buttons.
- The top buttons recenter aim, change camera and release controls. Tap the radar to
  set a waypoint. Opening the map or releasing controls pauses solo matches only.
- Adjust aim sensitivity or render quality in **Settings**.

### Delhi · Infantry

Infantry is selected on a fresh visit. Choose Tanks on the menu or open
`?infantry=0` for armor. Tank room invitations still open as tanks.

Press **1** for the AK-47, **2** for the P9, or **3** for the knife. **Q**
or the touch weapon button cycles usable weapons. **R** reloads from reserves.
The HUD shows loaded rounds and spares separately. Each duelist starts with 300 rifle
and 90 pistol rounds. In Evolve you start with the same supply;
each bot gets 60 and 30. Empty guns switch automatically when no spares remain.
The knife makes a short forward sweep on left click or **Slash**.

In AI Duel and Evolve, move toward a car and press **Space** (or tap **Jump**)
to vault it. Keep moving to cross, or stop on the roof and jump off again.

In solo infantry matches, press **4** to equip the bazooka. One direct hit destroys
a marked hideout until the next deployment. Fire once per click or tap. You get
one rocket in generations 1–2, two in 3–4 and another every other generation.
The AK starts suppressed. Toggle it with **B** or the AK button on the phone.

### Delhi · AI duel

In infantry and tank duels, a shuffled rotation gives each of the eight
specialists a turn. Win to evolve the roster and add five percentage points
of AI power. A loss lowers power by eight points for a retry of the same
generation. Draws keep the current power. The range is 65–150%. The results
screen names your next rival. Returning to the menu starts a fresh run.

In infantry AI matches, press **M** and select a teal bracket to route to
cover. The bracket opens toward the entrance. In both types of AI match, cars
can block sight and shots. Online human opponents don't use these solo rules.

### Delhi · Evolve 1v8

Every solo deployment scatters the players across both banks. Evolve starts with
eight specialists and gains one new recruit per win. Guards patrol their sectors
and can react to direct sightings or nearby shots. Press **M** for the roster, live vision cones
and routes. After a win, combat and ambush traits cross over. Rivals remember
hazardous approaches within the current run and prefer alternative routes.
A loss makes the same generation easier to retry.

Winning in Evolve or AI Duel gives one more smoke and flash, plus 5% of the
starting health, sprint speed (up to double), gun fire rate and infantry ammo.
Infantry bursts tighten, and tanks gain faster shells and mortar reloads.

Fallen opponents stay until the next round. On foot use **G** near a body
to carry it, then **G** again to drop it behind cover. When a patrol spots a
casualty, a 10-second alarm sends up to two guards to watch different approaches.
One drone inspects the scene. Others sweep streets with a clear view of it,
joining six seconds apart. Spare drones stay on patrol. The body alone doesn't
reveal your position. If a guard or drone spots you, up to three hunters
receive your last known position. Break sight for six seconds to shake them.
Finish the search undetected or after
shaking pursuit for 500 points and one smoke.

Five rifle hits, eight pistol hits or a direct rocket or tank shell down the
drone for the rest of the round. In later generations drones fly faster
and scan wider. From generation 5 they investigate loud gunshots; from 7 they
check familiar hideouts; from 9 they anticipate movement after a confirmed sighting.

The squad shares one flash per search. A flash blinds you for 1.5 seconds or
0.3 seconds if you turn away. You can still fire, and have eight seconds of
flash protection once your vision returns. Infantry can throw only flash and smoke;
neither does damage. Flashed bots shield their eyes and stagger, while bots in
smoke cover their faces and scramble for clear air. A confirmed knife strike
shows a red hit marker and a brief blood effect.

For Online 1 × 1, run the room server in a second terminal:

```bash
npm run online:dev
```

Create a room in **Online 1 × 1**, open another browser tab, and join with its six-character code.
For players on different computers, deploy the server and set `VITE_MULTIPLAYER_URL` before
building the frontend. See [online hosting and deployment](docs/launch/ONLINE.md).

## Validate

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Distribution builds

Each target is compiled with a separate integration policy:

```bash
npm run package:itch
npm run package:crazygames
npm run package:steam:dir
```

- Direct web: optional Stripe/UPI support and consent-gated GA4.
- itch.io: consent-gated GA4; itch handles donations on the game page.
- CrazyGames: CrazyGames HTML5 v3 SDK; no external funding or Google Analytics.
- Steam: offline Electron desktop package; no ads, web analytics, or external funding.

Release instructions are in [`docs/launch`](docs/launch).

## Optional direct-web support

Copy `.env.example` to `.env.local` and set only public checkout details:

```bash
VITE_SUPPORT_ENABLED=true
VITE_STRIPE_DONATION_URL=https://donate.stripe.com/your-payment-link
VITE_UPI_ID=your-upi-id@bank
VITE_UPI_PAYEE_NAME=APEX EVOLVE
```

Never put a Stripe secret key in a Vite environment variable.

## Optional analytics

Set a GA4 web-stream measurement ID:

```bash
VITE_GA_MEASUREMENT_ID=G-XXXXXXXXXX
```

The Google tag is not downloaded until the player explicitly allows anonymous analytics.
