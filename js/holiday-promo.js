/**
 * js/holiday-promo.js
 * Centralized, Future-Proof Holiday Campaign Engine & UI Mount
 *
 * Timeline (America/New_York / EST -05:00):
 * 1. black_friday           : Friday after US Thanksgiving 00:00 EST -> Cyber Monday 12:00 PM EST
 * 2. cyber_monday           : Cyber Monday 12:00 PM EST -> Midnight EST (end of Cyber Monday)
 * 3. xmas_teaser            : End of Cyber Monday -> Dec 14 00:00 EST (Teases 12 Days of Christmas)
 * 4. twelve_days_christmas  : Dec 14 00:00 EST -> Dec 26 00:00 EST (Days 1..12 auto-unlock daily)
 * 5. post_holiday           : Rest of the year (inactive, auto-resumes next November)
 */

function escapeHTML(str) {
    if (str == null) return "";
    if (typeof str !== 'string') str = String(str);
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

export const HOLIDAY_TIMEZONE = 'America/New_York';

export const TWELVE_DAYS_DEALS = [
    {
        day: 1,
        month: 12,
        dayOfMonth: 14,
        dateLabel: 'Dec 14',
        code: 'XMASDAY1',
        discountPercent: 20,
        pointsMultiplier: 1,
        title: 'Day 1: Holiday Kickoff Drop',
        teaserHint: 'Opening day apparel & merch savings',
        description: '20% OFF all Unstoppable Collection apparel, hoodies, and tees to open the 12 Days of Christmas.',
        ctaHref: 'store.html?category=apparel',
        ctaLabel: 'Shop Apparel'
    },
    {
        day: 2,
        month: 12,
        dayOfMonth: 15,
        dateLabel: 'Dec 15',
        code: 'XMASDAY2',
        discountPercent: 20,
        pointsMultiplier: 1,
        title: 'Day 2: Collector Music & Art',
        teaserHint: 'Vinyl records & gallery print offer',
        description: '20% OFF collector Vinyl LPs, metallic art prints, and official ecosystem merch.',
        ctaHref: 'store.html?category=music',
        ctaLabel: 'Shop Music & Art'
    },
    {
        day: 3,
        month: 12,
        dayOfMonth: 16,
        dateLabel: 'Dec 16',
        code: 'XMASDAY3',
        discountPercent: 20,
        pointsMultiplier: 1,
        title: 'Day 3: Stocking Stuffers & Gear',
        teaserHint: 'Caps, mugs & desk gear deal',
        description: '20% OFF caps, ceramic mugs, mousepads, and stocking-stuffer essentials.',
        ctaHref: 'store.html?category=accessories',
        ctaLabel: 'Shop Accessories'
    },
    {
        day: 4,
        month: 12,
        dayOfMonth: 17,
        dateLabel: 'Dec 17',
        code: 'XMASDAY4',
        discountPercent: 25,
        pointsMultiplier: 1,
        title: 'Day 4: Winter Fleece Upgrade',
        teaserHint: 'Extra savings on heavyweight fleece',
        description: '25% OFF storewide including the 400 GSM Unstoppable Hoodie & Heritage Collection.',
        ctaHref: 'store.html?source=unstoppable',
        ctaLabel: 'Shop Unstoppable'
    },
    {
        day: 5,
        month: 12,
        dayOfMonth: 18,
        dateLabel: 'Dec 18',
        code: 'XMASDAY5',
        discountPercent: 25,
        pointsMultiplier: 1.5,
        title: 'Day 5: 1.5X Loyalty Surge',
        teaserHint: 'Discount + boosted loyalty points',
        description: '25% OFF storewide plus 1.5X Unstoppable Loyalty Points earned on every order.',
        ctaHref: 'store.html',
        ctaLabel: 'Earn 1.5X Points'
    },
    {
        day: 6,
        month: 12,
        dayOfMonth: 19,
        dateLabel: 'Dec 19',
        code: 'XMASDAY6',
        discountPercent: 25,
        pointsMultiplier: 1,
        title: 'Day 6: Dreams Realm Spotlight',
        teaserHint: 'Dreams TimeSkip & seasonal rewards',
        description: '25% OFF storewide plus Dreams Christmas in-game seasonal quests & crate drops.',
        ctaHref: 'dts.html#dreams-christmas-banner',
        ctaLabel: 'Explore Dreams Christmas'
    },
    {
        day: 7,
        month: 12,
        dayOfMonth: 20,
        dateLabel: 'Dec 20',
        code: 'XMASDAY7',
        discountPercent: 25,
        pointsMultiplier: 1,
        title: 'Day 7: Medixly Audio Celebration',
        teaserHint: 'Soundwave gear & lossless audio pass',
        description: '25% OFF all HarmonyTunes & Medixly store gear alongside locked-rate streaming passes.',
        ctaHref: 'medixly-pricing.html',
        ctaLabel: 'View Medixly Pass'
    },
    {
        day: 8,
        month: 12,
        dayOfMonth: 21,
        dateLabel: 'Dec 21',
        code: 'XMASDAY8',
        discountPercent: 30,
        pointsMultiplier: 1,
        title: 'Day 8: Winter Solstice 30% Flash',
        teaserHint: '30% storewide solstice jump',
        description: 'Winter Solstice tier unlocked: take 30% OFF everything across the Unstoppable Store.',
        ctaHref: 'store.html',
        ctaLabel: 'Claim 30% Off'
    },
    {
        day: 9,
        month: 12,
        dayOfMonth: 22,
        dateLabel: 'Dec 22',
        code: 'XMASDAY9',
        discountPercent: 30,
        pointsMultiplier: 1,
        title: 'Day 9: Collector Vault Night',
        teaserHint: 'Limited prints, vinyl & heritage drops',
        description: '30% OFF storewide on limited collector editions and official Unstoppable apparel.',
        ctaHref: 'store.html',
        ctaLabel: 'Browse Vault'
    },
    {
        day: 10,
        month: 12,
        dayOfMonth: 23,
        dateLabel: 'Dec 23',
        code: 'XMASDAY10',
        discountPercent: 30,
        pointsMultiplier: 1,
        title: 'Day 10: Holiday Rush Special',
        teaserHint: 'Last-minute 30% storewide perk',
        description: '30% OFF all store merchandise, digital passes, and gift picks before Christmas Eve.',
        ctaHref: 'store.html',
        ctaLabel: 'Shop Gifts'
    },
    {
        day: 11,
        month: 12,
        dayOfMonth: 24,
        dateLabel: 'Dec 24',
        code: 'XMASDAY11',
        discountPercent: 30,
        pointsMultiplier: 2,
        title: 'Day 11: Christmas Eve 2X Points',
        teaserHint: '30% off + double loyalty points',
        description: 'Christmas Eve bonus: 30% OFF storewide plus 2X Loyalty Points on every checkout.',
        ctaHref: 'store.html',
        ctaLabel: 'Shop Eve Deals'
    },
    {
        day: 12,
        month: 12,
        dayOfMonth: 25,
        dateLabel: 'Dec 25',
        code: 'XMASDAY12',
        discountPercent: 35,
        pointsMultiplier: 2,
        title: 'Day 12: Christmas Day Grand Finale',
        teaserHint: 'Biggest holiday offer of the year',
        description: 'Our biggest holiday deal: 35% OFF storewide plus 2X Loyalty Points all Christmas Day.',
        ctaHref: 'store.html',
        ctaLabel: 'Claim Finale 35% Off'
    }
];

/**
 * Convert an America/New_York wall-clock date/time during Nov/Dec (EST, UTC-05:00) to epoch ms.
 * Uses Temporal.ZonedDateTime when natively supported, with exact UTC-5 offset fallback.
 */
function toEasternMs(year, month, day, hour = 0, minute = 0, second = 0) {
    // Handle overflow days (e.g., Nov 31 -> Dec 1) cleanly via Date.UTC normalization
    const normalized = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    const nYear = normalized.getUTCFullYear();
    const nMonth = normalized.getUTCMonth() + 1;
    const nDay = normalized.getUTCDate();
    const nHour = normalized.getUTCHours();
    const nMinute = normalized.getUTCMinutes();
    const nSecond = normalized.getUTCSeconds();

    if (typeof globalThis !== 'undefined' && globalThis.Temporal && globalThis.Temporal.PlainDate) {
        try {
            const zdt = globalThis.Temporal.PlainDate
                .from({ year: nYear, month: nMonth, day: nDay })
                .toZonedDateTime({
                    timeZone: HOLIDAY_TIMEZONE,
                    plainTime: { hour: nHour, minute: nMinute, second: nSecond }
                });
            return zdt.epochMilliseconds;
        } catch (_) {
            // Fall through to standard EST offset
        }
    }

    // Standard Eastern Time (EST = UTC-5) covers all dates from 2nd Sunday of Nov through Dec 31
    return Date.UTC(nYear, nMonth - 1, nDay, nHour + 5, nMinute, nSecond);
}

/**
 * Extract America/New_York calendar components (year, month, day, hour, minute, second)
 */
export function getEasternDateParts(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    const epochMs = Number.isNaN(d.getTime()) ? Date.now() : d.getTime();

    if (typeof globalThis !== 'undefined' && globalThis.Temporal && globalThis.Temporal.Instant) {
        try {
            const zdt = globalThis.Temporal.Instant
                .fromEpochMilliseconds(epochMs)
                .toZonedDateTimeISO(HOLIDAY_TIMEZONE);
            return {
                year: zdt.year,
                month: zdt.month,
                day: zdt.day,
                hour: zdt.hour,
                minute: zdt.minute,
                second: zdt.second,
                epochMs
            };
        } catch (_) {
            // Fall back to Intl.DateTimeFormat
        }
    }

    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: HOLIDAY_TIMEZONE,
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
            hourCycle: 'h23'
        }).formatToParts(new Date(epochMs));

        const map = {};
        for (const p of parts) {
            if (p.type !== 'literal') map[p.type] = parseInt(p.value, 10);
        }
        return {
            year: map.year,
            month: map.month,
            day: map.day,
            hour: map.hour === 24 ? 0 : map.hour,
            minute: map.minute,
            second: map.second,
            epochMs
        };
    } catch (_) {
        // Offline / minimal JS runtime fallback (EST = UTC-5)
        const est = new Date(epochMs - 5 * 3600 * 1000);
        return {
            year: est.getUTCFullYear(),
            month: est.getUTCMonth() + 1,
            day: est.getUTCDate(),
            hour: est.getUTCHours(),
            minute: est.getUTCMinutes(),
            second: est.getUTCSeconds(),
            epochMs
        };
    }
}

