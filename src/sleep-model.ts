import { HealthError } from "./health-error.js";
import type { EntrySource } from "./health-model.js";
import { HealthTime } from "./health-time.js";

/** One night's sleep, kept under the day it ended. */
export interface SleepEntry {
    id: string;
    /** YYYY-MM-DD: the day the user woke up. */
    date: string;
    /** YYYY-MM-DDTHH:MM, or null when not said. */
    bed_at: string | null;
    /** YYYY-MM-DDTHH:MM, or null when not said. */
    wake_at: string | null;
    /** The time asleep. */
    duration_min: number;
    /** 1 (poor) to 5 (great), or null when not said. */
    quality: number | null;
    note: string;
    source: EntrySource;
    created_at: string;
    updated_at: string;
}

/** The fields of a night a change may set. */
export type SleepChanges = Partial<Omit<SleepEntry, "id" | "created_at" | "updated_at" | "source">>;

/**
 * The rules of a night's sleep: bed and wake times in order, a time asleep
 * that fits between them, a quality from one to five, one night a day.
 */
export class SleepModel {
    static readonly MIN_QUALITY = 1;

    static readonly MAX_QUALITY = 5;

    /** The longest a night may be, bed to wake. */
    static readonly MAX_WINDOW_MIN = 20 * 60;

    /** A bedtime later than this on the clock falls on the evening before the wake day. */
    static readonly EVENING_FROM_MIN = 12 * 60;

    /**
     * Place a bedtime and a wake time given as times of day on the night that ends on a day.
     *
     * @param date - YYYY-MM-DD, the day woken up
     * @param bed_clock - HH:MM
     * @param wake_clock - HH:MM
     * @returns the two moments, the bedtime on the evening before when it is later on the clock than waking
     */
    static night(date: string, bed_clock: string, wake_clock: string): { bed_at: string; wake_at: string } {
        const bed = HealthTime.read_clock(bed_clock);
        const wake = HealthTime.read_clock(wake_clock);
        const is_evening = HealthTime.clock_minutes(bed) >= HealthTime.clock_minutes(wake);
        return {
            bed_at: HealthTime.moment(is_evening ? HealthTime.shift_key(date, -1) : date, bed),
            wake_at: HealthTime.moment(date, wake),
        };
    }

    /**
     * @param entry - a night
     * @returns the minutes from bed to waking, or null when either is not known
     */
    static window_min(entry: Pick<SleepEntry, "bed_at" | "wake_at">): number | null {
        if (entry.bed_at === null || entry.wake_at === null) {
            return null;
        }
        return HealthTime.minutes_between(entry.wake_at, entry.bed_at);
    }

    /**
     * Check a night and tidy it as kept.
     *
     * @param entry - the night, tidied in place
     * @throws HealthError when it cannot be kept
     */
    static check(entry: SleepEntry): void {
        entry.date = HealthTime.read_date(entry.date);
        entry.note = entry.note.trim();
        if (entry.bed_at !== null) {
            entry.bed_at = HealthTime.read_moment(entry.bed_at);
        }
        if (entry.wake_at !== null) {
            entry.wake_at = HealthTime.read_moment(entry.wake_at);
            entry.date = entry.wake_at.slice(0, 10);
        }
        const window = SleepModel.window_min(entry);
        if (window !== null && (window <= 0 || window > SleepModel.MAX_WINDOW_MIN)) {
            throw new HealthError(`bed at ${entry.bed_at ?? ""} and up at ${entry.wake_at ?? ""} is not a night`);
        }
        if (!Number.isFinite(entry.duration_min) || entry.duration_min <= 0 || entry.duration_min > SleepModel.MAX_WINDOW_MIN) {
            throw new HealthError(`${entry.duration_min} is not a number of minutes asleep`);
        }
        entry.duration_min = Math.round(entry.duration_min);
        if (window !== null && entry.duration_min > window) {
            throw new HealthError(`${HealthTime.duration_text(entry.duration_min)} asleep is longer than the ${HealthTime.duration_text(window)} from bed to waking`);
        }
        if (entry.quality !== null && (!Number.isInteger(entry.quality) || entry.quality < SleepModel.MIN_QUALITY || entry.quality > SleepModel.MAX_QUALITY)) {
            throw new HealthError(`${entry.quality} is not a quality from ${SleepModel.MIN_QUALITY} to ${SleepModel.MAX_QUALITY}`);
        }
    }
}
