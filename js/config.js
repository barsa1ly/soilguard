/* Settings for this copy of the app. Loaded first.
   name: the app's name in messages. live: the states a visitor can choose, search into and click; the others are
   left out of the state list. The code and the data keep every state either way. null = all 48 contiguous states and DC. */
window.WG = window.WG || {};
// reviewApi: the Field plan's shared review service (suggestions, the Reviewer's decisions, the approved values for everyone)
WG.config = { name: "SoilGuard", live: ["TX"], reviewApi: "https://fieldplan-review.fieldplan-tx.workers.dev", askApi: "https://ask-helper.fieldplan-tx.workers.dev" };
