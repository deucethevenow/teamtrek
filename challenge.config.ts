/**
 * ============================================================================
 *  THE ONE FILE YOU EDIT TO RUN A CHALLENGE
 * ============================================================================
 * Dates, people, squads, prizes and daily twists all live here. The website,
 * the Slack bot and the prize drawings all read from this file.
 * After editing: redeploy (scripts/deploy.sh). Existing steps are kept.
 */

export const CHALLENGE = {
  appName: 'recess',
  /** Used in copy: "The January Step Challenge" */
  monthLabel: 'January',
  /** YYYY-MM-DD, inclusive, in `timezone` */
  start: '2027-01-01',
  end: '2027-01-31',
  timezone: 'America/Denver',
  dailyGoal: 7000,
  /** % of the week's goal needed to enter the weekly raffle */
  rafflePct: 0.6,
  /** % of the month's goal needed to enter the grand prize drawing */
  grandPrizePct: 0.7,
  /** Highest number accepted in one entry (last year's best day was 31,470) */
  maxStepsPerEntry: 50000,
  /** Only verified emails at this domain can use the website */
  emailDomain: 'recess.is',
};

/**
 * Raffle weeks. Jan 1, 2027 is a Friday, so week 1 is a longer "kickoff"
 * stretch and weeks 2-4 run Monday-Sunday. Each winner is drawn in the 9 AM
 * post the morning after the week ends (always a Monday).
 * The qualifying number scales with the length of the week.
 */
export const WEEKS = [
  { week: 1, start: '2027-01-01', end: '2027-01-10' },
  { week: 2, start: '2027-01-11', end: '2027-01-17' },
  { week: 3, start: '2027-01-18', end: '2027-01-24' },
  { week: 4, start: '2027-01-25', end: '2027-01-31' },
];

/** Squads are scored on average daily steps per walker, so uneven sizes are fair. */
export const SQUADS = [
  { id: 1, name: 'The Cloud Walkers', color_hex: 'from-cyan-400 to-blue-500', icon: '☁️' },
  { id: 2, name: 'The Mood Lifters', color_hex: 'from-orange-300 to-pink-400', icon: '✨' },
];

/**
 * STARTING roster, loaded once into an empty database. After launch, use the
 * Admin tab in the app to add people or change names, emojis and squads.
 * Others can also add themselves in Slack with `/logsteps join`.
 * Website sign-in matches the part of the email before the @ to `username`
 * (sam@... is Sam). If those differ, add `login: 'their.email.name'`.
 */
export const ROSTER: { username: string; slack_user_id: string; team_id: number; avatar_emoji: string; login?: string }[] = [
  { username: 'Jack', slack_user_id: 'U06FBCJUU', team_id: 1, avatar_emoji: '🧗‍♂️' },
  { username: 'Deuce', slack_user_id: 'U06FDAS93', team_id: 1, avatar_emoji: '🧢' },
  { username: 'Ali', slack_user_id: 'U0APEDK5BC2', team_id: 1, avatar_emoji: '🚀' },
  { username: 'Courtney', slack_user_id: 'U09NCCX1KMZ', team_id: 2, avatar_emoji: '🏄‍♀️' },
  { username: 'Anderson', slack_user_id: 'U023CK0NK63', team_id: 2, avatar_emoji: '🎯' },
];

/** Slack member IDs of people who see the Admin tab */
export const ADMINS = ['U06FDAS93'];

/** Emojis handed out to people who join from Slack */
export const JOINER_EMOJIS = ['🦊', '🐢', '🦄', '🐝', '🦖', '🐙', '🦩', '🐧', '🦥', '🐿️'];

/**
 * THE PRIZE VAULT. Each week's prize starts hidden. Every entry anybody logs for
 * that week turns the dial, and at the target the vault opens and Slack shows
 * the prize to everyone. Target = walkers x days in the week x this number.
 * (Last year averaged 1.3 entries per walker per day, so 0.6 is reachable by midweek.)
 * If a vault never opens, the prize is still drawn and revealed with the winner.
 */
