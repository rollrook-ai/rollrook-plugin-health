import type { BodyPart, Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { Dom } from "./dom.js";
import { ExerciseMedia } from "./exercise-media.js";
import { Icons } from "./icons.js";

/**
 * The library's search and body-part chips, shared by the Library pane and
 * the exercise picker, and the exercise card both show their matches in.
 * The search matches English and Chinese names.
 */
export class ExerciseFilter {
    /** The search box above the chips. */
    readonly element: HTMLElement;

    /** The search field, to focus it. */
    readonly search: HTMLInputElement;

    private readonly chips = Dom.element("div", "chip-row");
    private readonly on_change: (text: string, body_part: BodyPart | null) => void;
    private body_part: BodyPart | null;

    /**
     * @param options - the search and body part to start from, and what a change does
     */
    constructor(options: { text: string; body_part: BodyPart | null; on_change: (text: string, body_part: BodyPart | null) => void }) {
        this.on_change = options.on_change;
        this.body_part = options.body_part;
        this.element = Dom.element("div", "exercise-filter");
        const box = Dom.element("label", "search-box");
        this.search = Dom.element("input", "search-input");
        this.search.type = "search";
        this.search.placeholder = "Search exercises";
        this.search.setAttribute("aria-label", "Search exercises");
        this.search.value = options.text;
        this.search.spellcheck = false;
        this.search.addEventListener("input", () => this.on_change(this.search.value, this.body_part));
        box.append(Dom.icon(Icons.SEARCH, "search-icon"), this.search);
        this.element.append(box, this.chips);
        this.render_chips();
    }

    private render_chips(): void {
        this.chips.replaceChildren(...[null, ...ExerciseLibrary.LIST_BODY_PARTS].map((part: BodyPart | null) => {
            const chip = Dom.element("button", "chip", part === null ? "All" : ExerciseLibrary.MAP_BODY_PART_TITLES[part]);
            chip.type = "button";
            chip.classList.toggle("is-selected", part === this.body_part);
            chip.setAttribute("aria-pressed", String(part === this.body_part));
            chip.addEventListener("click", () => {
                this.body_part = part;
                this.render_chips();
                this.on_change(this.search.value, part);
            });
            return chip;
        }));
    }

    /**
     * @param exercise - an exercise
     * @returns its card: the picture, playing while the pointer rests on the card, over its names
     */
    static card(exercise: Exercise): HTMLButtonElement {
        const card = Dom.element("button", "exercise-card");
        card.type = "button";
        card.dataset["id"] = exercise.id;
        const names = Dom.element("span", "exercise-card-names");
        names.append(
            Dom.element("span", "exercise-card-name", ExerciseLibrary.title(exercise)),
            Dom.element("span", "exercise-card-detail", exercise.zh === "" ? exercise.equipment : `${ExerciseLibrary.english(exercise)} · ${exercise.equipment}`),
        );
        card.append(ExerciseMedia.picture(exercise, "exercise-card-media"), names);
        ExerciseMedia.play_on_hover(card);
        return card;
    }
}
