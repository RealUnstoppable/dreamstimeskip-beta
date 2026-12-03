/**
 * js/minecraft-streak-utils.js
 * Shared Live Minecraft Login Streak engine & 30-day reward schedule.
 * Used by dts.html, js/account.js, and server.js (mirrored in functions/index.js).
 */

export const MC_SERVER_IP = 'dts.realunstoppable.store';
export const MC_FUNCTIONS_BASE_URL = 'https://us-central1-dts-hub-website.cloudfunctions.net';

export const MC_STREAK_REWARDS_30_DAYS = [
    { day: 1, name: '10x Iron Ingots', rarity: 'common', points: 20, icon: 'iron', mcItem: 'minecraft:iron_ingot', qty: 10, desc: 'Solid starter resource for forging tools and protection.' },
    { day: 2, name: '15x Redstone Dust', rarity: 'common', points: 25, icon: 'redstone', mcItem: 'minecraft:redstone', qty: 15, desc: 'Harness the pulsating energy of Minecraft contraptions.' },
    { day: 3, name: '5x Diamonds', rarity: 'legendary', points: 100, icon: 'diamond', mcItem: 'minecraft:diamond', qty: 5, isWednesday: true, desc: 'LEGENDARY WEDNESDAY: Rare glistening cyan gems of supreme value!' },
    { day: 4, name: '20x Lapis Lazuli', rarity: 'common', points: 30, icon: 'lapis', mcItem: 'minecraft:lapis_lazuli', qty: 20, desc: 'Mystic blue stones required to enchant powerful equipment.' },
    { day: 5, name: '8x Emeralds', rarity: 'rare', points: 40, icon: 'emerald', mcItem: 'minecraft:emerald', qty: 8, desc: 'Valuable gemstone currency recognized across the realm.' },
    { day: 6, name: '1x Golden Apple', rarity: 'rare', points: 50, icon: 'golden_apple', mcItem: 'minecraft:golden_apple', qty: 1, desc: 'Infused golden fruit providing Absorption & Regeneration.' },
    { day: 7, name: '1x Enchanted Book', rarity: 'legendary', points: 75, icon: 'book', mcItem: 'minecraft:enchanted_book', qty: 1, desc: 'WEEK 1 MILESTONE: Imbued with ancient spells for weapons.' },
    { day: 8, name: '15x Iron Ingots', rarity: 'common', points: 25, icon: 'iron', mcItem: 'minecraft:iron_ingot', qty: 15, desc: 'Refined smelting output for fortifying your base.' },
    { day: 9, name: '12x Gold Ingots', rarity: 'common', points: 30, icon: 'gold', mcItem: 'minecraft:gold_ingot', qty: 12, desc: 'Shining yellow metal loved by Nether Piglins.' },
    { day: 10, name: '5x Diamonds', rarity: 'legendary', points: 100, icon: 'diamond', mcItem: 'minecraft:diamond', qty: 5, isWednesday: true, desc: 'LEGENDARY WEDNESDAY: Sparkling diamonds forged under extreme pressure!' },
    { day: 11, name: '5x Ender Pearls', rarity: 'rare', points: 45, icon: 'ender_pearl', mcItem: 'minecraft:ender_pearl', qty: 5, desc: 'Dimension-bending mobility spheres harvested from the End.' },
    { day: 12, name: '10x Emeralds', rarity: 'rare', points: 50, icon: 'emerald', mcItem: 'minecraft:emerald', qty: 10, desc: 'Hefty sack of emeralds for high-tier village trade.' },
    { day: 13, name: '2x Golden Apples', rarity: 'rare', points: 60, icon: 'golden_apple', mcItem: 'minecraft:golden_apple', qty: 2, desc: 'Double enchanted apples for high-stakes survival battles.' },
    { day: 14, name: '1x Netherite Ingot', rarity: 'mythic', points: 250, icon: 'netherite', mcItem: 'minecraft:netherite_ingot', qty: 1, isBiweekly: true, desc: 'MYTHIC BI-WEEKLY: Netherite ingot alloyed with ancient debris & gold!' },
    { day: 15, name: '20x Iron Ingots', rarity: 'common', points: 30, icon: 'iron', mcItem: 'minecraft:iron_ingot', qty: 20, desc: 'Industrial stockpile for heavy rail lines and armor.' },
    { day: 16, name: '16x Gold Ingots', rarity: 'common', points: 35, icon: 'gold', mcItem: 'minecraft:gold_ingot', qty: 16, desc: 'Lustrous gold ingots for bartering and golden apples.' },
    { day: 17, name: '5x Diamonds', rarity: 'legendary', points: 100, icon: 'diamond', mcItem: 'minecraft:diamond', qty: 5, isWednesday: true, desc: 'LEGENDARY WEDNESDAY: Pristine 5x diamond cache!' },
    { day: 18, name: '30x Redstone Dust', rarity: 'common', points: 40, icon: 'redstone', mcItem: 'minecraft:redstone', qty: 30, desc: 'High-grade redstone wiring for complex mechanics.' },
    { day: 19, name: '12x Emeralds', rarity: 'rare', points: 55, icon: 'emerald', mcItem: 'minecraft:emerald', qty: 12, desc: 'Premium currency for master-tier weaponsmiths.' },
    { day: 20, name: '1x Totem of Undying', rarity: 'legendary', points: 80, icon: 'totem', mcItem: 'minecraft:totem_of_undying', qty: 1, desc: 'Cheat death itself with second-chance immortality.' },
    { day: 21, name: '1x Enchanted Book (Mending)', rarity: 'legendary', points: 90, icon: 'book', mcItem: 'minecraft:enchanted_book', qty: 1, desc: 'WEEK 3 MILESTONE: Ancient book of Mending to repair tools.' },
    { day: 22, name: '25x Iron Ingots', rarity: 'common', points: 35, icon: 'iron', mcItem: 'minecraft:iron_ingot', qty: 25, desc: 'High-grade refined smelting output.' },
    { day: 23, name: '20x Gold Ingots', rarity: 'common', points: 40, icon: 'gold', mcItem: 'minecraft:gold_ingot', qty: 20, desc: 'Abundant gold stash for enchanted golden apples.' },
    { day: 24, name: '5x Diamonds', rarity: 'legendary', points: 100, icon: 'diamond', mcItem: 'minecraft:diamond', qty: 5, isWednesday: true, desc: 'LEGENDARY WEDNESDAY: Gleaming diamonds for supreme equipment!' },
    { day: 25, name: '8x Ender Pearls', rarity: 'rare', points: 50, icon: 'ender_pearl', mcItem: 'minecraft:ender_pearl', qty: 8, desc: 'Teleport instantly through enemy lines and dungeons.' },
    { day: 26, name: '15x Emeralds', rarity: 'rare', points: 65, icon: 'emerald', mcItem: 'minecraft:emerald', qty: 15, desc: 'Top-tier village wealth and trading prestige.' },
    { day: 27, name: '3x Golden Apples', rarity: 'rare', points: 70, icon: 'golden_apple', mcItem: 'minecraft:golden_apple', qty: 3, desc: 'Triple golden apple ration for intense boss fights.' },
    { day: 28, name: '1x Netherite Ingot', rarity: 'mythic', points: 250, icon: 'netherite', mcItem: 'minecraft:netherite_ingot', qty: 1, isBiweekly: true, desc: 'MYTHIC BI-WEEKLY: Indestructible Netherite forged in the deepest nether depths!' },
    { day: 29, name: '1x Nether Star', rarity: 'legendary', points: 150, icon: 'nether_star', mcItem: 'minecraft:nether_star', qty: 1, desc: 'Luminous core of the Wither, ready to empower a beacon.' },
    { day: 30, name: '1x Elytra', rarity: 'elytra', points: 500, icon: 'elytra', mcItem: 'minecraft:elytra', qty: 1, isGrandFinale: true, desc: 'ULTRA GRAND PRIZE: Legendary Elytra wings to soar across Dreams TimeSkip!' }
];

