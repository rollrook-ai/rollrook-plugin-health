import { FailedError, Wire, files, plugin } from "@rollrook-ai/sdk";
import type { PluginMessage, SettingValues } from "@rollrook-ai/sdk";
import type { BodyProfile, BodySex } from "./body-scores.js";
import { HealthCodec } from "./health-codec.js";
import { HealthError } from "./health-error.js";
import type { MigratedDocument } from "./health-migration.js";
import { HealthMigration } from "./health-migration.js";
import type { HealthDocument, HealthOp } from "./health-model.js";
import type { WeightUnit } from "./weight.js";
import { Weight } from "./weight.js";

/** The targets the views measure against; a target the user has not set is null. */
export interface HealthGoals {
    sleep_min: number;
    workouts_per_week: number;
    kcal: number | null;
    protein_g: number | null;
}

/** The plugin's settings, read with their defaults. */
export interface HealthSettings {
    weight_unit: WeightUnit;
    goals: HealthGoals;
    /** The body measures the body scores use; unset is null. */
    profile: BodyProfile;
}

/** What the views and the background view say to one another through `plugin.broadcast`. */
export type SyncMessage =
    | { type: "hello" }
    | { type: "op"; op_id: string; op: HealthOp }
    | { type: "state"; document: HealthDocument; applied_op_id: string | null }
    | { type: "refused"; op_id: string; message: string };

/**
 * The health file, the settings and the messages between the plugin's
 * pages: the background view keeps `health.json` and is the only one to
 * write it; views send it changes and take every new state it broadcasts.
 */
export class HealthSync {
    static readonly FILE_PATH = "health.json";

    /** The Workout plugin's file, read once when there is no health file yet. */
    static readonly LEGACY_FILE_PATH = "workout.json";

    /** Where a file that could not be read is moved, so it is never lost. */
    static readonly UNREADABLE_PREFIX = "health-unreadable-";

    static readonly WEIGHT_UNIT_KEY = "weight_unit";

    static readonly SLEEP_HOURS_KEY = "sleep_hours";

    static readonly WORKOUTS_KEY = "workouts_per_week";

    static readonly KCAL_KEY = "calorie_goal";

    static readonly PROTEIN_KEY = "protein_goal";

    static readonly BODY_WEIGHT_KEY = "body_weight";

    static readonly HEIGHT_KEY = "height_cm";

    static readonly AGE_KEY = "age_years";

    static readonly SEX_KEY = "sex";

    static readonly LIST_SEXES: readonly BodySex[] = ["female", "male"];

    static readonly DEFAULT_SLEEP_HOURS = 8;

    static readonly DEFAULT_WORKOUTS = 3;

    static readonly MINUTES_PER_HOUR = 60;

    /**
     * Read the health file, or the Workout plugin's when there is none, brought up to the current format.
     *
     * @returns the document, or undefined when there is neither
     * @throws HealthError when the file is not a health document, NewerVersionError when a newer plugin wrote it
     */
    static async read(): Promise<MigratedDocument | undefined> {
        const text = await HealthSync.read_text(HealthSync.FILE_PATH);
        if (text !== undefined) {
            return HealthMigration.upgrade(HealthSync.parse(text));
        }
        const legacy = await HealthSync.read_text(HealthSync.LEGACY_FILE_PATH);
        if (legacy === undefined) {
            return undefined;
        }
        return { document: HealthMigration.upgrade(HealthSync.parse(legacy)).document, is_upgraded: true };
    }

    /**
     * @param path - a file of the data folder
     * @returns its text, or undefined when there is none
     */
    static async read_text(path: string): Promise<string | undefined> {
        try {
            return await files.read(path);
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
        const path = `${HealthSync.UNREADABLE_PREFIX}${now.toISOString().replace(/[:.]/g, "-")}.json`;
        await files.write(path, text);
        return path;
    }

    /**
     * @param document - the document to keep
     */
    static async write(document: HealthDocument): Promise<void> {
        await files.write(HealthSync.FILE_PATH, `${JSON.stringify(document, null, 1)}\n`);
    }

    /**
     * @param message - a message to the plugin's other pages
     */
    static async send(message: SyncMessage): Promise<void> {
        await plugin.broadcast(HealthCodec.json(message));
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
                    return typeof raw["op_id"] === "string" ? { type: "op", op_id: raw["op_id"], op: HealthCodec.op(raw["op"]) } : undefined;
                case "state":
                    return {
                        type: "state",
                        document: HealthCodec.document(raw["document"]),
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
            if (err instanceof HealthError) {
                return undefined;
            }
            throw err;
        }
    }

    /**
     * @param values - the settings' values
     * @returns the plugin's settings; a calorie or protein goal, or a body measure, of 0 is unset
     */
    static settings(values: SettingValues): HealthSettings {
        const unit = Weight.LIST_UNITS.find((candidate: WeightUnit) => candidate === values[HealthSync.WEIGHT_UNIT_KEY]);
        const sleep_hours = HealthSync.positive(values[HealthSync.SLEEP_HOURS_KEY]) ?? HealthSync.DEFAULT_SLEEP_HOURS;
        return {
            weight_unit: unit ?? "kg",
            goals: {
                sleep_min: Math.round(sleep_hours * HealthSync.MINUTES_PER_HOUR),
                workouts_per_week: Math.round(HealthSync.positive(values[HealthSync.WORKOUTS_KEY]) ?? HealthSync.DEFAULT_WORKOUTS),
                kcal: HealthSync.positive(values[HealthSync.KCAL_KEY]),
                protein_g: HealthSync.positive(values[HealthSync.PROTEIN_KEY]),
            },
            profile: {
                height_cm: HealthSync.positive(values[HealthSync.HEIGHT_KEY]),
                age_years: HealthSync.positive(values[HealthSync.AGE_KEY]),
                sex: HealthSync.LIST_SEXES.find((candidate: BodySex) => candidate === values[HealthSync.SEX_KEY]) ?? null,
                weight_kg: HealthSync.positive(values[HealthSync.BODY_WEIGHT_KEY]),
            },
        };
    }

    /**
     * @param goals - the targets to keep
     * @returns each goal's setting key and value, as Settings keeps them; no goal is 0
     */
    static goal_values(goals: HealthGoals): Map<string, number> {
        return new Map([
            [HealthSync.SLEEP_HOURS_KEY, Math.round((goals.sleep_min / HealthSync.MINUTES_PER_HOUR) * 100) / 100],
            [HealthSync.WORKOUTS_KEY, goals.workouts_per_week],
            [HealthSync.KCAL_KEY, goals.kcal ?? 0],
            [HealthSync.PROTEIN_KEY, goals.protein_g ?? 0],
        ]);
    }

    private static positive(value: unknown): number | null {
        return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
    }

    private static parse(text: string): unknown {
        try {
            return JSON.parse(text);
        } catch (err: unknown) {
            if (err instanceof SyntaxError) {
                throw new HealthError(`the health file is not JSON: ${err.message}`);
            }
            throw err;
        }
    }
}
