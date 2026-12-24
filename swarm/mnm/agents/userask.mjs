// What may be put to the user: only what they alone can decide, so the team answers everything else itself. Pure.

/**
 * Why only the user can answer: what they like, what matters more to them, what they think of a result, or a yes that
 * only they may give (their money, an account, a licence; a plain download is decided in approver.mjs). Anything else is the team's to answer.
 */
export const ONLY_USER = ["preference", "priority", "feedback", "permission"];

/** Null when the question may go to the user, else why the team answers it itself. */
export function mayAsk({ question, only }) {
  if (!question?.trim()) return "There is no question.";
  if (!ONLY_USER.includes(only)) return `Nobody said why only the user can answer this, so the team answers it: ${question.trim()}`;
  return null;
}