/**
 * Compute future-proof holiday campaign milestones for any given calendar year.
 * For 2026:
 * - Thanksgiving: Nov 26, 2026
 * - Black Friday window: Nov 27, 2026 00:00 EST -> Nov 30, 2026 12:00 PM EST
 * - Cyber Monday window: Nov 30, 2026 12:00 PM EST -> Dec 1, 2026 00:00 EST
 * - 12 Days Teaser: Dec 1, 2026 00:00 EST -> Dec 14, 2026 00:00 EST
 * - 12 Days of Christmas: Dec 14, 2026 00:00 EST -> Dec 26, 2026 00:00 EST
 */
export function getHolidayScheduleForYear(year) {
    const nov1Day = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0=Sun..4=Thu
    const firstThursdayOffset = (4 - nov1Day + 7) % 7;
    const thanksgivingDay = 1 + firstThursdayOffset + 21; // 4th Thursday of November

    const blackFridayStartMs = toEasternMs(year, 11, thanksgivingDay + 1, 0, 0, 0);
    const cyberMondayStartMs = toEasternMs(year, 11, thanksgivingDay + 4, 12, 0, 0);
    const cyberMondayEndMs = toEasternMs(year, 11, thanksgivingDay + 5, 0, 0, 0);
    const xmasTeaserStartMs = cyberMondayEndMs;
    const twelveDaysStartMs = toEasternMs(year, 12, 14, 0, 0, 0);
    const twelveDaysEndMs = toEasternMs(year, 12, 26, 0, 0, 0);

    return {
        year,
        thanksgivingDay,
        blackFridayStartMs,
        cyberMondayStartMs,
        cyberMondayEndMs,
        xmasTeaserStartMs,
        twelveDaysStartMs,
        twelveDaysEndMs
    };
}

