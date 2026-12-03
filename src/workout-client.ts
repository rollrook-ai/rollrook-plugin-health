import { events, settings } from "@rollrook-ai/sdk";
import type { PluginMessage, SettingValues } from "@rollrook-ai/sdk";
import type { WeightUnit } from "./weight.js";
import { WorkoutError } from "./workout-error.js";
import type { WorkoutDocument, WorkoutOp } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";
import { WorkoutSync } from "./workout-sync.js";

/** A change sent to the background view and not yet confirmed. */
export interface PendingOp {
    op_id: string;
    op: WorkoutOp;
}

/**
 * A view's copy of the workout document. It shows each change at once,
 * sends it to the background view, and takes every state the background
 * view broadcasts, replaying on top the changes it has not confirmed yet; a
 * change it refuses is dropped and reported. It also follows the unit
 * weights are shown in.
 */
export class WorkoutClient {
    private confirmed: WorkoutDocument = WorkoutModel.empty();
    private shown: WorkoutDocument = WorkoutModel.empty();
    private list_pending: PendingOp[] = [];
    private has_state = false;
    private unit: WeightUnit = "kg";
    private readonly set_listeners = new Set<() => void>();
    private readonly on_refused: (message: string) => void;

    /**
     * @param on_refused - called with the reason when the background view refuses a change
     */
    constructor(on_refused: (message: string) => void) {
        this.on_refused = on_refused;
    }

    /** Read the file and the settings, and follow the background view. */
    async start(): Promise<void> {
        events.on("message", (message: PluginMessage) => this.receive(message));
        events.on("settings.changed", (values: SettingValues) => {
            this.unit = WorkoutSync.settings(values).weight_unit;
            this.notify();
        });
        this.unit = WorkoutSync.settings(await settings.get()).weight_unit;
        const stored = await WorkoutSync.read().catch((err: unknown) => {
            console.error(err);
            return undefined;
        });
        if (stored !== undefined && stored.document.revision >= this.confirmed.revision) {
            this.confirmed = stored.document;
            this.has_state = true;
            this.rebase();
        }
        await WorkoutSync.send({ type: "hello" });
    }

    /** The document as the view shows it, unconfirmed changes included. */
    get document(): WorkoutDocument {
        return this.shown;
    }

    /** Whether any state has arrived yet. */
    get is_ready(): boolean {
        return this.has_state;
    }

    /** The unit weights are shown and typed in. */
    get weight_unit(): WeightUnit {
        return this.unit;
    }

    /**
     * @param listener - called after every change
     * @returns a function that removes it
     */
    listen(listener: () => void): () => void {
        this.set_listeners.add(listener);
        return () => this.set_listeners.delete(listener);
    }

    /**
     * Make a change: shown at once, then kept by the background view.
     *
     * @param op - the change
     * @throws WorkoutError when the change cannot be made
     */
    send(op: WorkoutOp): void {
        this.shown = WorkoutModel.apply(this.shown, op, new Date());
        const op_id = WorkoutModel.new_id("op");
        this.list_pending.push({ op_id, op });
        this.notify();
        WorkoutSync.send({ type: "op", op_id, op }).catch((err: unknown) => {
            this.list_pending = this.list_pending.filter((pending: PendingOp) => pending.op_id !== op_id);
            this.rebase();
            this.on_refused(err instanceof Error ? err.message : String(err));
        });
    }

    private receive(message: PluginMessage): void {
        const sync = WorkoutSync.receive(message);
        if (sync?.type === "state") {
            if (sync.document.revision < this.confirmed.revision) {
                return;
            }
            this.confirmed = sync.document;
            this.has_state = true;
            if (sync.applied_op_id !== null) {
                const index = this.list_pending.findIndex((pending: PendingOp) => pending.op_id === sync.applied_op_id);
                this.list_pending = this.list_pending.slice(index + 1);
            }
            this.rebase();
        } else if (sync?.type === "refused") {
            const is_mine = this.list_pending.some((pending: PendingOp) => pending.op_id === sync.op_id);
            this.list_pending = this.list_pending.filter((pending: PendingOp) => pending.op_id !== sync.op_id);
            if (is_mine) {
                this.rebase();
                this.on_refused(sync.message);
            }
        }
    }

    private rebase(): void {
        let shown = this.confirmed;
        const list_kept: PendingOp[] = [];
        for (const pending of this.list_pending) {
            try {
                shown = WorkoutModel.apply(shown, pending.op, new Date());
                list_kept.push(pending);
            } catch (err: unknown) {
                if (!(err instanceof WorkoutError)) {
                    throw err;
                }
            }
        }
        this.list_pending = list_kept;
        shown.revision = this.confirmed.revision;
        this.shown = shown;
        this.notify();
    }

    private notify(): void {
        for (const listener of [...this.set_listeners]) {
            listener();
        }
    }
}
