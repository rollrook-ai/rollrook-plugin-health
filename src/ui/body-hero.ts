import type { BodyRegion, BodyScoreReport, RegionScore, ScoreContributor } from "../body-scores.js";
import { BodyScores } from "../body-scores.js";
import { HealthTime } from "../health-time.js";
import { RavenChannel } from "../raven-channel.js";
import type { BoardControl } from "./board-controls.js";
import { BoardControls } from "./board-controls.js";
import type { BodyShape, RegionLook } from "./body-figure.js";
import { BodyFigure } from "./body-figure.js";
import { Dom } from "./dom.js";
import type { HealthBoard } from "./health-board.js";
import { Icons } from "./icons.js";

/** A region's row in the list beside the body. */
export interface RegionRow {
    element: HTMLButtonElement;
    score: HTMLElement;
    fill: HTMLElement;
}

/**
 * The overview's hero: a slowly turning body whose regions carry the day's
 * scores, the scores listed beside it with the overall one and the day,
 * and a region's breakdown when it is clicked, with its contributors, a
 * suggestion and a way to ask the assistant about it.
 */
export class BodyHero {
    /** Regions in the list's order, top of the body to the bottom. */
    static readonly LIST_ORDER: readonly BodyRegion[] = ["head", "torso", "heart", "abdomen", "arms", "legs"];

    static readonly MAP_SHORT_TITLES: Readonly<Record<BodyRegion, string>> = {
        head: "Head",
        torso: "Chest and back",
        heart: "Heart",
        abdomen: "Abdomen",
        arms: "Arms",
        legs: "Legs",
    };

    /** Below this a score reads as low and takes the warning colour. */
    static readonly LOW_SCORE = 40;

    static readonly NO_SCORE = "–";

    readonly element: HTMLElement;

    private readonly board: HealthBoard;
    private readonly figure: BodyFigure;
    private readonly day: BoardControl;
    private readonly overall: HTMLElement;
    private readonly map_rows = new Map<BodyRegion, RegionRow>();
    private readonly tip: HTMLElement;
    private readonly detail: HTMLElement;
    private readonly assistant = new RavenChannel();
    private report: BodyScoreReport | null = null;
    private selected: BodyRegion | null = null;
    private shown_detail = "";

