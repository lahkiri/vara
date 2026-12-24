/** Starts the motion runtime; the returned function stops it and shows everything. */
export function initMotion(root?: Document | Element): () => void;
/** Runs a DOM or state update inside a view transition where supported. */
export function transitionTo(update: () => void | Promise<void>): Promise<void>;
