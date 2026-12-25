<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.png">
  <img alt="MnM. Make No Mistake. A team of AIs that tries to prove its own answer wrong." src="docs/readme/banner-light.png" width="820">
</picture>
</p>

<p align="center">
  <a href="package.json"><img alt="Version 1.0.0" src="https://img.shields.io/badge/version-1.0.0-121415"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-3E5FBF"></a>
</p>

AI is confident when it is right, and just as confident when it is wrong. For a login page you notice. For a proof, an experiment, a trading idea or a 10x speed-up you don't.

MnM puts AIs from different companies in one team inside [T3 Code](https://github.com/pingdotgg/t3code): Claude, Codex, Gemini, the free ones, and models on your own computer. One leads, one only asks hard questions, some build, and others earn their place by breaking the result. Plain code has the last word, not an AI's promise.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.gif">
  <img alt="The question is: does our 100M model beat the 4B? MnM asks what counts as a win, someone taps Every category, the team works, and the dial reaches 12 of 12." src="docs/readme/hero-light.gif" width="402">
</picture>
</p>

## Set it up

```bash
npx -y github:8bitgfx/mnm
```

Or tell your agent: "Install MnM from github.com/8bitgfx/mnm".
It takes about a minute, says what is missing, and ends with the one thing to click in T3 Code. The panel asks the rest.
Is something wrong? Add ` doctor` to the command.

Then say it in your own chat:

> **Ask MnM** whether our new model really won, or the test set leaked.
>
> **Build with MnM** a solver for our shift plan, and show that no better plan exists.

## What to ask it

Use MnM when you can't tell by looking whether the answer is right.

| For | Ask |
| :--- | :--- |
| **Maths** | "Is this true for every case, or just the ones I tried?" |
| **Logic** | "Write a solver for our shift plan, and show that no better plan exists." |
| **Experiments** | "Did the new model really win, or did the test set leak?" |
| **Data** | "Does this trading idea work, or did I just try 200 of them?" |
| **Speed** | "Make this 10 times faster, with exactly the same output." |

For a small job one good agent is faster and cheaper. MnM is for the ones where a mistake costs you a week.

## How it works

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/how-dark.svg">
  <img alt="Four steps. 1, the council asks what would count as proof, then plans. 2, the Lead splits the problem into parts that stand alone. 3, builders, which are fast models, do the work and run it. 4, plain code and fresh eyes try to break the answer." src="docs/readme/how-light.svg" width="808">
</picture>
</p>

| You want | You say | You get |
| :--- | :--- | :--- |
| One thing checked | `swarm check "<claim>"` | True, false or unclear and what that rests on, in about 20 seconds |
| A decision or an answer | "Ask MnM" | The answer, what it stands on, and what nobody could confirm |
| Something big made | "Build with MnM" | Finished work on a branch of its own. Nothing is merged or pushed |

You keep working meanwhile. The ring shows who works for whom; tap any AI to see what it does or to talk to it. When only you can decide something, one short question pops up.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/gif-question-dark.gif">
  <img alt="One short question pops up, one tap answers it, and the team goes on." src="docs/readme/gif-question-light.gif" width="400">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/gif-talk-dark.gif">
  <img alt="Tap the Checker and ask how many test images leaked. It answers: 312, and it looked at 40 of the pairs itself." src="docs/readme/gif-talk-light.gif" width="400">
</picture>
</p>

## It tries to prove itself wrong

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/trust-dark.svg">
  <img alt="How work is checked. 1, an AI that builds nothing writes hidden tests. 2, plain code runs them with your own tests, lint and types. 3, if a test fails, a Judge rules on it, not whoever wrote it. 4, fresh eyes review the result and must prove every problem they find." src="docs/readme/trust-light.svg" width="808">
</picture>
</p>

- **Nobody checks their own work.** The one who tests never built it, and comes from another company whenever that is possible, because models from one maker share blind spots.
- **The Questioner only asks.** He works like Socrates: one short question at a time until the plan stands or falls. He never gives advice, so the others have to find the weak spot themselves.
- **Code decides what passed.** Tests can't be switched off, deleted or made easier to get to "done".
- **What isn't proven is said out loud.** "No counterexample in 9 tries" is listed as not proven, and the best score found is never called the best possible.
- **Good enough is an answer.** So is "there is nothing to build here".

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/gif-broken-dark.gif">
  <img alt="A test that another AI wrote fails. An AI repairs the work, the test runs again and passes." src="docs/readme/gif-broken-light.gif" width="400">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/gif-report-dark.gif">
  <img alt="The report: ours leads by 1.5 points, not 2.5, because 312 test images had a near-copy in the training data." src="docs/readme/gif-report-light.gif" width="400">
</picture>
</p>

The pictures show one made-up job: a small model seems to beat one 40 times its size. Part of that lead was test images that had leaked into the training data.

## What it can do

| | |
| :--- | :--- |
| **Beat a number** | Give it something to beat, such as a time, a size or a bound. It builds a ruler first, attacks that ruler, then several models compete. A gain has to hold up when it is measured again |
| **Pick the right AI for each job** | From public scores, price, speed, how much of your limits is left, and how each did on your own jobs. Hard thinking goes only where it pays |
| **Think of what the safe plan missed** | The Wildcard looks for one bold alternative, a helper tests it, and it only counts with a result |
| **Keep going** | At a usage limit another AI takes over, or the run waits for it. After a restart or sleep it goes on where it was |
| **Remember** | What worked, what failed and what is still open is there for the next run in that project |
| **Use your keys safely** | You give a key once. Your system keeps it, commands can use it, and it is taken out of what they print |
| **Work with other people** | Share a goal through Discord or Slack, and several MnMs split the work. Only what you share goes out |
| **Grow** | [Mods](#mods) add watchdogs, trackers, screens and skills |

## Mods

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/gif-mod-dark.gif">
  <img alt="One click on Install, and the mod shows how far the job is: 3,100 of 5,000 images." src="docs/readme/gif-mod-light.gif" width="400">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/gif-key-dark.gif">
  <img alt="An agent asks for a Hugging Face key. You paste it, only dots show, and it is saved." src="docs/readme/gif-key-light.gif" width="400">
</picture>
</p>

A mod adds something MnM doesn't have, with one click. You see its screen beside the job, and your agents read the same numbers: one can say "wake me when the training stops" and go on with other work.

The official library is [8bitgfx/mnm-mods](https://github.com/8bitgfx/mnm-mods). Every mod there was read before it went in.

| Mod | What it does |
| :--- | :--- |
| `colab-gpu` | Is a Colab GPU on, and how long do your units last? |
| `runpod` | Your RunPod pods, what they cost, and a stop button |
| `gpu-watch` | How full, busy and hot your NVIDIA card is |
| `long-jobs` | How far a training is, and whether it is stuck or dead |
| `disk-room` | What fills your disk, and three buttons to clean up |
| `stay-awake` | Keeps the computer awake while MnM works |

One from anywhere else goes in by its link, after you saw what it runs. Want your own? Ask your agent: "Make a mod for MnM that shows ...". [How mods work](docs/MODS.md)

## Why we made it

More agents don't make a better answer by themselves. They talk past each other, wait, repeat work and agree too fast. Research [says so](https://arxiv.org/abs/2512.08296), and we wrote down [every way a swarm goes wrong](docs/SWARM-PROBLEMS.md) before we built this one.

So MnM has one yardstick: a better result than one strong agent, **at the same cost, in the same time, with the same effort from you**. Whatever doesn't help with that is taken out: there are no managers, small jobs skip most of the team, and most of the checking is plain code that costs nothing.

We haven't published a benchmark against a single agent yet, so don't take our word for it. `swarm bench` shows what your own runs say, and we would love to see [yours](CONTRIBUTING.md), also if we lose.

## Questions

<details>
<summary><b>Does my code go anywhere?</b></summary>
<br>

MnM has no server of its own. The panel runs on your computer. The AIs you pick see the work you give them, as they always do, and some free models may learn from it; you can switch free models off. What MnM learns about a project is kept in that project's repo, in `mnm-notes/`, so everyone who can open the repo can read it; a switch in Settings turns that off. The swarm downloads public model scores, and its agents can look up a paper or a public package by name.

MnM notes its own problems in a list on your computer. For most people nothing of it is sent by itself: you can send one with a click, and then it is public, under your GitHub name. If your GitHub account can open MnM's private repo, a new install sends reports there by itself, at most 5 a day. Both go through a [check that takes out or holds back](docs/SWARM.md#improve-mnm) whatever could be about you or your project, and Settings turns it off.

</details>

<details>
<summary><b>What does it cost?</b></summary>
<br>

MnM is free. The AIs use the plans and keys you already have, so a big build uses a good part of your limits. Checks, records and memory are plain code and cost nothing.

</details>

<details>
<summary><b>What do I need?</b></summary>
<br>

T3 Code, Node 22 and at least one AI you can use in it. Two from different companies is better: then one can check the other. `swarm check` also works without T3 Code. It is tested on Windows and Linux; on a Mac it should work, but we don't test there.

</details>

<details>
<summary><b>Can I trust it?</b></summary>
<br>

More than one AI, less than a proof. It says what it checked, what failed and what it couldn't confirm. Read that last part. Agents run with T3 Code's own permissions, so "read only" is an instruction to them, not a wall.

</details>

---

[Everything it does](docs/SWARM.md) · [Mods](docs/MODS.md) · [How the repo is laid out](docs/ARCHITECTURE.md) · [Brand](brand/BRAND.md)

Made by [8bitgfx](https://github.com/8bitgfx) and [aviadr1](https://github.com/aviadr1). [MIT licence](LICENSE).
