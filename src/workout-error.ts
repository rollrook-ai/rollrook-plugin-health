/** A change the workout model refuses: a missing workout or exercise, a bad date, weight or set. */
export class WorkoutError extends Error {
    /**
     * @param message - what is wrong, in words the assistant and the user can act on
     */
    constructor(message: string) {
        super(message);
        this.name = "WorkoutError";
    }
}
