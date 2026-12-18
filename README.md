<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg">
    <img alt="MnM" src="brand/logo-on-light.svg" width="210">
  </picture>
</p>

<h3 align="center">Make No Mistake. For hard research and logic, where wrong answers look right.</h3>

<p align="center">
  <a href="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg"></a>
  <a href="package.json"><img alt="Version 0.3.12" src="https://img.shields.io/badge/version-0.3.12-121415"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-3E5FBF"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.gif">
    <img alt="The MnM panel from start to finish: someone picks Build and asks where Pólya's conjecture breaks. The team plans, asks what should count as proof, works on it in two separate ways while the ring counts the steps that are done, tries to break the answer, and finishes with 12 of 12 steps: it breaks at 906,150,257." src="docs/readme/hero-light.gif" width="808">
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

### It asks what would convince you

Tap an answer, or let the team decide. The chat shows who said what.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/ask-dark.gif">
  <img alt="The panel asks what should count as proof, with two answers, a box for your own words, and a way to let the team decide. Someone picks two methods that agree, and the Lead plans it that way." src="docs/readme/ask-light.gif" width="402">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/chat-dark.png">
  <img alt="The team's chat: the Scout warns that a quick test gets it wrong, the Questioner asks what should count as proof and says the two methods must not share code, and the Lead splits the work into three parts. Below is a box to message everyone." src="docs/readme/chat-light.png" width="402">
</picture>
</p>

### Your models, your limits

Pick the AIs for each job. See how much of each plan is left, and switch a company off when you want to save it.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/usage-dark.gif">
  <img alt="Settings for every run: each provider with the percentage left and a switch. Codex is low, so it is switched off, and it leaves the reviewers under Models per role." src="docs/readme/usage-light.gif" width="402">
</picture>
</p>

### It tries to prove itself wrong

Done means the checks passed. Anything that could not be checked is listed.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/check-dark.gif">
  <img alt="The last steps of a job: tests run, then a Reviewer and a Referee check the work. The ring goes from 10 to 12 of 12 steps, and the panel says Done." src="docs/readme/check-light.gif" width="402">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/trust-dark.svg">
  <img alt="How work is checked. 1, another AI writes hidden tests. 2, plain code runs them with your own tests, lint and types. 3, if something fails, a judge decides whether the work or the test is wrong. 4, reviewers must prove every problem they find." src="docs/readme/trust-light.svg" width="402">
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