export const VAULT = {
  entriesPerWalkerDay: 0.6,
  /** So nobody can open it alone by logging 1 step at a time */
  maxEntriesPerWalkerPerDay: 3,
};

/** Levels everyone climbs with their own steps. The last-but-one is the grand prize line. */
export const LEVELS = [
  { steps: 0, name: 'Couch Commander', emoji: '🛋️' },
  { steps: 10000, name: 'Hallway Hiker', emoji: '🚪' },
  { steps: 25000, name: 'Sidewalk Star', emoji: '⭐' },
  { steps: 50000, name: 'Trail Blazer', emoji: '🔥' },
  { steps: 90000, name: 'Pavement Pounder', emoji: '👊' },
  { steps: 125000, name: 'Step Machine', emoji: '⚙️' },
  { steps: 151900, name: 'Grand Prize Contender', emoji: '🏆' },
  { steps: 217000, name: 'Walking Legend', emoji: '👑' },
];

/** Set to false to show "Mystery Prize" everywhere instead of the real prizes. */
export const PRIZES_APPROVED: boolean = true;

export const WEEKLY_PRIZES = [
  {
    week: 1,
    hint: 'Something you will use every single night.',
    title: 'Better Sleep Kit',
    emoji: '😴',
    description: 'A Coop adjustable pillow and a NodPod weighted sleep mask. Two really good things you will use every single night.',
    benefit: 'Good days start the night before',
    tip: 'Going to bed and waking up at about the same time every day, weekends included, is one of the simplest ways to sleep better.',
  },
  {
    week: 2,
    hint: 'It buzzes. Your calves will write it a thank-you note.',
    title: 'Massage Gun',
    emoji: '💆',
    description: 'A handheld massage gun (up to $100). Your calves have filed a formal request.',
    benefit: 'Recovery counts too',
    tip: 'Rest is when your body adapts to all that moving. An easy day is part of the plan, not a break from it.',
  },
  {
    week: 3,
    hint: 'Wearing it makes you look slightly tactical.',
    title: 'Weighted Walking Vest',
    emoji: '🦺',
    description: 'An adjustable weighted vest (up to $80) to turn a normal walk into a workout. Looking tactical at the grocery store is a free bonus.',
    benefit: 'Same walk, more work',
    tip: 'Hills, stairs and a faster pace all make the same number of steps work harder for you.',
  },
  {
    week: 4,
    hint: 'It helps you put something down.',
    title: 'Digital Detox Kit',
    emoji: '📵',
    description: 'A Brick (the little gadget that locks distracting apps until you tap it again) plus a $60 bookstore gift card for whatever you do with all that free time.',
    benefit: 'Less scrolling, more living',
    tip: 'Try one walk this week with your phone on silent. Under 2 hours of screen time today? Log it with `/logsteps detox`.',
  },
];

export const GRAND_PRIZE = {
  title: '$300 Treat Yourself',
  emoji: '🏆',
  description: '$300 to spend on whatever makes you feel good. Spa day? Fancy dinner? A very serious robe? No wrong answers.',
};

/**
 * DAILY TWIST. One per day, announced in the 9 AM post. Completing it adds one
 * bonus ticket to that week's raffle (you still have to qualify for the raffle).
 * The list repeats. Day 1 must not be a "beatYesterday" twist.
 *
 * kinds: target        reach `steps` for the day
 *        beatYesterday beat your own total from the day before by `steps`
 *        bonus         log the `activity`
 *        combo         reach `steps` AND log any bonus activity
 *        squad         everyone on your squad reaches `steps`
 *        closest       closest to `steps` without going over
 */
export type Twist = {
  kind: 'target' | 'beatYesterday' | 'bonus' | 'combo' | 'squad' | 'closest';
  label: string;
  icon: string;
  description: string;
  steps?: number;
  activity?: string;
};

