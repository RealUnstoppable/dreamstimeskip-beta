/**
 * tests/holiday-promo.test.js
 * Verification suite for:
 * 1. Black Friday (active now: Nov 29, 2026) -> Cyber Monday (starts 12:00 PM EST Nov 30, 2026)
 * 2. 12 Days of Christmas Teaser right after Cyber Monday ends (Dec 1 – Dec 13, 2026)
 * 3. 12 Days of Christmas Daily Unlocks (Dec 14 – Dec 25, 2026) & multi-year future proofing
 * 4. Time-gated seasonal promo validation, Cart/Checkout/Mailbox/Navbar/Backend wiring, and UI rendering
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
    TWELVE_DAYS_DEALS,
    getHolidayScheduleForYear,
    getHolidayCampaignState,
    validateSeasonalPromoCode,
    getLoyaltyPointsMultiplier,
    getActiveSeasonalCoupons,
    mountHolidayPromo
} from '../js/holiday-promo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

describe('Holiday Campaign Engine (Black Friday -> Cyber Monday 12pm -> 12 Days Teaser -> 12 Days)', () => {
    test('treats current timestamp (2026-11-29T19:19:27-05:00) as active Black Friday counting down to Cyber Monday 12 PM EST', () => {
        const now = new Date('2026-11-29T19:19:27-05:00');
        const state = getHolidayCampaignState(now);

        expect(state.phase).toBe('black_friday');
        expect(state.isActive).toBe(true);
        expect(state.promoCode).toBe('BLACKFRIDAY25');
        expect(state.discountPercent).toBe(25);
        expect(state.countdownTargetMs).toBe(new Date('2026-11-30T12:00:00-05:00').getTime());
        expect(state.countdownLabel).toContain('12:00 PM EST');
        expect(state.stages.find(s => s.id === 'black_friday').status).toBe('current');
        expect(state.stages.find(s => s.id === 'cyber_monday').status).toBe('upcoming');
    });

    test('stays in Black Friday at 11:59:59 AM EST on Nov 30 and switches to Cyber Monday at exact 12:00:00 PM EST', () => {
        const justBeforeNoon = getHolidayCampaignState(new Date('2026-11-30T11:59:59-05:00'));
        expect(justBeforeNoon.phase).toBe('black_friday');
        expect(justBeforeNoon.promoCode).toBe('BLACKFRIDAY25');

        const exactNoon = getHolidayCampaignState(new Date('2026-11-30T12:00:00-05:00'));
        expect(exactNoon.phase).toBe('cyber_monday');
        expect(exactNoon.promoCode).toBe('CYBERMONDAY30');
        expect(exactNoon.discountPercent).toBe(30);
        expect(exactNoon.pointsMultiplier).toBe(2);
        expect(exactNoon.nextStageTease).toContain('12 Days of Christmas');
        expect(exactNoon.stages.find(s => s.id === 'black_friday').status).toBe('done');
        expect(exactNoon.stages.find(s => s.id === 'cyber_monday').status).toBe('current');
    });

    test('transitions immediately after Cyber Monday deals end into 12 Days of Christmas Teaser', () => {
        const rightAfterCyber = getHolidayCampaignState(new Date('2026-12-01T00:00:00-05:00'));
        expect(rightAfterCyber.phase).toBe('xmas_teaser');
        expect(rightAfterCyber.isActive).toBe(true);
        expect(rightAfterCyber.promoCode).toBe('HOLIDAY15');
        expect(rightAfterCyber.discountPercent).toBe(15);
        expect(rightAfterCyber.headline).toContain('12 Days of Christmas');
        expect(rightAfterCyber.countdownTargetMs).toBe(new Date('2026-12-14T00:00:00-05:00').getTime());
        expect(rightAfterCyber.twelveDays.every(d => d.unlocked === false)).toBe(true);
    });

    test('automatically unlocks 12 Days of Christmas day by day from Dec 14 through Dec 25', () => {
        expect(TWELVE_DAYS_DEALS).toHaveLength(12);

        const day1 = getHolidayCampaignState(new Date('2026-12-14T09:00:00-05:00'));
        expect(day1.phase).toBe('twelve_days_christmas');
        expect(day1.dayNumber).toBe(1);
        expect(day1.promoCode).toBe('XMASDAY1');
        expect(day1.discountPercent).toBe(20);
        expect(day1.twelveDays.filter(d => d.unlocked)).toHaveLength(1);

        const day5 = getHolidayCampaignState(new Date('2026-12-18T14:00:00-05:00'));
        expect(day5.dayNumber).toBe(5);
        expect(day5.promoCode).toBe('XMASDAY5');
        expect(day5.discountPercent).toBe(25);
        expect(day5.pointsMultiplier).toBe(1.5);
        expect(day5.twelveDays.filter(d => d.unlocked)).toHaveLength(5);

        const day12 = getHolidayCampaignState(new Date('2026-12-25T20:00:00-05:00'));
        expect(day12.dayNumber).toBe(12);
        expect(day12.promoCode).toBe('XMASDAY12');
        expect(day12.discountPercent).toBe(35);
        expect(day12.pointsMultiplier).toBe(2);
        expect(day12.twelveDays.filter(d => d.unlocked)).toHaveLength(12);
    });

    test('cleanly ends seasonal promotion after Dec 25 and future-proofs 2027/2028 schedules', () => {
        const dec26 = getHolidayCampaignState(new Date('2026-12-26T00:00:00-05:00'));
        expect(dec26.phase).toBe('post_holiday');
        expect(dec26.isActive).toBe(false);

        const sched2027 = getHolidayScheduleForYear(2027);
        // 2027 Thanksgiving = Nov 25 -> Black Friday Nov 26, Cyber Monday Nov 29 12:00 PM EST
        expect(sched2027.thanksgivingDay).toBe(25);
        expect(getHolidayCampaignState(new Date('2027-11-26T10:00:00-05:00')).phase).toBe('black_friday');
        expect(getHolidayCampaignState(new Date('2027-11-29T12:00:00-05:00')).phase).toBe('cyber_monday');
        expect(getHolidayCampaignState(new Date('2027-12-02T12:00:00-05:00')).phase).toBe('xmas_teaser');
        expect(getHolidayCampaignState(new Date('2027-12-16T12:00:00-05:00')).dayNumber).toBe(3);
    });
});

describe('Seasonal Promo Code Validation & Multipliers', () => {
    test('validates BLACKFRIDAY25 during Black Friday and explains CYBERMONDAY30 unlocks at 12 PM EST', () => {
        const bfNow = new Date('2026-11-29T19:19:27-05:00');
        const bfRes = validateSeasonalPromoCode('BLACKFRIDAY25', bfNow);
        expect(bfRes.valid).toBe(true);
        expect(bfRes.discountRate).toBe(0.25);

        const cmEarly = validateSeasonalPromoCode('CYBERMONDAY30', bfNow);
        expect(cmEarly.isSeasonal).toBe(true);
        expect(cmEarly.valid).toBe(false);
        expect(cmEarly.status).toBe('upcoming');
        expect(cmEarly.reason).toContain('12:00 PM EST');
    });

    test('validates CYBERMONDAY30 / CYBER30 during Cyber Monday and expires BLACKFRIDAY25', () => {
        const cmNow = new Date('2026-11-30T15:00:00-05:00');
        expect(validateSeasonalPromoCode('CYBERMONDAY30', cmNow).valid).toBe(true);
        expect(validateSeasonalPromoCode('CYBER30', cmNow).discountRate).toBe(0.30);

        const expiredBf = validateSeasonalPromoCode('BLACKFRIDAY25', cmNow);
        expect(expiredBf.valid).toBe(false);
        expect(expiredBf.status).toBe('expired');
        expect(expiredBf.reason).toContain('CYBERMONDAY30');
        expect(getLoyaltyPointsMultiplier(cmNow)).toBe(2);
    });

    test('validates HOLIDAY15 during teaser and daily XMASDAY codes only once unlocked', () => {
        const teaserNow = new Date('2026-12-03T12:00:00-05:00');
        expect(validateSeasonalPromoCode('HOLIDAY15', teaserNow).valid).toBe(true);
        expect(validateSeasonalPromoCode('XMASDAY1', teaserNow).valid).toBe(false);

        const day4Now = new Date('2026-12-17T12:00:00-05:00');
        expect(validateSeasonalPromoCode('XMASDAY4', day4Now).valid).toBe(true);
        expect(validateSeasonalPromoCode('XMASDAY4', day4Now).discountPercent).toBe(25);
        expect(validateSeasonalPromoCode('12DAYS25', day4Now).valid).toBe(true);
        expect(validateSeasonalPromoCode('XMASDAY8', day4Now).valid).toBe(false);
    });

    test('returns active seasonal coupons matching the current phase', () => {
        const bfCoupons = getActiveSeasonalCoupons(new Date('2026-11-29T19:19:27-05:00'));
        expect(bfCoupons[0].code).toBe('BLACKFRIDAY25');

        const teaserCoupons = getActiveSeasonalCoupons(new Date('2026-12-02T12:00:00-05:00'));
        expect(teaserCoupons[0].code).toBe('HOLIDAY15');

        const day12Coupons = getActiveSeasonalCoupons(new Date('2026-12-25T12:00:00-05:00'));
        expect(day12Coupons.map(c => c.code)).toContain('XMASDAY12');
        expect(day12Coupons.map(c => c.code)).toContain('12DAYS25');
    });
});

describe('Holiday UI Mounting & Cross-Site Integration', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="mount"></div>';
        localStorage.clear();
        sessionStorage.clear();
    });

    afterEach(() => {
        const mount = document.getElementById('mount');
        if (mount && mount._holidayTimer) {
            clearInterval(mount._holidayTimer);
        }
    });

    test('mounts full holiday hub with 12-day preview calendar and accessible copy button', () => {
        const mount = document.getElementById('mount');
        const state = mountHolidayPromo(mount, {
            variant: 'full',
            now: new Date('2026-11-29T19:19:27-05:00')
        });

        expect(state.phase).toBe('black_friday');
        expect(mount.innerHTML).toContain('BLACKFRIDAY25');
        expect(mount.innerHTML).toContain('Cyber Monday Starts (12:00 PM EST) In');
        expect(mount.innerHTML).toContain('Preview 12 Days of Christmas Calendar');
        expect(mount.querySelectorAll('.holiday-day-tile')).toHaveLength(12);

        const copyBtn = mount.querySelector('[data-holiday-copy="BLACKFRIDAY25"]');
        expect(copyBtn).not.toBeNull();
        expect(copyBtn.disabled).toBe(false);
        const statusEl = mount.querySelector('.holiday-copy-status');
        expect(statusEl.getAttribute('role')).toBe('status');

        copyBtn.click();
        expect(localStorage.getItem('activePromoCode')).toBe('BLACKFRIDAY25');
        expect(sessionStorage.getItem('appliedPromo')).toBe('BLACKFRIDAY25');
        expect(copyBtn.disabled).toBe(false);
    });

    test('renders open 12-day teaser automatically after Cyber Monday ends', () => {
        const mount = document.getElementById('mount');
        mountHolidayPromo(mount, {
            variant: 'full',
            now: new Date('2026-12-01T10:00:00-05:00')
        });

        expect(mount.innerHTML).toContain('COMING SOON • 12 DAYS OF CHRISTMAS');
        expect(mount.innerHTML).toContain('HOLIDAY15');
        const detailsEl = mount.querySelector('.holiday-calendar-details');
        expect(detailsEl.hasAttribute('open')).toBe(true);
    });

    test('collapses 12-day calendar by default on mobile viewports and compact mounts', () => {
        const originalInnerWidth = window.innerWidth;
        try {
            Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
            const mount = document.getElementById('mount');
            mountHolidayPromo(mount, {
                variant: 'full',
                now: new Date('2026-12-03T10:00:00-05:00')
            });

            const mobileDetails = mount.querySelector('.holiday-calendar-details');
            expect(mobileDetails).not.toBeNull();
            expect(mobileDetails.hasAttribute('open')).toBe(false);
            expect(mount.querySelectorAll('.holiday-carousel-controls')).toHaveLength(2);
            expect(mount.querySelectorAll('.holiday-day-tile')).toHaveLength(12);

            Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true, writable: true });
            mountHolidayPromo(mount, {
                variant: 'compact',
                now: new Date('2026-12-03T10:00:00-05:00')
            });
            const compactDetails = mount.querySelector('.holiday-calendar-details');
            expect(compactDetails.hasAttribute('open')).toBe(false);
        } finally {
            Object.defineProperty(window, 'innerWidth', { value: originalInnerWidth, configurable: true, writable: true });
        }
    });

    test('wires holiday promo CSS/JS cleanly across primary site pages and backend', () => {
        const pages = [
            'index.html',
            'store.html',
            'cart.html',
            'checkout.html',
            'dts.html',
            'medixly-pricing.html',
            'medixly.html',
            'unstoppable.html',
            'detailing.html'
        ];

        for (const page of pages) {
            const content = fs.readFileSync(path.join(ROOT_DIR, page), 'utf8');
            expect(content).toContain('/css/holiday-promo.css');
        }

        const serverJs = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');
        expect(serverJs).toContain('validateSeasonalPromoCode');

        const functionsJs = fs.readFileSync(path.join(ROOT_DIR, 'functions', 'index.js'), 'utf8');
        expect(functionsJs).toContain('BLACKFRIDAY25');
        expect(functionsJs).toContain('CYBERMONDAY30');
        expect(functionsJs).toContain('getSeasonalPromoDiscountPercentServer');
    });
});
