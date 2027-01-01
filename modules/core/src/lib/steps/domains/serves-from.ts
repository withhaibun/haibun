/** What a stepper reads each request from, such as the store of records: the instance can't serve while one of them doesn't respond. */
export type TServesFrom = {
	/** Resolves where it responds, and rejects with why it doesn't. */
	responds(): Promise<void>;
};
/** Whether `stepper` states what the instance serves from. */
export const servesFrom = <T>(stepper: T): stepper is T & TServesFrom => typeof (stepper as { responds?: unknown }).responds === "function";
