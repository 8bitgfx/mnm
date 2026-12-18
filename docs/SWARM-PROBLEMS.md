<!-- What MnM is for: the failure modes of agent swarms it has to avoid. -->
MnM is meant to be an intelligent, cheap and fast swarm that avoids the problems below. The yardstick: a better result than one strong agent **at the same cost, the same time and the same involvement of the user**. A change to MnM is good when it lowers one of the five taxes at the end without raising another.

## What swarms get wrong

A problem inventory covering architectural limitations, practical annoyances, operational costs, intelligence degradation, and production engineering failures.

Research from Google, MIT, and the MAST study confirms that adding agents can degrade performance rather than improve it. These are potential failure modes, not problems that necessarily affect every swarm.
## **1. Cost and resource efficiency**

- Higher costs than a single capable agent.
- Excessive input token consumption.
- Repeated injection of system prompts.
- Repeated processing of identical context.
- Paying agents to communicate rather than perform useful work.
- Paying managers to manage other managers.
- Unnecessary agent spawning.
- Expensive models performing trivial tasks.
- Excessive reasoning on simple problems.
- Redundant research and tool calls.
- Unnecessary verification cycles.
- Multiple agents independently discovering the same information.
- Poor prompt-cache utilization.
- Unpredictable total execution costs.
- Exponentially growing costs in recursively spawning architectures.
- Wasted compute from abandoned tasks.
- Resource consumption disproportionate to output quality.
- Diminishing returns per additional agent.
- Higher infrastructure and storage expenses.
- High cost per successfully completed task.

## **2. Speed and latency**

- Slower execution than a single agent.
- Agents constantly waiting for other agents.
- Entire workflows blocked by the slowest worker.
- Excessive sequential dependencies.
- Slow agent initialization.
- Unnecessary planning before execution.
- Excessive deliberation before decisions.
- Long verification and review cycles.
- Manager agents becoming bottlenecks.
- Idle agents waiting for assignments.
- Parallel tasks becoming sequential in practice.
- Repeated context loading.
- Tool execution bottlenecks.
- API rate limits from concurrent requests.
- Slow recovery from failed agents.
- Unpredictable completion times.
- Excessive time spent merging results.
- Long periods without meaningful progress.
- High time to first useful output.
- Poor utilization of available parallelism.
- Increasing latency as swarm size grows.
- Simple requests turning into lengthy workflows.

## **3. Intelligence and reasoning**

- Negative intelligence scaling.
- Collective intelligence failing to exceed individual intelligence.
- Groupthink.
- Correlated hallucinations.
- Error amplification.
- Correct answers being overruled by incorrect consensus.
- Majority voting favoring popular rather than correct answers.
- Strong agents being held back by weaker agents.
- Fragmented reasoning across multiple contexts.
- Loss of reasoning continuity.
- Superficial agreement.
- Excessive confidence in incorrect conclusions.
- Inability to distinguish disagreement from genuine uncertainty.
- Agents reinforcing each other's assumptions.
- Failure to recognize flawed premises.
- Premature convergence on suboptimal answers.
- Loss of minority insights.
- Reduced creativity through excessive consensus.
- Overcomplication of straightforward problems.
- Poor performance on tightly coupled sequential tasks.
- Failure to recognize when collaboration is unnecessary.
- Intelligence consumed by coordination instead of problem-solving.

## **4. Coordination and communication**

- Excessive inter-agent communication.
- Ambiguous task delegation.
- Misinterpreted instructions.
- Information lost during handoffs.
- Incorrect assumptions about other agents' knowledge.
- Agents ignoring important messages.
- Contradictory instructions from different agents.
- Conflicting responsibilities.
- Unclear task ownership.
- Agents working toward incompatible objectives.
- Communication loops.
- Endless debates.
- Unnecessary meetings between agents.
- Excessive reporting and status messages.
- Failure to ask other agents for relevant information.
- Critical information buried in conversations.
- Inconsistent terminology.
- Outdated information circulating between agents.
- Managers misunderstanding worker results.
- Agents failing to communicate blockers.
- False reports of task completion.
- Communication overhead growing disproportionately with swarm size.

## **5. Planning and task management**

- Poor task decomposition.
- Incorrect dependency graphs.
- Tasks divided into excessively small subtasks.
- Tasks too large for individual agents.
- Delegation of inherently non-parallelizable work.
- Unnecessary hierarchical management.
- Excessive replanning.
- Agents repeatedly changing the original plan.
- Goal drift.
- Scope creep.
- Incorrect task prioritization.
- Unbalanced workload distribution.
- Misallocation of agent capabilities.
- Important subtasks being forgotten.
- Circular dependencies.
- Task starvation.
- Duplicate task assignments.
- Unnecessary task creation.
- Lack of clear completion criteria.
- Completing individual subtasks without achieving the overall objective.

