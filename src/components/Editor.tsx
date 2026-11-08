import { MarkdownEditor } from "./MarkdownEditor";
import { useStore } from "../store";

/** Editor bound to the open note in the store. */
export function Editor() {
  const loadId = useStore((s) => s.loadId);
  const setBody = useStore((s) => s.setBody);
  const openLink = useStore((s) => s.openLink);
  return <MarkdownEditor resetKey={loadId} getInitial={() => useStore.getState().body} onChange={setBody} onOpenLink={openLink} />;
}