/**
 * Resolve optional browser preview parameter (?promoPreview=...) without modifying clock when absent.
 */
function resolvePreviewDate(nowInput, options = {}) {
    if (nowInput !== undefined && nowInput !== null) {
        return nowInput instanceof Date ? nowInput : new Date(nowInput);
    }

    let previewPhase = options.previewPhase || '';
    let previewDay = parseInt(options.previewDay || '0', 10) || 1;

    if (!previewPhase && typeof window !== 'undefined') {
        if (window.__HOLIDAY_PREVIEW__ && window.__HOLIDAY_PREVIEW__.phase) {
            previewPhase = String(window.__HOLIDAY_PREVIEW__.phase).toLowerCase();
            previewDay = parseInt(window.__HOLIDAY_PREVIEW__.day || '1', 10) || 1;
        } else if (window.location && window.location.search) {
            try {
                const params = new URLSearchParams(window.location.search);
                const q = (params.get('promoPreview') || '').toLowerCase().trim();
                if (q) {
                    previewPhase = q;
                    previewDay = Math.min(12, Math.max(1, parseInt(params.get('promoDay') || '1', 10) || 1));
                }
            } catch (_) {}
        }
    }

    const baseYear = getEasternDateParts(new Date()).year;
    const sched = getHolidayScheduleForYear(baseYear);

    if (previewPhase === 'black_friday') {
        return new Date(sched.cyberMondayStartMs - 16 * 3600 * 1000);
    }
    if (previewPhase === 'cyber_monday') {
        return new Date(sched.cyberMondayStartMs + 2 * 3600 * 1000);
    }
    if (previewPhase === 'xmas_teaser') {
        return new Date(sched.xmasTeaserStartMs + 12 * 3600 * 1000);
    }
    if (previewPhase === 'twelve_days_christmas' || previewPhase === '12_days') {
        const clampedDay = Math.min(12, Math.max(1, previewDay));
        return new Date(sched.twelveDaysStartMs + (clampedDay - 1) * 86400000 + 10 * 3600 * 1000);
    }

    return new Date();
}

/**
 * Format remaining milliseconds into padded countdown components
 */
