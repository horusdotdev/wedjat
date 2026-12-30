# Choosing the review question

Publish only the evidence needed for a human decision. Keep source materials, personal details and private working notes local. Label fictional examples, simulation and unverified assumptions. A reviewer’s current screen size or theme does not change the target scope.

## Product concepts

For a Wedjat review, lead the private reply with the [live invitation](operations.md#private-handoff). This takes priority over the product-concepts instruction to embed the kit and link the HTML source. Put the evidence and decision prompts in Wedjat. Keep deliverables in a durable private folder and share separate HTML only on request. Stop temporary development servers once the published evidence works independently. Leave the Wedjat owner running.

Use `kind: "concept"` for competing directions and `"proposal"` for a single proposed result. A new screen can stand alone. For a flow, give each screen its own question and reuse direction IDs so a reviewer can mix choices. Include comparable resting states and the relevant transitions. A storyboard can be one image, a sequence of stills or a recording. Use PNG or JPEG for standalone stills. An uploaded SVG may be served as a download and fail to preview. For an interactive, pass a dedicated static export directory with `index.html` and relative local resources. Keep source trees, credentials and unrelated files out of that directory. Check interaction through the actual route before relying on it. Provide passive evidence if the prototype cannot run in isolation.

Keep unknowns and feasibility limits visible. Record rationale with `suggestion` only when warranted, using variant IDs in `choices`. Preserve the original decision if the reviewer asks for more options.

## Usability review

Use one `finding` per actionable observation. Include `severity` (high, medium, low or keep), `heuristic`, `evidence` with verification basis and consequence, `recommendation` and `verify` inside the item's `finding` field. Show the observed state. Keep source references in the domain report if they reveal private context.

After selection, use a new `change` item, link its `sourceId` and show matched `before` and `after` variants. Ask whether the observed result addresses the finding. Keep submission, implementation, change approval and permission to merge distinct.

## First-use testing

Keep the comparison, success check and hypotheses with the coordinator. Give each fresh participant only a neutral brief and one clean surface. A review containing labels, recommendations or alternatives can spoil a blind trial.

After attempts finish, publish a sanitized observation as a finding or a proposed response as a proposal. Separate the predicted action, visible outcome and verified consequence from the explanation. Identify simulated versus human evidence, exposure, assistance and gaps. A predicted click leaves completion untested. Retest a changed revision with fresh participants under matched conditions.

## Project personas

Creating cards alone needs no review. When role differences change a choice, compare alternatives under the relevant `scope.scenario`. Use stable, anonymized roles and state the actual constraint. Distinguish observed needs, requirements and hypotheses. Keep the underlying cards and sources private.

For a suggested default, use `suggestion.reason`, `coverage`, `downside` and `dissent` to explain whose needs it serves and where it fails. Omit the suggestion if the evidence cannot support it. Persona counts and simulated votes cannot establish audience share.
