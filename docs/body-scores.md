# Body scores

The overview opens on a 3D body. Six regions each carry a score from 0 to 100 for the day picked under the list: head, chest, back and shoulders (the torso), heart, abdomen, arms and legs. The scores come from what the user logged (sleep, meals, training) measured against published guidelines, not against the user's own goals. The goals stand in only where a guideline cannot be computed, and the breakdown says so. The code is `src/body-scores.ts`; every constant there carries a doc comment naming its source, and `test/body-scores.test.ts` covers each curve's breakpoints, the redistribution, today's prorating and each fallback. The assistant reads the same numbers through the `body_scores` tool.

## How a score is made

- Each region is a weighted sum of **contributors**. Each contributor is scored 0 to 100 on a piecewise-linear curve that stays flat beyond its ends.
- **Missing data is not zero.** A contributor with no data shows "—", and its weight is shared among the region's other contributors in proportion to their weights. A region where no contributor has data shows no score.
- For the training regions and the heart's training contributors, "data" means any workout logged in the 28 days up to the day. A user who logs workouts but never trains their arms scores 0 sets for arms; a user who logs no workouts at all has no arms score.
- **Overall** is the weighted mean of the regions with a score: head 20%, heart 20%, abdomen 20%, torso 14%, legs 14%, arms 12%.
- Each region names one **suggestion**: the suggestion of the contributor that costs it the most points (its share × (100 − score)).
- **Windows.** Sleep looks at the night that ended on the day and the 7 nights before it; regularity looks at the last 7. Training looks at the 7 days ending on the day, and 28 days for trends. Nutrition looks at the day alone.
- **Today is in progress.** Energy and protein are judged against targets prorated by the time of day, rising from nothing at 07:00 to the whole day at 21:00. A shortfall is measured against the prorated target and an excess against the whole day's, both as a share of the whole day's target. Protein spread expects 3 good meals × that same fraction, at least 1. The last meal is judged only once the day is over.

## Head: sleep and recovery

| Contributor | Weight | Measure | Curve | Source |
|---|---|---|---|---|
| Duration | 40% | Mean time asleep over the window | 0 at ≤ 4 h, 100 from 7 h to 9.5 h, easing to 60 at 12 h | Watson et al. 2015, AASM and SRS consensus, *SLEEP*: adults need 7 h or more |
| Regularity | 30% | Standard deviation of mid-sleep over the last 7 nights (3 nights or more with bed and wake times) | 100 at ≤ 30 min, 0 at ≥ 120 min | Phillips et al. 2017, Sleep Regularity Index; Windred et al. 2024, *SLEEP*: regularity predicts mortality better than duration |
| Timing | 15% | Mean mid-sleep, minutes outside 02:00–04:00 | 100 inside, 0 at 4 h outside | Roenneberg et al. 2007, mid-sleep and chronotype |
| Self-rated quality | 15% | Mean of the nights' 1–5 ratings | 1 → 0, 5 → 100, linear | Buysse et al. 1989, PSQI subjective sleep quality |

Mid-sleep is halfway between bed and wake time, measured from 18:00 on the evening before.

## Abdomen: nutrition and metabolism

| Contributor | Weight | Measure | Curve | Source |
|---|---|---|---|---|
| Energy | 35% | Intake against estimated needs | 100 within ±10%, 0 beyond ±30% | Mifflin et al. 1990 resting energy × FAO/WHO/UNU 2004 activity factor |
| Protein | 35% | Intake against 1.6 g per kg of body weight | 0 at half the target, 100 at the target or above | Morton et al. 2018 meta-analysis, *Br J Sports Med* |
| Protein spread | 15% | Meals with at least 0.3 g per kg of protein, against 3 | 3 or more → 100, proportional below | Schoenfeld and Aragon 2018, *JISSN*: 0.3–0.4 g/kg in each of 3–4 meals |
| Last meal | 15% | Time from the end of the last meal (its time + 20 min) to that night's bedtime | 0 at ≤ 1 h, 100 at ≥ 3 h | Late-eating literature: finish 3 h or more before bed |

- **Needs** are Mifflin–St Jeor resting energy (10 × kg + 6.25 × cm − 5 × years, + 5 for men or − 161 for women) times an activity factor taken from the days with a workout logged in the 7 days up to the day: 0 days 1.2, 1–2 days 1.375, 3–5 days 1.55, 6 or more 1.725.
- **Body weight** is the latest weight logged on or before the day, else the body weight in Settings.

**Fallbacks**, each named in the breakdown:

- Energy without height, age, sex or weight is judged against the calorie goal; with no goal either, it has no data.
- Protein without a weight is judged against the protein goal; with no goal either, it has no data.
- Protein spread without a weight uses a quarter of the protein goal per meal, else 25 g per meal (Moore et al. 2009).
- Last meal without that night's bedtime uses the average bedtime of the window.

Height, age, sex and body weight are plugin settings, unset by default.

## Torso, arms and legs: resistance training

Each region's exercises are the library's by `body_part`:

| Region | Body parts | Muscle groups |
|---|---|---|
| Torso | chest, back, shoulders | 3, each scored for hard sets and averaged |
| Arms | upper arms, lower arms | 1 |
| Legs | upper legs, lower legs | 1 |

Core (`waist`) work does not count towards a region. Arm sets count direct arm work only, not the arms' share of presses and rows.