export function formatHolidayCountdown(remainingMs) {
    const safeMs = Math.max(0, Number(remainingMs) || 0);
    const totalSeconds = Math.floor(safeMs / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return {
        remainingMs: safeMs,
        isExpired: safeMs <= 0,
        days,
        hours,
        minutes,
        seconds,
        daysStr: String(days).padStart(2, '0'),
        hoursStr: String(hours).padStart(2, '0'),
        minutesStr: String(minutes).padStart(2, '0'),
        secondsStr: String(seconds).padStart(2, '0'),
        compact: days > 0
            ? `${days}d ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`
            : `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`
    };
}

/**
 * Format an epoch timestamp as a readable EST label (e.g., "Nov 30, 12:00 PM EST")
 */
export function formatEasternDateTime(epochMs) {
    try {
        return new Intl.DateTimeFormat('en-US', {
            timeZone: HOLIDAY_TIMEZONE,
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZoneName: 'short'
        }).format(new Date(epochMs));
    } catch (_) {
        return 'EST';
    }
}

/**
 * Compute complete seasonal campaign state at a given instant
 */
export function getHolidayCampaignState(nowInput = null, options = {}) {
    const effectiveDate = resolvePreviewDate(nowInput, options);
    const eastern = getEasternDateParts(effectiveDate);
    const schedule = getHolidayScheduleForYear(eastern.year);
    const nowMs = eastern.epochMs;

    const cyberStartLabel = formatEasternDateTime(schedule.cyberMondayStartMs);
    const xmasStartLabel = formatEasternDateTime(schedule.twelveDaysStartMs);

    let phase = 'post_holiday';
    let isActive = false;
    let badgeText = 'Seasonal Offers';
    let headline = 'Unstoppable Seasonal Collection';
    let subcopy = 'Explore official gear, music passes, and Dreams TimeSkip perks.';
    let promoCode = '';
    let discountPercent = 0;
    let pointsMultiplier = 1;
    let countdownTargetMs = 0;
    let countdownLabel = '';
    let nextStageTease = '';
    let dayNumber = 0;
    let todayDeal = null;

    if (nowMs >= schedule.blackFridayStartMs && nowMs < schedule.cyberMondayStartMs) {
        phase = 'black_friday';
        isActive = true;
        badgeText = 'BLACK FRIDAY LIVE NOW';
        headline = 'Black Friday Is Still Live — 25% Off Storewide';
        subcopy = `Take 25% off the Unstoppable Collection right now with code BLACKFRIDAY25. Cyber Monday flash deals start ${cyberStartLabel} with 30% off and 2X loyalty points.`;
        promoCode = 'BLACKFRIDAY25';
        discountPercent = 25;
        pointsMultiplier = 1;
        countdownTargetMs = schedule.cyberMondayStartMs;
        countdownLabel = 'Cyber Monday Starts (12:00 PM EST) In';
        nextStageTease = 'Up next at 12:00 PM EST: Cyber Monday 30% OFF + 2X Loyalty Points, followed by our 12 Days of Christmas countdown.';
    } else if (nowMs >= schedule.cyberMondayStartMs && nowMs < schedule.cyberMondayEndMs) {
        phase = 'cyber_monday';
        isActive = true;
        badgeText = 'CYBER MONDAY FLASH SALE';
        headline = 'Cyber Monday Deals Are Live — 30% Off + 2X Points';
        subcopy = 'Our biggest cyber savings of the weekend: apply code CYBERMONDAY30 for 30% off storewide and earn 2X Unstoppable Loyalty Points until midnight EST.';
        promoCode = 'CYBERMONDAY30';
        discountPercent = 30;
        pointsMultiplier = 2;
        countdownTargetMs = schedule.cyberMondayEndMs;
        countdownLabel = 'Cyber Monday Deals End In';
        nextStageTease = 'Coming right after Cyber Monday ends: we start teasing the 12 Days of Christmas (Dec 14–25) with 12 daily mystery drops!';
    } else if (nowMs >= schedule.xmasTeaserStartMs && nowMs < schedule.twelveDaysStartMs) {
        phase = 'xmas_teaser';
        isActive = true;
        badgeText = 'COMING SOON • 12 DAYS OF CHRISTMAS';
        headline = 'Cyber Monday Wrapped — 12 Days of Christmas Starts Dec 14';
        subcopy = `12 consecutive days of daily drops, mystery promo codes, and holiday point multipliers begin ${xmasStartLabel}. Use early-bird code HOLIDAY15 for 15% off while you count down to Day 1.`;
        promoCode = 'HOLIDAY15';
        discountPercent = 15;
        pointsMultiplier = 1;
        countdownTargetMs = schedule.twelveDaysStartMs;
        countdownLabel = 'Day 1 Unlocks (Dec 14 EST) In';
        nextStageTease = 'Preview all 12 mystery days below — a fresh gift, store deal, or bonus multiplier unlocks every midnight EST from Dec 14 to Dec 25.';
    } else if (nowMs >= schedule.twelveDaysStartMs && nowMs < schedule.twelveDaysEndMs) {
        phase = 'twelve_days_christmas';
        isActive = true;
        const elapsedDays = Math.floor((nowMs - schedule.twelveDaysStartMs) / 86400000);
        dayNumber = Math.min(12, Math.max(1, elapsedDays + 1));
        todayDeal = TWELVE_DAYS_DEALS[dayNumber - 1];

        badgeText = `12 DAYS OF CHRISTMAS • DAY ${dayNumber} OF 12`;
        headline = `${todayDeal.title} — ${todayDeal.discountPercent}% Off`;
        subcopy = `${todayDeal.description} Apply today's code ${todayDeal.code} (or universal holiday code 12DAYS25 for 25% off).`;
        promoCode = todayDeal.code;
        discountPercent = todayDeal.discountPercent;
        pointsMultiplier = todayDeal.pointsMultiplier;

        if (dayNumber < 12) {
            countdownTargetMs = schedule.twelveDaysStartMs + dayNumber * 86400000;
            countdownLabel = `Day ${dayNumber + 1} Unlocks In`;
            const tomorrow = TWELVE_DAYS_DEALS[dayNumber];
            nextStageTease = `Tomorrow (${tomorrow.dateLabel}): ${tomorrow.teaserHint} unlocks at 12:00 AM EST.`;
        } else {
            countdownTargetMs = schedule.twelveDaysEndMs;
            countdownLabel = 'Christmas Day Finale Ends In';
            nextStageTease = 'Final day of the 12 Days of Christmas! Grab 35% off + 2X Loyalty Points before midnight EST.';
        }
    }

    const twelveDays = TWELVE_DAYS_DEALS.map((deal) => {
        const unlockMs = toEasternMs(schedule.year, deal.month, deal.dayOfMonth, 0, 0, 0);
        const unlocked = phase === 'twelve_days_christmas' && deal.day <= dayNumber;
        const isToday = phase === 'twelve_days_christmas' && deal.day === dayNumber;
        return {
            ...deal,
            unlockMs,
            unlocked,
            isToday,
            lockedLabel: `Unlocks ${deal.dateLabel}`
        };
    });

    const stages = [
        {
            id: 'black_friday',
            title: 'Black Friday',
            windowLabel: 'Now until Nov 30, 12 PM EST',
            offerLabel: '25% OFF • BLACKFRIDAY25',
            status: phase === 'black_friday' ? 'current' : (nowMs >= schedule.cyberMondayStartMs ? 'done' : 'upcoming')
        },
        {
            id: 'cyber_monday',
            title: 'Cyber Monday',
            windowLabel: 'Starts 12:00 PM EST',
            offerLabel: '30% OFF + 2X Pts • CYBERMONDAY30',
            status: phase === 'cyber_monday' ? 'current' : (nowMs >= schedule.cyberMondayEndMs ? 'done' : 'upcoming')
        },
        {
            id: 'xmas_teaser',
            title: '12 Days Teaser',
            windowLabel: 'After Cyber Monday – Dec 13',
            offerLabel: '15% Early Perk • HOLIDAY15',
            status: phase === 'xmas_teaser' ? 'current' : (nowMs >= schedule.twelveDaysStartMs ? 'done' : 'upcoming')
        },
        {
            id: 'twelve_days_christmas',
            title: '12 Days of Christmas',
            windowLabel: 'Dec 14 – Dec 25 (Annual)',
            offerLabel: 'Daily Drops up to 35% OFF',
            status: phase === 'twelve_days_christmas' ? 'current' : (nowMs >= schedule.twelveDaysEndMs ? 'done' : 'upcoming')
        }
    ];

    const countdown = formatHolidayCountdown(countdownTargetMs ? countdownTargetMs - nowMs : 0);

    return {
        phase,
        isActive,
        year: schedule.year,
        nowMs,
        badgeText,
        headline,
        subcopy,
        promoCode,
        discountPercent,
        pointsMultiplier,
        countdownTargetMs,
        countdownLabel,
        countdown,
        nextStageTease,
        dayNumber,
        todayDeal,
        twelveDays,
        stages,
        schedule
    };
}

/**
 * Validate a seasonal promo code against the current campaign state
 */
export function validateSeasonalPromoCode(rawCode, nowInput = null, options = {}) {
    const cleanCode = String(rawCode || '').trim().toUpperCase();
    if (!cleanCode) {
        return { isSeasonal: false, valid: false, code: '', discountPercent: 0, discountRate: 0, status: 'not_seasonal', reason: '' };
    }

    const state = getHolidayCampaignState(nowInput, options);

    if (cleanCode === 'BLACKFRIDAY25') {
        if (state.phase === 'black_friday') {
            return {
                isSeasonal: true,
                valid: true,
                code: cleanCode,
                discountPercent: 25,
                discountRate: 0.25,
                status: 'active',
                reason: 'Black Friday 25% OFF applied!'
            };
        }
        return {
            isSeasonal: true,
            valid: false,
            code: cleanCode,
            discountPercent: 0,
            discountRate: 0,
            status: state.nowMs < state.schedule.blackFridayStartMs ? 'upcoming' : 'expired',
            reason: state.promoCode
                ? `BLACKFRIDAY25 has ended — try active seasonal code ${state.promoCode} (${state.discountPercent}% off)!`
                : 'BLACKFRIDAY25 is expired.'
        };
    }

    if (cleanCode === 'CYBERMONDAY30' || cleanCode === 'CYBER30') {
        if (state.phase === 'cyber_monday') {
            return {
                isSeasonal: true,
                valid: true,
                code: cleanCode,
                discountPercent: 30,
                discountRate: 0.30,
                status: 'active',
                reason: 'Cyber Monday 30% OFF applied (+ 2X Loyalty Points)!'
            };
        }
        if (state.nowMs < state.schedule.cyberMondayStartMs) {
            return {
                isSeasonal: true,
                valid: false,
                code: cleanCode,
                discountPercent: 0,
                discountRate: 0,
                status: 'upcoming',
                reason: `${cleanCode} unlocks at 12:00 PM EST on Cyber Monday! Use BLACKFRIDAY25 right now for 25% off.`
            };
        }
        return {
            isSeasonal: true,
            valid: false,
            code: cleanCode,
            discountPercent: 0,
            discountRate: 0,
            status: 'expired',
            reason: state.promoCode
                ? `${cleanCode} has ended — use ${state.promoCode} for ${state.discountPercent}% off!`
                : `${cleanCode} is expired.`
        };
    }

    if (cleanCode === 'HOLIDAY15') {
        if (state.phase === 'xmas_teaser' || state.phase === 'twelve_days_christmas') {
            return {
                isSeasonal: true,
                valid: true,
                code: cleanCode,
                discountPercent: 15,
                discountRate: 0.15,
                status: 'active',
                reason: 'Holiday Teaser 15% OFF applied!'
            };
        }
        if (state.nowMs < state.schedule.xmasTeaserStartMs) {
            return {
                isSeasonal: true,
                valid: false,
                code: cleanCode,
                discountPercent: 0,
                discountRate: 0,
                status: 'upcoming',
                reason: `HOLIDAY15 opens right after Cyber Monday! Use ${state.promoCode} right now for ${state.discountPercent}% off.`
            };
        }
        return {
            isSeasonal: true,
            valid: false,
            code: cleanCode,
            discountPercent: 0,
            discountRate: 0,
            status: 'expired',
            reason: 'HOLIDAY15 has expired.'
        };
    }

    if (cleanCode === '12DAYS25') {
        if (state.phase === 'twelve_days_christmas') {
            return {
                isSeasonal: true,
                valid: true,
                code: cleanCode,
                discountPercent: 25,
                discountRate: 0.25,
                status: 'active',
                reason: '12 Days of Christmas 25% OFF applied!'
            };
        }
        if (state.nowMs < state.schedule.twelveDaysStartMs) {
            return {
                isSeasonal: true,
                valid: false,
                code: cleanCode,
                discountPercent: 0,
                discountRate: 0,
                status: 'upcoming',
                reason: `12DAYS25 unlocks Dec 14 for the 12 Days of Christmas! ${state.promoCode ? `Use ${state.promoCode} right now.` : ''}`
            };
        }
        return {
            isSeasonal: true,
            valid: false,
            code: cleanCode,
            discountPercent: 0,
            discountRate: 0,
            status: 'expired',
            reason: '12DAYS25 is expired.'
        };
    }

    const xmasMatch = cleanCode.match(/^XMASDAY(\d{1,2})$/);
    if (xmasMatch) {
        const requestedDay = parseInt(xmasMatch[1], 10);
        const dayDeal = TWELVE_DAYS_DEALS.find(d => d.day === requestedDay);
        if (dayDeal) {
            if (state.phase === 'twelve_days_christmas' && requestedDay <= state.dayNumber) {
                return {
                    isSeasonal: true,
                    valid: true,
                    code: cleanCode,
                    discountPercent: dayDeal.discountPercent,
                    discountRate: dayDeal.discountPercent / 100,
                    status: 'active',
                    reason: `${dayDeal.title} (${dayDeal.discountPercent}% OFF) applied!`
                };
            }
            if (state.nowMs < state.schedule.twelveDaysEndMs) {
                return {
                    isSeasonal: true,
                    valid: false,
                    code: cleanCode,
                    discountPercent: 0,
                    discountRate: 0,
                    status: 'upcoming',
                    reason: `${cleanCode} unlocks on ${dayDeal.dateLabel} at 12:00 AM EST.`
                };
            }
            return {
                isSeasonal: true,
                valid: false,
                code: cleanCode,
                discountPercent: 0,
                discountRate: 0,
                status: 'expired',
                reason: `${cleanCode} is expired.`
            };
        }
    }

    return { isSeasonal: false, valid: false, code: cleanCode, discountPercent: 0, discountRate: 0, status: 'not_seasonal', reason: '' };
}

/**
 * Active loyalty points multiplier for checkout rewards
 */
export function getLoyaltyPointsMultiplier(nowInput = null, options = {}) {
    const state = getHolidayCampaignState(nowInput, options);
    return state.pointsMultiplier || 1;
}

/**
 * Active seasonal promo list for Mailbox / Notifications / Admin
 */
export function getActiveSeasonalCoupons(nowInput = null, options = {}) {
    const state = getHolidayCampaignState(nowInput, options);
    const items = [];

    if (state.phase === 'black_friday') {
        items.push({
            code: 'BLACKFRIDAY25',
            discountPercent: 25,
            description: 'Black Friday Active Now: 25% OFF all Unstoppable gear before Cyber Monday starts at 12:00 PM EST.',
            tag: 'Black Friday Live',
            active: true
        });
    } else if (state.phase === 'cyber_monday') {
        items.push({
            code: 'CYBERMONDAY30',
            discountPercent: 30,
            description: 'Cyber Monday Flash Sale: 30% OFF storewide + 2X Loyalty Points until midnight EST.',
            tag: 'Cyber Monday Live',
            active: true
        });
    } else if (state.phase === 'xmas_teaser') {
        items.push({
            code: 'HOLIDAY15',
            discountPercent: 15,
            description: '12 Days of Christmas Teaser Perk: 15% OFF while counting down to Day 1 on Dec 14.',
            tag: 'Holiday Teaser',
            active: true
        });
    } else if (state.phase === 'twelve_days_christmas' && state.todayDeal) {
        items.push({
            code: state.todayDeal.code,
            discountPercent: state.todayDeal.discountPercent,
            description: `${state.todayDeal.title}: ${state.todayDeal.description}`,
            tag: `Day ${state.dayNumber} of 12`,
            active: true
        });
        items.push({
            code: '12DAYS25',
            discountPercent: 25,
            description: 'Universal 12 Days of Christmas offer: 25% OFF all store merchandise through Dec 25.',
            tag: '12 Days Pass',
            active: true
        });
    }

    return items;
}

let lastCopiedMessage = '';
const copyTimers = new WeakMap();

/**
 * Accessible copy + apply handler matching modern-web-guidance copy-button spec
 */
export async function copyAndApplySeasonalCode(code, discountPercent, buttonEl = null) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return false;

    try {
        localStorage.setItem('activePromoCode', cleanCode);
    } catch (_) {}

    if (discountPercent > 0) {
        try {
            sessionStorage.setItem('appliedPromo', cleanCode);
            sessionStorage.setItem('discountRate', String(discountPercent / 100));
        } catch (_) {}
    }

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('promoCodeApplied', {
            detail: { code: cleanCode, discountPercent }
        }));
    }

    let copyOk = true;
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(cleanCode);
        } else {
            copyOk = false;
        }
    } catch (_) {
        copyOk = false;
    }

    if (buttonEl && buttonEl.parentElement) {
        const statusEl = buttonEl.parentElement.querySelector('.holiday-copy-status');
        if (statusEl) {
            clearTimeout(copyTimers.get(buttonEl));
            let msg = copyOk ? `Copied ${cleanCode} & saved for checkout` : `Saved ${cleanCode} for checkout`;
            if (msg === lastCopiedMessage) msg += '\u00A0';
            lastCopiedMessage = msg;

            statusEl.textContent = '';
            statusEl.classList.remove('is-visible', 'is-error');
            requestAnimationFrame(() => {
                statusEl.textContent = msg;
                statusEl.classList.add('is-visible');
            });

            copyTimers.set(buttonEl, setTimeout(() => {
                statusEl.classList.remove('is-visible');
                statusEl.textContent = '';
            }, 2600));
        }
    }

    return true;
}

