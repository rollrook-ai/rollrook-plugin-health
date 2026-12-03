import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, JsonValue } from "@rollrook-ai/sdk";
import type { Period, PeriodUnit } from "./health-time.js";
import { HealthTime } from "./health-time.js";
import type { WeightUnit } from "./weight.js";
import { Weight } from "./weight.js";

/**
 * Reads the assistant's tool input: each field checked for its type, with
 * a message the assistant can act on when it is wrong.
 */
export class ToolInput {
    static readonly DEFAULT_LIMIT = 30;

    static readonly MAX_LIMIT = 200;

    /**
     * @param input - the tool's input
     * @param key - a field
     * @returns its text
     * @throws InvalidParamsError when it is missing or not text
     */
    static string(input: JsonObject, key: string): string {
        const value = input[key];
        if (typeof value !== "string" || value.trim() === "") {
            throw new InvalidParamsError(`${key} is required, as text`);
        }
        return value;
    }

    /**
     * @param input - the tool's input
     * @param key - a field
     * @returns its text trimmed, or undefined when missing or blank
     */
    static optional_string(input: JsonObject, key: string): string | undefined {
        const value = input[key];
        if (value === undefined || value === null) {
            return undefined;
        }
        if (typeof value !== "string") {
            throw new InvalidParamsError(`${key} is text`);
        }
        return value.trim() === "" ? undefined : value.trim();
    }

    /**
     * @param input - the tool's input
     * @param key - a field
     * @returns its date as YYYY-MM-DD, or undefined
     */
    static optional_date(input: JsonObject, key: string): string | undefined {
        const text = ToolInput.optional_string(input, key);
        return text === undefined ? undefined : HealthTime.read_date(text);
    }

    /**
     * @param input - the tool's input
     * @param key - a field
     * @returns its time of day as HH:MM, or null
     */
    static optional_clock(input: JsonObject, key: string): string | null {
        const text = ToolInput.optional_string(input, key);
        return text === undefined ? null : HealthTime.read_clock(text);
    }

    /**
     * @param input - the tool's input
     * @param key - a field
     * @returns its number, or null when missing or null
     */
    static optional_number(input: JsonObject, key: string): number | null {
        const value = input[key];
        if (value === undefined || value === null) {
            return null;
        }
        if (typeof value !== "number" || !Number.isFinite(value)) {
            throw new InvalidParamsError(`${key} is a number`);
        }
        return value;
    }

    /**
     * @param input - the tool's input
     * @param key - a field
     * @returns its whole number from 1, or undefined
     */
    static optional_integer(input: JsonObject, key: string): number | undefined {
        const value = ToolInput.optional_number(input, key);
        if (value === null) {
            return undefined;
        }
        if (!Number.isInteger(value) || value < 1) {
            throw new InvalidParamsError(`${key} is a whole number from 1`);
        }
        return value;
    }

    /**
     * @param input - the tool's input
     * @returns how many entries a list may return
     */
    static limit(input: JsonObject): number {
        return Math.min(ToolInput.optional_integer(input, "limit") ?? ToolInput.DEFAULT_LIMIT, ToolInput.MAX_LIMIT);
    }

    /**
     * @param input - the tool's input
     * @param key - a field
     * @returns its list of text, or undefined
     */
    static strings(input: JsonObject, key: string): string[] | undefined {
        const value = input[key];
        if (value === undefined || value === null) {
            return undefined;
        }
        if (!Array.isArray(value)) {
            throw new InvalidParamsError(`${key} is a list of text`);
        }
        return value.filter((item: JsonValue): item is string => typeof item === "string");
    }

    /**
     * @param input - the tool's input
     * @param key - a field
     * @param what - what each entry is, for the message
     * @returns its list of objects, or undefined
     */
    static objects(input: JsonObject, key: string, what: string): JsonObject[] | undefined {
        const value = input[key];
        if (value === undefined || value === null) {
            return undefined;
        }
        if (!Array.isArray(value)) {
            throw new InvalidParamsError(`${key} is a list`);
        }
        return value.map((entry: JsonValue) => {
            if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
                throw new InvalidParamsError(`each of ${key} is ${what}`);
            }
            return entry;
        });
    }

    /**
     * @param input - the tool's input
     * @returns the unit its weights are in
     */
    static unit(input: JsonObject): WeightUnit {
        const text = ToolInput.optional_string(input, "unit") ?? "kg";
        const unit = Weight.LIST_UNITS.find((candidate: WeightUnit) => candidate === text.toLowerCase());
        if (unit === undefined) {
            throw new InvalidParamsError(`${text} is not kg or lb`);
        }
        return unit;
    }

    /**
     * @param input - the tool's input, with `period` and `date`
     * @param now - the current moment
     * @returns the week, month or year holding the date, this week by default
     */
    static period(input: JsonObject, now: Date): Period {
        const unit_text = ToolInput.optional_string(input, "period") ?? "week";
        const period_unit = HealthTime.LIST_UNITS.find((candidate: PeriodUnit) => candidate === unit_text);
        if (period_unit === undefined) {
            throw new InvalidParamsError(`${unit_text} is not week, month or year`);
        }
        const date = ToolInput.optional_date(input, "date") ?? HealthTime.date_key(now);
        return HealthTime.period(period_unit, HealthTime.day_start(date));
    }

    /**
     * @param period - a period
     * @returns its first and last day, as the tools report them
     */
    static span(period: Period): JsonObject {
        return {
            from: HealthTime.date_key(period.start),
            to: HealthTime.shift_key(HealthTime.date_key(period.end), -1),
        };
    }

    /**
     * @param count - how many
     * @param singular - the noun
     * @param plural - its plural, when not an added s
     * @returns them counted: 1 workout, 3 workouts
     */
    static count_text(count: number, singular: string, plural = `${singular}s`): string {
        return `${count} ${count === 1 ? singular : plural}`;
    }
}
