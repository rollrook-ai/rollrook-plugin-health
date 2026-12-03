import { FailedError, Wire, files, plugin } from "@rollrook-ai/sdk";
import type { PluginMessage, SettingValues } from "@rollrook-ai/sdk";
import type { WeightUnit } from "./weight.js";
import { Weight } from "./weight.js";
import { WorkoutCodec } from "./workout-codec.js";
import { WorkoutError } from "./workout-error.js";
import type { MigratedDocument } from "./workout-migration.js";
import { WorkoutMigration } from "./workout-migration.js";
import type { WorkoutDocument, WorkoutOp } from "./workout-model.js";

/** The plugin's settings, read with their defaults. */
export interface WorkoutSettings {
    weight_unit: WeightUnit;
}

/** What the views and the background view say to one another through `plugin.broadcast`. */
export type SyncMessage =
    | { type: "hello" }
    | { type: "op"; op_id: string; op: WorkoutOp }
    | { type: "state"; document: WorkoutDocument; applied_op_id: string | null }
    | { type: "refused"; op_id: string; message: string };

/**
 * The workout file, the settings and the messages between the plugin's
 * pages: the background view keeps `workout.json` and is the only one to
 * write it; views send it changes and take every new state it broadcasts.
 */
export class WorkoutSync {
    static readonly FILE_PATH = "workout.json";

    /** Where a file that could not be read is moved, so it is never lost. */
    static readonly UNREADABLE_PREFIX = "workout-unreadable-";

    static readonly WEIGHT_UNIT_KEY = "weight_unit";

    /**
     * Read the workout file, brought up to the current format.
     *
     * @returns the document, or undefined when there is no file yet
     * @throws WorkoutError when the file is not a workout document, NewerVersionError when a newer plugin wrote it
     */
    static async read(): Promise<MigratedDocument | undefined> {
        const text = await WorkoutSync.read_text();
        if (text === undefined) {
            return undefined;
        }
        return WorkoutMigration.upgrade(WorkoutSync.parse(text));
    }

    /**
     * @returns the file's text, or undefined when there is none
     */
    static async read_text(): Promise<string | undefined> {
        try {
            return await files.read(WorkoutSync.FILE_PATH);
        } catch (err: unknown) {
            if (err instanceof FailedError) {
                return undefined;
            }
            throw err;
        }
    }

    /**
     * Keep a file that could not be read beside the new one.
     *
     * @param text - its text
     * @param now - the current moment
     * @returns where it was kept
     */
    static async keep_unreadable(text: string, now: Date): Promise<string> {
        const path = `${WorkoutSync.UNREADABLE_PREFIX}${now.toISOString().replace(/[:.]/g, "-")}.json`;
        await files.write(path, text);
        return path;
    }

    /**
     * @param document - the document to keep
     */
    static async write(document: WorkoutDocument): Promise<void> {
        await files.write(WorkoutSync.FILE_PATH, `${JSON.stringify(document, null, 1)}\n`);
    }

    /**
     * @param message - a message to the plugin's other pages
     */
    static async send(message: SyncMessage): Promise<void> {
        await plugin.broadcast(WorkoutCodec.json(message));
    }

    /**
     * Read a message from another page.
     *
     * @param received - the `message` event
     * @returns the message, or undefined when it is not one of ours or malformed
     */
    static receive(received: PluginMessage): SyncMessage | undefined {
        const raw = received.message;
        if (!Wire.is_record(raw)) {
            return undefined;
        }
        try {
            switch (raw["type"]) {
                case "hello":
                    return { type: "hello" };
                case "op":
                    return typeof raw["op_id"] === "string" ? { type: "op", op_id: raw["op_id"], op: WorkoutCodec.op(raw["op"]) } : undefined;
                case "state":
                    return {
                        type: "state",
                        document: WorkoutCodec.document(raw["document"]),
                        applied_op_id: typeof raw["applied_op_id"] === "string" ? raw["applied_op_id"] : null,
                    };
                case "refused":
                    return typeof raw["op_id"] === "string" && typeof raw["message"] === "string"
                        ? { type: "refused", op_id: raw["op_id"], message: raw["message"] }
                        : undefined;
                default:
                    return undefined;
            }
        } catch (err: unknown) {
            if (err instanceof WorkoutError) {
                return undefined;
            }
            throw err;
        }
    }

    /**
     * @param values - the settings' values
     * @returns the plugin's settings
     */
    static settings(values: SettingValues): WorkoutSettings {
        const unit = Weight.LIST_UNITS.find((candidate: WeightUnit) => candidate === values[WorkoutSync.WEIGHT_UNIT_KEY]);
        return { weight_unit: unit ?? "kg" };
    }

    private static parse(text: string): unknown {
        try {
            return JSON.parse(text);
        } catch (err: unknown) {
            if (err instanceof SyntaxError) {
                throw new WorkoutError(`the workout file is not JSON: ${err.message}`);
            }
            throw err;
        }
    }
}
