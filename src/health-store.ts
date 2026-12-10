import { events, settings } from "@rollrook-ai/sdk";
import type { PluginMessage, SettingValues } from "@rollrook-ai/sdk";
import type { BodyProfile } from "./body-scores.js";
import { HealthError } from "./health-error.js";
import { NewerVersionError } from "./health-migration.js";
import type { HealthDocument, HealthOp } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import type { HealthGoals, HealthSettings } from "./health-sync.js";
import { HealthSync } from "./health-sync.js";
import type { HealthRepository } from "./health-tools.js";
import { MealPhotos } from "./meal-photos.js";

/**
 * The background view's store: it owns `health.json`, applies the changes
 * the views and the assistant's tools make one at a time, keeps each and
 * tells the views. A file it cannot read is kept aside before a new one
 * starts; a file from a newer plugin is shown but never written. Meal
 * photos no meal names any more are deleted as it starts.
 */
export class HealthStore implements HealthRepository {
    private current: HealthDocument = HealthModel.empty();
    private health_settings: HealthSettings = HealthSync.settings({});
    private queue: Promise<unknown> = Promise.resolve();
    private refusal: string | null = null;
    /** Whether the file was read as it is, so the photos it does not name are no meal's. */
    private is_read_whole = false;
    private readonly initial: (now: Date) => HealthDocument;

    /**
     * @param initial - the document a new user starts with
     */
    constructor(initial: (now: Date) => HealthDocument = () => HealthModel.empty()) {
        this.initial = initial;
    }

    /** Read the file, or start one, and begin answering the views. */
    async start(): Promise<void> {
        this.health_settings = HealthSync.settings(await settings.get());
        events.on("settings.changed", (values: SettingValues) => {
            this.health_settings = HealthSync.settings(values);
        });
        await this.load();
        events.on("message", (message: PluginMessage) => this.receive(message));
        await HealthSync.send({ type: "state", document: this.current, applied_op_id: null });
        if (this.is_read_whole) {
            MealPhotos.delete_unused(this.current).catch((err: unknown) => console.error(err));
        }
    }

    /** The plugin's settings. */
    get settings(): HealthSettings {
        return this.health_settings;
    }

    /** @inheritdoc */
    document(): HealthDocument {
        return this.current;
    }

    /** @inheritdoc */
    now(): Date {
        return new Date();
    }

    /** @inheritdoc */
    weight_unit(): HealthSettings["weight_unit"] {
        return this.health_settings.weight_unit;
    }

    /** @inheritdoc */
    goals(): HealthGoals {
        return this.health_settings.goals;
    }

    /** @inheritdoc */
    profile(): BodyProfile {
        return this.health_settings.profile;
    }

    /** @inheritdoc */
    async save_goals(goals: HealthGoals): Promise<HealthGoals> {
        for (const [key, value] of HealthSync.goal_values(goals)) {
            await settings.set(key, value);
        }
        this.health_settings = HealthSync.settings(await settings.get());
        return this.health_settings.goals;
    }

    /** @inheritdoc */
    apply(op: HealthOp): Promise<HealthDocument> {
        return this.enqueue(op, null);
    }

    private async load(): Promise<void> {
        try {
            const stored = await HealthSync.read();
            this.current = stored?.document ?? this.initial(this.now());
            if (stored === undefined || stored.is_upgraded) {
                await HealthSync.write(this.current);
            }
            this.is_read_whole = true;
        } catch (err: unknown) {
            if (err instanceof NewerVersionError) {
                this.refusal = err.message;
                return;
            }
            if (!(err instanceof HealthError)) {
                throw err;
            }
            const text = await HealthSync.read_text(HealthSync.FILE_PATH);
            if (text !== undefined) {
                await HealthSync.keep_unreadable(text, this.now());
            }
            console.error(err);
            this.current = this.initial(this.now());
            await HealthSync.write(this.current);
        }
    }

    private enqueue(op: HealthOp, op_id: string | null): Promise<HealthDocument> {
        const result = this.queue.then(() => this.commit(op, op_id));
        this.queue = result.catch(() => undefined);
        return result;
    }

    private async commit(op: HealthOp, op_id: string | null): Promise<HealthDocument> {
        if (this.refusal !== null) {
            throw new HealthError(this.refusal);
        }
        const next = HealthModel.apply(this.current, op, this.now());
        await HealthSync.write(next);
        this.current = next;
        await HealthSync.send({ type: "state", document: next, applied_op_id: op_id });
        return next;
    }

    private receive(message: PluginMessage): void {
        const sync = HealthSync.receive(message);
        if (sync?.type === "hello") {
            HealthSync.send({ type: "state", document: this.current, applied_op_id: null }).catch((err: unknown) => console.error(err));
        } else if (sync?.type === "op") {
            this.enqueue(sync.op, sync.op_id).catch((err: unknown) => {
                const text = err instanceof Error ? err.message : String(err);
                HealthSync.send({ type: "refused", op_id: sync.op_id, message: text }).catch((send_err: unknown) => console.error(send_err));
                if (!(err instanceof HealthError)) {
                    console.error(err);
                }
            });
        }
    }
}
