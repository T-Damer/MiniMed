import { createSignal } from 'solid-js';

/** The history menu covers the live home: decorative motion and autoplay hold until it closes. */
export const [historyRevealVisible, setHistoryRevealVisible] = createSignal(false);
