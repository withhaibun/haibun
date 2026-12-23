/** The keys a view reads as an act. */

/** Whether `event` is an Enter a person pressed to enter what they wrote. The Enter that ends an input method's composition confirms its text and enters nothing. */
export const isEntered = (event: KeyboardEvent): boolean => event.key === "Enter" && !event.isComposing;
