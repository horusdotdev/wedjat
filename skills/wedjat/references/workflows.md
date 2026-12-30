# Choosing the review question

Publish only the evidence needed for a human decision. Keep source materials, personal details and private working notes local. Label fictional examples, simulation and unverified assumptions. A reviewer’s current screen size or theme does not change the target scope.

## Product concepts

**Publish only the product screen.** Remove any mock preview toolbar, screen picker or theme switch from the prototype before publishing. Wedjat supplies these controls outside the product UI. Apply this rule to every direction, including exports adapted from a standalone concept kit.

Use `kind: "concept"` for competing directions and `"proposal"` for a single proposed result. Give each independently decidable screen its own question and reuse direction IDs across a flow so a reviewer can mix choices. If several screens illustrate one decision, keep them together in the same interactive artifact. Match starting states and transitions across directions.

For an interactive prototype, declare one `wedjat-screen` meta tag per screen in the HTML head. Use a stable ID in `content` and a reviewer-facing name in `data-label`. Reuse screen IDs across alternatives so the reviewer can switch them together. The first screen is the default. Declare both themes only if the prototype supports both.

```html
<meta name="wedjat-screen" content="profile" data-label="Profile" />
<meta name="wedjat-screen" content="trip" data-label="Trip" />
<meta name="wedjat-theme" content="light dark" />
```

- Before guest scripts run, read `window.wedjat` for `{ screen, theme }`. CSS can target `[data-screen="profile"]` and `[data-theme="dark"]` on the root element. The same values are available as `document.documentElement.dataset.screen` and `document.documentElement.dataset.theme`. For color scheme detection use `matchMedia('(prefers-color-scheme: dark)').matches`.
- On updates, Wedjat dispatches a `wedjatchange` CustomEvent on `window` with `detail: { screen, theme }`. Show or hide existing sections. Preserve draft input and interaction state across screen and theme changes. Test by typing, switching away and returning through the actual reviewer route.
- Publish a self-contained HTML file or a dedicated static export directory with `index.html` and relative local resources. Keep source trees, credentials and unrelated files out of the export. If the prototype cannot run in isolation, supply PNG or JPEG stills, a storyboard or a recording. An uploaded SVG may be served as a download and fail to preview.

Keep unknowns and feasibility limits visible. When warranted, supply variant IDs in `suggestion.choices` and explain the recommendation in `suggestion.reason`. Wedjat highlights the suggested options and shows the rationale through a separate button. Preserve the original decision if the reviewer asks for more options.

Lead the private reply with the [live invitation](operations.md#private-handoff). In T3 Code, the reviewer-link helper [automatically watches for submissions](operations.md#t3-feedback-notifications) on feedback and decision links. This handoff takes priority over the product-concepts instruction to embed the kit and link the HTML source. Put the evidence and questions in Wedjat. Keep deliverables in a durable private folder and share separate HTML only on request. Stop temporary development servers once the published evidence works independently. Leave the Wedjat owner running.

## Usability review

Use one `finding` per actionable observation. Include `severity` (high, medium, low or keep), `heuristic`, `evidence` with verification basis and consequence, `recommendation` and `verify` inside the item's `finding` field. Show the observed state. Keep source references in the domain report if they reveal private context.

After selection, use a new `change` item, link its `sourceId` and show matched `before` and `after` variants. Ask whether the observed result addresses the finding. Keep submission, implementation, change approval and permission to merge distinct.

## First-use testing

Keep the comparison, success check and hypotheses with the coordinator. Give each fresh participant only a neutral brief and one clean surface. A review containing labels, recommendations or alternatives can spoil a blind trial.

After attempts finish, publish a sanitized observation as a finding or a proposed response as a proposal. Separate the predicted action, visible outcome and verified consequence from the explanation. Identify simulated versus human evidence, exposure, assistance and gaps. A predicted click leaves completion untested. Retest a changed revision with fresh participants under matched conditions.

## Project personas

Creating cards alone needs no review. When role differences change a choice, compare alternatives under the relevant `scope.scenario`. Use stable, anonymized roles and state the actual constraint. Distinguish observed needs, requirements and hypotheses. Keep the underlying cards and sources private.

For a suggested default, use `suggestion.reason`, `coverage`, `downside` and `dissent` to explain whose needs it serves and where it fails. Omit the suggestion if the evidence cannot support it. Persona counts and simulated votes cannot establish audience share.
