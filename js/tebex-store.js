/**
 * js/tebex-store.js
 * Shared Dreams TimeSkip x Tebex.js Checkout & Storefront Helper
 * Supports:
 * - Official Tebex.js embedded checkout (`https://js.tebex.io/v/1.js`) when a Headless/Checkout ident is available
 * - Clean hosted Tebex package checkout fallback (`https://dreamstimeskip.tebex.io/package/<slug>?ign=<ign>`)
 * - Minecraft IGN validation & local persistence (`dts_last_ign`)
 * - Storefront spotlight card rendering on `store.html`, `dts.html`, and `account.html`
 */

export const TEBEX_STORE_URL = 'https://dreamstimeskip.tebex.io';
export const TEBEX_CHECKOUT_FUNCTION_URL = 'https://us-central1-dts-hub-website.cloudfunctions.net/createTebexCheckout';
export const MC_IGN_PATTERN = /^[a-zA-Z0-9_]{1,16}$/;

export const TEBEX_PACKAGES = [
    {
        slug: 'vanguard',
        id: 'tebex-vanguard',
        name: 'Vanguard Rank',
        shortTitle: 'VANGUARD',
        category: 'ranks',
        badge: 'STARTER RANK',
        icon: '🏹',
        price: 9.99,
        priceLabel: '$9.99',
        billingLabel: 'USD / one-time',
        durationLabel: 'Permanent Lifetime Access',
        ctaLabel: 'Get Vanguard Rank',
        description: 'Emerald prefix, 2x /sethome waypoints, portable /workbench & /hat, and Founder Supply Crate key.',
        perks: ['[Vanguard] Emerald Prefix', '2x /sethome & /workbench', '1x Founder Crate Key', '5% Storewide Discount']
    },
    {
        slug: 'champion',
        id: 'tebex-champion',
        name: 'Champion Rank',
        shortTitle: 'CHAMPION',
        category: 'ranks',
        badge: 'MOST POPULAR',
        icon: '⚔️',
        price: 24.99,
        priceLabel: '$24.99',
        billingLabel: 'USD / one-time',
        durationLabel: 'Permanent Lifetime Access',
        featured: true,
        ctaLabel: 'Unlock Champion Rank',
        description: 'Radiant gold prefix, 6x /sethome, /feed /near /anvil /condense, Keep EXP in PvE, and priority queue.',
        perks: ['[Champion] Gold Prefix', 'Keep EXP + 6x /sethome', '3x Mythic Crate Keys', 'Priority Queue Bypass']
    },
    {
        slug: 'overlord',
        id: 'tebex-overlord',
        name: 'Time Overlord Rank',
        shortTitle: 'TIME OVERLORD',
        category: 'ranks',
        badge: 'ULTIMATE PRESTIGE',
        icon: '👑',
        price: 49.99,
        priceLabel: '$49.99',
        billingLabel: 'USD / one-time',
        durationLabel: 'Permanent Lifetime Access',
        ctaLabel: 'Become Time Overlord',
        description: 'Animated prismatic prefix, unlimited /sethome, /fly in claimed kingdoms, NeoCube wings, and reserved slot.',
        perks: ['[Overlord] Prismatic Prefix', 'Kingdom /fly & Unlimited Homes', '10x NeoCube Crates', 'Reserved Server Slot']
    },
    {
        slug: 'dreams-club',
        id: 'tebex-dreams-club',
        name: 'Dreams Club',
        shortTitle: 'DREAMS CLUB',
        category: 'memberships',
        badge: 'MONTHLY MEMBERSHIP',
        icon: '🌟',
        price: 7.99,
        priceLabel: '$7.99',
        billingLabel: 'USD / month',
        durationLabel: 'Cancel Anytime • Auto-Renews',
        ctaLabel: 'Join Dreams Club',
        description: '1.5x Daily Login Streak Multiplier, 1,000 in-game coins & 2x Mythic keys monthly, plus seasonal cosmetics.',
        perks: ['1.5x Streak Multiplier', '1,000 Coins / mo + 2 Keys', 'Seasonal Cosmetics', '10% Store Discount']
    },
    {
        slug: 'elite-pass',
        id: 'tebex-elite-pass',
        name: 'TimeSkip Elite',
        shortTitle: 'TIMESKIP ELITE',
        category: 'memberships',
        badge: 'VIP SEASON PASS',
        icon: '🌌',
        price: 14.99,
        priceLabel: '$14.99',
        billingLabel: 'USD / month',
        durationLabel: 'Cancel Anytime • Auto-Renews',
        ctaLabel: 'Subscribe to Elite Pass',
        description: '2.0x Daily Login Streak Multiplier, 2,500 coins & 5x Mythic keys monthly, custom cape, and reserved slot.',
        perks: ['2.0x Streak Multiplier', '2,500 Coins / mo + 5 Keys', 'Custom Season Cape', '15% Store Discount']
    }
];

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function isValidMinecraftIgn(ign) {
    return typeof ign === 'string' && MC_IGN_PATTERN.test(ign.trim());
}

