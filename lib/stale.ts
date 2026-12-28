import { unstable_isUnrecognizedActionError } from "next/navigation";
import { mark, type T } from "./i18n";

/** After an update, a page that was already open can’t save until it’s loaded again. That isn’t the connection’s fault. */
export const UPDATED = mark("The app was updated while this page was open, so this isn’t saved yet. Load the page again and it will work.");
/** What to say when a save didn’t get an answer. */
export const whyNot = (error: unknown, t: T, otherwise: string) => (unstable_isUnrecognizedActionError(error) ? t(UPDATED) : otherwise);
