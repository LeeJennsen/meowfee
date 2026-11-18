// life/money/typeicons — the icon for an account type in the user's icon style.
// The user's own emoji for an account (a.emoji) always wins; the type's emoji is
// what the "Classic emoji" style shows.
import { kicon } from "../../ui/kit.js";
import { ACCOUNT_TYPES, ACCOUNT_ICON as ACC } from "./shared.js";


/** row() icon options for an account: { emoji } (its own) or { lead } (its type). */
export const accountLead = (a) => (a.emoji ? { emoji: a.emoji } : { lead: kicon(ACC[a.type] || "bank", { emoji: ACCOUNT_TYPES[a.type]?.[0] }) });
/** An icon by name with a fallback emoji for the emoji style (or a name with no drawn icon). */
export const leadIcon = (name, emoji) => ({ lead: kicon(name, { emoji }) });
