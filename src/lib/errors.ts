/** Turn a raw backend error into plain language with a next step. The original text is kept as detail. */
const RULES: [RegExp, string][] = [
  [/no proposal ".*" in the inbox|already waiting in the inbox/i, "That proposal was already handled (maybe from another window). The list has been refreshed."],
  [/no rejected proposal|no saved memory/i, "There is nothing left to undo for that memory."],
  [/not a paperRock memory vault|vault isn't set up|no memory vault/i, "The memory vault isn't set up. Open Settings > Agent memory to choose or create one."],
  [/invalid x-api-key|api key not valid|api_key_invalid|invalid api key|401|unauthori[sz]ed|incorrect api key/i, "The AI provider rejected the API key. Check the key in Settings > AI provider."],
  [/error sending request|connection refused|actively refused|os error 10061|failed to connect|dns error|no such host/i, "Couldn't reach the AI provider. If you use Ollama, make sure it is running; otherwise check your network."],
  [/timed out|timeout/i, "The request took too long. Try again, or pick a smaller/faster model in Settings > AI provider."],
  [/out of memory|cuda|insufficient.*memory/i, "The model ran out of memory. Pick a smaller model in Settings > AI provider."],
  [/access is denied|os error 5\b|permission denied/i, "paperRock wasn't allowed to change that file. Close other programs using it, or check folder permissions."],
  [/os error 2\b|cannot find the (file|path)|not found/i, "The file or folder couldn't be found. It may have been moved or deleted outside paperRock."],
  [/too large|60k|60000/i, "This note is too long for the AI request. Split it into smaller notes."],
];

export function friendlyError(e: unknown): string {
  const raw = (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, "").trim();
  for (const [re, text] of RULES) if (re.test(raw)) return `${text} (Details: ${raw})`;
  return raw ? `Something went wrong: ${raw}` : "Something went wrong.";
}
