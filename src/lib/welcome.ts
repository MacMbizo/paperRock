/** First-run welcome walkthrough: when it opens by itself, and remembering that it was seen. */

export const WELCOME_KEY = "paperrock.welcome.v1";

export type WelcomeDecision = "wait" | "show" | "skip";

/**
 * Whether the walkthrough should open on its own.
 * `setupComplete` is null while the memory setup state is still loading.
 * Someone who already finished memory setup (an existing user after an update) is never interrupted.
 */
export function welcomeDecision(seen: boolean, setupComplete: boolean | null): WelcomeDecision {
  if (seen) return "skip";
  if (setupComplete === null) return "wait";
  return setupComplete ? "skip" : "show";
}

export function welcomeSeen(): boolean {
  try {
    return localStorage.getItem(WELCOME_KEY) === "1";
  } catch {
    return true; // storage blocked: never nag on every launch
  }
}

export function markWelcomeSeen(): void {
  try {
    localStorage.setItem(WELCOME_KEY, "1");
  } catch {
    // not remembered; harmless
  }
}
