export function enqueueOutputSave(
  previous: Promise<void>,
  save: () => Promise<void>,
) {
  return previous.catch(() => undefined).then(save);
}