export function getSavedMinecraftIgn() {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    try {
        const val = (window.localStorage.getItem('dts_last_ign') || '').trim();
        return isValidMinecraftIgn(val) ? val : '';
    } catch (_) {
        return '';
    }
}

export function saveMinecraftIgn(ign) {
    const clean = (ign || '').trim();
    if (!isValidMinecraftIgn(clean)) return false;
    if (typeof window !== 'undefined' && window.localStorage) {
        try {
            window.localStorage.setItem('dts_last_ign', clean);
        } catch (_) {}
    }
    return true;
}

export function getTebexPackageBySlug(slug) {
    return TEBEX_PACKAGES.find((p) => p.slug === slug) || null;
}

export function buildTebexPackageUrl(packageSlug, ign = '') {
    const cleanSlug = encodeURIComponent(String(packageSlug || '').trim());
    const base = `${TEBEX_STORE_URL}/package/${cleanSlug}`;
    const cleanIgn = (ign || '').trim();
    if (isValidMinecraftIgn(cleanIgn)) {
        return `${base}?ign=${encodeURIComponent(cleanIgn)}`;
    }
    return base;
}

export function getActiveSeasonalPromoCode() {
    if (typeof window === 'undefined') return '';
    try {
        return (
            window.sessionStorage?.getItem('appliedPromo') ||
            window.localStorage?.getItem('activePromoCode') ||
            ''
        ).trim();
    } catch (_) {
        return '';
    }
}

function readTebexRuntimeConfig() {
    if (typeof window === 'undefined') return {};
    const winCfg = window.__TEBEX_CONFIG__ || {};
    const metaToken = typeof document !== 'undefined'
        ? document.querySelector('meta[name="tebex-public-token"]')?.getAttribute('content') || ''
        : '';
    const metaIdent = typeof document !== 'undefined'
        ? document.querySelector('meta[name="tebex-basket-ident"]')?.getAttribute('content') || ''
        : '';
    let urlIdent = '';
    try {
        urlIdent = new URLSearchParams(window.location.search).get('tebexIdent') || '';
    } catch (_) {}

    return {
        publicToken: (winCfg.publicToken || metaToken || '').trim(),
        packageIds: winCfg.packageIds || {},
        ident: (winCfg.ident || metaIdent || urlIdent || '').trim(),
        checkoutApiUrl: (winCfg.checkoutApiUrl || '').trim()
    };
}

/**
 * Resolves a Tebex basket ident if Headless API config or backend endpoint is provided,
 * otherwise returns null so caller uses hosted package URL cleanly.
 */
export async function resolveTebexBasketIdent({ packageSlug, ign = '', ident = '', packageId = '', checkoutApiUrl = '' } = {}) {
    const runtime = readTebexRuntimeConfig();
    const explicitIdent = (ident || runtime.ident || '').trim();
    if (explicitIdent) return explicitIdent;

    const pkg = getTebexPackageBySlug(packageSlug);
    const resolvedPackageId = packageId || runtime.packageIds?.[packageSlug] || pkg?.tebexPackageId || '';
    const publicToken = runtime.publicToken;
    const promoCode = getActiveSeasonalPromoCode();

    // 1. Direct Tebex Headless API when publicToken + numeric packageId are configured
    if (publicToken && resolvedPackageId && typeof fetch === 'function') {
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://realunstoppable.store';
        const basketRes = await fetch(`https://headless.tebex.io/api/accounts/${encodeURIComponent(publicToken)}/baskets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                complete_url: `${origin}/dts.html?tebex=complete`,
                cancel_url: `${origin}/dts.html?tebex=cancelled`,
                complete_auto_redirect: true,
                ...(isValidMinecraftIgn(ign) ? { username: ign.trim() } : {})
            })
        });
        if (basketRes.ok) {
            const basketJson = await basketRes.json();
            const basketIdent = basketJson?.data?.ident;
            if (basketIdent) {
                await fetch(`https://headless.tebex.io/api/baskets/${encodeURIComponent(basketIdent)}/packages`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        package_id: resolvedPackageId,
                        quantity: 1
                    })
                });
                if (promoCode) {
                    try {
                        await fetch(`https://headless.tebex.io/api/accounts/${encodeURIComponent(publicToken)}/baskets/${encodeURIComponent(basketIdent)}/coupons`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ coupon_code: promoCode })
                        });
                    } catch (_) {}
                }
                return basketIdent;
            }
        }
    }

    // 2. Optional server/cloud-function basket endpoint when explicitly enabled
    const apiEndpoint = (checkoutApiUrl || runtime.checkoutApiUrl || '').trim();
    if (apiEndpoint && typeof fetch === 'function') {
        try {
            const res = await fetch(apiEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    packageSlug,
                    ign: ign.trim(),
                    promoCode
                })
            });
            if (res.ok) {
                const payload = await res.json();
                if (payload?.ident) return payload.ident;
            }
        } catch (_) {}
    }

    return null;
}

