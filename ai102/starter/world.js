// The world is DATA. Every place, thing and person in the game lives here.
// script.js reads this file. Nothing ever changes it while the game runs.
const WORLD = {
  start: 'beach',

  places: {
    beach: {
      name: 'Pebble Beach',
      about: 'Grey pebbles and cold surf. Gulls argue over a crab shell.',
      exits: { north: 'cliff', east: 'harbour' },
      items: [],
      coins: 1,
      people: []
    },
    harbour: {
      name: 'Gull Rock Harbour',
      about: 'Fishing boats knock together. A little shop has its door open.',
      exits: { west: 'beach', north: 'cottage' },
      items: ['oar'],
      coins: 0,
      people: ['pim']
    },
    cottage: {
      name: 'Keeper Cottage',
      about: 'A warm kitchen that smells of tea.',
      exits: { south: 'harbour', east: 'cliff' },
      items: ['key'],
      coins: 0,
      people: ['mara']
    },
    cliff: {
      name: 'Cliff Path',
      about: 'A windy path on the cliff top. A dark lighthouse stands to the north.',
      exits: { south: 'beach', west: 'cottage', north: 'tower', down: 'cave' },
      items: [],
      coins: 1,
      people: []
    },
    cave: {
      name: 'Sea Cave',
      about: 'Dripping rock and the smell of seaweed. Something glints at the back.',
      exits: { up: 'cliff' },
      items: ['lens'],
      coins: 2,
      people: [],
      creature: 'crab'
    },
    tower: {
      name: 'Lighthouse Door',
      about: 'A heavy iron door at the foot of the lighthouse. Behind it, stairs go up.',
      exits: { south: 'cliff', up: 'lamp' },
      items: [],
      coins: 0,
      people: [],
      locked: 'up',                          // week 10: this way is locked...
      needs: 'Unlock the lighthouse door'    // ...until this job is done
    },
    lamp: {
      name: 'Lamp Room',
      about: 'A round room at the top of the lighthouse, with a great lamp in the middle.',
      exits: { down: 'tower' },
      items: [],
      coins: 0,
      people: []
    }
  },

  // Short names: these get read out every time you see the thing.
  items: {
    oar: 'a heavy wooden oar',
    key: 'the iron lighthouse key',
    lens: 'the lighthouse lens',
    oil: 'a can of lamp oil'
  },

  // Week 9: the crab is the only thing on the island that fights back.
  creatures: {
    crab: { name: 'giant crab', health: 6, guards: 'lens' }
  },

  // Week 10: the jobs that win the game. Use the item in the place.
  jobs: [
    { goal: 'Unlock the lighthouse door', item: 'key', place: 'tower',
      says: 'The key turns with a clunk. The lighthouse door swings open.' },
    { goal: 'Fit the lens', item: 'lens', place: 'lamp',
      says: 'You fit the great lens back into the lamp.' },
    { goal: 'Pour the oil', item: 'oil', place: 'lamp',
      says: 'You pour the oil into the lamp and light the wick.' }
  ],
  win: 'The lamp blazes! Out in the fog, the Marigold turns away from the reef. You win!',

  // Week 11: each person has a personality. Week 12: some of them sell things.
  people: {
    mara: {
      name: 'Mara',
      persona: 'You are Mara, the old lighthouse keeper of Gull Rock. Your knees are ' +
        'too bad for the stairs now. You are warm and a little forgetful. Your ' +
        'grandson Tobi sails home tonight, and you are worried about the dark lamp.',
      sells: {}
    },
    pim: {
      name: 'Pim',
      persona: 'You are Pim, who runs the harbour shop on Gull Rock. You are cheerful ' +
        'and love to chat. You sell lamp oil for 3 coins and never lower the price, ' +
        'however nicely anyone asks.',
      sells: { oil: 3 }
    }
  },

  // Week 13: the lore book. Too much to send every time, so the game looks
  // up only the entries whose words match what is going on.
  lore: [
    { words: ['lighthouse', 'lamp', 'light'],
      text: 'The lighthouse has guided boats past the reef for a hundred years. Its lamp needs the lens fitted and oil poured in.' },
    { words: ['storm', 'lens', 'broken'],
      text: 'Last week the storm shook the lens out of the lamp. The tide carried it into the sea cave below the cliff.' },
    { words: ['marigold', 'boat', 'ship', 'tobi', 'grandson'],
      text: 'The Marigold is a small fishing boat. Tobi sails it home tonight, and with no light he cannot see the reef.' },
    { words: ['crab', 'cave', 'claw'],
      text: 'A giant crab lives in the sea cave. It guards shiny things and will not give them up without a fight.' },
    { words: ['mara', 'keeper', 'cottage'],
      text: 'Mara kept the light for forty years. The lighthouse key is in her cottage.' },
    { words: ['pim', 'shop', 'oil', 'buy'],
      text: 'Pim sells lamp oil in the harbour shop. It is always 3 coins.' },
    { words: ['coin', 'money'],
      text: 'Gull Rock uses old copper coins. People drop them on the paths and in the cave.' },
    { words: ['oar', 'weapon', 'fight'],
      text: 'A heavy old oar leans on the harbour wall. Anyone may borrow it. It helps in a fight.' }
  ]
};
