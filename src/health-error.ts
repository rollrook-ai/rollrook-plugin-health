/** A change the health model refuses: a missing record or exercise, a bad date, time, weight or set. */
export class HealthError extends Error {
    /**
     * @param message - what is wrong, in words the assistant and the user can act on
     */
    constructor(message: string) {
        super(message);
        this.name = "HealthError";
    }
}
