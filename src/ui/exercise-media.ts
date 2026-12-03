import type { Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";

/**
 * Exercise pictures that move while they are on screen: each starts as its
 * still, lazily loaded, and one shared observer swaps in the animation as
 * it enters the viewport and back to the still as it leaves, so only the
 * cards in view are ever decoding an animation.
 */
export class ExerciseMedia {
    /** How far outside the viewport a card starts animating, so it moves as it scrolls in. */
    static readonly ROOT_MARGIN = "120px 0px";

    private static observer: IntersectionObserver | undefined = undefined;

    private static readonly set_watched = new Set<HTMLImageElement>();

    /**
     * @param exercise - an exercise
     * @param class_name - the picture's classes
     * @returns its picture, animating while on screen, or a dumbbell for one the user added
     */
    static picture(exercise: Exercise, class_name: string): HTMLElement {
        const media = ExerciseLibrary.media(exercise);
        const holder = Dom.element("span", `${class_name} exercise-media`);
        if (media === undefined) {
            holder.classList.add("is-custom");
            holder.append(Dom.icon(Icons.DUMBBELL, "media-icon"));
            return holder;
        }
        const image = Dom.element("img");
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
        image.draggable = false;
        image.dataset["still"] = media.thumb;
        image.dataset["animation"] = media.animation;
        image.src = media.thumb;
        image.addEventListener("load", () => holder.classList.add("is-loaded"));
        holder.append(image);
        if (!Dom.is_reduced_motion()) {
            ExerciseMedia.watcher().observe(image);
            ExerciseMedia.set_watched.add(image);
        }
        return holder;
    }

    private static watcher(): IntersectionObserver {
        ExerciseMedia.observer ??= new IntersectionObserver(
            (list_entries: IntersectionObserverEntry[]) => ExerciseMedia.swap(list_entries),
            { rootMargin: ExerciseMedia.ROOT_MARGIN },
        );
        return ExerciseMedia.observer;
    }

    private static swap(list_entries: readonly IntersectionObserverEntry[]): void {
        for (const entry of list_entries) {
            const image = entry.target;
            if (!(image instanceof HTMLImageElement)) {
                continue;
            }
            const wanted = entry.isIntersecting ? image.dataset["animation"] : image.dataset["still"];
            if (wanted !== undefined && image.getAttribute("src") !== wanted) {
                image.src = wanted;
            }
        }
    }

    /** Stop watching pictures that left the page; the page calls it after each redraw. */
    static prune(): void {
        for (const image of ExerciseMedia.set_watched) {
            if (!image.isConnected) {
                ExerciseMedia.observer?.unobserve(image);
                ExerciseMedia.set_watched.delete(image);
            }
        }
    }
}
