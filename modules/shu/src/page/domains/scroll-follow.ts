/** The live edge of a followed view. */

/** How many pixels above its end a plain container's scroll reads while it is at its end: the container states its scroll in fractions of a
 *  pixel and its heights in whole ones. */
export const AT_END_PX = 1;

/** How many pixels above its end a virtualized view may sit and still count as at the live edge: the height-estimate
 *  overshoot below the last row is tens of pixels, a stalled follow is hundreds. */
export const FOLLOW_EDGE_SLACK_PX = 200;

/** What the control that returns a reader to the end states where `turns` turns arrived after their place. */
export const arrivedStatement = (turns: number): string => `${turns} ${turns === 1 ? "turn" : "turns"} arrived, return to the newest`;