/**
 * Launches Tebex.js embedded checkout modal/drawer if `window.Tebex?.checkout` and an
 * ident are available; otherwise opens the hosted Tebex package checkout URL with IGN preserved.
 */
export async function launchTebexPackageCheckout({
    packageSlug,
    ign = '',
    ident = '',
    packageId = '',
    checkoutApiUrl = '',
    onPaymentComplete = null
} = {}) {
    const cleanIgn = (ign || getSavedMinecraftIgn() || '').trim();
    if (isValidMinecraftIgn(cleanIgn)) {
        saveMinecraftIgn(cleanIgn);
    }

    const fallbackUrl = buildTebexPackageUrl(packageSlug, cleanIgn);
    const hasTebexJs = typeof window !== 'undefined' && window.Tebex && window.Tebex.checkout;

    if (hasTebexJs) {
        try {
            const basketIdent = await resolveTebexBasketIdent({
                packageSlug,
                ign: cleanIgn,
                ident,
                packageId,
                checkoutApiUrl
            });
            if (basketIdent) {
                window.Tebex.checkout.init({
                    ident: basketIdent,
                    theme: 'dark',
                    closeOnPaymentComplete: false
                });
                if (typeof onPaymentComplete === 'function' && typeof window.Tebex.checkout.on === 'function') {
                    window.Tebex.checkout.on('payment:complete', onPaymentComplete);
                }
                window.Tebex.checkout.launch();
                return { mode: 'embedded', ident: basketIdent, url: fallbackUrl };
            }
        } catch (err) {
            console.warn('Tebex.js embedded checkout fallback to hosted URL:', err?.message || err);
        }
    }

    if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    }
    return { mode: 'hosted', url: fallbackUrl };
}

/**
 * Wires `.store-checkout-btn` anchors inside `rootEl` so clicks invoke Tebex.js when configured
 * and preserve standard `href` links (e.g. `?ign=Player`) when hosted checkout is used.
 */
export function wireTebexCheckoutButtons(rootEl, getIgnFn = () => getSavedMinecraftIgn()) {
    if (!rootEl) return;
    rootEl.querySelectorAll('.store-checkout-btn').forEach((btn) => {
        if (btn.dataset.tebexWired === 'true') return;
        btn.dataset.tebexWired = 'true';

        btn.addEventListener('click', (e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
            const slug = btn.getAttribute('data-package') || '';
            const ident = btn.getAttribute('data-tebex-ident') || '';
            const runtime = readTebexRuntimeConfig();
            const canEmbed = Boolean(
                typeof window !== 'undefined' &&
                window.Tebex?.checkout &&
                (ident || runtime.ident || (runtime.publicToken && (runtime.packageIds?.[slug] || getTebexPackageBySlug(slug)?.tebexPackageId)) || runtime.checkoutApiUrl)
            );
            if (!canEmbed) {
                // Ensure href stays synced with latest IGN and let native target="_blank" open
                const currentIgn = (getIgnFn() || '').trim();
                if (isValidMinecraftIgn(currentIgn)) {
                    btn.href = buildTebexPackageUrl(slug, currentIgn);
                }
                return;
            }

            e.preventDefault();
            launchTebexPackageCheckout({
                packageSlug: slug,
                ign: getIgnFn(),
                ident
            });
        });
    });
}

/**
 * Renders the Tebex Minecraft Server Ranks & Memberships spotlight card grid into a container
 * (used cleanly on store.html without touching featured Medixly cards or strict header tests).
 */
