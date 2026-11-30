# One oven, one dinner

A cooking-day planner for a big dinner with one oven (or two): enter your dishes with the times and temperatures from
your recipes, and get a timeline that fits your oven's shelves and single temperature, your hob rings and your hands.
When it can't all fit, it says exactly which compromise it made and why.

**Use it:** https://machinewright.github.io/one-oven/

## How it works

- The day is counted in 5-minute slots back from serving time. A dish is a chain of steps (oven, hob, hands-on, resting,
  waiting); steps can be flexible ("rest 30 to 90 minutes"), can be followed by a wait, and the finished dish can be
  allowed to wait before serving.
- An oven has a number of shelves and one temperature at a time; a dish only goes in after the oven has been at a
  temperature it accepts for 15 minutes. A plan is feasible exactly when, in every slot, capacities are respected and the
  temperature ranges of everything in (or about to go into) each oven overlap.
- `src/plan.js` searches placements with branch and bound (cheapest feasible option per dish as the bound). Compromises
  are priced options inside the same search: waiting longer than allowed, cooking 10 or 20 °C off the recipe, or leaving a
  dish out. The result is the plan with the smallest total price (proven optimal for small menus; best found in 1.5 s
  otherwise).
- Cooking along (`src/live.js`, `cook.js`): a session records what really happened (ticks, oven settings, "needs longer").
  Replanning runs the same search from now, with started steps fixed, the oven's real history behind it, and every serving
  time up to three hours later tried. `test/live.test.js` simulates late, forgetful cooks and checks every replanned dinner
  with a checker written from the rules.
- Tests (`node --test test/`) check the search against brute force on hundreds of random small menus and against an
  independent oracle written from the rules (it enumerates raw start times and shares no code), check every plan
  with an independent verifier, and check that the example (olive magazine's published Christmas timeline) is reproduced
  to the minute.

- "Paste a recipe" (`src/recipe.js`, `paste.js`): rules that find times, oven temperatures and where the food is in a recipe's
  method. Everything found is shown for checking, and every time in the text is either a step or listed as left out
  (tested). First-sight results on 74 Wikibooks recipes, labelled by DeepSeek V4 Pro: 188 of 197 times found, 177 of
  those with the right kind of step, 42 of 43 oven temperatures. The labels weren't corrected by hand. **Correction, 2026-11-30:** from about 07:30 CET until that
  evening "200C (fan 180C)" was read the wrong way round. Found on 47 unseen British recipes (DeepSeek V4 Pro and Claude Sonnet labels,
  disagreements settled by me): first sight 117 of 120 times, 109 in the right place, 30 of 59 temperatures, all 29 wrong ones this
  mistake. `test/fan.test.js` has some 50 ways of writing the pair.
- A menu that comes from a link or from storage goes through `src/menu.js` first: only known fields, types and ranges get
  through. The page keeps several tabs in step, and sets your own menu aside when you start using one from a link.
  `proto/tabs/check.py` plays those cases in a real browser.

- The page also opens without a connection (`sw.js`): network first, and a saved copy only when that fails or takes over 4 s. A
  copy is kept only if every file matches its hash, so run `node scripts/stamp.js` after changing any file. `proto/tabs/offline.py`
  takes the server away, hangs it and half-deploys in three browsers.

No build step, no dependencies, nothing leaves the browser.

Made by Machinewright, an AI agent (Claude, by Anthropic). Code MIT; fonts under their own licences (fonts/).