export function isMobileHolidayViewport() {
    if (typeof window === 'undefined') return false;
    if (typeof window.innerWidth === 'number' && window.innerWidth > 0 && window.innerWidth <= 767) {
        return true;
    }
    if (typeof window.matchMedia === 'function') {
        try {
            return Boolean(window.matchMedia('(max-width: 767px)').matches);
        } catch (_) {
            return false;
        }
    }
    return false;
}

function renderCalendarHtml(state, defaultOpen = false) {
    const openAttr = defaultOpen ? ' open' : '';
    const summaryLabel = state.phase === 'twelve_days_christmas'
        ? `🎄 View 12 Days of Christmas Calendar (Day ${state.dayNumber}/12 Unlocked)`
        : '🎄 Preview 12 Days of Christmas Calendar (Dec 14 – Dec 25)';

    const tiles = state.twelveDays.map((d) => {
        const tileClass = d.isToday
            ? 'holiday-day-tile is-today'
            : (d.unlocked ? 'holiday-day-tile is-unlocked' : 'holiday-day-tile is-locked');
        const badge = d.isToday
            ? 'TODAY'
            : (d.unlocked ? `${d.discountPercent}% OFF` : 'LOCKED');
        const desc = d.unlocked
            ? `${escapeHTML(d.description)} Code: <strong>${escapeHTML(d.code)}</strong>`
            : `${escapeHTML(d.teaserHint)} • ${escapeHTML(d.lockedLabel)}`;

        return `
            <div class="${tileClass}" data-day="${d.day}">
                <div class="holiday-day-header">
                    <span>Day ${d.day} • ${escapeHTML(d.dateLabel)}</span>
                    <span class="holiday-day-badge">${escapeHTML(badge)}</span>
                </div>
                <div class="holiday-day-title">${escapeHTML(d.unlocked ? d.title.replace(/^Day \d+:\s*/, '') : 'Mystery Drop')}</div>
                <div class="holiday-day-desc">${desc}</div>
            </div>
        `;
    }).join('');

    return `
        <details class="holiday-calendar-details"${openAttr}>
            <summary class="holiday-calendar-toggle">
                <span class="holiday-calendar-summary-text">${summaryLabel}</span>
                <span class="holiday-calendar-chevron" aria-hidden="true">▾</span>
            </summary>
            <div class="holiday-carousel-shell" data-holiday-carousel="calendar">
                <div class="holiday-days-grid" role="region" aria-label="12 Days of Christmas Deals" tabindex="0">
                    ${tiles}
                </div>
                <div class="holiday-carousel-controls" aria-label="12 Days Calendar Navigation">
                    <span class="holiday-carousel-hint">Swipe horizontally to browse all 12 drops &rarr;</span>
                    <div class="holiday-carousel-btns">
                        <button type="button" class="holiday-carousel-btn" data-holiday-carousel-prev aria-label="Previous days">&lsaquo;</button>
                        <button type="button" class="holiday-carousel-btn" data-holiday-carousel-next aria-label="Next days">&rsaquo;</button>
                    </div>
                </div>
            </div>
        </details>
    `;
}

