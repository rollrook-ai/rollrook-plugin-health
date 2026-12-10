import { events, settings } from "@rollrook-ai/sdk";
import type { PluginMessage, SettingValues } from "@rollrook-ai/sdk";
import type { BodyProfile } from "./body-scores.js";
import { HealthError } from "./health-error.js";
import type { HealthDocument, HealthOp } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import type { HealthGoals } from "./health-sync.js";
import { HealthSync } from "./health-sync.js";
import type { WeightUnit } from "./weight.js";

/** A change sent to the background view and not yet confirmed. */
export interface PendingOp {
    op_id: string;
    op: HealthOp;
}

/**
 * A view's copy of the health document. It shows each change at once,
 * sends it to the background view, and takes every state the background
 * view broadcasts, replaying on top the changes it has not confirmed yet; a
 * change it refuses is dropped and reported. It also follows the settings:
 * the unit weights are shown in and the goals.
 */
export class HealthClient {
    private confirmed: HealthDocument = HealthModel.empty();
    private shown: HealthDocument = HealthModel.empty();
    private list_pending: PendingOp[] = [];
    private has_state = false;
    private health_settings = HealthSync.settings({});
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
            this.health_settings = HealthSync.settings(values);
            this.notify();
        });
        this.health_settings = HealthSync.settings(await settings.get());
        const stored = await HealthSync.read().catch((err: unknown) => {
            console.error(err);
            return undefined;
        });
        if (stored !== undefined && stored.document.revision >= this.confirmed.revision) {
            this.confirmed = stored.document;
            this.has_state = true;
            this.rebase();
        }
        await HealthSync.send({ type: "hello" });
    }

    /** The document as the view shows it, unconfirmed changes included. */
    get document(): HealthDocument {
        return this.shown;
    }

    /** Whether any state has arrived yet. */
    get is_ready(): boolean {
        return this.has_state;
    }

    /** The unit weights are shown and typed in. */
    get weight_unit(): WeightUnit {
        return this.health_settings.weight_unit;
    }

    /** The targets the views measure against. */
    get goals(): HealthGoals {
        return this.health_settings.goals;
    }

    /** The body measures the user set. */
    get profile(): BodyProfile {
        return this.health_settings.profile;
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
     * @throws HealthError when the change cannot be made
     */
    send(op: HealthOp): void {
        this.shown = HealthModel.apply(this.shown, op, new Date());
        const op_id = HealthModel.new_id("op");
        this.list_pending.push({ op_id, op });
        this.notify();
        HealthSync.send({ type: "op", op_id, op }).catch((err: unknown) => {
            this.list_pending = this.list_pending.filter((pending: PendingOp) => pending.op_id !== op_id);
            this.rebase();
            this.on_refused(err instanceof Error ? err.message : String(err));
        });
    }

    private receive(message: PluginMessage): void {
        const sync = HealthSync.receive(message);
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
                shown = HealthModel.apply(shown, pending.op, new Date());
                list_kept.push(pending);
            } catch (err: unknown) {
                if (!(err instanceof HealthError)) {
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
