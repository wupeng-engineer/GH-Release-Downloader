type ModalCloser = () => void;

const stack: ModalCloser[] = [];

/** Register a local modal so the Android back gesture closes the topmost one. */
export function registerModalClose(close: ModalCloser): () => void {
  stack.push(close);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const index = stack.lastIndexOf(close);
    if (index >= 0) stack.splice(index, 1);
  };
}

/** Close the topmost modal. Returns false when no modal is open. */
export function closeTopModal(): boolean {
  const close = stack.pop();
  if (!close) return false;
  close();
  return true;
}
