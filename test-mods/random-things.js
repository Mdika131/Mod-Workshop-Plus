/* Random Things, a test mod for the NaBlooLife Mod Workshop.
 *
 * Four harmless random events in the game's own event pool, written the way
 * the official templates do it (LordCrazyerOfLife/NaBlooLife-Mod-Toolkit,
 * templates/04-random-event.js): push event objects into EVENTS, register
 * through MOD_SOURCES so the loader can toggle it off, apply effects with
 * fx(). Nothing here touches the save.
 */
(() => {
  "use strict";
  const ID = "random-things";

  const MY_EVENTS = [
    {
      min: 6, max: 95, kind: "Random Things", key: `${ID}:rock`,
      make() {
        return {
          who: "You", av: "1f9d1", icon: "1faa8",
          title: "A Very Good Rock",
          desc: `You found a rock. It has a face. ${rint(2, 40)} people agree it is a good rock.`,
          choices: [
            ["Keep it", () => fx({ Happiness: rint(3, 9) }, "I kept the rock.")],
            ["Throw it back", () => fx({}, "I threw the rock back. It understood.")],
          ],
        };
      },
    },
    {
      min: 10, max: 95, kind: "Random Things", key: `${ID}:wallet`,
      make() {
        const amount = rint(20, 400);
        return {
          who: "A stranger", av: "1f9d1", icon: "1f45b",
          title: "Lost Wallet",
          desc: `You found a wallet with ${usd(amount)} in it and a photo of a very serious dog.`,
          choices: [
            ["Return it", () => fx({ Happiness: 8 }, "I returned the wallet to the serious dog's owner.")],
            ["Keep the money", () => fx({ money: amount, Happiness: -5 }, "I kept the cash.")],
          ],
        };
      },
    },
    {
      min: 18, max: 95, kind: "Random Things", key: `${ID}:bird`,
      make() {
        return {
          who: "A bird", av: "1f426", icon: "1f426",
          title: "A Bird Knows",
          desc: "A bird holds your gaze for slightly too long. It definitely knows something.",
          choices: [
            ["Stare back", () => fx({ Smarts: rint(2, 10), Happiness: 3 }, "I stared back. The bird blinked first.")],
            ["Look away", () => fx({}, "I looked away. A mistake, probably.")],
          ],
        };
      },
    },
    {
      min: 25, max: 95, kind: "Random Things", key: `${ID}:letter`,
      make() {
        return {
          who: "The tax office", av: "1f4e8", icon: "1f4e8",
          title: "A Concerning Letter",
          desc: `A letter arrives. It is from the tax office. It is ${rint(3, 900)} pages long and one page is just a drawing of an eye.`,
          choices: [
            ["Read all of it", () => fx({ Smarts: 5, Happiness: -4 }, "I read every page. I regret this.")],
            ["Bin it", () => fx({ Happiness: 2 }, "I binned it. Live dangerously.")],
          ],
        };
      },
    },
  ];

  const mod = {
    on() {
      if (typeof EVENTS === "undefined") return void console.warn(`[${ID}] event list not ready`);
      MY_EVENTS.forEach((e) => EVENTS.includes(e) || EVENTS.push(e));
    },
    off() {
      MY_EVENTS.forEach((e) => {
        const i = EVENTS.indexOf(e);
        if (i >= 0) EVENTS.splice(i, 1);
      });
    },
  };

  if (!(window.MOD_SOURCES && MOD_SOURCES.register(mod))) mod.on();
})();