## **6. Context management**

- Context pollution.
- Context window exhaustion.
- Irrelevant information flooding agent contexts.
- Critical instructions being buried.
- Context fragmentation.
- Lossy context compression.
- Loss of important reasoning during summarization.
- Excessive context duplication.
- Outdated context.
- Missing global project understanding.
- Agents receiving too much information.
- Agents receiving insufficient information.
- Poor retrieval relevance.
- Conflicting context between workers.
- Attention degradation over long sessions.
- Forgetting earlier architectural decisions.
- Repeatedly rediscovering project structure.
- Inconsistent understanding of user requirements.

## **7. Memory and learning**

- Repeating previously failed approaches.
- Forgetting successful approaches.
- No meaningful improvement between sessions.
- Knowledge fragmentation.
- Storing incorrect conclusions as facts.
- Accumulation of low-quality memories.
- Contradictory knowledge entries.
- Outdated project knowledge.
- Missing historical context.
- Poor knowledge retrieval.
- Inability to distinguish verified facts from speculation.
- Loss of experiment history.
- Repeated investigation of known issues.
- Negative knowledge transfer between unrelated tasks.
- Agent-specific knowledge becoming inaccessible.
- Inability to understand why previous decisions were made.
- Self-reinforcing memory corruption.
- Uncontrolled skill degradation over time.

## **8. Verification and quality assurance**

- Agents approving incorrect work.
- Agents rejecting correct work.
- Superficial reviews.
- Reviewers hallucinating problems.
- Reviewers sharing the same biases as workers.
- Rubber-stamp approvals.
- Fabricated test results.
- Inadequate test coverage.
- Tests that verify the wrong requirements.
- Agents modifying tests to make broken implementations pass.
- Verification without actual execution.
- Excessive trust in agent-generated reports.
- Incomplete acceptance criteria.
- Premature termination.
- Unnecessary rejection and revision cycles.
- Verification becoming more expensive than implementation.
- Circular verification.
- Lack of reproducibility.
- Confusing plausible results with proven results.
- Individually correct components failing when integrated.

## **9. Concurrency and state management**

- Race conditions.
- Deadlocks.
- Livelocks.
- Merge conflicts.
- Concurrent file modifications.
- Agents overwriting each other's work.
- Shared state corruption.
- Stale file reads.
- Inconsistent filesystem state.
- Conflicting database operations.
- Resource contention.
- Duplicate execution.
- Tasks executing in the wrong order.
- Incomplete transactions.
- Conflicting dependency updates.
- Failed rollback operations.
- Orphaned background processes.
- Synchronization overhead.
- Changes made against outdated project versions.

## **10. Software engineering and code quality**

- Inconsistent coding styles.
- Incompatible architectural decisions.
- Duplicate functionality.
- Excessive abstraction.
- Unnecessary dependencies.
- Dependency version conflicts.
- Architectural fragmentation.
- Overengineering.
- Increasing technical debt.
- Unnecessary code generation.
- Unrelated changes outside task scope.
- Breaking existing functionality.
- Inconsistent API contracts.
- Agents fixing each other's newly introduced bugs.
- Excessive refactoring.
- Loss of architectural coherence.
- Large quantities of generated but unused code.
- Components passing isolated tests but failing integration tests.
- Code becoming difficult for humans to maintain.
- Documentation diverging from actual implementation.

## **11. Model selection and routing**

- Poor model selection for specific tasks.
- Using expensive models where cheaper models suffice.
- Using weak models for critical decisions.
- Incorrect estimation of model capabilities.
- Inconsistent reasoning quality across model families.
- Different models interpreting instructions differently.
- Model-specific tool incompatibilities.
- Inconsistent structured output reliability.
- Different context-window limitations.
- Provider-specific rate limits.
- Performance changes following model updates.
- Overreliance on benchmark rankings.
- Poor escalation between model tiers.
- Strong workers supervised by weaker managers.
- Artificial diversity from assigning different personalities to the same model.

## **12. Reliability and fault tolerance**

- Single points of failure.
- Cascading failures.
- Silent agent failures.
- Stuck agents.
- Infinite execution loops.
- Unbounded recursive delegation.
- Incorrect retry behavior.
- Retry storms.
- Provider outages.
- Network instability.
- Lost execution state.
- Inability to resume interrupted workflows.
- Entire workflows restarting after minor failures.
- Inconsistent recovery behavior.
- Dependency failures propagating throughout the swarm.
- Unpredictable behavior under partial failure.
- Non-deterministic execution.
- Different results from identical requests.
- Resource leaks.
- Increasing failure surface as more agents are introduced.

## **13. Security and permissions**