export function renderStoreTebexSpotlight(container, options = {}) {
    if (!container || typeof document === 'undefined') return;
    const savedIgn = options.initialIgn || getSavedMinecraftIgn();
    const promoCode = getActiveSeasonalPromoCode();

    const cardsHtml = TEBEX_PACKAGES.map((pkg) => {
        const href = buildTebexPackageUrl(pkg.slug, savedIgn);
        return `
            <article class="product-card tebex-store-card${pkg.featured ? ' is-featured' : ''}" data-tebex-slug="${escapeHtml(pkg.slug)}">
                <div class="tebex-card-top-row">
                    <span class="tebex-card-badge">${escapeHtml(pkg.badge)}</span>
                    <span class="tebex-card-cat">${pkg.category === 'ranks' ? 'Lifetime Rank' : 'Monthly VIP'}</span>
                </div>
                <div class="tebex-card-head">
                    <span class="tebex-card-icon" aria-hidden="true">${pkg.icon}</span>
                    <div>
                        <h3 class="tebex-card-title">${escapeHtml(pkg.name)}</h3>
                        <div class="tebex-card-duration">${escapeHtml(pkg.durationLabel)}</div>
                    </div>
                </div>
                <p class="tebex-card-desc">${escapeHtml(pkg.description)}</p>
                <ul class="tebex-card-perks">
                    ${pkg.perks.map((perk) => `<li><span aria-hidden="true">✔</span> ${escapeHtml(perk)}</li>`).join('')}
                </ul>
                <div class="product-footer tebex-card-footer">
                    <div class="product-price-wrapper">
                        <span class="product-price tebex-card-price">${escapeHtml(pkg.priceLabel)}</span>
                        <span class="tebex-card-term">${escapeHtml(pkg.billingLabel)}</span>
                    </div>
                    <a href="${escapeHtml(href)}"
                       target="_blank"
                       rel="noopener noreferrer"
                       class="add-to-cart-btn tebex-checkout-cta store-checkout-btn"
                       data-base-url="${escapeHtml(buildTebexPackageUrl(pkg.slug, ''))}"
                       data-package="${escapeHtml(pkg.slug)}"
                       aria-label="Checkout ${escapeHtml(pkg.name)} via Tebex">
                        <span>${escapeHtml(pkg.ctaLabel)} &rarr;</span>
                    </a>
                </div>
            </article>
        `;
    }).join('');

    container.innerHTML = `
        <div class="tebex-spotlight-header">
            <div>
                <span class="tebex-eyebrow">⚔️ MINECRAFT REALM STORE • POWERED BY TEBEX</span>
                <h2 class="tebex-spotlight-title">Dreams TimeSkip Ranks &amp; VIP Passes</h2>
                <p class="tebex-spotlight-sub">Instant automated in-game delivery on <code>dts.realunstoppable.store</code> with bank-grade Tebex checkout.${promoCode ? ` Active code detected: <strong>${escapeHtml(promoCode)}</strong>` : ''}</p>
            </div>
            <a href="dts.html#store" class="tebex-full-store-link">Full DTS Realm Storefront &rarr;</a>
        </div>

        <div class="tebex-ign-toolbar">
            <label for="store-tebex-ign-input" class="tebex-ign-label">Minecraft IGN for delivery:</label>
            <div class="tebex-ign-controls">
                <input type="text"
                       id="store-tebex-ign-input"
                       class="tebex-ign-input"
                       placeholder="Enter MC Username"
                       maxlength="16"
                       autocomplete="off"
                       spellcheck="false"
                       value="${escapeHtml(savedIgn)}">
                <button type="button" id="store-tebex-apply-ign" class="tebex-ign-btn">Link IGN</button>
            </div>
            <span id="store-tebex-ign-status" class="tebex-ign-status" role="status">${savedIgn ? `✔ Pre-filled for ${escapeHtml(savedIgn)}` : ''}</span>
        </div>

        <div class="tebex-cards-grid">
            ${cardsHtml}
        </div>
    `;

    const ignInput = container.querySelector('#store-tebex-ign-input');
    const applyBtn = container.querySelector('#store-tebex-apply-ign');
    const statusEl = container.querySelector('#store-tebex-ign-status');

    const syncIgn = (showMsg = true) => {
        const ign = (ignInput?.value || '').trim();
        if (!isValidMinecraftIgn(ign)) {
            if (showMsg && statusEl) {
                statusEl.textContent = 'Enter a valid 1-16 character Minecraft IGN (letters, numbers, underscores).';
                statusEl.className = 'tebex-ign-status is-error';
            }
            return;
        }
        saveMinecraftIgn(ign);
        container.querySelectorAll('.store-checkout-btn').forEach((link) => {
            const slug = link.getAttribute('data-package');
            link.href = buildTebexPackageUrl(slug, ign);
        });
        if (showMsg && statusEl) {
            statusEl.textContent = `✔ Tebex links synced for ${ign}`;
            statusEl.className = 'tebex-ign-status is-success';
        }
    };

    if (applyBtn && ignInput) {
        applyBtn.addEventListener('click', () => syncIgn(true));
        ignInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                syncIgn(true);
            }
        });
    }

    wireTebexCheckoutButtons(container, () => (ignInput?.value || getSavedMinecraftIgn() || '').trim());
}