    /**
     * @param board - the page's board
     */
    constructor(board: HealthBoard) {
        this.board = board;
        this.element = Dom.element("section", "card body-hero");
        this.figure = new BodyFigure({
            on_hover: (region: BodyRegion | null, client_x: number, client_y: number) => this.hover(region, client_x, client_y),
            on_select: (region: BodyRegion | null) => this.select(region),
        });
        this.day = BoardControls.day(board);
        const side = Dom.element("div", "body-side");
        const head = Dom.element("div", "body-side-head");
        const title = Dom.element("span", "card-title");
        title.append(Dom.icon(Icons.BODY, "domain-badge body-badge"), Dom.element("span", "", "Body"));
        head.append(title);
        this.overall = Dom.element("div", "body-overall");
        const list = Dom.element("div", "body-regions");
        list.setAttribute("role", "list");
        for (const region of BodyHero.LIST_ORDER) {
            const row = this.row(region);
            this.map_rows.set(region, row);
            list.append(row.element);
        }
        side.append(head, this.overall, list, this.day.element);
        const stage = Dom.element("div", "body-stage");
        this.tip = Dom.element("div", "body-tip");
        this.tip.setAttribute("role", "status");
        stage.append(this.figure.element, this.tip);
        this.detail = Dom.element("aside", "body-detail");
        this.detail.setAttribute("aria-live", "polite");
        this.element.append(side, stage, this.detail);
        this.element.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Escape" && this.selected !== null) {
                this.select(null);
            }
        });
        window.addEventListener("pagehide", () => this.figure.dispose());
        this.figure.start(this.shape()).catch((err: unknown) => {
            console.error(err);
            this.element.classList.add("is-flat");
        });
    }

    /** Draw the day's scores. */
    render(): void {
        const report = this.board.body_scores;
        this.report = report;
        this.day.render();
        const figure = Dom.element("span", "headline-figure", report.overall === null ? BodyHero.NO_SCORE : String(report.overall));
        const unit = Dom.element("span", "headline-unit", report.overall === null ? "nothing logged" : "overall");
        const number = Dom.element("span", "headline-number");
        number.append(figure, unit);
        this.overall.replaceChildren(number);
        this.overall.title = report.is_in_progress ? "Today is still under way: today's meals are judged against targets prorated by the time of day." : "";
        const list_looks: RegionLook[] = [];
        for (const scored of report.list_regions) {
            list_looks.push({ region: scored.region, score: scored.score });
            const row = this.map_rows.get(scored.region);
            if (row === undefined) {
                continue;
            }
            row.score.textContent = scored.score === null ? BodyHero.NO_SCORE : String(scored.score);
            row.fill.style.transform = `scaleX(${(scored.score ?? 0) / BodyScores.SCORE_MAX})`;
            row.element.classList.toggle("is-low", scored.score !== null && scored.score < BodyHero.LOW_SCORE);
            row.element.classList.toggle("is-empty", scored.score === null);
            row.element.classList.toggle("is-selected", scored.region === this.selected);
            row.element.setAttribute("aria-pressed", String(scored.region === this.selected));
            row.element.title = scored.score === null ? `${scored.title}: nothing logged yet` : `${scored.title}: ${scored.score} of 100`;
        }
        this.figure.show(list_looks, this.selected);
        this.figure.reshape(this.shape()).catch((err: unknown) => console.error(err));
        this.draw_detail();
    }

    private shape(): BodyShape {
        return this.board.profile.sex ?? "neutral";
    }

    private row(region: BodyRegion): RegionRow {
        const element = Dom.element("button", "body-region");
        element.type = "button";
        element.setAttribute("role", "listitem");
        const name = Dom.element("span", "body-region-name", BodyHero.MAP_SHORT_TITLES[region]);
        const score = Dom.element("span", "body-region-score", BodyHero.NO_SCORE);
        const track = Dom.element("span", "body-region-track");
        const fill = Dom.element("span", "body-region-fill");
        track.append(fill);
        element.append(name, score, track);
        element.addEventListener("click", () => this.select(this.selected === region ? null : region));
        element.addEventListener("pointerenter", () => this.figure.preview(region));
        element.addEventListener("pointerleave", () => this.figure.preview(null));
        return { element, score, fill };
    }

    private region(region: BodyRegion): RegionScore | undefined {
        return this.report?.list_regions.find((scored: RegionScore) => scored.region === region);
    }

    private hover(region: BodyRegion | null, client_x: number, client_y: number): void {
        const scored = region === null ? undefined : this.region(region);
        if (region === null || scored === undefined) {
            this.tip.classList.remove("is-shown");
            return;
        }
        const bounds = this.element.querySelector(".body-stage")?.getBoundingClientRect();
        const name = Dom.element("span", "body-tip-name", BodyHero.MAP_SHORT_TITLES[region]);
        const score = Dom.element("span", "body-tip-score", scored.score === null ? BodyHero.NO_SCORE : String(scored.score));
        score.classList.toggle("is-low", scored.score !== null && scored.score < BodyHero.LOW_SCORE);
        this.tip.replaceChildren(name, score);
        if (bounds !== undefined) {
            this.tip.style.transform = `translate(${Math.round(client_x - bounds.left + 14)}px, ${Math.round(client_y - bounds.top - 14)}px)`;
        }
        this.tip.classList.add("is-shown");
    }

    private select(region: BodyRegion | null): void {
        this.selected = region;
        this.render();
    }

    private draw_detail(): void {
        const scored = this.selected === null ? undefined : this.region(this.selected);
        this.element.classList.toggle("has-detail", scored !== undefined);
        if (scored === undefined) {
            this.shown_detail = "";
            return;
        }
        const key = JSON.stringify(scored);
        if (key === this.shown_detail) {
            return;
        }
        const is_new_region = !this.shown_detail.includes(`"region":"${scored.region}"`);
        this.shown_detail = key;
        const head = Dom.element("div", "body-detail-head");
        const title = Dom.element("div", "body-detail-title");
        title.append(Dom.element("span", "body-detail-name", scored.title));
        const list_chips = Dom.element("span", "body-detail-chips");
        if (scored.is_estimated) {
            const chip = Dom.element("span", "body-chip", "Estimated");
            chip.title = BodyScores.HEART_ESTIMATE_NOTE;
            list_chips.append(chip);
        }
        if (scored.is_in_progress) {
            const chip = Dom.element("span", "body-chip", "Day under way");
            chip.title = "Today's meals are judged against targets prorated by the time of day.";
            list_chips.append(chip);
        }
        title.append(list_chips);
        const figure = Dom.element("span", "body-detail-score", scored.score === null ? BodyHero.NO_SCORE : String(scored.score));
        figure.classList.toggle("is-low", scored.score !== null && scored.score < BodyHero.LOW_SCORE);
        const close = Dom.icon_button(Icons.CLOSE, "Close");
        close.addEventListener("click", () => this.select(null));
        head.append(title, figure, close);
        const list = Dom.element("div", "body-contributors");
        for (const contributor of scored.list_contributors) {
            list.append(BodyHero.contributor(contributor));
        }
        const children: HTMLElement[] = [head];
        if (scored.is_estimated) {
            children.push(Dom.element("p", "body-detail-note", BodyScores.HEART_ESTIMATE_NOTE));
        }
        children.push(list);
        if (scored.suggestion !== null) {
            const suggestion = Dom.element("div", "body-suggestion");
            suggestion.append(Dom.icon(Icons.TREND_UP, "body-suggestion-icon"), Dom.element("span", "", scored.suggestion));
            children.push(suggestion);
        }
        const ask = Dom.element("button", "body-ask");
        ask.type = "button";
        ask.append(Dom.icon(Icons.HEALTH, "body-ask-icon"), Dom.element("span", "", "Ask the assistant"));
        ask.addEventListener("click", () => {
            this.assistant.discuss(this.prompt(scored)).catch((err: unknown) => {
                console.error(err);
                this.board.toast("The assistant could not be reached");
            });
        });
        children.push(ask);
        this.detail.replaceChildren(...children);
        if (is_new_region && !Dom.is_reduced_motion()) {
            this.detail.classList.remove("is-entering");
            void this.detail.offsetWidth;
            this.detail.classList.add("is-entering");
        }
    }

    private prompt(scored: RegionScore): string {
        const day = this.report?.date ?? this.board.today;
        const when = day === this.board.today ? "today" : `on ${HealthTime.day_title(day, new Date())} (${day})`;
        const what = scored.score === null ? "has no score" : `scores ${scored.score} of 100`;
        return `In Health, my ${scored.title.toLowerCase()} ${what} ${when}. Look at body_scores for that day and tell me what it rests on and the one thing to change first.`;
    }

    private static contributor(contributor: ScoreContributor): HTMLElement {
        const row = Dom.element("div", "body-contributor");
        row.classList.toggle("is-empty", contributor.score === null);
        row.classList.toggle("is-low", contributor.score !== null && contributor.score < BodyHero.LOW_SCORE);
        const top = Dom.element("div", "body-contributor-top");
        const name = Dom.element("span", "body-contributor-name", contributor.title);
        const weight = Dom.element("span", "body-contributor-weight", `${Math.round(contributor.weight * 100)}%`);
        weight.title = contributor.score === null
            ? "No data: its weight is shared among the others"
            : `Weighs ${Math.round(contributor.share * 100)}% of the region with what is logged`;
        const score = Dom.element("span", "body-contributor-score", contributor.score === null ? "—" : String(contributor.score));
        top.append(name, weight, score);
        const value = Dom.element("div", "body-contributor-value", contributor.value ?? contributor.note ?? "Not logged");
        if (contributor.fallback !== null) {
            const chip = Dom.element("span", "body-chip is-small", `Against ${contributor.fallback}`);
            chip.title = contributor.note ?? "";
            value.append(chip);
        }
        const track = Dom.element("div", "body-contributor-track");
        const fill = Dom.element("span", "body-contributor-fill");
        fill.style.transform = `scaleX(${(contributor.score ?? 0) / BodyScores.SCORE_MAX})`;
        track.append(fill);
        row.title = [contributor.source, contributor.note].filter((part: string | null) => part !== null).join("\n");
        row.append(top, value, track);
        return row;
    }
}
