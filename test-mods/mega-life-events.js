/* Mega Life Events, 62 random life events for NaBlooLife Overhaul.
 *
 * Five themed packs in one file: Small Joys, Awkward Moments, Road Trip,
 * Office Politics and Later Life. Each event is a plain object pushed into the
 * game's EVENTS pool with a unique "mega:" key, so the game's own seen-event
 * system makes each one happen at most once per life. Effects go through fx()
 * (stats and money) and say() is never used directly: fx() writes the log line
 * for us. No save internals, no network calls, no styles, no game functions are
 * replaced.
 *
 * Install: add this file in Main Menu -> Custom Mod Sources (Overhaul build).
 * It registers with MOD_SOURCES, so it can be switched off at any time and all
 * of its events are removed again.
 */
(() => {
  "use strict";

  const ID = "mega-life-events";

  // A choice is [label, fn]. fx() applies money/stats and returns the log line.
  const C = (label, stats, msg) => [label, () => fx(stats, msg)];
  const E = (id, min, max, card) => ({
    id,
    min,
    max,
    key: `${ID}:${id}`,
    make: () => (typeof card === "function" ? card() : card),
  });
  const card = (who, av, icon, title, desc, choices, extra = {}) => ({
    who,
    av,
    icon,
    title,
    desc,
    choices,
    ...extra,
  });

  const PACKS = [
    {
      name: "Small Joys",
      events: [
        E("good-song", 5, 90, () =>
          card("You", "1f60a", "1f3b6", "A Good Song", "A song you love comes on somewhere nearby.", [
            C("Dance where you are", { Happiness: 6, Looks: 1 }, "I danced where I was to a song I loved."),
            C("Just hum along", { Happiness: 3 }, "I hummed along to a song I loved."),
          ]),
        ),
        E("free-coffee", 16, 95, () => {
          const n = rint(3, 12);
          return card("A barista", "1f9d1", "1f375", "Wrong Order", `The barista hands you someone else's coffee and smiles. It is yours now. (Worth ${usd(n)}.)`, [
            C("Take it and smile", { Happiness: 4 }, "I got a free coffee by accident and did not complain."),
            C("Ask for my own", { Smarts: 2, Happiness: -1 }, "I asked for my own drink and got it."),
          ]);
        }),
        E("kind-stranger", 8, 95, () =>
          card("A stranger", "1f9d1", "1f4d6", "Dropped Papers", "Someone drops a stack of papers right in front of you.", [
            C("Help pick them up", { Happiness: 5 }, "I helped a stranger pick up their papers."),
            C("Step over them", { Smarts: 1, Happiness: -2 }, "I stepped over a stranger's papers."),
          ]),
        ),
        E("workshop-day", 12, 95, () => {
          const n = rint(20, 120);
          return card("You", "1f389", "1f9e9", "Workshop Day", `The community workshop just published a new version. A popup asks if you want the update. (The popup is worth ${usd(n)} in good mood.)`, [
            C("Take the update", { Happiness: 8, Smarts: 2 }, "I took the workshop update and felt very modern."),
            C("Read the changelog first", { Smarts: 5, Happiness: 2 }, "I read the changelog before updating the workshop."),
          ]);
        }),
        E("perfect-sandwich", 10, 90, () =>
          card("You", "1f60b", "1f96a", "The Perfect Sandwich", "You bite into a sandwich that is, somehow, exactly right.", [
            C("Eat every bite", { Happiness: 4, Health: 2 }, "I ate the best sandwich of my life."),
            C("Share it", { Happiness: 6 }, "I shared my perfect sandwich and felt better for it."),
          ]),
        ),
        E("golden-hour", 12, 95, () =>
          card("You", "1f31e", "1f305", "Golden Hour", "The light outside turns that particular colour that makes everything look fine.", [
            C("Sit and watch", { Happiness: 6 }, "I sat and watched the light change."),
            C("Take a mental note", { Happiness: 2, Smarts: 2 }, "I made a point of remembering that light."),
          ]),
        ),
        E("old-photo", 18, 100, () =>
          card("You", "1f4f7", "1f5bc", "An Old Photo", "You find a photograph of yourself at an age you barely remember.", [
            C("Smile at it", { Happiness: 4 }, "I smiled at an old photograph of myself."),
            C("Put it back", { Happiness: 1 }, "I put the old photograph back where I found it."),
          ]),
        ),
        E("lucky-coin", 6, 90, () => {
          const n = rint(1, 5);
          return card("You", "1f941", "1fa99", "A Lucky Coin", `A coin on the pavement has the year you were born on it. It is worth ${usd(n)}, maybe.`, [
            C("Keep it", { Happiness: 3, Smarts: 1 }, "I kept a coin from my birth year."),
            C("Spend it", { money: n }, `I spent a coin from my birth year on nothing in particular.`),
          ]);
        }),
        E("warm-blanket", 4, 95, () =>
          card("You", "1f32b", "1f6cb", "Rainy Day", "Rain is beating on the window and your blanket is exactly the right weight.", [
            C("Stay in", { Happiness: 5, Health: 1 }, "I stayed in on a rainy day and did not feel bad about it."),
            C("Go out anyway", { Happiness: 2, Health: -2 }, "I went out in the rain and came back chilled."),
          ]),
        ),
        E("compliment", 14, 90, () =>
          card("A stranger", "1f9d1", "1f4ac", "A Nice Thing", "Someone says something kind about you and then walks away before you can answer.", [
            C("Take it in", { Happiness: 5 }, "I let kind words from a stranger actually land."),
            C("Doubt it", { Happiness: -1, Smarts: 1 }, "I decided the stranger was being polite."),
          ]),
        ),
        E("good-dream", 8, 95, () =>
          card("You", "1f634", "1f4a4", "A Good Dream", "You wake up from a dream you would like to go back to.", [
            C("Hold on to it", { Happiness: 5 }, "I held on to a good dream for a while."),
            C("Let it fade", { Happiness: 1 }, "I let a good dream fade away."),
          ]),
        ),
        E("wildflowers", 10, 95, () =>
          card("You", "1f331", "1f33c", "Wildflowers", "A patch of wildflowers is growing where nobody asked it to.", [
            C("Pick a few", { Happiness: 4 }, "I picked a few wildflowers."),
            C("Leave them", { Happiness: 2, Smarts: 1 }, "I left the wildflowers where they were."),
          ]),
        ),
        E("quiet-morning", 20, 100, () =>
          card("You", "1f305", "1f4f1", "A Quiet Morning", "For once, nothing is making a noise and nobody needs anything.", [
            C("Sleep a little longer", { Happiness: 2, Health: 4 }, "I slept in on a quiet morning."),
            C("Get up early", { Health: 2, Smarts: 2 }, "I got up early and enjoyed the quiet."),
          ]),
        ),
      ],
    },

    {
      name: "Awkward Moments",
      events: [
        E("wrong-name", 10, 40, () =>
          card("Someone", "1f9d1", "1f4ac", "The Wrong Name", "Someone greets you with a name that is definitely not yours.", [
            C("Correct them", { Smarts: 2 }, "I corrected someone who used the wrong name."),
            C("Play along", { Happiness: -3, Smarts: 1 }, "I let someone call me by the wrong name."),
          ]),
        ),
        E("wrong-wave", 8, 60, () =>
          card("You", "1f44b", "1f9d1", "The Wave", "You wave enthusiastically at someone who was not waving at you.", [
            C("Keep walking", { Happiness: -3 }, "I waved at a stranger and kept walking."),
            C("Pretend to stretch", { Happiness: -2, Looks: 1 }, "I pretended my wave was a stretch."),
          ]),
        ),
        E("wrong-laugh", 12, 50, () =>
          card("You", "1f602", "1f62d", "The Wrong Laugh", "You laugh at exactly the wrong moment, and the room goes quiet.", [
            C("Apologise", { Happiness: -2, Smarts: 1 }, "I apologised for laughing at the wrong moment."),
            C("Lean into it", { Happiness: 3, Smarts: -2 }, "I kept laughing and made it worse."),
          ]),
        ),
        E("push-door", 12, 80, () =>
          card("You", "1f612", "1f6aa", "The Door", "You pull a door marked PUSH with complete confidence.", [
            C("Shrug it off", { Happiness: 1 }, "I pulled a push door and shrugged it off."),
            C("Check nobody saw", { Smarts: 1, Happiness: -1 }, "I checked to see if anyone had seen me pull a push door."),
          ]),
        ),
        E("wrong-note", 16, 70, () =>
          card("You", "1f4dd", "1f4e7", "The Wrong Note", "A grumble you meant to keep to yourself goes to the wrong person.", [
            C("Apologise at once", { Happiness: -2, Smarts: 2 }, "I apologised for sending a grumble to the wrong person."),
            C("Blame the messenger", { Happiness: 1, Smarts: -1 }, "I blamed the messenger for my own grumble."),
          ]),
        ),
        E("forgotten-name", 18, 80, () =>
          card("You", "1f9e0", "1f464", "Name Escapes Me", "You are introduced to someone and their name is gone before you can say it.", [
            C("Ask them again", { Smarts: 2 }, "I asked someone to repeat their name."),
            C("Avoid using it", { Happiness: -2 }, "I spent the whole conversation avoiding someone's name."),
          ]),
        ),
        E("double-greeting", 14, 70, () =>
          card("You", "1f60e", "1f44b", "Hello Again", "You greet the same person a second time, three seconds after the first.", [
            C("Laugh it off", { Happiness: 2 }, "I laughed off greeting the same person twice."),
            C("Leave quickly", { Happiness: -2 }, "I left quickly after greeting the same person twice."),
          ]),
        ),
        E("wrong-seat", 16, 70, () =>
          card("You", "1f4cc", "1f4ba", "Reserved", "You sit down in a seat that has somebody's name on it.", [
            C("Move immediately", { Smarts: 2 }, "I moved out of a seat that was not mine."),
            C("Stay put", { Happiness: -3 }, "I stayed in a seat that was not mine."),
          ]),
        ),
        E("overheard", 12, 80, () =>
          card("You", "1f469", "1f4a5", "Overheard", "You hear people talking about you from the next table.", [
            C("Pretend not to hear", { Happiness: 1, Smarts: 2 }, "I pretended not to hear people talking about me."),
            C("Confront them", { Happiness: -4, Smarts: 1 }, "I asked them if they were talking about me."),
          ]),
        ),
        E("ugly-gift", 8, 70, () =>
          card("A relative", "1f381", "1f620", "An Interesting Gift", "You are handed a gift that is, without question, terrible.", [
            C("Say thank you", { Happiness: 1, Smarts: 2 }, "I thanked someone for a gift I did not like."),
            C("Be honest", { Happiness: -2, Smarts: 1 }, "I told the truth about a terrible gift."),
          ]),
        ),
        E("silence", 15, 80, () =>
          card("You", "1f642", "1f37d", "A Long Silence", "A conversation at the table has stopped completely and everyone is looking at you.", [
            C("Tell a story", { Happiness: 3, Smarts: 1 }, "I broke a long silence with a story."),
            C("Say nothing", { Happiness: -1 }, "I let the long silence stay long."),
          ]),
        ),
        E("almost-hug", 16, 80, () =>
          card("You", "1f917", "1f91d", "Almost a Hug", "You go in for a hug and get a firm handshake instead.", [
            C("Laugh about it", { Happiness: 2 }, "I laughed off an almost-hug."),
            C("Act natural", { Happiness: -2 }, "I acted as if the almost-hug had never happened."),
          ]),
        ),
      ],
    },

    {
      name: "Road Trip",
      events: [
        E("flat-tire", 18, 80, () => {
          const n = rint(40, 180);
          return card("You", "1f694", "1f6e1", "Flat Tire", `A tire gives up in the middle of nowhere. A mechanic would charge ${usd(n)}.`, [
            C("Change it myself", { Health: -3, Smarts: 3 }, "I changed a flat tire myself and earned it."),
            C("Call for help", { money: -n, Happiness: 1 }, `I paid ${usd(n)} to get a flat tire changed.`),
          ]);
        }),
        E("late-diner", 16, 85, () =>
          card("You", "1f373", "1f964", "Diner at 2am", "The only place still open serves pie and very strong coffee.", [
            C("Have the pie", { Happiness: 4, Health: -1 }, "I ate pie in a diner at two in the morning."),
            C("Have the coffee", { Smarts: 2, Health: 1 }, "I drank terrible coffee in a diner at two in the morning."),
          ]),
        ),
        E("first-ocean", 8, 90, () =>
          card("You", "1f30a", "1f3d6", "The Ocean", "You see the ocean for the first time in your life.", [
            C("Stand and stare", { Happiness: 7 }, "I stood and stared at the ocean for a long time."),
            C("Go straight in", { Health: 2, Happiness: 4 }, "I walked straight into the ocean in my clothes."),
          ]),
        ),
        E("wrong-turn", 16, 85, () =>
          card("You", "1f5fa", "1f9ed", "Wrong Turn", "The road you took is not the road you meant to take.", [
            C("Ask for directions", { Smarts: 3, Happiness: 1 }, "I asked for directions and got back on track."),
            C("Keep going", { Smarts: -2, Happiness: 2 }, "I kept going and found somewhere unexpected."),
          ]),
        ),
        E("character-motel", 20, 85, () => {
          const n = rint(60, 220);
          return card("You", "1f6cf", "1f3e9", "A Motel", "The motel has a flickering sign and a bed that has seen things. It costs " + usd(n) + ".", [
            C("Take the room", { money: -n, Happiness: 2, Health: -1 }, `I slept in a strange motel for ${usd(n)}.`),
            C("Sleep outside", { Health: -3 }, "I slept outside rather than pay for that motel."),
          ]);
        }),
        E("fruit-stand", 12, 90, () => {
          const n = rint(4, 20);
          return card("A stall", "1f34e", "1f6d2", "Fruit Stand", "Someone is selling fruit at the side of the road for " + usd(n) + ".", [
            C("Buy some", { money: -n, Health: 3, Happiness: 2 }, `I bought fruit from a roadside stand for ${usd(n)}.`),
            C("Wave and move on", { Happiness: 1 }, "I waved at the fruit seller and drove on."),
          ]);
        }),
        E("hitchhiker", 18, 80, () =>
          card("A traveller", "1f9d1", "1f697", "A Lift", "Someone is standing by the road with a thumb out and a hopeful look.", [
            ["Offer a lift", () =>
              chance(0.7)
                ? fx({ Happiness: 5, Smarts: 2 }, "I gave a traveller a lift and we talked the whole way.")
                : fx({ money: -rint(20, 90), Happiness: -2 }, "I gave a traveller a lift and they walked off with my loose change.")],
            C("Drive on", { Smarts: 1 }, "I drove on past a traveller asking for a lift."),
          ]),
        ),
        E("mountain-view", 14, 95, () =>
          card("You", "1f30b", "1f9d0", "The View", "A mountain is standing there being enormously impressive.", [
            C("Climb a little", { Health: 4, Happiness: 4 }, "I climbed partway up a mountain and looked at the view."),
            C("Stay at the bottom", { Happiness: 3 }, "I stayed at the bottom of a mountain and looked up."),
          ]),
        ),
        E("train-window", 10, 95, () =>
          card("You", "1f683", "1f4d2", "Train Window", "The countryside is sliding past the window in long green strips.", [
            C("Daydream", { Happiness: 4, Smarts: 1 }, "I daydreamed out of a train window."),
            C("Read instead", { Smarts: 4 }, "I read a book while the countryside slid past."),
          ]),
        ),
        E("lost-luggage", 18, 85, () => {
          const n = rint(40, 200);
          return card("You", "1f6d2", "1f9f3", "Lost Luggage", `Your bag did not arrive. Replacement clothes would cost about ${usd(n)}.`, [
            C("Report it", { Smarts: 2, Happiness: -1 }, "I reported my missing luggage and waited."),
            C("Buy fresh clothes", { money: -n, Looks: 3, Happiness: 2 }, `I bought new clothes after losing my luggage for ${usd(n)}.`),
          ]);
        }),
        E("small-parade", 10, 90, () =>
          card("You", "1f389", "1f3c6", "Small Town Parade", "A parade is going past, and nobody seems to know why.", [
            C("Join in", { Happiness: 5 }, "I joined a parade nobody had explained to me."),
            C("Watch from the side", { Happiness: 2 }, "I watched a small town parade from the pavement."),
          ]),
        ),
        E("night-drive", 18, 85, () =>
          card("You", "1f31f", "1f697", "Night Drive", "The road is empty, the radio is on, and there is nowhere you have to be.", [
            C("Sing at the top of my voice", { Happiness: 5 }, "I sang badly in the car on an empty road."),
            C("Enjoy the quiet", { Smarts: 2, Happiness: 1 }, "I drove in silence and liked it."),
          ]),
        ),
        E("pedestrian", 18, 90, () => {
          const cars = state.cars || [];
          const car = cars.length ? cars[Math.floor(Math.random() * cars.length)] : null;
          const label = car
            ? `${typeof carName === "function" ? carName(car) : `${car.make || ""} ${car.model || ""}`.trim()}`
            : "my car";
          const pick = (list) => (typeof any === "function" ? any(list) : list[Math.floor(Math.random() * list.length)]);
          const thing = pick(["a lamppost", "a parked car", "a tree", "a shop window", "a garden wall"]);
          const repair = rint(200, 1800);
          const medical = rint(500, 4000);
          const legal = rint(2000, 12000);
          const outcomes = (kind) => {
            const r = Math.random();
            if (kind === "brake") {
              if (r < 0.45)
                return () => fx({ Happiness: 2 }, `I slammed on the brakes in the ${label}. The pedestrian jumped back and I stopped in time.`);
              if (r < 0.7)
                return () => fx({ Health: -rint(6, 14), Happiness: -6, money: -repair }, `I swerved around the pedestrian in the ${label} and hit ${thing}. I walked away, but the car did not.`);
              if (r < 0.9)
                return () => fx({ Health: -rint(2, 6), Happiness: -12, money: -medical }, `I could not stop the ${label} in time. I hit the pedestrian. They were alive, and very angry.`);
              return () => fx({ Happiness: -25, Health: -rint(1, 5), money: -legal }, `The ${label} hit the pedestrian at full speed. They did not survive. I have not stopped shaking since.`);
            }
            if (r < 0.35)
              return () => fx({ Happiness: 1 }, `I sounded the horn and pulled the ${label} away at the last second. The pedestrian got the message.`);
            if (r < 0.65)
              return () => fx({ Health: -rint(8, 18), Happiness: -8, money: -repair }, `I sounded the horn in the ${label} and swerved too late. I missed the pedestrian and hit ${thing}.`);
            if (r < 0.9)
              return () => fx({ Health: -rint(4, 10), Happiness: -14, money: -medical }, `I sounded the horn in the ${label}, but I still clipped the pedestrian. They were alive and furious.`);
            return () => fx({ Happiness: -30, Health: -rint(2, 8), money: -legal }, `I sounded the horn in the ${label}, but there was no time. The pedestrian died. I will hear that sound for years.`);
          };
          return card("You", "1f6b6", "1f697", "Into the Road", `A pedestrian steps into the road right in front of the ${label}. There is no time to think.`, [
            ["Emergency brake and swerve", outcomes("brake")],
            ["Sound the horn and swerve late", outcomes("horn")],
          ]);
        }, {
          ok: () =>
            (typeof isOldEra !== "function" || !isOldEra()) &&
            !!(state.cars && state.cars.length) &&
            !!state.license &&
            (!state.prison),
        }),
      ],
    },

    {
      name: "Office Politics",
      events: [
        E("credit-steal", 22, 65, () =>
          card("A coworker", "1f9d1", "1f4bc", "That Idea", "A coworker is presenting your idea as their own.", [
            C("Say something", { Smarts: 2, Happiness: -2 }, "I spoke up when a coworker took credit for my idea."),
            C("Let it go", { Happiness: 1 }, "I let a coworker take credit for my idea."),
          ], { ok: () => !!state.job }),
        ),
        E("favourite", 22, 65, () =>
          card("The boss", "1f9d1", "1f451", "The Favourite", "Someone else gets the good assignment, again.", [
            C("Be friendly about it", { Smarts: 2, Looks: 1 }, "I stayed friendly with the boss after losing the good assignment."),
            C("Complain to a friend", { Happiness: -3 }, "I complained about the boss's favourite to a friend."),
          ], { ok: () => !!state.job }),
        ),
        E("office-party", 21, 70, () =>
          card("You", "1f389", "1f378", "The Office Party", "There is music, there is a cake, and there is a manager watching.", [
            C("Dance", { Happiness: 5, Looks: 1 }, "I danced at the office party."),
            C("Stay by the food", { Happiness: 1, Health: 1 }, "I stayed by the food at the office party."),
          ], { ok: () => !!state.job }),
        ),
        E("deadline", 22, 65, () =>
          card("You", "1f54a", "1f4c5", "The Deadline", "Everything is due tomorrow and there is still a lot to do.", [
            C("Work late", { Smarts: 4, Health: -3 }, "I worked late to meet a deadline."),
            C("Go home on time", { Happiness: 3, Smarts: -1 }, "I went home on time and left the deadline for tomorrow."),
          ], { ok: () => !!state.job }),
        ),
        E("new-hire", 20, 60, () =>
          card("A new hire", "1f9d1", "1f4da", "First Week", "Someone new starts and clearly has no idea what is going on.", [
            C("Show them around", { Smarts: 3, Happiness: 3 }, "I showed a new hire around and felt useful."),
            C("Leave them to it", { Smarts: 1 }, "I left a new hire to figure it out."),
          ], { ok: () => !!state.job }),
        ),
        E("raise", 25, 70, () =>
          card("You", "1f4b0", "1f4bc", "The Raise", "You have decided to ask for more money. This feels like a big moment.", [
            ["Ask for more", () =>
              chance(0.45)
                ? fx({ money: rint(500, 4000), Happiness: 6 }, "I asked for a raise and got it.")
                : fx({ Happiness: -3 }, "I asked for a raise and was turned down.")],
            C("Wait for a better time", { Happiness: 1 }, "I decided to wait before asking for a raise."),
          ], { ok: () => !!state.job }),
        ),
        E("broken-printer", 22, 70, () =>
          card("You", "1f5a8", "1f4a1", "The Printer", "The printer has stopped and everyone is pretending it is not their problem.", [
            C("Fix it myself", { Smarts: 3, Health: -1 }, "I fixed the printer myself."),
            C("Call someone", { Smarts: 1, Happiness: 1 }, "I called someone else to fix the printer."),
          ], { ok: () => !!state.job }),
        ),
        E("coworker-birthday", 20, 70, () => {
          const n = rint(10, 60);
          return card("Coworkers", "1f382", "1f381", "A Collection", "Everyone is chipping in for a coworker's birthday. The suggested amount is " + usd(n) + ".", [
            C("Chip in", { money: -n, Happiness: 4 }, `I chipped in ${usd(n)} for a coworker's birthday.`),
            C("Pretend I was away", { Happiness: -2 }, "I pretended to be away so I would not have to chip in."),
          ], { ok: () => !!state.job });
        }),
        E("spreadsheet", 22, 70, () =>
          card("You", "1f4ca", "1f9e0", "The Error", "You spot a mistake in your own work that has already been sent out.", [
            C("Own up to it", { Smarts: 3, Happiness: -2 }, "I admitted to a mistake in my own work."),
            C("Hope nobody notices", { Smarts: -1, Happiness: 1 }, "I quietly hoped nobody would notice my mistake."),
          ], { ok: () => !!state.job }),
        ),
        E("lunch-break", 20, 70, () =>
          card("You", "1f35a", "1f4bb", "Lunch Break", "You have twenty minutes and two options.", [
            C("Eat at my desk", { Health: -2, Smarts: 3 }, "I ate lunch at my desk and kept working."),
            C("Go outside", { Health: 3, Happiness: 2 }, "I went outside for my lunch break."),
          ], { ok: () => !!state.job }),
        ),
        E("boss-compliment", 24, 70, () =>
          card("The boss", "1f9d1", "2b50", "Nice Work", "Your boss says your work was excellent, in front of everyone.", [
            C("Accept it", { Happiness: 5, Smarts: 1 }, "I accepted a compliment from my boss."),
            C("Deflect it", { Happiness: 1 }, "I deflected a compliment from my boss."),
          ], { ok: () => !!state.job }),
        ),
        E("pep-talk", 25, 70, () =>
          card("You", "1f4aa", "1f465", "A Bad Week", "The whole team has had a bad week and morale is on the floor.", [
            C("Give a pep talk", { Happiness: 4, Smarts: 2 }, "I gave the team a pep talk and it nearly worked."),
            C("Keep my head down", { Happiness: -1 }, "I kept my head down during a bad week at work."),
          ], { ok: () => !!state.job }),
        ),
      ],
    },

    {
      name: "Later Life",
      events: [
        E("one-that-got-away", 35, 90, () =>
          card("You", "1f494", "1f4ad", "The One", "You think about the person you almost built a life with.", [
            C("Let myself wonder", { Happiness: -3, Smarts: 2 }, "I let myself wonder about the one that got away."),
            C("Let it go", { Happiness: 2 }, "I decided to let the one that got away stay gone."),
          ]),
        ),
        E("old-car", 40, 95, () =>
          card("You", "1f697", "1f4f7", "The Old Car", "You remember a car you sold years ago and can still picture every scratch.", [
            C("Remember the trips", { Happiness: 3 }, "I remembered the good trips in an old car."),
            C("Regret selling it", { Happiness: -2 }, "I regretted selling an old car."),
          ]),
        ),
        E("no-goodbye", 45, 100, () =>
          card("You", "1f4e8", "1f64f", "No Goodbye", "There is someone you never properly said goodbye to.", [
            C("Write a letter", { Happiness: 3, Smarts: 1 }, "I wrote a letter to someone I never said goodbye to."),
            C("Say nothing", { Happiness: -3 }, "I said nothing to someone I never said goodbye to."),
          ]),
        ),
        E("left-home", 35, 95, () =>
          card("You", "1f3e0", "1f4de", "Old Home", "You think about the house you grew up in and the people still in it.", [
            C("Call family", { Happiness: 4 }, "I called family from the house I grew up in."),
            C("Keep my distance", { Smarts: 2, Happiness: -1 }, "I decided to keep my distance from the old home."),
          ]),
        ),
        E("unsent-letter", 40, 100, () =>
          card("You", "1f4e8", "1f525", "The Unsent Letter", "A letter you wrote years ago is still in a drawer.", [
            C("Send it", { Happiness: 4, Smarts: 1 }, "I finally sent a letter I had kept for years."),
            C("Burn it", { Happiness: 1 }, "I burned a letter I had kept for years."),
          ]),
        ),
        E("old-school", 45, 100, () =>
          card("You", "1f3eb", "1f393", "Back to School", "Your old school is still standing and still smells the same.", [
            C("Go inside", { Happiness: 4, Health: 1 }, "I walked around my old school."),
            C("Drive past", { Happiness: 1 }, "I drove past my old school without stopping."),
          ]),
        ),
        E("missed-concert", 35, 90, () =>
          card("You", "1f3b8", "1f4bf", "The Missed Concert", "You never went to see them live. They are still on somewhere.", [
            C("Find a recording", { Happiness: 4 }, "I found a recording of the concert I missed."),
            C("Shrug", { Happiness: 1 }, "I shrugged about the concert I missed."),
          ]),
        ),
        E("turned-down-job", 40, 95, () =>
          card("You", "1f4bc", "1f9e0", "The Other Job", "You think about the job you turned down all those years ago.", [
            C("Wonder what if", { Smarts: 2, Happiness: -2 }, "I wondered about the job I turned down years ago."),
            C("Be glad", { Happiness: 3 }, "I was glad I turned down that job years ago."),
          ]),
        ),
        E("childhood-tree", 50, 105, () =>
          card("You", "1f333", "1f331", "The Old Tree", "The tree you used to climb is still there, somehow.", [
            C("Visit it", { Happiness: 5, Health: 1 }, "I went back to the tree I used to climb."),
            C("Plant a new one", { Happiness: 4, Smarts: 1 }, "I planted a tree near the old one."),
          ]),
        ),
        E("things-you-kept", 45, 100, () =>
          card("You", "1f4e6", "1f9f3", "A Box of Things", "A box of things you could never throw out has turned up again.", [
            C("Sort through it", { Smarts: 3, Happiness: 2 }, "I sorted through a box of things I had kept."),
            C("Throw it all out", { Happiness: -2 }, "I threw out a box of things I had kept for years."),
          ]),
        ),
        E("old-friends-call", 50, 100, () =>
          card("An old friend", "1f4de", "1f9d1", "The Call", "An old friend is calling. You can see it on the screen.", [
            C("Answer it", { Happiness: 5 }, "I answered a call from an old friend."),
            C("Let it ring", { Happiness: -2 }, "I let an old friend's call go unanswered."),
          ]),
        ),
        E("quiet-anniversary", 55, 105, () =>
          card("You", "1f56f", "1f4c6", "A Date on the Calendar", "It is an anniversary that nobody else remembers any more.", [
            C("Light a candle", { Happiness: 3 }, "I lit a candle for a date nobody else remembered."),
            C("Ignore the date", { Happiness: -1 }, "I decided to ignore a date on the calendar."),
          ]),
        ),
      ],
    },
  ];

  const ALL = PACKS.flatMap((pack) =>
    pack.events.map((event) => ({
      ...event,
      kind: pack.name,
      key: `${ID}:${event.id}`,
    })),
  );

  let timer = null;
  let installed = false;

  function ready() {
    return (
      typeof EVENTS !== "undefined" &&
      Array.isArray(EVENTS) &&
      typeof fx === "function" &&
      typeof rint === "function" &&
      typeof usd === "function" &&
      typeof chance === "function"
    );
  }

  function install() {
    if (installed || !ready()) return;
    ALL.forEach((event) => {
      if (!EVENTS.includes(event)) EVENTS.push(event);
    });
    installed = true;
    console.log(`[${ID}] ${ALL.length} events installed`);
  }

  function uninstall() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (typeof EVENTS !== "undefined" && Array.isArray(EVENTS)) {
      ALL.forEach((event) => {
        const i = EVENTS.indexOf(event);
        if (i >= 0) EVENTS.splice(i, 1);
      });
    }
    installed = false;
    console.log(`[${ID}] events removed`);
  }

  const mod = {
    on() {
      if (ready()) return install();
      const retry = () => {
        if (ready()) {
          timer = null;
          install();
        } else {
          timer = setTimeout(retry, 80);
        }
      };
      timer = setTimeout(retry, 80);
    },
    off() {
      uninstall();
    },
  };

  // register() must happen at the top level, before any timer or callback runs.
  if (!(window.MOD_SOURCES && MOD_SOURCES.register(mod))) mod.on();
})();
