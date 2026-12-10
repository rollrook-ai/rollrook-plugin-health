import { HealthTime } from "../health-time.js";
import { Weight } from "../weight.js";
import { BodyHero } from "./body-hero.js";
import type { CapsuleBar } from "./charts.js";
import { CapsuleBars, ProgressRing } from "./charts.js";
import { Dom } from "./dom.js";
import { DomainBars } from "./domain-bars.js";
import type { BoardTab, HealthBoard } from "./health-board.js";
import { Icons } from "./icons.js";

/** A headline figure: the big number, its unit, and what it is. */
export interface Headline {
    figure: string;
    unit: string;
    caption: string;
}

/** A chart card of the overview: its header's figure and its bars. */
export interface OverviewCard {
    element: HTMLElement;
    headline: HTMLElement;
    chart: CapsuleBars;
}

/**
 * The Overview page: the body with the day's scores, rings for today's
 * targets (training days this week, last night's sleep, today's calories
 * and protein) and one chart for each domain over the period.
 */
export class OverviewView {
    private readonly board: HealthBoard;
    private readonly host: HTMLElement;
    private readonly ring_workout = new ProgressRing("workout");
    private readonly ring_sleep = new ProgressRing("sleep");
    private readonly ring_kcal = new ProgressRing("food");
    private readonly ring_protein = new ProgressRing("food");
    private readonly card_workout: OverviewCard;
    private readonly card_sleep: OverviewCard;
    private readonly card_food: OverviewCard;
    private readonly hero: BodyHero;

    /**
     * @param board - the page's board
     * @param host - the element it draws in
     */
    constructor(board: HealthBoard, host: HTMLElement) {
        this.board = board;
        this.host = host;
        this.card_workout = this.card("workout", "Training", Icons.DUMBBELL);
        this.card_sleep = this.card("sleep", "Sleep", Icons.MOON);
        this.card_food = this.card("food", "Food", Icons.UTENSILS);
        const rings = Dom.element("div", "ring-row");
        rings.append(this.ring_workout.element, this.ring_sleep.element, this.ring_kcal.element, this.ring_protein.element);
        const charts = Dom.element("div", "chart-grid");
        charts.append(this.card_workout.element, this.card_sleep.element, this.card_food.element);
        this.hero = new BodyHero(board);
        const page = Dom.element("div", "page-stack");
        page.append(this.hero.element, rings, charts);
        this.host.append(page);
    }

    /** Draw the page from the board. */
    render(): void {
        const board = this.board;
        this.hero.render();
        const goals = board.goals;
        const glance = board.glance;
        this.ring_workout.show({
            fraction: glance.week_workouts / goals.workouts_per_week,
            figure: String(glance.week_workouts),
            unit: `of ${goals.workouts_per_week}`,
            title: "Training days",
            detail: "This week",
        });
        const last_night = glance.last_night;
        this.ring_sleep.show({
            fraction: last_night === undefined ? 0 : last_night.duration_min / goals.sleep_min,
            figure: last_night === undefined ? "–" : HealthTime.duration_text(last_night.duration_min),
            unit: "",
            title: "Last night",
            detail: `Goal ${HealthTime.duration_text(goals.sleep_min)}`,
        });
        const kcal = glance.today.kcal;
        this.ring_kcal.show({
            fraction: kcal === null || goals.kcal === null ? 0 : kcal / goals.kcal,
            figure: kcal === null ? "–" : Math.round(kcal).toLocaleString("en-GB"),
            unit: "kcal",
            title: "Calories",
            detail: goals.kcal === null ? "Today" : `Today · goal ${goals.kcal.toLocaleString("en-GB")}`,
        });
        const protein = glance.today.protein_g;
        this.ring_protein.show({
            fraction: protein === null || goals.protein_g === null ? 0 : protein / goals.protein_g,
            figure: protein === null ? "–" : String(Math.round(protein)),
            unit: "g",
            title: "Protein",
            detail: goals.protein_g === null ? "Today" : `Today · goal ${goals.protein_g} g`,
        });
        const workout = board.workout_summary;
        OverviewView.headline(this.card_workout.headline, {
            figure: String(workout.sessions),
            unit: workout.sessions === 1 ? "workout" : "workouts",
            caption: Weight.volume(workout.volume, board.weight_unit),
        });
        this.card_workout.chart.show(OverviewView.unselected(DomainBars.workout(board)), null);
        const sleep = board.sleep_summary;
        OverviewView.headline(this.card_sleep.headline, {
            figure: sleep.avg_duration_min === null ? "–" : HealthTime.duration_text(sleep.avg_duration_min),
            unit: "a night",
            caption: `${sleep.nights_on_goal} of ${sleep.nights} on goal`,
        });
        this.card_sleep.chart.show(OverviewView.unselected(DomainBars.sleep(board)), DomainBars.sleep_goal(board));
        const food = board.food_summary;
        OverviewView.headline(this.card_food.headline, {
            figure: food.average.kcal === null ? "–" : food.average.kcal.toLocaleString("en-GB"),
            unit: "kcal a day",
            caption: `Protein ${DomainBars.grams(food.average.protein_g)} a day`,
        });
        this.card_food.chart.show(OverviewView.unselected(DomainBars.food(board)), DomainBars.food_goal(board));
    }

    /**
     * Write a headline figure into its holder.
     *
     * @param holder - the element holding it
     * @param headline - the figure, its unit and its caption
     */
    static headline(holder: HTMLElement, headline: Headline): void {
        const figure = Dom.element("span", "headline-figure", headline.figure);
        const unit = Dom.element("span", "headline-unit", headline.unit);
        const number = Dom.element("span", "headline-number");
        number.append(figure, unit);
        holder.replaceChildren(number, Dom.element("span", "headline-caption", headline.caption));
    }

    /**
     * @param domain - the domain whose tint it takes
     * @param title - what the figure is
     * @param headline - the element holding the figure
     * @returns a card holding one headline figure
     */
    static figure_card(domain: BoardTab, title: string, headline: HTMLElement): HTMLElement {
        const card = Dom.element("section", `card figure-card domain-${domain}`);
        card.append(Dom.element("span", "figure-title", title), headline);
        return card;
    }

    private static unselected(list_bars: CapsuleBar[]): CapsuleBar[] {
        return list_bars.map((bar: CapsuleBar) => ({ ...bar, is_selected: false }));
    }

    private card(domain: BoardTab, title: string, icon: string): OverviewCard {
        const element = Dom.element("section", `card chart-card domain-${domain}`);
        const header = Dom.element("button", "card-header is-link");
        header.type = "button";
        header.title = `Open ${title}`;
        const name = Dom.element("span", "card-title");
        name.append(Dom.icon(icon, "domain-badge"), Dom.element("span", "", title));
        const headline = Dom.element("div", "headline");
        header.append(name, headline);
        header.addEventListener("click", () => this.board.select_tab(domain));
        const chart = new CapsuleBars((key: string) => {
            this.board.day = key > this.board.today ? this.board.today : key;
            this.board.select_tab(domain);
        });
        element.append(header, chart.element);
        return { element, headline, chart };
    }
}