- Indirect prompt injection.
- Prompt injection spreading between agents.
- Poisoned shared knowledge.
- Excessive agent permissions.
- Unauthorized tool execution.
- Accidental destructive operations.
- Secret and credential leakage.
- Sensitive information spreading across contexts.
- Inconsistent permission enforcement.
- Untrusted agent-generated instructions.
- Dependency supply-chain risks.
- Unauthorized external communication.
- Difficulty attributing malicious or accidental actions.
- Compromised agents influencing other agents.
- Excessive exposure of internal project information.

## **14. Observability and debugging**

- Difficulty understanding what agents are doing.
- Difficulty identifying the source of a failure.
- Excessive log volume.
- Unstructured execution traces.
- Missing causal relationships between decisions.
- Inaccurate progress reporting.
- Misleading completion percentages.
- Inability to distinguish productive work from busywork.
- Difficulty tracking individual agent costs.
- Poor visibility into context consumption.
- Hidden bottlenecks.
- Inability to reproduce failed executions.
- Difficult debugging across multiple agents.
- Difficulty attributing output quality to individual components.
- Unclear reasons behind agent spawning and termination.
- No reliable indication of remaining execution time.

## **15. User experience**

- Waiting excessively for simple requests.
- Watching agents communicate without making progress.
- Constant approval interruptions.
- Excessive clarification requests.
- Receiving irrelevant status updates.
- Information overload.
- Unpredictable response times.
- Difficulty interrupting individual agents.
- Difficulty redirecting an active swarm.
- Losing progress when changing instructions.
- Having to repeat requirements.
- Receiving multiple conflicting answers.
- Excessive verbosity.
- Lack of incremental usable results.
- Difficulty understanding what has actually been completed.
- Loss of user control during long autonomous runs.
- Having to supervise the system more than a single agent.
- Excessive configuration requirements.
- Spending more time managing AI than doing the original work.

## **16. Benchmarking and evaluation**

- Unfair comparisons against single-agent systems.
- Comparing systems with unequal compute budgets.
- Ignoring total token expenditure.
- Ignoring real-world execution latency.
- Cherry-picked benchmarks.
- Benchmark contamination.
- Overfitting orchestration to specific benchmarks.
- Evaluating task completion without evaluating output quality.
- Ignoring failed execution attempts.
- Ignoring human intervention costs.
- Using unreliable LLM judges.
- Confusing model improvements with architectural improvements.
- Reporting averages that conceal catastrophic failures.
- Insufficient repeated trials.
- Lack of statistical significance.
- Poor measurement of coordination overhead.
- Benchmark performance failing to translate into production performance.

## **17. Infrastructure and maintainability**

- Excessive architectural complexity.
- Large dependency trees.
- Framework maintenance overhead.
- Difficult deployment.
- Provider lock-in.
- Incompatible tool protocols.
- Expensive persistent infrastructure.
- Excessive database operations.
- Large execution-history storage requirements.
- Poor scalability under concurrent users.
- Difficult version management.
- Breaking changes in external APIs.
- Complex configuration management.
- Excessive abstraction between the model and its tools.
- Framework overhead exceeding its benefits.

## **18. Agents avoid the swarm**

- Agents feel a swarm holds them back from their goal, so they talk themselves out of it and work around it.
- They do the work themselves or with their own helpers, even when the user asked for the swarm.
- Pushy guards (hooks on every message) make it worse: they interrupt other work, and agents learn to ignore them.
- What helps: the swarm must really be the faster path (it runs in the background, the agent keeps working), the skill says so plainly, and when the user names the swarm it is the tool.

## **The fundamental problems**

Most of these issues ultimately fall into five categories:

| Problem              | Fundamental limitation                                                  |
| -------------------- | ----------------------------------------------------------------------- |
| **Intelligence tax** | Coordination can make intelligent models collectively less intelligent. |
| **Compute tax**      | More inference is consumed without proportionately better results.      |
| **Latency tax**      | Agents spend too much time waiting, communicating and reviewing.        |
| **Complexity tax**   | Additional components introduce additional opportunities for failure.   |
| **Human tax**        | Users end up supervising a system intended to reduce their workload.    |

The most important distinction for evaluating MNM is whether it produces better outcomes than a single frontier agent **at equal cost, equal execution time, and equal human involvement**, rather than simply demonstrating more sophisticated orchestration.

Research basis: [MAST](https://arxiv.org/abs/2503.13657), [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296), [MAS-FIRE](https://arxiv.org/abs/2602.19843), and [Multi-Agent Orchestration Survey](https://www.mdpi.com/1999-5903/18/6/326).

This inventory combines documented empirical failure modes with broader distributed-systems, software-engineering, and usability risks. It is not an audit claiming that MNM currently suffers from all of them.