export function getEasternDateString(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/New_York',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(d);
        const y = parts.find((p) => p.type === 'year')?.value;
        const m = parts.find((p) => p.type === 'month')?.value;
        const day = parts.find((p) => p.type === 'day')?.value;
        if (y && m && day) return `${y}-${m}-${day}`;
    } catch (_) {}
    return d.toISOString().split('T')[0];
}

export function diffDateDays(todayStr, pastStr) {
    if (!todayStr || !pastStr) return null;
    const p1 = String(todayStr).split('-').map(Number);
    const p2 = String(pastStr).split('-').map(Number);
    if (p1.length !== 3 || p2.length !== 3 || p1.some(Number.isNaN) || p2.some(Number.isNaN)) {
        return null;
    }
    const utc1 = Date.UTC(p1[0], p1[1] - 1, p1[2]);
    const utc2 = Date.UTC(p2[0], p2[1] - 1, p2[2]);
    return Math.round((utc1 - utc2) / (1000 * 60 * 60 * 24));
}

export function isHoliday2xWindow(dateStr = getEasternDateString()) {
    const parts = String(dateStr || '').split('-').map(Number);
    if (parts.length !== 3) return false;
    const [, month, day] = parts;
    return month === 12 && day >= 1 && day <= 25;
}

export function getRewardForStreakDay(streakDay = 1) {
    const normalizedDay = Math.max(1, Number(streakDay) || 1);
    const idx = (normalizedDay - 1) % MC_STREAK_REWARDS_30_DAYS.length;
    return MC_STREAK_REWARDS_30_DAYS[idx];
}

