# Product concepts

Read `"$WEDJAT" docs operations` for code mode, publication, private handoff and submitted feedback.

## Start with the whole idea

For multiple directions or a flow, open with a live walkthrough for each interactive direction. A reviewer who watches without touching anything should see the starting state, the actions that distinguish each approach and the outcome. Use the same task across directions and explain the tradeoff in one short sentence. Keep videos out of the overview. A single standalone proposal can open directly on its evidence.

- The coordinator can publish one `kind: "overview"` per review. Give it a stable `id`, a short introductory `title` and an optional `question` for context or a broad prompt. For example, “One person booked for two. What should sharing make easy?”
- For each direction supply `id`, `title`, a nonempty `description` and an `artifacts` array with exactly one ready artifact. **Use a working HTML prototype whenever the concept is interactive.** For static work use a PNG, JPEG, WebP or AVIF still. Set the overview’s `scope.width` and `scope.height` to the intended viewport. Keep pending slots, recordings and suggestions on detail items. To revise the overview, reuse its ID and current revision as `parent`.
- Invite an overall reaction in the existing note field. **Send feedback** can deliver it before any detail decision. Reviewers can go straight to details or return later. The overview accepts only an item-level note. Keep decisions, requests for alternatives and per-variant feedback on detail items.

## Demonstrate each feature automatically

Every HTML overview variant needs its own `walkthrough` array. Use the shortest sequence that demonstrates the feature through actual product controls. For example, to share a companion’s ticket, one direction can open the itinerary, switch to Ticket and preview the boarding pass. The other can go straight to the selected ticket and preview it. For an avatar editor, compare building a character by part with choosing a preset and customizing it. Show the resulting avatar on the profile. A blinking character or an idle screen leaves the task unexplained.

- Supply 1–16 steps. Each `target` is a CSS selector, 1–200 characters after trimming. It must match exactly one visible, enabled control inside that direction’s isolated preview when the step runs. Prefer stable button IDs. A later button may appear after an earlier action.
- Optional `delayMs` sets the wait **before** that action, including the first. Use an integer from 500 to 5000. The default is 1500 ms. Give the reviewer time to read each important change.
- Wedjat runs each sequence once when visible, pauses it while hidden and stops automatic playback on reviewer input or reduced motion. **Replay** explicitly resets that preview to its starting state and runs the steps again. Keep the outcome usable. Do not add demonstration timers, loops or simulated cursors to the HTML.
- Omit `walkthrough` on stills and all detail items. You can reuse the same HTML for a detail or first-use trial, where the participant controls every action. Existing reviews without steps remain readable. On update, include steps for every HTML overview variant you republish. You may omit unchanged siblings.

## Give each placement its own item

List every product screen, sheet and placement in the flow, even if they reuse one component or serve the same decision. For an avatar, publish the editor, Profile, trip header and members list as four items. A reviewer can like the editor and still want a change to the small avatar in the members list. Ask one short, specific question per item, such as “Can you tell the members apart?” Keep explanations out of repeated prompts.

Use `kind: "concept"` for competing directions and `"proposal"` for one proposed result. Reuse direction IDs from the overview wherever they apply. Match starting state, data and viewport across alternatives. Keep unknowns and feasibility limits visible. When warranted, supply variant IDs in `suggestion.choices` and explain the recommendation in `suggestion.reason`. Wedjat highlights the suggested options and shows the rationale through a separate button. Preserve the original decision if the reviewer asks for more options.

## Preview states within one screen

Show only the product UI in each artifact. Keep real product controls. Remove review-only toolbars, navigation, theme switches, captions, prompts and feedback controls, including those from standalone concept kits.

Use `wedjat-screen` only for states reachable through the product’s own controls on this screen. For instance, **Looks** and **Customize** can be tabs in the same editor. Match the controls’ labels, order, default and behavior. Omit the metadata if there is only one state. Never put Profile, the trip or the members list in the editor’s Preview menu.

```html
<meta name="wedjat-screen" content="looks" data-label="Looks" />
<meta name="wedjat-screen" content="customize" data-label="Customize" />
<meta name="wedjat-theme" content="light dark" />
```

- Put the metadata in the HTML head. Use a stable `content` ID per state across alternatives. The first state is the default. Declare both themes only if the product supports them.
- At startup, read `window.wedjat` for `{ screen, theme }`. CSS can target `[data-screen="looks"]` and `[data-theme="dark"]` on the root element. For color scheme detection use `matchMedia('(prefers-color-scheme: dark)').matches`.
- On updates, Wedjat dispatches a `wedjatchange` CustomEvent on `window` with `detail: { screen, theme }`. Use the same state changes for Preview and the product controls. Product interactions stay local to the prototype, so a theme-only update should preserve the current state. Test both paths on the reviewer route. Type, switch states and themes, then return and confirm the draft survives.
- Publish a self-contained HTML file or a dedicated static export directory with `index.html` and relative local resources. Keep source trees, credentials and unrelated files out of the export. For details that cannot run in isolation, supply stills, a storyboard or a recording showing the relevant behavior. An uploaded SVG may be served as a download and fail to preview.

## Publish an overview and detail

Adapt the local paths and selectors to your evidence. Here both prototypes have an `#open` button and a `#preview` button on the sharing sheet. The first also needs a tap on `#ticket`. The detail item asks a separate question about the journey summary labels.

```sh
"$WEDJAT" run <<'JS'
const review = await wedjat.create({ title: "Boarding passes" })
const variants = [
  { id: "trip", title: "Share trip", artifacts: ["trip.html"],
    description: "The itinerary opens first. Switch to Ticket to share Nico’s seat.",
    walkthrough: [{ target: "#open" }, { target: "#ticket", delayMs: 2000 }, { target: "#preview" }] },
  { id: "ticket", title: "Send a ticket", artifacts: ["ticket.html"],
    description: "Nico’s ticket is already selected. Check what he’ll receive.",
    walkthrough: [{ target: "#open" }, { target: "#preview", delayMs: 2000 }] }
]
const { items } = await review.publish([
  { id: "sharing", kind: "overview", title: "Two ways to share a journey",
    question: "You booked for two. Which path makes it easier to share Nico’s ticket?",
    scope: { width: 375, height: 500 }, variants },
  { id: "ticket-en-phone", kind: "concept", section: "Departure",
    title: "Journey summary", question: "Which label would you tap to send one ticket?",
    scope: { locale: "en", width: 375, height: 500, state: "Two tickets" },
    variants: variants.map(({ id, title }) => ({ id, title, artifacts: [id + ".png"] })) }
])
return { id: review.id, origin: review.origin, items: items.map(({ id, revision }) => ({ id, revision })) }
JS
```

## Hand off

Verify the actual review with a disposable invitation before sharing it.

1. Watch each direction hands-off on desktop and a phone-sized viewport. Bring offscreen directions into view. Check the sequence starts, performs the intended actions and leaves the outcome visible without expanding the preview.
2. Select **Replay**, take over midway and wait beyond the next step. Confirm the prototype keeps your choice. Replay again and confirm a fresh start. With reduced motion enabled, verify the controls work manually without autoplay.
3. If a target is missing, hidden or ambiguous, fix the selector or starting state, republish and repeat. Revoke the test invitation.

Stop temporary development servers once published evidence works independently. Leave the review owner running. Save editable sources privately and lead the private reply with the live review link. Share separate HTML only on request. Submitted choices settle design intent. Move to production work only with user authorization.
