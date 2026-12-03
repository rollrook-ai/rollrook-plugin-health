import { HealthError } from "./health-error.js";

/** The length of a period the statistics show. */
export type PeriodUnit = "week" | "month" | "year";

/** A span of days the statistics cover: from `start` up to, not including, `end`, both local midnights. */
export interface Period {
    unit: PeriodUnit;
    start: Date;
    end: Date;
}

/**
 * Days and times as the plugin keeps them: a workout, a night or a meal
 * belongs to a local date, `YYYY-MM-DD`, with an optional time of day,
 * `HH:MM`; a bedtime or a wake time is a local moment, `YYYY-MM-DDTHH:MM`;
 * and the weeks, months and years the statistics show. Weeks start on Monday.
 */
export class HealthTime {
    static readonly DAY_MS = 86_400_000;

    static readonly WEEK_START_DAY = 1;

    static readonly DAYS_PER_WEEK = 7;

    static readonly MONTHS_PER_YEAR = 12;

    static readonly LIST_UNITS: readonly PeriodUnit[] = ["week", "month", "year"];

    private static readonly DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

    private static readonly CLOCK_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)$/;

    private static readonly LEADING_DATE_PATTERN = /^(\d{4}-\d{2}-\d{2})[T ]/;

    private static readonly MOMENT_PATTERN = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})/;

    static readonly MINUTES_PER_HOUR = 60;

    static readonly MINUTES_PER_DAY = 24 * 60;

    /**
     * @param date - a moment
     * @returns its local date: 2026-12-03
     */
    static date_key(date: Date): string {
        return `${date.getFullYear()}-${HealthTime.pad(date.getMonth() + 1)}-${HealthTime.pad(date.getDate())}`;
    }

    /**
     * Read a date.
     *
     * @param text - YYYY-MM-DD, or an ISO 8601 date and time whose date part is taken
     * @returns the date as YYYY-MM-DD
     * @throws HealthError when it is not one
     */
    static read_date(text: string): string {
        const trimmed = text.trim();
        const leading = HealthTime.LEADING_DATE_PATTERN.exec(trimmed);
        const key = leading?.[1] ?? trimmed;
        const match = HealthTime.DATE_PATTERN.exec(key);
        if (match === null) {
            throw new HealthError(`${text} is not a date such as 2026-12-05`);
        }
        const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        if (Number.isNaN(date.getTime()) || HealthTime.date_key(date) !== key) {
            throw new HealthError(`${text} is not a date`);
        }
        return key;
    }

    /**
     * Read a time of day.
     *
     * @param text - HH:MM, 24-hour
     * @returns it as HH:MM
     * @throws HealthError when it is not one
     */
    static read_clock(text: string): string {
        const match = HealthTime.CLOCK_PATTERN.exec(text.trim());
        if (match === null) {
            throw new HealthError(`${text} is not a time such as 18:30`);
        }
        return `${HealthTime.pad(Number(match[1]))}:${match[2] ?? "00"}`;
    }

    /**
     * @param key - YYYY-MM-DD
     * @returns its local midnight
     */
    static day_start(key: string): Date {
        const match = HealthTime.DATE_PATTERN.exec(key);
        if (match === null) {
            throw new HealthError(`${key} is not a date`);
        }
        return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }

    /**
     * @param date - a moment
     * @param count - days to add, negative for earlier
     * @returns the same time of day that many calendar days later
     */
    static add_days(date: Date, count: number): Date {
        const next = new Date(date);
        next.setDate(next.getDate() + count);
        return next;
    }

    /**
     * @param key - YYYY-MM-DD
     * @param count - days to add
     * @returns the date that many days later
     */
    static shift_key(key: string, count: number): string {
        return HealthTime.date_key(HealthTime.add_days(HealthTime.day_start(key), count));
    }

    /**
     * @param later - YYYY-MM-DD
     * @param earlier - YYYY-MM-DD
     * @returns the whole days from the earlier to the later
     */
    static days_between(later: string, earlier: string): number {
        return Math.round((HealthTime.day_start(later).getTime() - HealthTime.day_start(earlier).getTime()) / HealthTime.DAY_MS);
    }

    /**
     * @param unit - week, month or year
     * @param anchor - a moment inside it
     * @returns the period holding the moment
     */
    static period(unit: PeriodUnit, anchor: Date): Period {
        const day = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
        if (unit === "week") {
            const back = (day.getDay() - HealthTime.WEEK_START_DAY + HealthTime.DAYS_PER_WEEK) % HealthTime.DAYS_PER_WEEK;
            const start = HealthTime.add_days(day, -back);
            return { unit, start, end: HealthTime.add_days(start, HealthTime.DAYS_PER_WEEK) };
        }
        if (unit === "month") {
            const start = new Date(day.getFullYear(), day.getMonth(), 1);
            return { unit, start, end: new Date(day.getFullYear(), day.getMonth() + 1, 1) };
        }
        const start = new Date(day.getFullYear(), 0, 1);
        return { unit, start, end: new Date(day.getFullYear() + 1, 0, 1) };
    }

    /**
     * @param period - a period
     * @param count - periods to move, negative for earlier
     * @returns the period that many before or after
     */
    static shift(period: Period, count: number): Period {
        if (period.unit === "week") {
            return HealthTime.period("week", HealthTime.add_days(period.start, count * HealthTime.DAYS_PER_WEEK));
        }
        if (period.unit === "month") {
            return HealthTime.period("month", new Date(period.start.getFullYear(), period.start.getMonth() + count, 1));
        }
        return HealthTime.period("year", new Date(period.start.getFullYear() + count, 0, 1));
    }

    /**
     * @param period - a period
     * @param key - YYYY-MM-DD
     * @returns whether the day falls in it
     */
    static contains(period: Period, key: string): boolean {
        const start = HealthTime.date_key(period.start);
        const end = HealthTime.date_key(period.end);
        return key >= start && key < end;
    }

    /**
     * @param period - a period
     * @returns the days in it, as YYYY-MM-DD
     */
    static days(period: Period): string[] {
        const list_days: string[] = [];
        for (let day = new Date(period.start); day < period.end; day = HealthTime.add_days(day, 1)) {
            list_days.push(HealthTime.date_key(day));
        }
        return list_days;
    }

    /**
     * @param period - a period
     * @param now - the current moment
     * @returns its title: This week, Last week, December 2026, 2026
     */
    static title(period: Period, now: Date): string {
        const current = HealthTime.period(period.unit, now);
        const offset = HealthTime.offset(period, current);
        if (period.unit === "week") {
            if (offset === 0) {
                return "This week";
            }
            if (offset === -1) {
                return "Last week";
            }
            const last = HealthTime.add_days(period.end, -1);
            const first_text = period.start.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
            const last_text = last.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(last.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
            return `${first_text} – ${last_text}`;
        }
        if (period.unit === "month") {
            return period.start.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
        }
        return String(period.start.getFullYear());
    }

    /**
     * @param key - YYYY-MM-DD
     * @param now - the current moment
     * @returns the day as a list heads it: Today, Yesterday, Monday 30 November
     */
    static day_title(key: string, now: Date): string {
        const today = HealthTime.date_key(now);
        if (key === today) {
            return "Today";
        }
        if (key === HealthTime.shift_key(today, -1)) {
            return "Yesterday";
        }
        const date = HealthTime.day_start(key);
        return date.toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
        });
    }

    /**
     * @param key - YYYY-MM-DD
     * @returns the day, short: 3 Dec
     */
    static short(key: string): string {
        return HealthTime.day_start(key).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    }

    /**
     * Read a local moment.
     *
     * @param text - YYYY-MM-DDTHH:MM, with optional seconds and offset, which are dropped
     * @returns it as YYYY-MM-DDTHH:MM
     * @throws HealthError when it is not one
     */
    static read_moment(text: string): string {
        const match = HealthTime.MOMENT_PATTERN.exec(text.trim());
        if (match === null) {
            throw new HealthError(`${text} is not a moment such as 2026-12-05T23:40`);
        }
        return `${HealthTime.read_date(match[1] ?? "")}T${HealthTime.read_clock(match[2] ?? "")}`;
    }

    /**
     * @param date - YYYY-MM-DD
     * @param clock - HH:MM
     * @returns the moment YYYY-MM-DDTHH:MM
     */
    static moment(date: string, clock: string): string {
        return `${date}T${clock}`;
    }

    /**
     * @param moment - YYYY-MM-DDTHH:MM
     * @returns its local time
     */
    static moment_start(moment: string): Date {
        const day = HealthTime.day_start(moment.slice(0, 10));
        const minutes = HealthTime.clock_minutes(moment.slice(11, 16));
        return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / HealthTime.MINUTES_PER_HOUR), minutes % HealthTime.MINUTES_PER_HOUR);
    }

    /**
     * @param later - YYYY-MM-DDTHH:MM
     * @param earlier - YYYY-MM-DDTHH:MM
     * @returns the whole minutes from the earlier to the later
     */
    static minutes_between(later: string, earlier: string): number {
        return Math.round((HealthTime.moment_start(later).getTime() - HealthTime.moment_start(earlier).getTime()) / 60_000);
    }

    /**
     * @param clock - HH:MM
     * @returns the minutes since midnight
     */
    static clock_minutes(clock: string): number {
        const [hours, minutes] = clock.split(":");
        return Number(hours) * HealthTime.MINUTES_PER_HOUR + Number(minutes);
    }

    /**
     * @param minutes - minutes since midnight, any whole number; wrapped into one day
     * @returns the time of day as HH:MM
     */
    static clock_text(minutes: number): string {
        const wrapped = ((Math.round(minutes) % HealthTime.MINUTES_PER_DAY) + HealthTime.MINUTES_PER_DAY) % HealthTime.MINUTES_PER_DAY;
        return `${HealthTime.pad(Math.floor(wrapped / HealthTime.MINUTES_PER_HOUR))}:${HealthTime.pad(wrapped % HealthTime.MINUTES_PER_HOUR)}`;
    }

    /**
     * @param minutes - a length of time
     * @returns it as the views write it: 7h 32m, 45m
     */
    static duration_text(minutes: number): string {
        const whole = Math.max(0, Math.round(minutes));
        const hours = Math.floor(whole / HealthTime.MINUTES_PER_HOUR);
        const rest = whole % HealthTime.MINUTES_PER_HOUR;
        if (hours === 0) {
            return `${rest}m`;
        }
        return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
    }

    /**
     * @param now - a moment
     * @returns its local time of day as HH:MM
     */
    static clock_of(now: Date): string {
        return `${HealthTime.pad(now.getHours())}:${HealthTime.pad(now.getMinutes())}`;
    }

    private static offset(period: Period, current: Period): number {
        if (period.unit === "year") {
            return period.start.getFullYear() - current.start.getFullYear();
        }
        if (period.unit === "month") {
            return (period.start.getFullYear() - current.start.getFullYear()) * HealthTime.MONTHS_PER_YEAR + period.start.getMonth() - current.start.getMonth();
        }
        return Math.round((period.start.getTime() - current.start.getTime()) / (HealthTime.DAY_MS * HealthTime.DAYS_PER_WEEK));
    }

    private static pad(value: number): string {
        return String(value).padStart(2, "0");
    }
}
