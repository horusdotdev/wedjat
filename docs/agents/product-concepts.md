# Product concepts

Read `"$WEDJAT" docs operations` for code mode, publication, private handoff and submitted feedback.

## Start with the whole idea

For multiple directions or a flow, open with a walkthrough the reviewer can try. Show how each approach solves the same task and explain the tradeoff in one short sentence. Skip automatic walkthrough videos. Keep any video the user explicitly requests as a separate deliverable. A single standalone proposal can open directly on its evidence.

- The coordinator can publish one `kind: "overview"` per review. Give it a stable `id`, a short introductory `title` and an optional `question` for context or a broad prompt. For example, “One person booked for two. What should sharing make easy?”
- For each direction supply `id`, `title`, a nonempty `description` and an `artifacts` array with exactly one ready artifact. **Use a working HTML prototype whenever the concept is interactive.** For static work use a PNG, JPEG, WebP or AVIF still. Set the overview’s `scope.width` and `scope.height` to the intended viewport. Keep pending slots, recordings and suggestions on detail items. To revise the overview, reuse its ID and current revision as `parent`.
- Invite an overall reaction in the existing note field. **Send feedback** can deliver it before any detail decision. Reviewers can go straight to details or return later. The overview accepts only an item-level note. Keep decisions, requests for alternatives and per-variant feedback on detail items.

## Show the interaction

Open on a meaningful moment with the real controls ready. Keep natural product motion such as an avatar blinking or a sheet sliding into place. When the difference is hard to spot, demonstrate one short action on entry. For example, open the sharing sheet once to show whether the itinerary or a companion’s ticket is selected. Leave it usable so the reviewer can change the selection, edit the message or go back.

Cancel any scheduled action on pointer, keyboard or focus input. Never reset a reviewer’s edits, loop a guided sequence or zoom a still to simulate interaction. Respect `prefers-reduced-motion` by skipping the automatic transition and keeping the action available by hand. Keep demonstration code out of blind trial artifacts.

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

Adapt the local paths to your evidence. Here the two walkthroughs lead to a separate decision about the journey summary labels.

```sh
"$WEDJAT" run <<'JS'
const review = await wedjat.create({ title: "Boarding passes" })
const variants = [
  { id: "trip", title: "Share trip", artifacts: ["trip.html"],
    description: "Start with the itinerary for someone meeting you at the station." },
  { id: "ticket", title: "Send a ticket", artifacts: ["ticket.html"],
    description: "Start with one boarding pass for a companion arriving separately." }
]
const { items } = await review.publish([
  { id: "sharing", kind: "overview", title: "Two ways to share a journey",
    question: "One person booked for two. What should sharing make easy?",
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

Verify each interaction inside Wedjat. Stop temporary development servers once published evidence works independently. Leave the review owner running. Save editable sources privately and lead the private reply with the live review link. Share separate HTML only on request. Submitted choices settle design intent. Move to production work only with user authorization.
