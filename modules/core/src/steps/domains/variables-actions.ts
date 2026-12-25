/** The variables stepper's name, with which its actions begin. */
export const VARIABLES_STEPPER = "VariablesStepper";

/** The actions a delegation names to let another party declare a set, and declare a persisted type, which is saved
 *  so a restart declares it again. Kept apart from the stepper, so a page names them without bundling the stepper. */
export const VARIABLES_ACTIONS = { declareSet: `${VARIABLES_STEPPER}:declareSet`, declareType: `${VARIABLES_STEPPER}:declareType` } as const;