| Contributor | Weight (legs) | Measure | Curve | Source |
|---|---|---|---|---|
| Weekly hard sets | 50% (40%) | Hard sets per muscle group in the last 7 days | 0 at 0, 100 from 10 to 25, 50 at 40 | Schoenfeld et al. 2017 dose–response; Pelland et al. 2024 meta-analysis: 10–20 hard sets per muscle group a week |
| Recovery spacing | 25% (20%) | 25 points off for each pair of hard sessions under 48 h apart in the week; points off for days since last trained | 0 off up to 7 days, all off at 14 | ACSM 2009 progression position stand |
| Progression | 25% (20%) | Mean change of each lift's best estimated 1RM (Epley, sets of 12 reps or fewer) from the first half of the 28 days to the second | 0 at −5%, 50 flat, 100 at +2.5% | Epley; ACSM 2009 progressive overload |
| Acute:chronic load (legs only) | (20%) | Leg hard sets in the last 7 days over the weekly average of the 28 days before | 0 at 0.3, 100 from 0.8 to 1.3, 0 at 2.0 | Gabbett 2016, *Br J Sports Med* |

- A **hard set** is a work set with reps in reserve of 3 or fewer, or none said. Warm-ups never count.
- A hard session is one with at least one hard set for the region. Its time is the workout's start, or noon when not said.

## Heart: cardiorespiratory, indirect

**The heart score is estimated.** It rests on aerobic training and sleep, because the plugin has no heart-rate data; the breakdown marks it "Estimated" and says so.

| Contributor | Weight | Measure | Curve | Source |
|---|---|---|---|---|
| Aerobic minutes | 60% | Moderate-equivalent minutes in the last 7 days (a vigorous minute counts two) | 0 at 0, 100 at 150 or more | WHO 2020 guidelines: 150–300 min moderate or 75–150 min vigorous a week |
| Average sleep | 20% | Mean time asleep over the last 7 nights | The head's duration curve | Watson et al. 2015 |
| Strength days | 20% | Days with a hard set of a non-cardio exercise in the last 7 days | 0 at 0, 100 at 2 or more | WHO 2020 guidelines: muscle-strengthening on 2 or more days a week |

**Minutes** of the library's cardio exercises (`body_part` cardio) are worked out as follows:

- A cardio set logged with its time counts that time.
- A set without one, as every set was before sets carried a time and distance, is estimated. A workout with a duration gives it its share of the time left after the timed sets, by its share of the workout's untimed work sets; a workout of cardio alone gives it all.
- An untimed set in a workout without a duration is estimated conservatively: 5 minutes per set of steady cardio (runs, rides, the elliptical, the stepmill, incline walking), 1 minute per set of a drill (burpees, jumps, mountain climbers).
- Runs, jump rope, burpees, jumps and similar count as vigorous; walking, cycling at an easy pace, the elliptical and the rest count as moderate. The two lists are `SET_VIGOROUS_CARDIO` and `SET_STEADY_CARDIO` in the code.

## The figure

The body is MakeHuman's CC0 base mesh, shaped by its CC0 macro targets and built by `scripts/body-model.mjs` into one file per body under `public/models/`:

- `body-female.glb` and `body-male.glb` follow the "Sex, for energy needs" setting; `body-neutral.glb`, halfway between them, shows while it is unset. Each body is MakeHuman's young adult, the three ethnic targets in equal parts, and the male one takes a little of the muscle target. Only the body in use is loaded, and it is swapped when the setting changes.
- The script tags each vertex with a region by anatomical bounds taken from MakeHuman's joint markers, moved by the same targets so each body is tagged on its own joints:
  - the arms: a capsule along the shoulder–elbow–wrist line, past the deltoid, and the hands;
  - the legs: below the inguinal line;
  - the head: above the neck's base;
  - the abdomen: below the lowest ribs;
  - the torso: the rest.
- The tags are blended three rings across each border.
- The heart is the plugin's own model, a smooth union of the two ventricles tapering to the apex with the groove between them, the atria and right auricle, the aortic arch with its three branches and the descending aorta, the pulmonary trunk dividing in two, the venae cavae and the pulmonary veins. It is extracted from that signed distance on a 4 mm grid and sits behind the sternum, a little to the left of the midline. The skin thins in a soft window wherever it lies between the eye and the heart, so the heart reads through a solid chest from any angle.
- A region's light follows its score raised to the power 1.6, so 40 and 97 sit far apart: a low region is a faint, nearly clear outline, a high one solid with a stronger rim. Below 40 it takes on a cool red, deeper the lower it is, and a region without data stays neutral.
- The files are quantized but not meshopt- or Draco-compressed, because both decoders need WebAssembly, which RollRook's content security policy for plugins does not allow. Each is about 520 KB, 290 KB gzipped.

The figure keeps its cost low:

- It draws at most 30 frames a second, and only while it shows and something moves.
- It pauses turning while dragged or pointed at, and does not turn at all under reduced motion.
- It asks for a low-power GPU, and stops entirely while the page or the overview is hidden.
- It releases its WebGL context when the page goes away.

## Future

- **Apple Health.** Importing an Apple Health export would make two scores direct rather than estimated:
  - resting heart rate and heart-rate variability for the heart;
  - steps and walking for the legs and the aerobic minutes.
- **Other measures** a later version could add: logging body weight from the page, and VO₂max where a watch provides it.