export const TWISTS: Twist[] = [
  { kind: 'target', steps: 7000, label: 'First Footprints', icon: '👣', description: 'Hit the 7,000 daily goal.' },
  { kind: 'beatYesterday', steps: 1, label: 'Beat Yesterday You', icon: '🪞', description: 'Log more steps than you did yesterday. Even one more counts.' },
  { kind: 'squad', steps: 3000, label: 'No Walker Left Behind', icon: '🤝', description: 'Everyone on your squad logs 3,000+ steps. All or nothing. Go bug your teammates.' },
  { kind: 'bonus', activity: 'Bonus: Stretch', label: 'Bend, Don\'t Break', icon: '🤸', description: 'Log a yoga or stretch session: `/logsteps stretch`' },
  { kind: 'closest', steps: 8888, label: 'The Steps Are Right', icon: '🎰', description: 'Finish closest to 8,888 steps without going over. One winner (ties share it).' },
  { kind: 'target', steps: 10000, label: '10K Club', icon: '🔟', description: 'Reach 10,000 steps.' },
  { kind: 'bonus', activity: 'Bonus: Hydration', label: 'Hydro Homies', icon: '💧', description: 'Drink 8 glasses and log it: `/logsteps hydration`' },
  { kind: 'combo', steps: 5000, label: 'Combo Move', icon: '🕹️', description: '5,000+ steps AND any bonus activity.' },
  { kind: 'beatYesterday', steps: 1000, label: 'Level Up', icon: '📈', description: 'Beat your own total from yesterday by 1,000+ steps.' },
  { kind: 'bonus', activity: 'Bonus: Gratitude', label: 'Thank-You Walk', icon: '💌', description: 'Thank someone while you walk, then log it: `/logsteps gratitude`' },
];

/** Bonus activities: fixed step value each. `alias` is what you type after /logsteps */
export const BONUS_ACTIVITIES = [
  { type: 'Bonus: Lifting', alias: 'lifting', label: 'Lift / Weights', steps: 1500, description: 'Building strength increases bone density & metabolism.', icon: 'Dumbbell' },
  { type: 'Bonus: Detox', alias: 'detox', label: 'Digital Detox', steps: 1200, description: '< 2 hrs screen time. Disconnect to reconnect.', icon: 'SmartphoneOff' },
  { type: 'Bonus: Cold Plunge', alias: 'plunge', label: 'Cold Plunge', steps: 1000, description: 'Brrr. Counts double for bravery (not really).', icon: 'Snowflake' },
  { type: 'Bonus: Sauna', alias: 'sauna', label: 'Sauna Session', steps: 800, description: 'Sweat it out and recover.', icon: 'ThermometerSun' },
  { type: 'Bonus: Stretch', alias: 'stretch', label: 'Yoga / Stretch', steps: 750, description: 'Improves flexibility and helps you unwind.', icon: 'Move' },
  { type: 'Bonus: Sleep', alias: 'sleep', label: '8h Sleep', steps: 500, description: 'The ultimate performance enhancer.', icon: 'Moon' },
  { type: 'Bonus: Hydration', alias: 'hydration', label: 'Hydration', steps: 300, description: 'Drink 8 glasses of water.', icon: 'Droplets' },
  { type: 'Bonus: Gratitude', alias: 'gratitude', label: 'Gratitude', steps: 300, description: 'Shift your mindset. Thank someone.', icon: 'HeartHandshake' },
];

/** Journey map stops, as a fraction of the group goal */
export const JOURNEY = [
  { at: 0, label: 'Recess HQ' },
  { at: 0.2, label: 'Blue Lagoon, Iceland' },
  { at: 0.4, label: 'Kyoto Bamboo Forest' },
  { at: 0.6, label: 'Machu Picchu' },
  { at: 0.8, label: 'Great Barrier Reef' },
  { at: 1, label: 'The Moon' },
];
