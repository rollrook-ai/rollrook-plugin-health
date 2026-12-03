import type { HealthDocument } from "./health-model.js";
import type { Period } from "./health-time.js";
import { HealthTime } from "./health-time.js";
import type { SleepEntry } from "./sleep-model.js";

/** One step of a period's sleep: a night, or the average night of a week in a year. */
export interface SleepPoint {
    /** YYYY-MM-DD: the night's wake day, or the week's first day. */
    start: string;
    nights: number;
    duration_min: number | null;
    /** Minutes from 18:00 the evening before to bed, or null when not known. */
    bed_offset: number | null;
    /** Minutes from 18:00 the evening before to waking, or null when not known. */
    wake_offset: number | null;
    quality: number | null;
}

/** What the views and the sleep tools show for a period. */
export interface SleepSummary {
    period: Period;
    previous: Period;
    nights: number;
    avg_duration_min: number | null;
    previous_nights: number;
    previous_avg_duration_min: number | null;
    /** HH:MM, the average bedtime, or null when none is known. */
    avg_bed: string | null;
    avg_wake: string | null;
    /** How far bedtimes stray from their average: the standard deviation in minutes. */
    bed_spread_min: number | null;
    wake_spread_min: number | null;
    nights_on_goal: number;
    avg_quality: number | null;
    list_points: SleepPoint[];
}

/**
 * The numbers made from the nights: how long, when, how regular, and how
 * often the goal was met, over a week, a month or a year.
 */
export class SleepStats {
    /** Bed and wake times are measured from this hour of the evening before the wake day. */
    static readonly EVENING_HOUR = 18;

    /**
     * @param entry - a night
     * @param moment - its bed or wake moment
     * @returns the minutes from 18:00 the evening before its wake day
     */
    static offset(entry: SleepEntry, moment: string): number {
        const evening = HealthTime.moment(HealthTime.shift_key(entry.date, -1), HealthTime.clock_text(SleepStats.EVENING_HOUR * HealthTime.MINUTES_PER_HOUR));
        return HealthTime.minutes_between(moment, evening);
    }

    /**
     * @param offset - minutes from 18:00
     * @returns the time of day: HH:MM
     */
    static offset_clock(offset: number): string {
        return HealthTime.clock_text(offset + SleepStats.EVENING_HOUR * HealthTime.MINUTES_PER_HOUR);
    }

    /**
     * @param document - the document
     * @param period - the period
     * @returns the nights that ended in it, oldest first
     */
    static nights_in(document: HealthDocument, period: Period): SleepEntry[] {
        return document.list_sleep
            .filter((entry: SleepEntry) => HealthTime.contains(period, entry.date))
            .sort((first: SleepEntry, second: SleepEntry) => first.date.localeCompare(second.date));
    }

    /**
     * The period's sleep beside the period before.
     *
     * @param document - the document
     * @param period - the period
     * @param goal_min - the time asleep aimed for each night
     * @returns its averages, its regularity and its nights
     */
    static summary(document: HealthDocument, period: Period, goal_min: number): SleepSummary {
        const previous = HealthTime.shift(period, -1);
        const list_nights = SleepStats.nights_in(document, period);
        const list_previous = SleepStats.nights_in(document, previous);
        const list_bed = list_nights.flatMap((entry: SleepEntry) => entry.bed_at === null ? [] : [SleepStats.offset(entry, entry.bed_at)]);
        const list_wake = list_nights.flatMap((entry: SleepEntry) => entry.wake_at === null ? [] : [SleepStats.offset(entry, entry.wake_at)]);
        const list_quality = list_nights.flatMap((entry: SleepEntry) => entry.quality === null ? [] : [entry.quality]);
        const avg_bed = SleepStats.mean(list_bed);
        const avg_wake = SleepStats.mean(list_wake);
        return {
            period,
            previous,
            nights: list_nights.length,
            avg_duration_min: SleepStats.round(SleepStats.mean(list_nights.map((entry: SleepEntry) => entry.duration_min))),
            previous_nights: list_previous.length,
            previous_avg_duration_min: SleepStats.round(SleepStats.mean(list_previous.map((entry: SleepEntry) => entry.duration_min))),
            avg_bed: avg_bed === null ? null : SleepStats.offset_clock(avg_bed),
            avg_wake: avg_wake === null ? null : SleepStats.offset_clock(avg_wake),
            bed_spread_min: SleepStats.round(SleepStats.spread(list_bed)),
            wake_spread_min: SleepStats.round(SleepStats.spread(list_wake)),
            nights_on_goal: list_nights.filter((entry: SleepEntry) => entry.duration_min >= goal_min).length,
            avg_quality: list_quality.length === 0 ? null : Math.round((SleepStats.mean(list_quality) ?? 0) * 10) / 10,
            list_points: SleepStats.points(period, list_nights),
        };
    }

    /**
     * @param list_values - numbers
     * @returns their mean, or null for none
     */
    static mean(list_values: readonly number[]): number | null {
        if (list_values.length === 0) {
            return null;
        }
        return list_values.reduce((sum: number, value: number) => sum + value, 0) / list_values.length;
    }

    /**
     * @param list_values - numbers
     * @returns their standard deviation, or null for fewer than two
     */
    static spread(list_values: readonly number[]): number | null {
        const mean = SleepStats.mean(list_values);
        if (mean === null || list_values.length < 2) {
            return null;
        }
        const variance = list_values.reduce((sum: number, value: number) => sum + (value - mean) ** 2, 0) / list_values.length;
        return Math.sqrt(variance);
    }

    private static round(value: number | null): number | null {
        return value === null ? null : Math.round(value);
    }

    private static points(period: Period, list_nights: readonly SleepEntry[]): SleepPoint[] {
        const list_days = HealthTime.days(period);
        const step = period.unit === "year" ? HealthTime.DAYS_PER_WEEK : 1;
        const list_points: SleepPoint[] = [];
        for (let index = 0; index < list_days.length; index += step) {
            const start = list_days[index] ?? "";
            const end = list_days[index + step] ?? HealthTime.date_key(period.end);
            const list_step = list_nights.filter((entry: SleepEntry) => entry.date >= start && entry.date < end);
            const bed = SleepStats.mean(list_step.flatMap((entry: SleepEntry) => entry.bed_at === null ? [] : [SleepStats.offset(entry, entry.bed_at)]));
            const wake = SleepStats.mean(list_step.flatMap((entry: SleepEntry) => entry.wake_at === null ? [] : [SleepStats.offset(entry, entry.wake_at)]));
            const quality = SleepStats.mean(list_step.flatMap((entry: SleepEntry) => entry.quality === null ? [] : [entry.quality]));
            list_points.push({
                start,
                nights: list_step.length,
                duration_min: SleepStats.round(SleepStats.mean(list_step.map((entry: SleepEntry) => entry.duration_min))),
                bed_offset: SleepStats.round(bed),
                wake_offset: SleepStats.round(wake),
                quality: quality === null ? null : Math.round(quality * 10) / 10,
            });
        }
        return list_points;
    }
}
