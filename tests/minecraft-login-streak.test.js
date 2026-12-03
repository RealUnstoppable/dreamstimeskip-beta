/**
 * @jest-environment jsdom
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
    getEasternDateString,
    isHoliday2xWindow,
    getRewardForStreakDay,
    formatGiveCommand,
    computeMinecraftLoginStreakUpdate
} from '../js/minecraft-streak-utils.js';
import { updateMinecraftServerStreakUI } from '../js/account.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

describe('Live Minecraft Server Login Streak System', () => {
    test('detects Eastern Holiday 2X window between Dec 1 and Dec 25', () => {
        expect(isHoliday2xWindow('2026-12-03')).toBe(true);
        expect(isHoliday2xWindow('2026-12-25')).toBe(true);
        expect(isHoliday2xWindow('2026-11-30')).toBe(false);
        expect(isHoliday2xWindow('2026-12-26')).toBe(false);
        expect(getEasternDateString(new Date('2026-12-03T15:00:00Z'))).toBe('2026-12-03');
    });

    test('computes consecutive streaks, idempotent same-day joins, resets, and Holiday 2X points', () => {
        // Day 1 starter login during holiday window
        const day1 = computeMinecraftLoginStreakUpdate({
            prevStreak: 0,
            lastLoginDate: '',
            todayStr: '2026-12-03',
            ign: 'Dreamer_01'
        });
        expect(day1.alreadyLoggedToday).toBe(false);
        expect(day1.currentStreak).toBe(1);
        expect(day1.isHoliday2x).toBe(true);
        expect(day1.pointsAwarded).toBe(40); // 20 base * 2x Holiday
        expect(day1.commands).toEqual(['give Dreamer_01 minecraft:iron_ingot 10']);

        // Same-day relog does not double-award points or bump day count
        const relog = computeMinecraftLoginStreakUpdate({
            prevStreak: day1.currentStreak,
            bestStreak: day1.bestStreak,
            totalLogins: day1.totalLogins,
            lastLoginDate: '2026-12-03',
            todayStr: '2026-12-03',
            ign: 'Dreamer_01'
        });
        expect(relog.alreadyLoggedToday).toBe(true);
        expect(relog.currentStreak).toBe(1);
        expect(relog.totalLogins).toBe(2);
        expect(relog.pointsAwarded).toBe(0);
        expect(relog.commands).toEqual([]);

        // Consecutive Day 7 weekly milestone with rank multiplier
        const day7 = computeMinecraftLoginStreakUpdate({
            prevStreak: 6,
            bestStreak: 6,
            totalLogins: 6,
            lastLoginDate: '2026-12-08',
            todayStr: '2026-12-09',
            rankMultiplier: 2,
            ign: 'Dreamer_01'
        });
        expect(day7.currentStreak).toBe(7);
        expect(day7.reward.name).toBe('1x Enchanted Book');
        expect(day7.pointsAwarded).toBe(500); // (75 + 50 weekly bonus) * (2 rank * 2 holiday)

        // Missed day resets currentStreak to 1 but keeps bestStreak
        const reset = computeMinecraftLoginStreakUpdate({
            prevStreak: 7,
            bestStreak: 7,
            totalLogins: 7,
            lastLoginDate: '2026-12-09',
            todayStr: '2026-12-12',
            ign: 'Dreamer_01'
        });
        expect(reset.currentStreak).toBe(1);
        expect(reset.bestStreak).toBe(7);
        expect(formatGiveCommand('Alex_OG', getRewardForStreakDay(30))).toBe('give Alex_OG minecraft:elytra 1');
    });

    test('updates account dashboard Minecraft login streak HUD widgets cleanly', () => {
        document.body.innerHTML = `
            <img id="mc-dashboard-head" src="" />
            <strong id="mc-dashboard-linked-ign"></strong>
            <span id="mc-server-streak-count"></span>
            <span id="mc-server-last-login"></span>
            <strong id="billing-mc-ign"></strong>
        `;

        updateMinecraftServerStreakUI({
            minecraftUsername: 'Unstoppable_MC',
            minecraftLoginStreak: {
                currentStreak: 14,
                totalLogins: 19,
                lastLoginDate: '2026-12-03'
            }
        });

        expect(document.getElementById('mc-dashboard-linked-ign').textContent).toBe('Unstoppable_MC');
        expect(document.getElementById('mc-server-streak-count').textContent).toBe('14');
        expect(document.getElementById('mc-server-last-login').textContent).toContain('2026-12-03 (19 logins)');
        expect(document.getElementById('billing-mc-ign').textContent).toBe('Unstoppable_MC');
        expect(document.getElementById('mc-dashboard-head').src).toContain('Unstoppable_MC');
    });

    test('exposes recordMinecraftLogin and getMinecraftLoginStreak across backend & frontend UI', () => {
        const functionsJs = fs.readFileSync(path.join(ROOT_DIR, 'functions', 'index.js'), 'utf8');
        const serverJs = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');
        const accountHtml = fs.readFileSync(path.join(ROOT_DIR, 'account.html'), 'utf8');
        const dtsHtml = fs.readFileSync(path.join(ROOT_DIR, 'dts.html'), 'utf8');

        expect(functionsJs).toContain('exports.recordMinecraftLogin');
        expect(functionsJs).toContain('exports.getMinecraftLoginStreak');
        expect(serverJs).toContain('/api/minecraft/login');
        expect(serverJs).toContain('/api/minecraft/login-streak');
        expect(accountHtml).toContain('id="mc-server-login-streak-bar"');
        expect(accountHtml).toContain('id="mc-server-streak-count"');
        expect(dtsHtml).not.toContain('rewardsDeliveryDate: "2026-10-20"');
        expect(dtsHtml).toContain('getMinecraftLoginStreak');
    });
});
