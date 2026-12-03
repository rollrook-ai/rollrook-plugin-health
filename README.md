# rollrook-plugin-workout

Workout for RollRook: log training by telling the assistant what you did, or in a set table, and see volume, records, the muscles you worked and your body weight drawn as charts by week, month and year. It comes with a library of 1,324 exercises, each with an animation, steps and its muscles named in English and Chinese, and templates to start a workout from. It is for anyone who lifts and wants their training kept without typing every set in. It installs from RollRook's plugin market as `rollrook.workout`.

![The overview of a month](screenshots/overview-light.png)

![The overview in the dark theme](screenshots/overview-dark.png)

![A workout open, its sets by exercise](screenshots/workout-dark.png)

![The exercise library, one exercise open with its history](screenshots/exercises-light.png)

![The templates](screenshots/templates-dark.png)

<p>
  <img src="screenshots/dock-light.png" alt="The dock" width="300">
  <img src="screenshots/dock-dark.png" alt="The dock in the dark theme" width="300">
</p>

## Usage

Tell the assistant things like "bench 80kg 5x5, then pull-ups 3x8", "今天练腿：深蹲 100 5x5，腿举 3x12", "add three sets of curls to today's workout", "how is my squat going" or "I weighed 72.4 this morning". Or press Workout, pick exercises and fill in the sets, or start one from a template. Weights show in kilograms or pounds, as chosen in Settings.

The plugin only asks to talk to the assistant. The exercise animations ship inside the plugin, so it works offline and loads nothing from the network.

To build it:

    npm install
    npm run dev          # the views in a browser, against the SDK's mock host and made-up demo training
    npm test
    npm run build        # dist/, the plugin folder RollRook loads
    npm run pack         # rollrook.workout-1.0.0.rrplugin
    npm run screenshots  # screenshots/, rendered from the demo in a headless browser

It depends on [@rollrook-ai/sdk](https://github.com/rollrook-ai/rollrook-sdk) and its command line from npm. See the SDK's [protocol](https://github.com/rollrook-ai/rollrook-sdk/blob/main/docs/protocol.md) for how views and the assistant's tools work.

## Credits

- Exercise animations and images: © Gym visual — https://gymvisual.com/, at 180×180, as redistributed by exercises-dataset with Gym visual's permission.
- Exercise data: [exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset) by Hasan Emir Yıldırım, MIT.
- Body figures: [react-native-body-highlighter](https://github.com/HichamELBSI/react-native-body-highlighter) by ELABBASSI Hicham, MIT.

See [NOTICE.md](NOTICE.md) for the terms.