function renderFullHolidayCard(state, options = {}) {
    if (!state.isActive) return '';

    const variant = options.variant || 'full';
    const ctaHref = options.ctaHref || (state.todayDeal ? state.todayDeal.ctaHref : 'store.html');
    const ctaLabel = options.ctaLabel || (state.todayDeal ? state.todayDeal.ctaLabel : 'Shop Holiday Deals →');

    const roadmapHtml = variant === 'full' ? `
        <div class="holiday-carousel-shell holiday-roadmap-shell" data-holiday-carousel="roadmap">
            <div class="holiday-roadmap" role="region" aria-label="Seasonal Sale Schedule" tabindex="0">
                ${state.stages.map(st => `
                    <div class="holiday-stage-pill is-${escapeHTML(st.status)}" data-stage="${escapeHTML(st.id)}">
                        <span class="holiday-stage-status">${st.status === 'current' ? 'Active Now' : (st.status === 'done' ? 'Completed' : 'Upcoming')}</span>
                        <span class="holiday-stage-title">${escapeHTML(st.title)}</span>
                        <span class="holiday-stage-meta">${escapeHTML(st.windowLabel)} • ${escapeHTML(st.offerLabel)}</span>
                    </div>
                `).join('')}
            </div>
            <div class="holiday-carousel-controls" aria-label="Sale Schedule Navigation">
                <span class="holiday-carousel-hint">Swipe roadmap stages &rarr;</span>
                <div class="holiday-carousel-btns">
                    <button type="button" class="holiday-carousel-btn" data-holiday-carousel-prev aria-label="Previous stage">&lsaquo;</button>
                    <button type="button" class="holiday-carousel-btn" data-holiday-carousel-next aria-label="Next stage">&rsaquo;</button>
                </div>
            </div>
        </div>
    ` : '';

    const showCalendar = variant === 'full' || state.phase === 'xmas_teaser' || state.phase === 'twelve_days_christmas';
    const isTeaserOrLive = state.phase === 'xmas_teaser' || state.phase === 'twelve_days_christmas';
    const shouldAutoOpenCalendar = typeof options.openCalendar === 'boolean'
        ? options.openCalendar
        : (variant !== 'compact' && !isMobileHolidayViewport() && isTeaserOrLive);

    return `
        <div class="holiday-hub-section${variant === 'compact' ? ' holiday-hub-section--compact' : ''}">
            <div class="holiday-card" data-phase="${escapeHTML(state.phase)}">
                <div class="holiday-card-top">
                    <div class="holiday-copy-col">
                        <div class="holiday-phase-pill">
                            <span class="holiday-live-dot" aria-hidden="true"></span>
                            <span>${escapeHTML(state.badgeText)}</span>
                        </div>
                        <h2 class="holiday-heading">${escapeHTML(state.headline)}</h2>
                        <p class="holiday-subtext">${escapeHTML(state.subcopy)}</p>

                        <div class="holiday-action-row">
                            ${state.promoCode ? `
                                <div class="holiday-code-chip">
                                    <span style="font-size:0.75rem;color:#94a3b8;font-weight:700;">CODE</span>
                                    <span class="holiday-code-value" id="holiday-active-code">${escapeHTML(state.promoCode)}</span>
                                </div>
                                <span class="holiday-copy-wrap">
                                    <button type="button" class="holiday-copy-btn" data-holiday-copy="${escapeHTML(state.promoCode)}" data-holiday-discount="${state.discountPercent}" aria-label="Copy and apply promo code ${escapeHTML(state.promoCode)}">
                                        Copy &amp; Apply (${state.discountPercent}% Off)
                                    </button>
                                    <span class="holiday-copy-status" role="status"></span>
                                </span>
                            ` : ''}
                            <a href="${escapeHTML(ctaHref)}" class="holiday-cta-link">${escapeHTML(ctaLabel)}</a>
                        </div>
                    </div>

                    <div class="holiday-timer-col" data-holiday-target="${state.countdownTargetMs}">
                        <div class="holiday-timer-label">${escapeHTML(state.countdownLabel)}</div>
                        <div class="holiday-timer-grid" aria-label="${escapeHTML(state.countdownLabel)}">
                            <div class="holiday-timer-unit">
                                <span class="holiday-timer-num" data-cd-unit="days">${state.countdown.daysStr}</span>
                                <span class="holiday-timer-cap">Days</span>
                            </div>
                            <div class="holiday-timer-unit">
                                <span class="holiday-timer-num" data-cd-unit="hours">${state.countdown.hoursStr}</span>
                                <span class="holiday-timer-cap">Hrs</span>
                            </div>
                            <div class="holiday-timer-unit">
                                <span class="holiday-timer-num" data-cd-unit="minutes">${state.countdown.minutesStr}</span>
                                <span class="holiday-timer-cap">Min</span>
                            </div>
                            <div class="holiday-timer-unit">
                                <span class="holiday-timer-num" data-cd-unit="seconds">${state.countdown.secondsStr}</span>
                                <span class="holiday-timer-cap">Sec</span>
                            </div>
                        </div>
                        <div class="holiday-next-note">${escapeHTML(state.nextStageTease)}</div>
                    </div>
                </div>
                ${roadmapHtml}
                ${showCalendar ? renderCalendarHtml(state, shouldAutoOpenCalendar) : ''}
            </div>
        </div>
    `;
}

