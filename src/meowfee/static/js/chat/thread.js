// chat/thread — which conversation the Chat screen is showing: with your partner, or
// your own notes (once you're linked, your notes are a tab of their own; on your own
// everything you write is a note).
import { single } from "../app/solo.js";

export const T = { notes: false };
/** Notes, either because you're on your own or because the Notes tab is open. */
export const notesMode = () => single() || T.notes;
/** The query parameter for the messages API. */
export const threadQs = (sep = "&") => (T.notes && !single() ? `${sep}thread=notes` : "");
/** Does this message belong to what's on screen? */
export const inThread = (m) => single() || !!m?.meta?.note === T.notes;
