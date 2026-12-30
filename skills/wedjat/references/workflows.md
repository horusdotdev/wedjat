# Choosing the review question

Publish only the evidence needed for a human decision. Keep source materials, personal details and private working notes local. Label fictional examples, simulation and unverified assumptions. A reviewer’s current screen size or theme does not change the target scope.

## Product concepts

### Start with the whole idea

For multiple directions or a flow, let the reviewer scan the options at their own pace before judging individual screens. Skip automatic walkthrough videos, even if an older product-concepts skill calls for one. Keep any video the user explicitly requests as a separate deliverable. A single standalone proposal can open directly on its evidence.

- The coordinator can publish one `kind: "overview"` per review. Give it a stable `id`, a short introductory `title` and an optional `question` for context or a broad prompt. For example, “One person booked for two. What should sharing make easy?”
- For each direction supply `id`, `title`, a nonempty `description` explaining what changes for the user, and an `artifacts` array with exactly one ready PNG, JPEG, WebP or AVIF still. Choose comparable, legible moments. Leave pending slots, recordings, interactive files and suggestions on detail items. To revise the overview, reuse its ID and current revision as `parent`.
- Invite an overall reaction in the existing note field. **Send feedback** can deliver it before any detail decision. Reviewers can go straight to details or return later. The overview accepts only an item-level note. Keep decisions, requests for alternatives and per-variant feedback on detail items.

### Give each placement its own item

List every product screen, sheet and placement in the flow, even if they reuse one component or serve the same decision. For an avatar, publish the editor, Profile, trip header and members list as four items. A reviewer can like the editor and still want a change to the small avatar in the members list. Ask one short, specific question per item, such as “Can you tell the members apart?” Keep explanations out of repeated prompts.

Use `kind: "concept"` for competing directions and `"proposal"` for one proposed result. Reuse direction IDs from the overview wherever they apply. Match starting state, data and viewport across alternatives. Keep unknowns and feasibility limits visible. When warranted, supply variant IDs in `suggestion.choices` and explain the recommendation in `suggestion.reason`. Wedjat highlights the suggested options and shows the rationale through a separate button. Preserve the original decision if the reviewer asks for more options.

### Preview states within one screen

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

### Share the review

Lead the private reply with the [live invitation](operations.md#private-handoff). In T3 Code, the reviewer-link helper [automatically watches for submissions](operations.md#t3-feedback-notifications) on feedback and decision links. This handoff takes priority over legacy instructions to embed the kit and link the HTML source. Put the evidence and questions in Wedjat. Keep deliverables in a durable private folder and share separate HTML only on request. Stop temporary development servers once the published evidence works independently. Leave the Wedjat owner running.

## Usability review

Present the audit directly in Wedjat. Use one `finding` per observation. Include `severity` (high, medium, low or keep), `heuristic`, `evidence` with verification basis and consequence, `recommendation` and `verify` inside the item's `finding` field. Show the observed state. Keep sensitive source references in private audit notes. A separate HTML report is optional.

Share the [private live review](operations.md#private-handoff) and verify [T3 notifications](operations.md#t3-feedback-notifications) for submitted feedback. For each authorized fix, publish a new `change` with `sourceId` set to the original finding ID and matched `before` and `after` variants. Ask whether the result addresses the finding. Keep selection, implementation, change approval and permission to merge distinct.

## First-use testing

Keep the comparison, success check and hypotheses with the coordinator. Give each fresh participant only a neutral brief and one clean surface. A review containing labels, recommendations or alternatives can spoil a blind trial.

After attempts finish, publish a sanitized observation as a finding or a proposed response as a proposal. Separate the predicted action, visible outcome and verified consequence from the explanation. Identify simulated versus human evidence, exposure, assistance and gaps. A predicted click leaves completion untested. Retest a changed revision with fresh participants under matched conditions.

## Project personas

Creating cards alone needs no review. When role differences change a choice, compare alternatives under the relevant `scope.scenario`. Use stable, anonymized roles and state the actual constraint. Distinguish observed needs, requirements and hypotheses. Keep the underlying cards and sources private.

For a suggested default, use `suggestion.reason`, `coverage`, `downside` and `dissent` to explain whose needs it serves and where it fails. Omit the suggestion if the evidence cannot support it. Persona counts and simulated votes cannot establish audience share.