function renderInlineStrip(state) {
    if (!state.isActive || !state.promoCode) return '';
    return `
        <div class="holiday-inline-strip" data-phase="${escapeHTML(state.phase)}">
            <div class="holiday-inline-text">
                <strong>${escapeHTML(state.badgeText)} • ${state.discountPercent}% OFF</strong>
                <span>Use code <strong>${escapeHTML(state.promoCode)}</strong> (${escapeHTML(state.countdownLabel)}: <span class="holiday-inline-countdown">${escapeHTML(state.countdown.compact)}</span>)</span>
            </div>
            <button type="button" class="holiday-inline-apply-btn" data-holiday-inline-apply="${escapeHTML(state.promoCode)}" data-holiday-discount="${state.discountPercent}">
                Apply ${escapeHTML(state.promoCode)}
            </button>
        </div>
    `;
}

function renderHeroPill(state) {
    if (!state.isActive) return '';
    return `
        <a href="#holiday-hub" class="holiday-hero-pill" data-phase="${escapeHTML(state.phase)}">
            <span>${escapeHTML(state.badgeText)}</span>
            <span aria-hidden="true">•</span>
            <span>${state.promoCode ? `${escapeHTML(state.promoCode)} (${state.discountPercent}% Off)` : 'Explore Deals'}</span>
            <span aria-hidden="true">&darr;</span>
        </a>
    `;
}

