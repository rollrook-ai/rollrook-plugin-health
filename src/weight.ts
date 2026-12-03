import { WorkoutError } from "./workout-error.js";

/** The unit weights are shown and typed in; the plugin keeps kilograms. */
export type WeightUnit = "kg" | "lb";

/** Weights in kilograms, as kept, and as the user reads and types them in kilograms or pounds. */
export class Weight {
    static readonly KG_PER_LB = 0.45359237;

    static readonly LIST_UNITS: readonly WeightUnit[] = ["kg", "lb"];

    /** Kept weights are rounded to a tenth of a gram's hundred: 0.01 kg. */
    static readonly KEPT_DECIMALS = 2;

    /** The heaviest load a set may name, in kilograms. */
    static readonly MAX_KG = 1000;

    /**
     * @param value - a weight in the unit
     * @param unit - kg or lb
     * @returns it in kilograms, rounded as kept
     * @throws WorkoutError when it is not a weight
     */
    static to_kg(value: number, unit: WeightUnit): number {
        if (!Number.isFinite(value) || value < 0) {
            throw new WorkoutError(`${value} is not a weight`);
        }
        const kg = Weight.round(unit === "lb" ? value * Weight.KG_PER_LB : value);
        if (kg > Weight.MAX_KG) {
            throw new WorkoutError(`${value} ${unit} is heavier than any set`);
        }
        return kg;
    }

    /**
     * @param kg - a weight in kilograms
     * @param unit - kg or lb
     * @returns it in the unit, rounded for showing
     */
    static from_kg(kg: number, unit: WeightUnit): number {
        const value = unit === "lb" ? kg / Weight.KG_PER_LB : kg;
        return Math.round(value * 10) / 10;
    }

    /**
     * @param kg - a weight in kilograms
     * @returns it rounded as kept
     */
    static round(kg: number): number {
        const factor = 10 ** Weight.KEPT_DECIMALS;
        return Math.round(kg * factor) / factor;
    }

    /**
     * @param kg - a weight in kilograms, or null for bodyweight
     * @param unit - kg or lb
     * @returns it as the views write it: 82.5 kg, or BW
     */
    static format(kg: number | null, unit: WeightUnit): string {
        if (kg === null) {
            return "BW";
        }
        return `${Weight.number(Weight.from_kg(kg, unit))} ${unit}`;
    }

    /**
     * @param kg - a load in kilograms, as a volume
     * @param unit - kg or lb
     * @returns it whole, with thousands: 12,450 kg
     */
    static volume(kg: number, unit: WeightUnit): string {
        const value = Math.round(unit === "lb" ? kg / Weight.KG_PER_LB : kg);
        return `${value.toLocaleString("en-GB")} ${unit}`;
    }

    /**
     * @param kg - a load in kilograms
     * @param unit - kg or lb
     * @returns it short, for an axis: 12.4k
     */
    static compact(kg: number, unit: WeightUnit): string {
        const value = unit === "lb" ? kg / Weight.KG_PER_LB : kg;
        if (Math.abs(value) >= 1000) {
            return `${Weight.number(Math.round(value / 100) / 10)}k`;
        }
        return Weight.number(Math.round(value));
    }

    /**
     * @param value - a number
     * @returns it with at most one decimal and no trailing zero: 82.5, 80
     */
    static number(value: number): string {
        return (Math.round(value * 10) / 10).toLocaleString("en-GB", { maximumFractionDigits: 1 });
    }
}
