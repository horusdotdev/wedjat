<img src="assets/icon.svg" width="64" height="64" alt="">

# Wedjat

Review what your coding agent proposes before it changes your app. Open a private link, try the options side by side, and point to the exact part you want changed.

![A Wedjat review comparing two ways to share a train ticket. One starts with the whole trip and the other starts with the recipient’s ticket.](assets/review.png)

## Try it with your agent

Paste this into your coding agent to open the review above. It uses fictional passengers and tickets.

```text
Show me the Wedjat train ticket demo. If Wedjat is missing, ask me
before installing the standalone binary. Follow the setup guide at
https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md
and read the operations guide. Run wedjat demo, send me the private
review link here and watch for feedback. Leave my project untouched.
```

Press **Play** on either walkthrough. Which way makes it easier to send Nico only his ticket? Open **Review screens**, select **Sharing sheet**, and switch to **Try** to use it yourself. In **Comment** mode, press and hold to pin a note or drag after holding to mark an area.

**Send feedback** shares all ready drafts with your agent. Hold or right-click the button to send just a few.

## Use it on your project

Give your agent a decision you want to make. For example, try this in a project with a checkout flow.

```text
Use Wedjat to show me two ways to simplify our mobile checkout.
Let me try both with the same cart. Explain the tradeoffs, recommend
one, and send me the review link. Wait for my decision before coding.
```

The [horusdotdev/skills](https://github.com/horusdotdev/skills#install) collection gives your agent a starting point for different kinds of reviews.

- [Product concepts](https://github.com/horusdotdev/skills/tree/main/skills/product-concepts) turns an idea into interactive alternatives.
- [Usability review](https://github.com/horusdotdev/skills/tree/main/skills/usability-review) shows where people might get stuck and lets you review each proposed fix.
- [First-use testing](https://github.com/horusdotdev/skills/tree/main/skills/first-use-testing) gives fresh testers a task without revealing the intended answer.
- [Project personas](https://github.com/horusdotdev/skills/tree/main/skills/project-personas) helps you weigh a design against different people's needs.

Install all four with their shared [review setup](https://github.com/horusdotdev/skills/tree/main/skills/human-review-setup) helper.

```sh
npx skills add horusdotdev/skills --skill human-review-setup product-concepts usability-review first-use-testing project-personas
```

## Install or update

Ask your agent to [install Wedjat](docs/agents/setup.md) from [GitHub Releases](https://github.com/horusdotdev/wedjat/releases). The standalone download includes the demo, reviewer, agent guides and feedback tools. You can skip the development toolchain.

Run `wedjat update --check` to check for a new version and `wedjat update` to install it. If you have an earlier build without this command, ask your agent to install the standalone binary alongside it.

## Where your review lives

Wedjat runs on the machine where your agent works. It saves reviews there, and your browser can keep a local copy of pending edits. If you're reviewing from another device, your agent's host can forward the review port. Keep the link private. Anyone who has it can use the access it grants.

You only need a browser to review. Your agent can [set up Wedjat](docs/agents/setup.md) on macOS or Linux without a separate Wedjat skill or MCP configuration.

[Run it yourself](docs/development.md) · [Browse examples](examples/README.md) · [Read the agent guide](docs/agents/operations.md)
