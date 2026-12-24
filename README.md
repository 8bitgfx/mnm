<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg">
    <img alt="MnM" src="brand/logo-on-light.svg" width="210">
  </picture>
</p>

<h3 align="center">Make No Mistake. For hard research and logic, where wrong answers look right.</h3>

<p align="center">
  <a href="https://github.com/8bitgfx/MNM-Singularity/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/8bitgfx/MNM-Singularity/actions/workflows/ci.yml/badge.svg"></a>
  <a href="package.json"><img alt="Version 0.3.21" src="https://img.shields.io/badge/version-0.3.21-121415"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-3E5FBF"></a>
</p>

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/run-dark.gif">
  <img alt="A job from start to finish: the panel asks one question, someone answers, the team fills the ring and works, the dial counts up to 12 of 12 steps, and confetti falls." src="docs/readme/run-light.gif" width="402">
<<<<<<< HEAD
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/tour-dark.gif">
  <img alt="A tour of a finished job: open one AI, read the team chat, scroll the report, and open the settings." src="docs/readme/tour-light.gif" width="402">
=======
>>>>>>> origin/main
</picture>
</p>

## Set it up

```bash
npx -y github:8bitgfx/MNM-Singularity
```

Or tell your agent: "Install MnM from github.com/8bitgfx/MNM-Singularity".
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
  <img alt="Four steps. 1, the council asks what would count as proof, then plans. 2, the Lead splits the problem into parts that stand alone. 3, builders, which are fast models, do the work and run it. 4, plain code and fresh eyes try to break the answer." src="docs/readme/how-light.svg" width="808">
</picture>
</p>

That is **Build**, for big things. **Plan** is the default: the council answers your question, another AI tries to prove it wrong, and you get the decision with what it stands on. You start it in your own chat with "ask MnM", and its questions come back there. The ring shows who works for whom; tap any AI to talk to it.

What gets built waits on its own branch. Nothing is merged or pushed. [More about the swarm](docs/SWARM.md)

<<<<<<< HEAD
=======
## Look around

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/tour-dark.gif">
  <img alt="A tour of a finished job: open one AI, read the team chat, scroll the report, and open the settings." src="docs/readme/tour-light.gif" width="402">
</picture>
</p>

>>>>>>> origin/main
## It tries to prove itself wrong

Done means the checks passed. Anything that could not be checked is listed.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/trust-dark.svg">
  <img alt="How work is checked. 1, an AI that builds nothing writes hidden tests. 2, plain code runs them with your own tests, lint and types. 3, if something fails, it decides whether the work or the test is wrong. 4, it reviews the result and must prove every problem it finds." src="docs/readme/trust-light.svg" width="808">
</picture>
</p>

## Questions

<details>
<summary><b>Does my code go anywhere?</b></summary>
<br>

MnM has no server of its own. The panel runs on your computer. The AIs you pick see the work you give them, as they always do, and some free models may learn from it; you can switch free models off. What MnM learns about a project is kept in that project's repo, in `mnm-notes/`, so everyone who can open the repo can read it; a switch in Settings turns that off. The swarm downloads public model scores, and its agents can look up a paper or a public package by name.

On a new install MnM also reports its own problems by itself: a note that is only about MnM goes to MnM's private repo as an issue, at most 5 a day, after a [check that takes out or holds back](docs/SWARM.md#improve-mnm) whatever could be about you or your project. The first screens show the switch, and Settings turns it off.

</details>

<details>
<summary><b>What does it cost?</b></summary>
<br>

MnM is free. The AIs use the plans and keys you already have. Checks, records and memory are plain code and cost nothing.

</details>

---

[The swarm](docs/SWARM.md) · [How the repo is laid out](docs/ARCHITECTURE.md) · [Brand](brand/BRAND.md)

Made by [8bitgfx](https://github.com/8bitgfx) and [aviadr1](https://github.com/aviadr1). [MIT licence](LICENSE).