export function formatGiveCommand(ign, reward) {
    const cleanIgn = String(ign || '').trim();
    if (!cleanIgn || !reward?.mcItem) return '';
    return `give ${cleanIgn} ${reward.mcItem} ${Math.max(1, reward.qty || 1)}`;
}

/**
 * Pure state machine to compute the updated Minecraft login streak from a server join event.
 */
export function computeMinecraftLoginStreakUpdate({
    prevStreak = 0,
    bestStreak = 0,
    totalLogins = 0,
    lastLoginDate = '',
    todayStr = getEasternDateString(),
    rankMultiplier = 1,
    ign = ''
} = {}) {
    const safePrev = Math.max(0, Number(prevStreak) || 0);
    const safeBest = Math.max(safePrev, Number(bestStreak) || 0);
    const safeTotal = Math.max(0, Number(totalLogins) || 0);
    const holiday2x = isHoliday2xWindow(todayStr);
    const effectiveMultiplier = Math.max(1, Number(rankMultiplier) || 1) * (holiday2x ? 2 : 1);

    if (lastLoginDate && lastLoginDate === todayStr) {
        const currentReward = getRewardForStreakDay(Math.max(1, safePrev));
        return {
            alreadyLoggedToday: true,
            currentStreak: Math.max(1, safePrev),
            bestStreak: Math.max(safeBest, 1),
            totalLogins: safeTotal + 1,
            lastLoginDate: todayStr,
            pointsAwarded: 0,
            isHoliday2x: holiday2x,
            multiplier: effectiveMultiplier,
            reward: currentReward,
            commands: []
        };
    }

    const daysSinceLast = lastLoginDate ? diffDateDays(todayStr, lastLoginDate) : null;
    const isConsecutive = daysSinceLast === 1;
    const newStreak = isConsecutive ? safePrev + 1 : 1;
    const newBest = Math.max(safeBest, newStreak);
    const reward = getRewardForStreakDay(newStreak);
    const weeklyBonus = newStreak > 0 && newStreak % 7 === 0 ? 50 : 0;
    const pointsAwarded = Math.round(((reward?.points || 20) + weeklyBonus) * effectiveMultiplier);
    const giveCmd = ign ? formatGiveCommand(ign, reward) : '';

    return {
        alreadyLoggedToday: false,
        previousStreak: safePrev,
        currentStreak: newStreak,
        bestStreak: newBest,
        totalLogins: safeTotal + 1,
        lastLoginDate: todayStr,
        pointsAwarded,
        isHoliday2x: holiday2x,
        multiplier: effectiveMultiplier,
        reward,
        commands: giveCmd ? [giveCmd] : []
    };
}