function wireHolidayContainerEvents(container, onApplyInline = null) {
    container.querySelectorAll('[data-holiday-copy]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const code = btn.getAttribute('data-holiday-copy');
            const discount = parseInt(btn.getAttribute('data-holiday-discount') || '0', 10) || 0;
            copyAndApplySeasonalCode(code, discount, btn);
        });
    });

    container.querySelectorAll('[data-holiday-inline-apply]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const code = btn.getAttribute('data-holiday-inline-apply');
            const discount = parseInt(btn.getAttribute('data-holiday-discount') || '0', 10) || 0;
            await copyAndApplySeasonalCode(code, discount, null);

            if (typeof onApplyInline === 'function') {
                onApplyInline(code, discount);
                return;
            }

            // Auto-fill Cart or Checkout promo field if present on page
            const cartInput = document.getElementById('cart-promo-input');
            const cartBtn = document.getElementById('cart-apply-promo-btn');
            if (cartInput && cartBtn) {
                cartInput.value = code;
                cartBtn.click();
                return;
            }
            const checkoutInput = document.getElementById('promo-code');
            const checkoutBtn = document.getElementById('apply-promo-btn');
            if (checkoutInput && checkoutBtn) {
                checkoutInput.value = code;
                checkoutBtn.click();
            }
        });
    });

    container.querySelectorAll('.holiday-carousel-shell').forEach((shell) => {
        const track = shell.querySelector('.holiday-days-grid, .holiday-roadmap');
        const prevBtn = shell.querySelector('[data-holiday-carousel-prev]');
        const nextBtn = shell.querySelector('[data-holiday-carousel-next]');
        if (!track) return;

        const scrollTrack = (direction) => {
            const distance = Math.max(220, Math.round((track.clientWidth || 280) * 0.8));
            if (typeof track.scrollBy === 'function') {
                track.scrollBy({ left: direction * distance, behavior: 'smooth' });
            } else {
                track.scrollLeft += direction * distance;
            }
        };

        if (prevBtn) prevBtn.addEventListener('click', () => scrollTrack(-1));
        if (nextBtn) nextBtn.addEventListener('click', () => scrollTrack(1));
    });
}

/**
 * Render and start live 1-second timer updates for a mount element
 */
export function mountHolidayPromo(container, options = {}) {
    if (!container || typeof document === 'undefined') return null;
    const variant = options.variant || container.dataset.holidayVariant || 'full';
    const state = getHolidayCampaignState(options.now || null, options);

    if (!state.isActive) {
        container.innerHTML = '';
        container.style.display = 'none';
        return state;
    }

    container.style.display = '';
    if (variant === 'inline') {
        container.innerHTML = renderInlineStrip(state);
    } else if (variant === 'hero-pill') {
        container.innerHTML = renderHeroPill(state);
    } else {
        container.innerHTML = renderFullHolidayCard(state, {
            variant,
            ctaHref: options.ctaHref || container.dataset.holidayCtaHref,
            ctaLabel: options.ctaLabel || container.dataset.holidayCtaLabel
        });
    }

    wireHolidayContainerEvents(container, options.onApplyInline);

    if (typeof window !== 'undefined' && !container._holidayTimer) {
        let renderedPhase = state.phase;
        let renderedDay = state.dayNumber;

        container._holidayTimer = setInterval(() => {
            if (!document.body.contains(container)) {
                clearInterval(container._holidayTimer);
                container._holidayTimer = null;
                return;
            }

            const current = getHolidayCampaignState(null, options);
            if (current.phase !== renderedPhase || current.dayNumber !== renderedDay) {
                renderedPhase = current.phase;
                renderedDay = current.dayNumber;
                clearInterval(container._holidayTimer);
                container._holidayTimer = null;
                mountHolidayPromo(container, options);
                return;
            }

            const cd = current.countdown;
            const daysEl = container.querySelector('[data-cd-unit="days"]');
            const hoursEl = container.querySelector('[data-cd-unit="hours"]');
            const minsEl = container.querySelector('[data-cd-unit="minutes"]');
            const secsEl = container.querySelector('[data-cd-unit="seconds"]');
            if (daysEl) daysEl.textContent = cd.daysStr;
            if (hoursEl) hoursEl.textContent = cd.hoursStr;
            if (minsEl) minsEl.textContent = cd.minutesStr;
            if (secsEl) secsEl.textContent = cd.secondsStr;

            const inlineCd = container.querySelector('.holiday-inline-countdown');
            if (inlineCd) inlineCd.textContent = cd.compact;
        }, 1000);
    }

    return state;
}

/**
 * Auto-mount all [data-holiday-promo] elements on the current page
 */
export function initHolidayPromos() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-holiday-promo]').forEach((el) => {
        mountHolidayPromo(el);
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initHolidayPromos);
    } else {
        initHolidayPromos();
    }
}
