import { events, settings } from "@rollrook-ai/sdk";
import type { PluginMessage, SettingValues } from "@rollrook-ai/sdk";
import { WorkoutError } from "./workout-error.js";
import { NewerVersionError } from "./workout-migration.js";
import type { WorkoutDocument, WorkoutOp } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";
import type { WorkoutSettings } from "./workout-sync.js";
import { WorkoutSync } from "./workout-sync.js";
import type { WorkoutRepository } from "./workout-tools.js";

/**
 * The background view's store: it owns `workout.json`, applies the changes
 * the views and the assistant's tools make one at a time, keeps each and
 * tells the views. A file it cannot read is kept aside before a new one
 * starts; a file from a newer plugin is shown but never written.
 */
export class WorkoutStore implements WorkoutRepository {
    private current: WorkoutDocument = WorkoutModel.empty();
    private workout_settings: WorkoutSettings = WorkoutSync.settings({});
    private queue: Promise<unknown> = Promise.resolve();
    private refusal: string | null = null;
    private readonly initial: (now: Date) => WorkoutDocument;

    /**
     * @param initial - the document a new user starts with
     */
    constructor(initial: (now: Date) => WorkoutDocument = (now: Date) => WorkoutModel.initial(now)) {
        this.initial = initial;
    }

    /** Read the file, or start one, and begin answering the views. */
    async start(): Promise<void> {
        this.workout_settings = WorkoutSync.settings(await settings.get());
        events.on("settings.changed", (values: SettingValues) => {
            this.workout_settings = WorkoutSync.settings(values);
        });
        await this.load();
        events.on("message", (message: PluginMessage) => this.receive(message));
        await WorkoutSync.send({ type: "state", document: this.current, applied_op_id: null });
    }

    /** The plugin's settings. */
    get settings(): WorkoutSettings {
        return this.workout_settings;
    }

    /** @inheritdoc */
    document(): WorkoutDocument {
        return this.current;
    }

    /** @inheritdoc */
    now(): Date {
        return new Date();
    }

    /** @inheritdoc */
    weight_unit(): WorkoutSettings["weight_unit"] {
        return this.workout_settings.weight_unit;
    }

    /** @inheritdoc */
    apply(op: WorkoutOp): Promise<WorkoutDocument> {
        return this.enqueue(op, null);
    }

    private async load(): Promise<void> {
        try {
            const stored = await WorkoutSync.read();
            this.current = stored?.document ?? this.initial(this.now());
            if (stored === undefined || stored.is_upgraded) {
                await WorkoutSync.write(this.current);
            }
        } catch (err: unknown) {
            if (err instanceof NewerVersionError) {
                this.refusal = err.message;
                return;
            }
            if (!(err instanceof WorkoutError)) {
                throw err;
            }
            const text = await WorkoutSync.read_text();
            if (text !== undefined) {
                await WorkoutSync.keep_unreadable(text, this.now());
            }
            console.error(err);
            this.current = this.initial(this.now());
            await WorkoutSync.write(this.current);
        }
    }

    private enqueue(op: WorkoutOp, op_id: string | null): Promise<WorkoutDocument> {
        const result = this.queue.then(() => this.commit(op, op_id));
        this.queue = result.catch(() => undefined);
        return result;
    }

    private async commit(op: WorkoutOp, op_id: string | null): Promise<WorkoutDocument> {
        if (this.refusal !== null) {
            throw new WorkoutError(this.refusal);
        }
        const next = WorkoutModel.apply(this.current, op, this.now());
        await WorkoutSync.write(next);
        this.current = next;
        await WorkoutSync.send({ type: "state", document: next, applied_op_id: op_id });
        return next;
    }

    private receive(message: PluginMessage): void {
        const sync = WorkoutSync.receive(message);
        if (sync?.type === "hello") {
            WorkoutSync.send({ type: "state", document: this.current, applied_op_id: null }).catch((err: unknown) => console.error(err));
        } else if (sync?.type === "op") {
            this.enqueue(sync.op, sync.op_id).catch((err: unknown) => {
                const text = err instanceof Error ? err.message : String(err);
                WorkoutSync.send({ type: "refused", op_id: sync.op_id, message: text }).catch((send_err: unknown) => console.error(send_err));
                if (!(err instanceof WorkoutError)) {
                    console.error(err);
                }
            });
        }
    }
}
