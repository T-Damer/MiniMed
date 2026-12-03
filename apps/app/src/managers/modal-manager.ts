/** Native confirmation is a single decision for a batch, rather than one per transfer. */
export const confirmModal = (message: string): boolean => window.confirm(message);
