/**
 * Promise-based in-app dialogs (replacement for window.prompt / window.confirm).
 * Call `askText` / `askConfirm` from anywhere; the <DialogHost /> component renders them one at a time.
 */

export interface TextRequest {
  kind: "text";
  title: string;
  message?: string;
  initial?: string;
  placeholder?: string;
  confirmLabel?: string;
  /** accept an empty answer (returned as ""); otherwise empty counts as cancel */
  allowEmpty?: boolean;
  resolve: (value: string | null) => void;
}

export interface ConfirmRequest {
  kind: "confirm";
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (value: boolean) => void;
}

export type DialogRequest = TextRequest | ConfirmRequest;

type Listener = (queue: DialogRequest[]) => void;

let queue: DialogRequest[] = [];
let listener: Listener | null = null;

const emit = () => listener?.([...queue]);

/** Host registration; returns an unsubscribe function. */
export function subscribe(fn: Listener): () => void {
  listener = fn;
  fn([...queue]);
  return () => {
    if (listener === fn) listener = null;
  };
}

function enqueue<T extends DialogRequest>(make: (resolve: T["resolve"]) => T, fallback: Parameters<T["resolve"]>[0]): Promise<Parameters<T["resolve"]>[0]> {
  // Without a host (e.g. in unit tests) there is nobody to answer, so decline instead of hanging forever.
  if (!listener) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    queue.push(make(resolve as T["resolve"]));
    emit();
  });
}

/** Ask for a line of text. Resolves to the trimmed text, or `null` if cancelled or left empty. */
export function askText(opts: Omit<TextRequest, "kind" | "resolve">): Promise<string | null> {
  return enqueue<TextRequest>((resolve) => ({ ...opts, kind: "text", resolve }), null);
}

export function askConfirm(opts: Omit<ConfirmRequest, "kind" | "resolve">): Promise<boolean> {
  return enqueue<ConfirmRequest>((resolve) => ({ ...opts, kind: "confirm", resolve }), false);
}

/** Called by the host when the user answers the request at the front of the queue. */
export function settle(req: DialogRequest, value: string | boolean | null): void {
  queue = queue.filter((r) => r !== req);
  if (req.kind === "text") {
    const v = typeof value === "string" ? value.trim() : null; // null = cancelled
    req.resolve(v === null ? null : v || req.allowEmpty ? v : null);
  } else {
    req.resolve(value === true);
  }
  emit();
}
