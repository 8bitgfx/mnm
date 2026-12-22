<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg">
    <img alt="MnM" src="brand/logo-on-light.svg" width="210">
  </picture>
</p>

<h3 align="center">Make No Mistake. For hard research and logic, where wrong answers look right.</h3>

<p align="center">
  <a href="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg"></a>
  <a href="package.json"><img alt="Version 0.3.14" src="https://img.shields.io/badge/version-0.3.14-121415"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-3E5FBF"></a>
</p>

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png">
  <img alt="The MnM panel during a job: the team seated in a ring, each manager with their workers under them, 4 of 12 steps done in the middle, and who is working now." src="docs/readme/hero-light.png" width="360">
</picture>
</p>

## Set it up

```bash
npx -y github:8bitgfx/mnm
```

Or tell your agent: "Install MnM from github.com/8bitgfx/mnm".
It takes about a minute, says what is missing, and ends with the one thing to click in T3 Code. The panel asks the rest.
Is something wrong? Add ` doctor` to the command. Had the research skill of an older MnM? This takes it away.

## What to ask it

Any model can write a login page. Use MnM when you can't tell by looking whether the answer is right.

| For | Ask |
| :--- | :--- |
| **Maths** | "Is this true for every case, or just the ones I tried?" |
| **Logic** | "Write a solver for our shift plan, and show that no better plan exists." |
| **Experiments** | "Did the new model really win, or did the test set leak?" |
| **Data** | "Does this trading idea work, or did I just try 200 of them?" |
| **Speed** | "Make this 10 times faster, with exactly the same output." |

## How it works

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/how-dark.svg">
  <img alt="Four steps. 1, the council asks what would count as proof, then plans. 2, managers split the problem into parts that stand alone. 3, builders, which are fast models, do the work and run it. 4, plain code and fresh eyes try to break the answer." src="docs/readme/how-light.svg" width="808">
</picture>
</p>

That is **Build**, for big things. **Plan** is the default: the council answers your question, another AI tries to prove it wrong, and you get the decision with what it stands on. You start it in your own chat with "ask MnM", and its questions come back there. Tap any AI to talk to it.

What gets built waits on its own branch. Nothing is merged or pushed. [More about the swarm](docs/SWARM.md)

## The panel

The ring shows who works for whom and who is busy; the dial in the middle counts the steps done. Tap any AI to talk to it.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/ask-dark.png">
  <img alt="A question from the team with two answers, a box for your own words, and a way to let the team decide." src="docs/readme/ask-light.png" width="268">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/check-dark.png">
  <img alt="A finished job: all 12 steps done and 4 of 4 checks held, one button to copy the branch name, then links to go on, the report and the library." src="docs/readme/check-light.png" width="268">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/usage-dark.png">
  <img alt="Settings: speed or care, and each AI provider with the percentage left and a switch." src="docs/readme/usage-light.png" width="268">
</picture>
</p>

The chat shows who said what, and you can talk back.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/chat-dark.png">
  <img alt="The team chat: each AI says what it did and what the reviewers found." src="docs/readme/chat-light.png" width="268">
</picture>
</p>

### It tries to prove itself wrong

Done means the checks passed. Anything that could not be checked is listed.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/trust-dark.svg">
  <img alt="How work is checked. 1, another AI writes hidden tests. 2, plain code runs them with your own tests, lint and types. 3, if something fails, a judge decides whether the work or the test is wrong. 4, reviewers must prove every problem they find." src="docs/readme/trust-light.svg" width="808">
</picture>
</p>

## Questions

<details>
<summary><b>Does my code go anywhere?</b></summary>
<br>

MnM has no server of its own. The panel runs on your computer. The AIs you pick see the work you give them, as they always do, and some free models may learn from it; you can switch free models off. What MnM learns about a project is kept in that project's repo, in `mnm-notes/`, so everyone who can open the repo can read it; a switch in Settings turns that off. The swarm downloads public model scores, and its agents can look up a paper or a public package by name.

</details>

<details>
<summary><b>What does it cost?</b></summary>
<br>

MnM is free. The AIs use the plans and keys you already have. Checks, records and memory are plain code and cost nothing.

</details>

---

[The swarm](docs/SWARM.md) · [How the repo is laid out](docs/ARCHITECTURE.md) · [Brand](brand/BRAND.md)

Made by [8bitgfx](https://github.com/8bitgfx) and [aviadr1](https://github.com/aviadr1). [MIT licence](LICENSE).
