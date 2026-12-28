import { Badge } from './types';
import { CHALLENGE } from './challenge.config';

/** Display helpers for the website. Dates, people, prizes and goals live in challenge.config.ts */
export { BONUS_ACTIVITIES } from './challenge.config';
export { DAILY_GOAL, GRAND_PRIZE_STEPS as GRAND_PRIZE_THRESHOLD_STEPS } from './shared/challenge';
export const APP_NAME = CHALLENGE.appName;

export const CONVERSION_RATES = {
    STEPS_PER_MILE: 2222, // 10,000 steps ≈ 4.5 miles (more accurate)
    STEPS_PER_MINUTE: 100, // Avg moderate walking pace
    STEPS_PER_CALORIE: 20, // Approx 1 cal per 20 steps
    CALORIES_PER_STEP: 0.05, // Inverse (updated)
    MINUTES_PER_STEP: 0.01 // Inverse (approx 100 steps per min)
};

export const BADGES: Badge[] = [
  { id: 'streak_3', label: 'On Fire', icon: '🔥', description: 'Hit goal 3 days in a row', earned: false },
  { id: 'hydration', label: 'Hydro Homie', icon: '💧', description: 'Logged water intake', earned: false },
  { id: 'weekend', label: 'Weekend Warrior', icon: '🎉', description: 'Active on Saturday/Sunday', earned: false },
  { id: 'high_stepper', label: 'High Stepper', icon: '🚀', description: '15k steps in one day', earned: false },
  { id: 'daily_winner', label: 'Daily Champion', icon: '👑', description: 'Most steps in a single day', earned: false },
];

// --- Helper Functions ---

export const calculateMetrics = (steps: number) => {
    return {
        miles: (steps / CONVERSION_RATES.STEPS_PER_MILE).toFixed(2),
        calories: Math.round(steps * CONVERSION_RATES.CALORIES_PER_STEP),
        minutes: Math.round(steps * CONVERSION_RATES.MINUTES_PER_STEP)
    };
};

export const getFunInsight = (totalSteps: number) => {
    const miles = totalSteps / CONVERSION_RATES.STEPS_PER_MILE;

    // Cross-country and epic journey comparisons
    if (miles >= 2800) return "You've walked across the entire United States! 🇺🇸";
    if (miles >= 2100) return "You could walk from Los Angeles to New York! 🗽";
    if (miles >= 1500) return "You've walked the length of the Appalachian Trail! 🥾";
    if (miles >= 877) return "That's like walking from San Francisco to Seattle! 🌲";
    if (miles >= 500) return "You've walked the entire Camino de Santiago! ⛪";
    if (miles >= 300) return "You could walk from Boston to Washington DC! 🏛️";
    if (miles >= 240) return "You've walked past the ISS orbit height! 🛰️";
    if (miles >= 140) return "That's like walking from Denver to Colorado Springs and back! 🏔️";
    if (miles >= 100) return "You've walked from NYC to Philadelphia! 🥨";
    if (miles >= 50) return "You could walk across the Grand Canyon rim-to-rim 2 times! 🏜️";
    if (miles >= 26.2) return "You've completed a full marathon distance! 🏃";
    if (miles >= 13.1) return "That's a half marathon! Halfway to legendary! 🎯";
    if (miles >= 5) return "You've walked the height of Mount Everest! 🏔️";
    return "Every step is a step towards a better mood! ✨";
};

export const getDetailedImpact = (totalSteps: number) => {
    const calories = Math.round(totalSteps * CONVERSION_RATES.CALORIES_PER_STEP);
    
    // 1 lb of fat approx 3500 kcal
    const fatBurned = (calories / 3500).toFixed(2);
    
    // Avg burger approx 550 kcal
    const burgersBurned = (calories / 550).toFixed(1);
    
    // Charging a phone takes approx 12-15 Wh. 
    // 1 kcal = 1.16 Wh. So 1 kcal ~= 0.08 phone charges? 
    // Let's simplify: 100 calories can charge a phone about 8 times? 
    // Actually: iPhone battery ~12 Watt-hours. 1 kcal = 1.16 Wh. 
    // So ~10 kcal = 1 Phone Charge.
    const phoneCharges = Math.round(calories / 10);

    return [
        { label: "Fat Burned", value: `${fatBurned} lbs`, icon: "🔥", detail: "Based on 3500 cal rule" },
        { label: "Burgers", value: `${burgersBurned}`, icon: "🍔", detail: "Big Macs burned off" },
        { label: "Phone Charges", value: `${phoneCharges}`, icon: "⚡", detail: "Energy equivalent generated" }
    ];
};

export const getMoodAura = (steps: number) => {
    if (steps > 10000) return { color: "from-purple-500 to-pink-500", label: "Fire", glow: "shadow-pink-200 ring-pink-100" };
    if (steps > 7000) return { color: "from-orange-400 to-yellow-400", label: "Spark", glow: "shadow-orange-200 ring-orange-100" };
    if (steps > 3000) return { color: "from-teal-400 to-emerald-400", label: "Flow", glow: "shadow-teal-200 ring-teal-100" };
    return { color: "from-cyan-300 to-blue-300", label: "Chill", glow: "shadow-cyan-100 ring-cyan-50" };
};
