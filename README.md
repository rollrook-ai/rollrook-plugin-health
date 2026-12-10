# rollrook-plugin-health

Health for RollRook: keep your training, sleep and meals in one place, by telling the assistant or by logging them on the page, and see each against your goals. Workouts are logged set by set from a library of 1,324 animated exercises named in English and Chinese, with progression and personal records; nights are drawn as a timeline from bed to waking; meals add up to calories and protein, carbohydrate and fat. It is for anyone who wants their health habits kept without typing everything in, and advice that rests on their own numbers. It installs from RollRook's plugin market as `rollrook.health`.

![The overview: the body scored region by region, today's targets and a week of training, sleep and food](screenshots/overview-light.png)

![The overview in the dark theme](screenshots/overview-dark.png)

![A day's workout, set by set, beside the history and records](screenshots/workout-light.png)

![A run logged by time and distance, with its pace](screenshots/cardio-light.png)

![The exercise library](screenshots/library-dark.png)

![A week of sleep as a timeline, and a night's log](screenshots/sleep-light.png)

![A week of calories by macronutrient, and a day's meals](screenshots/food-dark.png)

## Usage

The overview opens on a slowly turning body whose head, torso, heart, abdomen, arms and legs each score your sleep, meals and training from 0 to 100 against published guidelines; click a region for what its score rests on. [docs/body-scores.md](docs/body-scores.md) sets out the method.

Tell the assistant things like "bench 80kg 5x5, then pull-ups 3x8", "今天练腿：深蹲 100 5x5", "slept at 1, up at 7:30", "午饭鸡饭一份", or "how have I been sleeping before training days". Or open Health, pick a day and log a workout, a night or a meal. A meal can carry a photo, pasted with ⌘V, dropped or picked, and Estimate asks the assistant to fill in its foods, calories and macronutrients from it for you to check before saving. Goals for sleep, workouts a week, calories and protein, and the weight unit, are in Settings.

The plugin only asks to talk to the assistant. The exercise animations ship inside the plugin, so it works offline and loads nothing from the network.

To build it:

    npm install
    npm run dev          # the page in a browser, against the SDK's mock host and made-up demo data
    npm test
    npm run build        # dist/, the plugin folder RollRook loads
    npm run pack         # rollrook.health-1.1.0.rrplugin
    npm run screenshots  # screenshots/, rendered from the demo in a headless browser

It depends on [@rollrook-ai/sdk](https://github.com/rollrook-ai/rollrook-sdk) and its command line from npm. See the SDK's [protocol](https://github.com/rollrook-ai/rollrook-sdk/blob/main/docs/protocol.md) for how views and the assistant's tools work.

## Credits

- The 3D body: [MakeHuman](http://www.makehumancommunity.org)'s base mesh and macro targets, CC0.
- Exercise animations and images: © Gym visual — https://gymvisual.com/, at 180×180, as redistributed by exercises-dataset with Gym visual's permission.
- Exercise data: [exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset) by Hasan Emir Yıldırım, MIT.

See [NOTICE.md](NOTICE.md) for the terms.
